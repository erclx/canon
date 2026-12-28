import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import type { Command } from 'commander'
import { measureRooms, type Room, roomAdvice, roomAt } from '@/context/room'
import { BAN_SETS, emptyBanSets } from '@/markdown/bans'
import {
  ceilingFor,
  checkoutPath,
  isChangelog,
  lengthExemption,
} from '@/markdown/ceiling'
import { type ColonFinding, findColons } from '@/markdown/colons'
import { type MarkdownAuditRefusal, resolveMarkdown } from '@/markdown/files'
import type { DensityKind } from '@/markdown/density'
import {
  type FailingCheck,
  failingChecks,
  type GatedDensityFinding,
  type GatedReferenceShapeFinding,
  referenceShapeGates,
} from '@/markdown/gate'
import {
  findHeadingCase,
  type HeadingCaseFinding,
} from '@/markdown/heading-case'
import { decodePath, findBrokenLinks, type LinkFinding } from '@/markdown/links'
import {
  REFERENCE_SECTIONS,
  type ReferenceShapeKind,
  referenceShapeFindings,
} from '@/markdown/reference-shape'
import {
  type BanFinding,
  type BanSets,
  bodyLines,
  scanBans,
} from '@/markdown/scan'
import {
  appendGatedPrefix,
  findingsUnder,
  GATED_CONFIG_REL,
  type GatedList,
  prefixShapeError,
  readGatedConfig,
  resolveGatedList,
} from '@/markdown/gated'
import {
  densityGates,
  inDensityScope,
  scopedDensityFindings,
} from '@/markdown/scope'
import {
  TABLE_CELL,
  TABLE_ROWS,
  TABLE_TOKEN,
  type TableFinding,
  tableFindings,
  type TableKind,
} from '@/markdown/tables'
import {
  BASELINE,
  CHECKPOINTS,
  type Checkpoints,
  documentHeight,
  measureStructure,
  type StructureReport,
} from '@/markdown/structure'
import {
  intro,
  logError,
  logInfo,
  logStep,
  logWarn,
  outro,
  palette,
  pipeOutput,
  plural,
} from '@/cli/ui'
import { currentWorktreeRoot } from '@/git/worktree'
import { isOwnCheckout } from '@/roots/project'

/** A config the audit cannot read refuses rather than gating nothing. */
type AuditRefusal = MarkdownAuditRefusal | 'malformed-config'

const EXIT_REFUSED = 1
const EXIT_GATE = 2

/**
 * A set shipped empty, so a walked corpus was measured against nothing. Kept
 * apart from `EXIT_REFUSED`, which a push stage may skip, since this is a build
 * defect that has to fail.
 */
const EXIT_UNUSABLE = 3

interface GatedAddCommandOptions {
  readonly json?: boolean
}

interface AuditCommandOptions {
  readonly json?: boolean
  readonly explain?: boolean
}

interface FileReport {
  readonly rel: string
  readonly bans: readonly BanFinding[]
  readonly links: readonly LinkFinding[]
  readonly colons: readonly ColonFinding[]
  readonly headingCase: readonly HeadingCaseFinding[]
  /** Empty on a path outside the density scope, so a plan never carries one. */
  readonly density: readonly GatedDensityFinding[]
  /** The Layout folders and Gotchas of a context entry, empty for any other file. */
  readonly rooms: readonly Room[]
  /** Empty outside the density scope, and never gating anywhere. */
  readonly tables: readonly TableFinding[]
  /** Empty on a page whose frontmatter does not carry `kind: reference`. */
  readonly referenceShape: readonly GatedReferenceShapeFinding[]
  readonly structure: StructureReport
  readonly renderedLines: number
  /** Read off the path from the document's own repository root, as the gate reads it. */
  readonly ceiling: number
  /** The stated reason, or null where the document is not exempt. */
  readonly exempt: string | null
}

export function register(program: Command): void {
  const markdown = program
    .command('markdown')
    .description('Report markdown files against the attribute standards')
    .helpOption('-h, --help', 'Show this help message')

  markdown
    .command('audit')
    .description(
      'Fail on a banned character, a dead link, or a gated density finding, and report weight, cadence, depth, and length',
    )
    .argument(
      '[path...]',
      'Markdown files, directories, or globs, defaulting to every markdown file git lists',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--explain',
      'Print every section with what it measures and how to fix a finding',
    )
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  the audit completed with no gating finding',
        '  1  refused, with the reason on stderr',
        '  2  a banned character is present, a relative link resolves to',
        '     nothing on disk, or a density or reference shape finding sits',
        '     on a gated path',
        '  3  a shipped ban set is empty, so the run measured nothing',
        '',
        'A run prints each section carrying a finding, then one closing line on',
        'stderr, so a clean file prints that line alone. --explain prints every',
        'section, what it measures, how to fix a finding, and the cadence of the',
        'prose. A script reads --json, whose record is the same either way.',
        '',
        'A failing run names each check that failed it with its finding count,',
        'and a passing one names the sections that reported without failing.',
        'Under --json the failing line still prints and the passing one does not.',
        'The --json record carries the same verdict as failing, a list of check and',
        'count, and reporting, a list of section names. A refused run and an',
        'empty ban set carry neither.',
        '',
        'A ban hit and a dead link are each a fact and gate unconditionally.',
        'Depth weight is a judgment a reader settles, so it reports and never',
        'fails a run.',
        '',
        'Density holds eight limits: a 350-character paragraph, 2 paragraphs in',
        'a row, a 200-character bullet, 5 plain bullets in a row, no H4, a',
        'paragraph or table opening every H3, a 120-character table cell, and no',
        'list as the block after a table. Only context, docs, skills, tooling',
        'seeds and references, the wiki, README.md, and CONTRIBUTING.md take a',
        'finding. CLAUDE.md and its seed take only the bullet run and the H3',
        'opening, inside Key paths. In a canon checkout one gates under a',
        'prefix in GATED_PATHS in src/markdown/scope.ts, and a bullet run gates',
        'in context, docs, and skills from the start. Elsewhere one gates only',
        'under a prefix canon/config/markdown.toml lists, which canon markdown',
        'gated add writes, and with no such file every density finding reports',
        'and none gates.',
        'A config that does not parse refuses with its path named.',
        '',
        'Tables take two more limits on the same paths, CLAUDE.md aside: 8 body',
        'rows, and a code span with a run past 30 characters. Each reports and',
        'never fails a run.',
        '',
        'A page whose frontmatter carries kind: reference takes the reference',
        'shape: no H2 beyond Output, Refusals, and See also, each at most once',
        'and in that order, no H3, and no table whose first header cell names',
        'flags or options. It gates under the same prefixes density does, and',
        'an unmarked page is never measured.',
        '',
        'A mid-sentence colon and a heading with a capital after its first word',
        'report the same way. A proper noun is the one case the second cannot',
        'tell from title case, and the first is sometimes right. A list whose',
        'every item opens on a lead and a colon reads each lead as a label, and so',
        'does a lead made only of code spans, links, commas, and and, or, to.',
        '',
        'Length reports a whole document past the ceiling and never exits 2.',
        'The Document ceiling gate stage owns that verdict, since this audit also',
        'runs on a record kept out of version control, where a long plan is not',
        'a defect.',
        '',
        'Cadence reports the same way and carries one more caveat. Its range is',
        'drawn from prose a person reads, so terse reference prose sits below',
        'it correctly and a flat paragraph there is not a defect.',
        '',
        'Rewrite the sentence carrying a hit rather than swapping the token for',
        'a near-synonym or a colon or a comma. A code span clears the report and is the answer only',
        'where the token is genuinely an identifier under discussion, which is',
        'what markdown.md reserves the span for.',
        '',
        'Bans and checkpoints ship with the canon package rather than being read',
        'out of a standards file, so a project that installed no standards is',
        'measured the same as one that did. markdown.md still states every rule',
        'for a reader. No folder has to resolve and no index.md has',
        'to exist, so .claude/rules/ and governance/ are in reach.',
        '',
        'Examples:',
        '  canon markdown audit',
        '  canon markdown audit --json',
        '  canon markdown audit .claude/rules governance',
        '  canon markdown audit docs/agents/install-and-sync.md',
        "  canon markdown audit 'standards/**/*.md'",
        '',
      ].join('\n'),
    )
    .action(async (paths: string[], opts: AuditCommandOptions) => {
      process.exitCode = await runAudit(paths, opts)
    })

  const gated = markdown
    .command('gated')
    .description("Read and extend a project's gated density prefixes")
    .helpOption('-h, --help', 'Show this help message')

  gated
    .command('add')
    .description(
      'Gate a folder or file once it carries no density or reference shape finding',
    )
    .argument(
      '<prefix>',
      'A folder ending in a slash, or the path of one existing file',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  the prefix is listed, appended now or already present',
        '  1  refused, with the reason on stderr, and the config left untouched',
        '',
        'Appends the prefix to canon/config/markdown.toml only when every file',
        'under it carries zero findings that would gate once it is listed, so a',
        'gated folder never fails a push the moment it is added. A folder holding',
        'no markdown file passes. A prefix without a trailing slash would also',
        'match a sibling such as docs-old/, so one must name an existing file.',
        "A skill's REQUIREMENT.md gates only on its own path, never a folder.",
        '',
        "Canon's own checkout lists its prefixes in GATED_PATHS in",
        'src/markdown/scope.ts, so the verb refuses there.',
        '',
        'Examples:',
        '  canon markdown gated add docs/',
        '  canon markdown gated add .claude/skills/my-skill/REQUIREMENT.md --json',
        '',
      ].join('\n'),
    )
    .action(async (prefix: string, opts: GatedAddCommandOptions) => {
      process.exitCode = await runGatedAdd(prefix, opts)
    })
}

type GatedAddRefusal =
  | 'canon-checkout'
  | 'malformed-config'
  | 'bad-prefix'
  | 'no-git'
  | 'findings'

async function runGatedAdd(
  prefix: string,
  opts: GatedAddCommandOptions,
): Promise<number> {
  const root = process.cwd()
  const json = opts.json ?? false
  const refuseAdd = (
    reason: GatedAddRefusal,
    message: string,
    extra: Record<string, unknown> = {},
  ): number => {
    intro('canon markdown gated add')
    logStep('Refused')
    logWarn(message)
    outro()
    if (json) {
      process.stdout.write(
        `${JSON.stringify({ root, prefix, reason, message, ...extra })}\n`,
      )
    }
    return EXIT_REFUSED
  }

  if (isOwnCheckout(root)) {
    return refuseAdd(
      'canon-checkout',
      'This is a canon checkout, which gates through GATED_PATHS in src/markdown/scope.ts. Add the prefix there.',
    )
  }

  const config = readGatedConfig(root)
  if (config.kind === 'malformed') {
    return refuseAdd('malformed-config', config.message)
  }

  const shape = prefixShapeError(root, prefix)
  if (shape !== undefined) return refuseAdd('bad-prefix', shape)

  const findings = await findingsUnder(root, prefix)
  if (!findings) {
    return refuseAdd(
      'no-git',
      'git could not list the tree, so nothing under the prefix was measured. Run inside a git repository.',
    )
  }
  if (findings.length > 0) {
    return refuseAdd(
      'findings',
      `${plural(findings.length, 'finding')} under ${prefix} would gate once it is listed. Run 'canon markdown audit ${prefix}' and bring it to zero first.`,
      { findings },
    )
  }

  const current = config.kind === 'listed' ? config.prefixes : []
  const action = appendGatedPrefix(root, current, prefix)

  intro('canon markdown gated add')
  logStep(action === 'appended' ? 'Appended' : 'Already listed')
  logInfo(
    action === 'appended'
      ? `${prefix} now gates in ${GATED_CONFIG_REL}.`
      : `${prefix} was already listed in ${GATED_CONFIG_REL}, so nothing was written.`,
  )
  outro()

  if (json) {
    process.stdout.write(
      `${JSON.stringify({ root, prefix, action, config: GATED_CONFIG_REL })}\n`,
    )
  }

  return 0
}

async function runAudit(
  paths: string[],
  opts: AuditCommandOptions,
): Promise<number> {
  const root = process.cwd()
  const scope = await resolveMarkdown(root, paths)

  if (scope.kind === 'unavailable') {
    return refuse(
      'no-git',
      'git could not list the tree, so no corpus was built. Run inside a git repository.',
      root,
      opts.json ?? false,
    )
  }

  if (scope.files.length === 0) {
    return refuse(
      paths.length === 0 ? 'no-markdown' : 'no-match',
      paths.length === 0
        ? 'No markdown file in the tree.'
        : `No markdown file matched: ${scope.unmatched.join(', ')}`,
      root,
      opts.json ?? false,
    )
  }

  const resolution = resolveGatedList(root)
  if (resolution.kind === 'malformed') {
    return refuse(
      'malformed-config',
      resolution.message,
      root,
      opts.json ?? false,
    )
  }
  const gated = resolution.list

  const bans = BAN_SETS
  const empty = emptyBanSets(bans)
  const checkpoints = CHECKPOINTS

  const checkouts = new Map<string, Promise<string>>()
  const checkoutOf = (dir: string): Promise<string> => {
    const known = checkouts.get(dir) ?? currentWorktreeRoot(dir)
    checkouts.set(dir, known)
    return known
  }

  const reports: FileReport[] = await Promise.all(
    scope.files.map(async (rel) => {
      const abs = resolve(root, rel)
      const checkout = await checkoutOf(dirname(abs))
      const source = await readFile(abs, 'utf8')
      const lines = bodyLines(source)
      // The release tool writes a changelog, so neither advisory reads it.
      const advisory = !isChangelog(rel)
      return {
        rel,
        bans: scanBans(lines, bans),
        colons: advisory ? findColons(lines) : [],
        headingCase: advisory ? findHeadingCase(source) : [],
        density: scopedDensityFindings(rel, lines).map((finding) => ({
          ...finding,
          gating: densityGates(
            rel,
            finding.kind,
            gated.prefixes,
            gated.alwaysGated,
          ),
        })),
        rooms: CONTEXT_ENTRY.test(rel) ? measureRooms(rel, lines) : [],
        tables: inDensityScope(rel) ? tableFindings(lines) : [],
        referenceShape: referenceShapeFindings(source).map((finding) => ({
          ...finding,
          gating: referenceShapeGates(rel, gated.prefixes),
        })),
        links: findBrokenLinks(lines, (path) =>
          existsSync(resolve(dirname(abs), path)),
        ),
        structure: measureStructure(rel, lines, checkpoints),
        renderedLines: documentHeight(source, checkpoints.renderWidth),
        ceiling: ceilingFor(checkoutPath(checkout, abs)),
        exempt: lengthExemption(rel, source),
      }
    }),
  )

  const explain = opts.explain ?? false
  const open = sectionsFor(explain)
  const failing = failingChecks({
    bans: reports.flatMap((report) => report.bans),
    links: reports.flatMap((report) => report.links),
    structure: reports.map((report) => report.structure),
    colons: reports.flatMap((report) => report.colons),
    headingCase: reports.flatMap((report) => report.headingCase),
    density: reports.flatMap((report) => report.density),
    referenceShape: reports.flatMap((report) => report.referenceShape),
  })
  const reporting = reportingSections(reports, checkpoints, failing)
  const bare =
    !explain &&
    failing.length + reporting.length === 0 &&
    scope.unmatched.length + empty.length === 0

  if (!bare) intro('canon markdown audit')
  reportScope(open, scope.files, scope.unmatched)
  reportBans(open, reports, bans, empty)
  reportLinks(open, reports, root)
  reportColons(open, reports)
  reportHeadingCase(open, reports)
  reportDensity(open, reports, gated, resolution.source)
  reportTables(open, reports)
  reportReferenceShape(open, reports, gated)
  reportBullets(open, reports, checkpoints)
  reportParagraphs(open, reports, checkpoints)
  if (explain) reportCadence(reports, checkpoints)
  reportDepth(open, reports, checkpoints)
  reportLength(open, reports, checkpoints)

  // An empty set measured nothing, so the run reached no verdict to close on.
  if (bare) reportBarePass(opts.json ?? false)
  else if (empty.length === 0) reportVerdict(failing, reporting)
  if (!bare) outro()

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        files: scope.files,
        unmatchedPaths: scope.unmatched,
        bans: {
          characters: bans.characters,
          emptySets: empty,
        },
        checkpoints: {
          run: checkpoints.run,
          peerBullet: checkpoints.peerBullet,
          bullet: checkpoints.bullet,
          paragraph: checkpoints.paragraph,
          sentences: checkpoints.sentences,
          renderWidth: checkpoints.renderWidth,
          cadence: checkpoints.cadence,
          spread: checkpoints.spread,
          opener: checkpoints.opener,
          ceiling: checkpoints.ceiling,
          docsCeiling: checkpoints.docsCeiling,
        },
        entries: reports.map((report) => ({
          path: report.rel,
          bans: report.bans,
          links: report.links,
          colons: report.colons,
          headingCase: report.headingCase,
          density: report.density,
          tables: report.tables,
          referenceShape: report.referenceShape,
          longestRun: report.structure.longestRun,
          longestRunLine: report.structure.longestRunLine,
          heavyBullets: report.structure.heavyBullets,
          heavyParagraphs: report.structure.heavyParagraphs,
          cadence: report.structure.cadence,
          renderedLines: report.renderedLines,
          ceiling: report.ceiling,
          exempt: report.exempt,
        })),
        ...(empty.length === 0 && { verdict: { failing, reporting } }),
      })}\n`,
    )
  }

  // An empty set would exit clean on a corpus nobody checked.
  if (empty.length > 0) return EXIT_UNUSABLE

  return failing.length > 0 ? EXIT_GATE : 0
}

/**
 * A section that reports findings without failing the run, named as the JSON
 * record names it. Cadence is left out, since it reports a distribution on
 * every measured run rather than a finding.
 */
type ReportingSection =
  | 'colons'
  | 'headingCase'
  | 'density'
  | 'tables'
  | 'referenceShape'
  | 'bullets'
  | 'paragraphs'
  | 'depth'
  | 'length'

/** Frame order, which the closing line and the JSON list both follow. */
const SECTION_LABELS: Record<ReportingSection, string> = {
  colons: 'colons',
  headingCase: 'heading case',
  density: 'density',
  tables: 'tables',
  referenceShape: 'reference shape',
  bullets: 'bullets',
  paragraphs: 'paragraphs',
  depth: 'depth',
  length: 'length',
}

const CHECK_LABELS: Record<FailingCheck['check'], string> = {
  bans: 'bans',
  links: 'links',
  density: 'density',
  referenceShape: 'reference shape',
}

/**
 * Each section carrying a finding that does not fail the run. A section
 * already failing is left out, so a gated density finding beside an ungated
 * one names density once, as failing.
 */
function reportingSections(
  reports: readonly FileReport[],
  checkpoints: Checkpoints,
  failing: readonly FailingCheck[],
): ReportingSection[] {
  const fails = new Set<string>(failing.map((entry) => entry.check))
  const any = (carries: (report: FileReport) => boolean): boolean =>
    reports.some(carries)
  const found: Record<ReportingSection, boolean> = {
    colons: any((report) => report.colons.length > 0),
    headingCase: any((report) => report.headingCase.length > 0),
    density: any((report) => report.density.length > 0),
    tables: any((report) => report.tables.length > 0),
    referenceShape: any((report) => report.referenceShape.length > 0),
    bullets: any((report) => report.structure.heavyBullets.length > 0),
    paragraphs: any((report) => report.structure.heavyParagraphs.length > 0),
    depth: any((report) => report.structure.longestRun > checkpoints.run),
    length: any(
      (report) =>
        report.renderedLines > report.ceiling && report.exempt === null,
    ),
  }
  return (Object.keys(SECTION_LABELS) as ReportingSection[]).filter(
    (section) => found[section] && !fails.has(section),
  )
}

const NO_FINDINGS = 'Passed with no findings.'

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/**
 * Closes the frame on the verdict, since a hook shows the last lines and a
 * dead link read no differently from a length warning a dozen sections later.
 */
function reportVerdict(
  failing: readonly FailingCheck[],
  reporting: readonly ReportingSection[],
): void {
  const reported =
    reporting.length === 0
      ? ''
      : `, with findings from ${joinNames(reporting.map((section) => SECTION_LABELS[section]))} that do not fail the run`

  if (failing.length === 0) {
    logInfo(reporting.length === 0 ? NO_FINDINGS : `Passed${reported}.`)
    return
  }

  const failed = joinNames(
    failing.map((entry) => `${CHECK_LABELS[entry.check]} (${entry.count})`),
  )
  logError(`Failed on ${failed}${reported}.`)
}

/** The closing line alone, with no frame around it, for a run that found nothing. */
function reportBarePass(json: boolean): void {
  if (json) return
  const { GREEN, NC } = palette(process.stderr)
  process.stderr.write(`${GREEN}✓${NC} ${NO_FINDINGS}\n`)
}

function refuse(
  reason: AuditRefusal,
  message: string,
  root: string,
  emitJson: boolean,
): number {
  intro('canon markdown audit')
  logStep('Refused')
  logWarn(message)
  outro()

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ root, reason, message })}\n`)
  }

  return EXIT_REFUSED
}

/**
 * One section of the page. It prints only once it carries a finding, and under
 * `--explain` always, with what it measures and how to fix what it found.
 */
interface Section {
  /** Opens the section on its count, which prints on every run. */
  readonly found: (text: string) => void
  /** A reason, a fix, or a clean result, printed under `--explain` alone. */
  readonly explain: (text: string) => void
  /** That the finding fails the run, which the closing line already says. */
  readonly fails: (text: string) => void
}

type OpenSection = (title: string) => Section

const sectionsFor =
  (explained: boolean): OpenSection =>
  (title) => {
    if (explained) logStep(title)
    return {
      found: (text) => {
        if (!explained) logStep(title)
        logWarn(text)
      },
      explain: (text) => {
        if (explained) logInfo(text)
      },
      fails: (text) => {
        if (explained) logWarn(text)
      },
    }
  }

function reportScope(
  open: OpenSection,
  files: readonly string[],
  unmatched: readonly string[],
): void {
  const section = open('Scope')
  section.explain(`${plural(files.length, 'markdown file')}`)

  if (unmatched.length === 0) return

  section.found(`Matched no markdown file: ${unmatched.join(', ')}`)
}

/**
 * Names what the closed sets reach and what they leave to a reader, since a
 * phrase ban carries a placeholder and a voice rule is a judgment, and hits
 * alone would read as a verdict on the whole standard.
 */
function reportBans(
  open: OpenSection,
  reports: readonly FileReport[],
  bans: BanSets,
  empty: readonly string[],
): void {
  const section = open('Bans')

  if (empty.length > 0) {
    section.found(
      `Not measured. The shipped set is empty for: ${empty.join(', ')}. The set ships with the canon package, so an empty set is a defect in the build rather than a missing install.`,
    )
    return
  }

  section.explain(
    `${plural(bans.characters.length, 'character')} shipped with the canon package`,
  )
  section.explain(
    'Frontmatter, fenced blocks, code spans, link destinations, and character references are excluded.',
  )
  section.explain(
    'Word bans, phrase bans, and every voice rule are guidance for the reader',
  )

  const carrying = reports
    .filter((report) => report.bans.length > 0)
    .sort((a, b) => b.bans.length - a.bans.length)

  if (carrying.length === 0) {
    section.explain('No banned character.')
    return
  }

  const total = carrying.reduce((sum, report) => sum + report.bans.length, 0)
  section.found(
    `${plural(total, 'hit')} across ${plural(carrying.length, 'file')}`,
  )
  section.fails('This fails the run. Every other check below reports.')
  section.explain(
    "Rewrite the sentence rather than swapping the token for a near-synonym, or a colon or a comma in the dash's place. That is the same sentence.",
  )
  section.explain(
    'A code span clears the report and is the answer only where the token is genuinely an identifier under discussion, which is what markdown.md reserves the span for.',
  )
  pipeOutput(
    carrying
      .map(
        (report) =>
          `${report.rel}  ${plural(report.bans.length, 'hit')}\n${report.bans
            .map(
              (found) =>
                `  :${found.line}:${found.column + 1}  ${found.kind}  ${found.term}`,
            )
            .join('\n')}`,
      )
      .join('\n'),
  )
}

/**
 * Names both the destination as written and the path it resolved to, since
 * the second is what an editor can go check and the first is what a fix
 * touches.
 */
function resolvedLinkPath(
  root: string,
  rel: string,
  destination: string,
): string {
  const path = decodePath(destination)
  if (path === undefined) return '(destination carries a malformed encoding)'
  return relative(root, resolve(dirname(resolve(root, rel)), path))
}

function reportLinks(
  open: OpenSection,
  reports: readonly FileReport[],
  root: string,
): void {
  const section = open('Links')
  section.explain(
    "A relative link's destination resolves against the filesystem, over the same corpus the ban scan reads.",
  )
  section.explain(
    'A destination carrying a template placeholder in angle brackets reads as an illustration rather than a literal path.',
  )

  const carrying = reports
    .filter((report) => report.links.length > 0)
    .sort((a, b) => b.links.length - a.links.length)

  if (carrying.length === 0) {
    section.explain('No relative link resolving to nothing on disk.')
    return
  }

  const total = carrying.reduce((sum, report) => sum + report.links.length, 0)
  section.found(
    `${plural(total, 'dead link')} across ${plural(carrying.length, 'file')}`,
  )
  section.fails('This fails the run. Every other check below reports.')
  pipeOutput(
    carrying
      .map(
        (report) =>
          `${report.rel}  ${plural(report.links.length, 'link')}\n${report.links
            .map(
              (found) =>
                `  :${found.line}:${found.column + 1}  ${found.destination}  -> ${resolvedLinkPath(root, report.rel, found.destination)}`,
            )
            .join('\n')}`,
      )
      .join('\n'),
  )
}

const CONTEXT_ENTRY = /(?:^|\/)canon\/context\//

const DENSITY_LABELS: Record<DensityKind, string> = {
  'paragraph-length': 'paragraph length',
  'paragraph-run': 'paragraphs in a row',
  'bullet-length': 'bullet length',
  'bullet-run': 'bullets in a row',
  'heading-depth': 'heading depth',
  'h3-opening': 'H3 opening',
  'table-cell': 'cell length',
  'table-then-list': 'list after table',
}

function describeDensity(finding: GatedDensityFinding): string {
  const measured =
    finding.kind === 'h3-opening'
      ? 'opens with neither a paragraph nor a table'
      : finding.kind === 'table-then-list'
        ? 'follows the table with no lead sentence'
        : finding.kind === 'heading-depth'
          ? `H${finding.value} past H${finding.limit}`
          : `${finding.value} past ${finding.limit}`
  const gate = finding.gating ? '  gating' : ''
  return `  :${finding.line}  ${DENSITY_LABELS[finding.kind]}  ${measured}${gate}`
}

/**
 * Lists every density finding with whether it gates, since an in-scope path
 * under no gated prefix reports the same finding a gated one fails on and a
 * reader has to tell the two apart in one frame.
 */
function reportDensity(
  open: OpenSection,
  reports: readonly FileReport[],
  gated: GatedList,
  source: 'canon' | 'config' | 'absent',
): void {
  const section = open('Density')
  section.explain(
    `Paragraphs past ${CHECKPOINTS.paragraph} characters, more than 2 paragraphs in a row, bullets past ${CHECKPOINTS.bullet} characters, more than 5 plain bullets in a row, a heading past H3, an H3 opening with neither a paragraph nor a table, a table cell past ${TABLE_CELL} characters, and a list directly after a table.`,
  )
  section.explain(
    'Measured on context entries, docs, skill bodies, references, and requirements, tooling seeds and stack references, the wiki, README.md, and CONTRIBUTING.md. CLAUDE.md and its seed take the bullet run and the H3 opening inside Key paths alone, with no table finding. Every other path takes no density finding.',
  )
  section.explain(densityGatingLine(gated, source))

  const carrying = reports
    .filter((report) => report.density.length > 0)
    .sort((a, b) => b.density.length - a.density.length)

  if (carrying.length === 0) {
    section.explain('No density finding.')
    return
  }

  const total = carrying.reduce((sum, report) => sum + report.density.length, 0)
  const gating = carrying.reduce(
    (sum, report) =>
      sum + report.density.filter((finding) => finding.gating).length,
    0,
  )
  section.found(
    `${plural(total, 'finding')} across ${plural(carrying.length, 'file')}, ${gating} gating`,
  )
  if (gating > 0) section.fails('A gating finding fails the run.')
  section.explain(
    'Split a long block at its seam, put a heading or a table between paragraphs, give a long list H3s, open each H3 with a sentence or a table, move a long cell into a bullet under the lead, and give a trailing list its own lead sentence.',
  )
  pipeOutput(
    carrying
      .map(
        (report) =>
          `${report.rel}  ${plural(report.density.length, 'finding')}\n${report.density
            .map(describeDensity)
            .concat(roomAdviceLines(report).map((text) => `  ${text}`))
            .join('\n')}`,
      )
      .join('\n'),
  )
}

/** The advice once per block a density finding falls inside. */
function roomAdviceLines(report: FileReport): string[] {
  const blocks = new Set(
    report.density.flatMap(
      (finding) => roomAt(report.rooms, finding.line) ?? [],
    ),
  )
  return [...blocks].map(roomAdvice)
}

function densityGatingLine(
  gated: GatedList,
  source: 'canon' | 'config' | 'absent',
): string {
  if (source === 'absent') {
    return `No ${GATED_CONFIG_REL} lists a gated prefix, so every density finding reports and none gates. Run 'canon markdown gated add <prefix>' once a folder reaches zero.`
  }
  const listed =
    gated.prefixes.length === 0 ? 'none yet' : gated.prefixes.join(', ')
  return source === 'canon'
    ? `A finding gates under a gated prefix (${listed}), and a bullet run gates in context, docs, and skills already. Every other finding reports.`
    : `A finding gates under a prefix ${GATED_CONFIG_REL} lists (${listed}). Every other finding reports.`
}

const TABLE_LABELS: Record<TableKind, string> = {
  'table-rows': 'rows',
  'table-token': 'wide token',
}

function describeTable(finding: TableFinding): string {
  return `  :${finding.line}  ${TABLE_LABELS[finding.kind]}  ${finding.value} past ${finding.limit}`
}

/**
 * Lists the table findings that only report, on the density scope's paths. The
 * cell and the trailing list gate as density kinds, so `reportDensity` lists
 * them.
 */
function reportTables(open: OpenSection, reports: readonly FileReport[]): void {
  const section = open('Tables')
  section.explain(
    `Tables past ${TABLE_ROWS} body rows and a code span in a cell holding a run past ${TABLE_TOKEN} characters.`,
  )
  section.explain(
    'Measured on the paths density measures in full, so never on CLAUDE.md, outside fenced blocks. This never fails a run.',
  )

  const carrying = reports
    .filter((report) => report.tables.length > 0)
    .sort((a, b) => b.tables.length - a.tables.length)

  if (carrying.length === 0) {
    section.explain('No table finding.')
    return
  }

  const total = carrying.reduce((sum, report) => sum + report.tables.length, 0)
  section.found(
    `${plural(total, 'finding')} across ${plural(carrying.length, 'file')}`,
  )
  section.explain(
    'Split a long table into groups each under a lead sentence, and move a wide token out of the table.',
  )
  pipeOutput(
    carrying
      .map(
        (report) =>
          `${report.rel}  ${plural(report.tables.length, 'finding')}\n${report.tables
            .map(describeTable)
            .join('\n')}`,
      )
      .join('\n'),
  )
}

const REFERENCE_SHAPE_LABELS: Record<ReferenceShapeKind, string> = {
  'extra-section': 'section outside the shape',
  'section-order': 'section out of order or repeated',
  subsection: 'H3',
  'flag-table': 'flag table',
}

function describeReferenceShape(finding: GatedReferenceShapeFinding): string {
  const gate = finding.gating ? '  gating' : ''
  return `  :${finding.line}  ${REFERENCE_SHAPE_LABELS[finding.kind]}  ${finding.text}${gate}`
}

/**
 * Lists every reference shape finding with whether it gates, under the same
 * prefixes the density step names.
 */
function reportReferenceShape(
  open: OpenSection,
  reports: readonly FileReport[],
  gated: GatedList,
): void {
  const section = open('Reference shape')
  section.explain(
    `A page whose frontmatter carries kind: reference holds its opening, then ${REFERENCE_SECTIONS.join(', ')}, each at most once and in that order, with no H3 and no table of flags. An unmarked page is never measured.`,
  )
  section.explain(
    gated.prefixes.length > 0
      ? 'A finding gates under the prefixes the density step names. Every other finding reports.'
      : 'No prefix is gated, so every reference shape finding reports and none gates.',
  )

  const carrying = reports.filter((report) => report.referenceShape.length > 0)

  if (carrying.length === 0) {
    section.explain('No reference shape finding.')
    return
  }

  const total = carrying.reduce(
    (sum, report) => sum + report.referenceShape.length,
    0,
  )
  const gating = carrying.reduce(
    (sum, report) =>
      sum + report.referenceShape.filter((finding) => finding.gating).length,
    0,
  )
  section.found(
    `${plural(total, 'finding')} across ${plural(carrying.length, 'file')}, ${gating} gating`,
  )
  if (gating > 0) section.fails('A gating finding fails the run.')
  section.explain(
    "Fold an H3 into its section, move a section the shape lacks into the opening or a linked page, and point at the command's own --help for flags.",
  )
  pipeOutput(
    carrying
      .map(
        (report) =>
          `${report.rel}  ${plural(report.referenceShape.length, 'finding')}\n${report.referenceShape
            .map(describeReferenceShape)
            .join('\n')}`,
      )
      .join('\n'),
  )
}

function reportColons(open: OpenSection, reports: readonly FileReport[]): void {
  const section = open('Colons')
  section.explain(
    'A colon followed by more text in a prose line, outside a label, a code span, and a link.',
  )
  section.explain(
    'A list where every item opens on a lead and a colon reads each lead as a label.',
  )
  section.explain(
    'A heading, a table row, a fenced block, and a line-final colon are excluded. This never fails a run.',
  )

  const carrying = reports
    .filter((report) => report.colons.length > 0)
    .sort((a, b) => b.colons.length - a.colons.length)

  if (carrying.length === 0) {
    section.explain('No colon joining two clauses.')
    return
  }

  const total = carrying.reduce((sum, report) => sum + report.colons.length, 0)
  section.found(
    `${plural(total, 'colon')} across ${plural(carrying.length, 'file')}`,
  )
  section.explain(
    'Split the sentence or rewrite it. A colon belongs after a label or at the end of a line introducing a list.',
  )
  pipeOutput(
    carrying
      .map(
        (report) =>
          `${report.rel}  ${plural(report.colons.length, 'colon')}\n${report.colons
            .map((found) => `  :${found.line}:${found.column + 1}`)
            .join('\n')}`,
      )
      .join('\n'),
  )
}

function reportHeadingCase(
  open: OpenSection,
  reports: readonly FileReport[],
): void {
  const section = open('Heading case')
  section.explain(
    'A heading or frontmatter title with a capitalized word after its first, outside code spans and all-caps tokens.',
  )
  section.explain(
    'A proper noun reports too and is left as it is. This never fails a run.',
  )

  const carrying = reports
    .filter((report) => report.headingCase.length > 0)
    .sort((a, b) => b.headingCase.length - a.headingCase.length)

  if (carrying.length === 0) {
    section.explain('No heading carrying a capital after its first word.')
    return
  }

  const total = carrying.reduce(
    (sum, report) => sum + report.headingCase.length,
    0,
  )
  section.found(
    `${plural(total, 'heading')} across ${plural(carrying.length, 'file')}`,
  )
  pipeOutput(
    carrying
      .map(
        (report) =>
          `${report.rel}  ${plural(report.headingCase.length, 'heading')}\n${report.headingCase
            .map((found) => `  :${found.line}  ${found.text}`)
            .join('\n')}`,
      )
      .join('\n'),
  )
}

function reportBullets(
  open: OpenSection,
  reports: readonly FileReport[],
  checkpoints: Checkpoints,
): void {
  const section = open('Bullets')
  section.explain(
    'Bullets measure characters, folding in continuation lines, and a nested bullet measures on its own.',
  )
  section.explain(
    'Fenced blocks are excluded. Weight is a judgment, never a defect.',
  )

  const carrying = reports
    .filter((report) => report.structure.heavyBullets.length > 0)
    .sort(
      (a, b) =>
        b.structure.heavyBullets.length - a.structure.heavyBullets.length,
    )

  if (carrying.length === 0) {
    section.explain(
      `No bullet past the ${checkpoints.bullet}-character checkpoint.`,
    )
    return
  }

  const total = carrying.reduce(
    (sum, report) => sum + report.structure.heavyBullets.length,
    0,
  )
  section.found(
    `${plural(total, 'bullet')} past the ${checkpoints.bullet}-character checkpoint across ${plural(carrying.length, 'file')}`,
  )
  pipeOutput(
    carrying
      .map(
        (report) =>
          `${report.rel}  ${plural(report.structure.heavyBullets.length, 'bullet')}\n${report.structure.heavyBullets
            .map((found) => `  :${found.line}  ${found.characters} characters`)
            .join('\n')}`,
      )
      .join('\n'),
  )
}

/**
 * States both the sentence cap and the weight on every run, or a reader cannot
 * tell why a two-sentence paragraph is listed.
 */
function reportParagraphs(
  open: OpenSection,
  reports: readonly FileReport[],
  checkpoints: Checkpoints,
): void {
  const section = open('Paragraphs')
  section.explain(
    `Prose paragraphs report past ${checkpoints.sentences} sentences or past ${checkpoints.paragraph} characters.`,
  )
  section.explain(
    'The standard states both, and weight moves independently of the bullet checkpoint.',
  )
  section.explain(
    'Bullets, headings, tables, quotes, and fenced blocks each end a paragraph, so a bullet is measured once.',
  )

  const carrying = reports
    .filter((report) => report.structure.heavyParagraphs.length > 0)
    .sort(
      (a, b) =>
        b.structure.heavyParagraphs.length - a.structure.heavyParagraphs.length,
    )

  if (carrying.length === 0) {
    section.explain('No paragraph past either checkpoint.')
    return
  }

  const total = carrying.reduce(
    (sum, report) => sum + report.structure.heavyParagraphs.length,
    0,
  )
  section.found(
    `${plural(total, 'paragraph')} past a checkpoint across ${plural(carrying.length, 'file')}`,
  )
  pipeOutput(
    carrying
      .map(
        (report) =>
          `${report.rel}  ${plural(report.structure.heavyParagraphs.length, 'paragraph')}\n${report.structure.heavyParagraphs
            .map(
              (found) =>
                `  :${found.line}  ${found.sentences} sentences, ${found.characters} characters`,
            )
            .join('\n')}`,
      )
      .join('\n'),
  )
}

/**
 * Reports the distribution rather than a verdict. Its range comes from one
 * surface class, so the step prints where the numbers came from, or a flat
 * paragraph in terse reference prose would read as a finding.
 */
function reportCadence(
  reports: readonly FileReport[],
  checkpoints: Checkpoints,
): void {
  logStep('Cadence')
  logInfo(
    `Paragraphs of ${checkpoints.cadence} sentences or more measure the words between their longest and shortest sentence, and the times one word opens a sentence.`,
  )
  logInfo(
    `A spread of ${checkpoints.spread} words or under reads as one cadence, and a word opening more than ${checkpoints.opener} sentences is a pattern rather than a coincidence.`,
  )
  logInfo(
    'Both numbers are stated under Rhythm in the write-human skill, which writes them about prose a person reads.',
  )
  logInfo(
    'A shorter paragraph stays unmeasured, since a two-sentence note carries no spread worth reading.',
  )
  logInfo(
    'A healthy range differs by surface, so neither number gates and neither names a file wrong. Terse reference prose sits below the range a page written for a reader sits in.',
  )
  logInfo(
    `The corpus these numbers were read against measured ${BASELINE.flatShare} percent flat overall, and its files carrying ${BASELINE.floor} or more measured paragraphs ran from ${BASELINE.low} to ${BASELINE.high} percent with a median near ${BASELINE.median}. Compare a rate against that rather than against zero.`,
  )

  const measured = reports.reduce(
    (sum, report) => sum + report.structure.cadence.measured,
    0,
  )

  if (measured === 0) {
    logInfo(
      `No paragraph reached ${checkpoints.cadence} sentences, so nothing was measured.`,
    )
    return
  }

  const flat = reports.reduce(
    (sum, report) => sum + report.structure.cadence.flat,
    0,
  )
  const repeating = reports.reduce(
    (sum, report) => sum + report.structure.cadence.repeating,
    0,
  )

  logInfo(
    `${plural(measured, 'paragraph')} measured, ${flat} at or under the spread checkpoint (${Math.round((flat / measured) * 100)} percent) and ${repeating} past the opener checkpoint.`,
  )

  const carrying = reports
    .filter(
      (report) =>
        report.structure.cadence.flattest ||
        report.structure.cadence.mostRepeated,
    )
    .sort(
      (a, b) =>
        b.structure.cadence.flat +
        b.structure.cadence.repeating -
        (a.structure.cadence.flat + a.structure.cadence.repeating),
    )

  if (carrying.length === 0) return

  pipeOutput(
    carrying
      .map((report) => {
        const { flattest, mostRepeated } = report.structure.cadence
        const lines = [
          flattest &&
            `  :${flattest.line}  ${plural(flattest.sentences, 'sentence')}, spread ${plural(flattest.spread, 'word')}`,
          mostRepeated &&
            `  :${mostRepeated.line}  ${plural(mostRepeated.sentences, 'sentence')}, "${mostRepeated.opener}" opens ${mostRepeated.repeats}`,
        ].filter(Boolean)

        return `${report.rel}\n${lines.join('\n')}`
      })
      .join('\n'),
  )
}

/**
 * Names the render width and the blank-line convention on every run, since a
 * count in rendered lines cannot be reproduced without the width.
 */
function reportDepth(
  open: OpenSection,
  reports: readonly FileReport[],
  checkpoints: Checkpoints,
): void {
  const section = open('Depth')
  section.explain(
    `Runs measure rendered lines at ${checkpoints.renderWidth} columns and count blank lines.`,
  )
  section.explain(
    `Fenced blocks are excluded, and so are peer lists averaging under ${checkpoints.peerBullet} characters a bullet.`,
  )
  section.explain(
    'A run that is entirely table rows is excluded too, since a heading inside a table splits the table rather than the run.',
  )
  section.explain(
    'A heading breaks a run and so does a bold section marker at column zero, such as a line reading only Risks in bold. A colon-less one breaks when it holds one whole code span, or when it runs to 20 characters or fewer, and an indented one stays prose.',
  )

  const over = reports
    .filter((report) => report.structure.longestRun > checkpoints.run)
    .sort((a, b) => b.structure.longestRun - a.structure.longestRun)

  if (over.length === 0) {
    section.explain(`No run past the ${checkpoints.run}-line checkpoint.`)
    return
  }

  section.found(`${over.length} past the ${checkpoints.run}-line checkpoint`)
  pipeOutput(
    over
      .map(
        (report) =>
          `${report.structure.rel}:${report.structure.longestRunLine}  ${report.structure.longestRun} rendered lines unbroken`,
      )
      .join('\n'),
  )
}

/**
 * Lists every document past the ceiling and counts the exempt ones rather than
 * naming them, since an exemption is settled where its marker sits.
 */
function reportLength(
  open: OpenSection,
  reports: readonly FileReport[],
  checkpoints: Checkpoints,
): void {
  const section = open('Length')
  section.explain(
    `Whole documents measure rendered lines at ${checkpoints.renderWidth} columns, frontmatter and fenced blocks included.`,
  )
  section.explain(
    'A changelog is exempt by name, and so is a document carrying a canon-length-exempt marker that names a reason.',
  )

  const caps = `the ${checkpoints.ceiling}-line ceiling or the ${checkpoints.docsCeiling}-line docs/ cap`
  const past = reports.filter((report) => report.renderedLines > report.ceiling)
  const over = past
    .filter((report) => report.exempt === null)
    .sort((a, b) => b.renderedLines - a.renderedLines)
  const exempt = past.length - over.length

  if (over.length === 0) {
    section.explain(`No document past ${caps}.`)
  } else {
    section.found(`${plural(over.length, 'document')} past ${caps}`)
    pipeOutput(
      over
        .map(
          (report) =>
            `${report.rel}  ${report.renderedLines} rendered lines past ${report.ceiling}`,
        )
        .join('\n'),
    )
  }

  if (exempt > 0) {
    section.explain(`${plural(exempt, 'exempt document')} past the ceiling.`)
  }
}
