import { existsSync } from 'node:fs'
import { chmod, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Command } from 'commander'
import { execa } from 'execa'
import { singleLine } from '@/commands/upgrade'
import { gitEnv } from '@/git/env'
import { claudeChain, pendingEntries, planGitignore } from '@/claude/gitignore'
import {
  matchInstall,
  type PluginInstall,
  readPluginName,
  updatedMessage,
} from '@/claude/plugin-update'
import {
  applySeeds,
  countByScope,
  pendingSeeds,
  planSeeds,
  type Seed,
} from '@/claude/seeds'
import { listSeeds, readSeedContents } from '@/claude/seeds-list'
import {
  auditExitCode,
  auditSkills,
  CONTENTS_SECTION,
  CONTENTS_THRESHOLD,
  CORPORA,
  DESCRIPTION_LIMIT,
  LEDGER_SKILLS,
  PRACTICE_LEDGER,
  BULLET_LEDGER_SKILLS,
  SKILL_LEDGERS,
  PRACTICE_SECTIONS,
  PRACTICE_SKILLS,
  PROJECT_SKILL_LEDGERS,
  REQUIREMENT_LIMITS,
  REQUIREMENT_SECTIONS,
  RETIRED_REQUIREMENT_SECTION,
  SHIPPED_CORPUS,
  type SkillFinding,
  type SkillsAudit,
  type SkillsAuditRefusal,
} from '@/claude/skills-audit'
import {
  type RoutingRefusal,
  type RoutingReport,
  scanRouting,
} from '@/claude/routing'
import { type DriftReport, readDrift } from '@/claude/skills-drift'
import { familyKeys, SKILL_FAMILIES } from '@/claude/skills-families'
import {
  type FamilyGrouping,
  groupByFamily,
  listSkills,
  resolveSkillsCorpus,
} from '@/claude/skills-list'
import {
  type ReachRefusal,
  type ReachReport,
  scanReach,
} from '@/claude/skills-reach'
import { SKILL_CASES } from '@/claude/cases/all'
import { callersOf, readCallerIndex } from '@/claude/skills-callers'
import {
  loadCaseCorpus,
  type RankRefusal,
  type RankReport,
  scanRank,
  type SkillCase,
} from '@/claude/skills-rank'
import {
  planSettings,
  readSettings,
  serializeSettings,
  writeSettings,
} from '@/claude/settings'
import { bodyLines } from '@/markdown/scan'
import { scopedDensityFindings } from '@/markdown/scope'
import { CAP } from '@/markdown/stacks'
import {
  readSessionDefaults,
  type SessionDefaultsPlan,
} from '@/migrate/session-defaults'
import { copyPreservingMode } from '@/sync/copy'
import { RETIRED_HOOKS } from '@/sync/check'
import {
  applyHookSync,
  type HookSync,
  readHookSync,
  resolveHook,
  transitionHook,
} from '@/sync/hook-sync'
import { buildSeedsReport } from '@/sync/seeds-report'
import {
  readStamp,
  stampedDispositions,
  writeDispositions,
} from '@/sync/stamp'
import { checkoutMismatchWarning, PROJECT_ROOT } from '@/roots/project'
import { recordDir } from '@/roots/record'
import { SURFACE_ENTRIES, surfaceDir } from '@/roots/surface'
import { isDirectory, resolveTarget } from '@/targets/validate'
import { injectGitignore, pruneGitignore } from '@/tooling/inject'
import {
  frameError,
  intro,
  isNonInteractive,
  logAdd,
  logError,
  logInfo,
  logRemove,
  logStep,
  logWarn,
  outro,
  outroSuccess,
  palette,
  pipeOutput,
  plural,
  select,
} from '@/cli/ui'
import { describeSkew, readSkew, type SkewReport } from '@/version/skew'

interface SeedsListOptions {
  readonly json?: boolean
  readonly names?: boolean
}

interface SkillsListOptions {
  readonly json?: boolean
  readonly names?: boolean
  readonly byFamily?: boolean
}

interface SkillsAuditOptions {
  readonly json?: boolean
  readonly requirementsOnly?: boolean
}

interface SkillsDriftOptions {
  readonly json?: boolean
}

interface PluginUpdateOptions {
  readonly json?: boolean
}

/**
 * `no-claude` and `no-plugin` are permanent on a machine without the plugin,
 * so the post-merge hook stays quiet on them as on `gh-missing` and
 * `no-repository`. Every other reason is a real defect and prints.
 */
type PluginUpdateReason =
  | 'no-claude'
  | 'no-manifest'
  | 'no-name'
  | 'list-failed'
  | 'no-plugin'
  | 'ambiguous'
  | 'update-failed'
  | 'after-list-failed'

interface PluginUpdateRecord {
  readonly root: string
  readonly id?: string
  readonly before?: string
  readonly after?: string
  readonly state: 'updated' | 'current' | 'refused'
  readonly reason?: PluginUpdateReason
  readonly message: string
}

interface SkillsReachOptions {
  readonly json?: boolean
}

interface SkillsRankOptions {
  readonly json?: boolean
  readonly cases?: string
}

interface RoutingOptions {
  readonly json?: boolean
}

interface HookDispositionOptions {
  readonly reason?: string
  readonly json?: boolean
}

const SEEDED_FILES: readonly string[] = ['REQUIREMENTS.md', 'DESIGN.md']
const SEEDED_DIRS: readonly string[] = ['tasks']

/**
 * Where a `SEEDED_FILES` entry resolves for the sync presence check, at either
 * surface root, so a target holding its records under `canon/` is not sent to
 * `canon claude init`.
 */
export function seededFilePath(resolved: string, name: string): string {
  return surfaceDir(resolved, name)
}

/**
 * A surface entry resolves under `canon/` and `tasks` under `.canon/`, each
 * ahead of `.claude/`. `recordDir` never checks `canon/`, so routing every
 * name through it would report a migrated target's surface folder missing.
 */
export function seededDirPath(resolved: string, name: string): string {
  return SURFACE_ENTRIES.includes(name)
    ? surfaceDir(resolved, name)
    : recordDir(resolved, name)
}

const MIGRATE_DEFAULTS = 'Run `canon migrate session-defaults --write`'

/**
 * Sync merges only the hook groups of an existing settings file, so a target
 * seeded before a session default learns of it only here. One missing default
 * is named at a time, the most sweeping first, since the migration adds them
 * all at once. Unwired hooks are left to the hook step, which wires them.
 */
export function sessionDefaultsWarnings(plan: SessionDefaultsPlan): string[] {
  const warnings: string[] = []
  const lacking = plan.predates
    ? 'the session defaults'
    : plan.lacksMergeDeny
      ? 'the merge deny entries'
      : plan.lacksPushAllow
        ? 'the lease push allow'
        : plan.lacksUiPassAllow
          ? 'the UI pass allow'
          : undefined
  if (lacking !== undefined) {
    warnings.push(`settings.json lacks ${lacking}. ${MIGRATE_DEFAULTS}`)
  }
  // The migration never removes an entry, so the operator removes these two.
  if (plan.holdsMergeAsk) {
    warnings.push(
      'settings.json still asks before `canon pr merge`, which the seed no longer carries, so every merge prompts in every permission mode but dontAsk, which denies it. Remove that ask entry by hand to let a merge the operator named run',
    )
  }
  if (plan.holdsMergeDeny) {
    warnings.push(
      "settings.json still denies `canon pr merge`, so the orchestrator cannot merge here even on the operator's word. Remove that deny entry by hand to let a merge the operator named run",
    )
  }
  return warnings
}

/**
 * Each bullet run past the limit in the target's `CLAUDE.md` Key paths, read
 * through the scope the audit gates on. Sync warns rather than gates, since a
 * target gates only the prefixes its own config lists.
 */
export async function longKeyPathsRuns(
  resolved: string,
): Promise<{ line: number; count: number }[]> {
  const path = join(resolved, 'CLAUDE.md')
  if (!existsSync(path)) return []
  const lines = bodyLines(await readFile(path, 'utf8'))
  return scopedDensityFindings('CLAUDE.md', lines)
    .filter((finding) => finding.kind === 'bullet-run')
    .map((finding) => ({ line: finding.line, count: finding.value ?? 0 }))
}
const USER_DIR = join('tooling', 'claude', 'user')
const STATUSLINE = 'statusline-command.sh'
const PLUGIN_MANIFEST = join('claude', '.claude-plugin', 'plugin.json')

/** A local cache read, not a network round trip, matching reclaim.ts's own bound for `claude agents --json`. */
const PLUGIN_LIST_TIMEOUT_MS = 10_000

/**
 * `claude plugin update` fetches a marketplace archive over the network, so a
 * stalled fetch should not hang the caller, which is a git hook on the
 * ordinary path.
 */
const PLUGIN_UPDATE_TIMEOUT_MS = 60_000

export function register(program: Command): void {
  const claude = program
    .command('claude')
    .description(
      'Claude workflow (init, seeds, sync, customize, decline, setup, routing, plugin-update)',
    )
    .helpOption('-h, --help', 'Show this help message')
    .addHelpText(
      'after',
      [
        '',
        'Examples:',
        '  canon claude init',
        '  canon claude seeds list --json',
        '  canon claude sync ../my-app',
        '',
      ].join('\n'),
    )

  claude
    .command('init')
    .description('Seed .claude/ workflow docs into a project')
    .argument('[target]', 'Target directory', '.')
    .helpOption('-h, --help', 'Show this help message')
    .addHelpText(
      'after',
      [
        '',
        'Copies each workflow seed the target lacks, CLAUDE.md included, and',
        'leaves one already present alone. Then adds the .gitignore entries',
        'the claude manifest lists.',
        '',
        'Exit codes:',
        '  0  initialized, already initialized, or the prompt was cancelled',
        '  1  the target is missing or is the toolkit root',
        '',
      ].join('\n'),
    )
    .action(async (target: string) => {
      process.exitCode = await runInit(target)
    })

  claude
    .command('sync')
    .description(
      'Reconcile .gitignore and the seeded hooks against the toolkit',
    )
    .argument('[target]', 'Target directory', '.')
    .helpOption('-h, --help', 'Show this help message')
    .addHelpText(
      'after',
      [
        '',
        'Writes .gitignore: adds the entries the claude manifest lists and',
        'drops ones under its headers that the manifest no longer lists.',
        '',
        'Writes the seeded hooks under .claude/hooks/: adds a missing one,',
        'replaces one history proves untouched, and deletes a retired one',
        'history proves untouched. A hook the project edited is held and',
        'reported, and one recorded by `canon claude customize` or',
        '`canon claude decline` is left alone. Then merges the hook groups',
        'of .claude/settings.json, leaving every other key as written.',
        '',
        'Any other seeded file is reported, never rewritten, and a missing',
        'one points at `canon claude init`. A CLAUDE.md Key paths running',
        'past 5 bullets is reported with the H3 grouping that fixes it.',
        '',
        'Exit codes:',
        '  0  synced, already up to date, or the prompt was cancelled',
        '  1  the target is missing or is the toolkit root',
        '',
      ].join('\n'),
    )
    .action(async (target: string) => {
      process.exitCode = await runSync(target)
    })

  const hookDispositionHelp = [
    '',
    '<path> is a seeded hook relative to the target, as `canon claude sync`',
    'lists it, such as .claude/hooks/plan-guard.sh. A retired hook the target',
    'still holds is accepted too. These verbs write the record kept under',
    'domains.claude.dispositions in canon/config/config.json, which',
    '`canon claude sync` reads to leave the hook alone. Nothing here deletes',
    'or edits the hook itself.',
    '',
    'Exit codes:',
    '  0  recorded',
    '  1  the target is missing or is the toolkit root, or refused: not-hook,',
    '     already-held, or missing-file',
    '',
  ]

  claude
    .command('decline')
    .description('Keep sync from ever writing or wiring one seeded hook')
    .argument('<path>', 'Hook path relative to the target')
    .argument('[target]', 'Target directory', '.')
    .helpOption('-h, --help', 'Show this help message')
    .option('--reason <text>', 'Record why the project declined it')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        ...hookDispositionHelp,
        'Examples:',
        '  canon claude decline .claude/hooks/search-reminder.sh',
        '  canon claude decline .claude/hooks/plan-guard.sh ../my-app --reason "no plans here"',
        '',
      ].join('\n'),
    )
    .action(
      async (path: string, target: string, opts: HookDispositionOptions) => {
        process.exitCode = await runHookDisposition(
          'decline',
          path,
          target,
          opts,
        )
      },
    )

  claude
    .command('customize')
    .description('Keep the project copy of one seeded hook through every sync')
    .argument('<path>', 'Hook path relative to the target')
    .argument('[target]', 'Target directory', '.')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        ...hookDispositionHelp,
        'The shipped hook is still wired, and its hash is recorded as the base',
        'the project copy was taken from.',
        '',
        'Examples:',
        '  canon claude customize .claude/hooks/plan-guard.sh',
        '',
      ].join('\n'),
    )
    .action(
      async (path: string, target: string, opts: HookDispositionOptions) => {
        process.exitCode = await runHookDisposition(
          'customize',
          path,
          target,
          opts,
        )
      },
    )

  claude
    .command('setup')
    .description(
      'One-shot user-level config (statusline, permissions, skill listing budget)',
    )
    .argument('[dest]', 'User config directory', join(homedir(), '.claude'))
    .helpOption('-h, --help', 'Show this help message')
    .action(async (dest: string) => {
      process.exitCode = await runSetup(dest)
    })

  const seeds = claude
    .command('seeds')
    .description('Seed doc sources (list)')
    .argument('[subcommand]', "Only 'list' is supported")
    .helpOption('-h, --help', 'Show this help message')
    .action((subcommand: string | undefined) => {
      intro('canon claude')
      logError(
        subcommand === undefined
          ? "Missing subcommand. Use 'list'."
          : `Unknown subcommand: ${subcommand}. Use 'list'.`,
      )
      outro()
      process.exitCode = 1
    })

  seeds
    .command('list')
    .description('List toolkit seed docs as installed by canon claude init')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit JSON with name, source, target, content')
    .option('--names', 'Only list target paths, one per line')
    .addHelpText(
      'after',
      [
        '',
        'Notes:',
        '  JSON is intended for skills that audit drift in target projects.',
        '',
      ].join('\n'),
    )
    .action(async (opts: SeedsListOptions) => {
      process.exitCode = await runSeedsList(opts)
    })

  claude
    .command('routing')
    .description('Report per CLAUDE.md section how many bullets name a path')
    .argument('[path]', 'Repository root, defaulting to the current directory')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Scope:',
        '  Every H2 and H3 in CLAUDE.md that owns at least one top-level',
        '  bullet, counted against the path-scoped rules under .claude/rules/.',
        '  A bullet is path-scoped here when it names a path, which is not the',
        "  same as firing only on one. A rule's glob covers a named folder",
        '  only when the glob is anchored to a location rather than to a file',
        '  type, so **/*.md covers README.md and no folder at all.',
        '',
        'Exit codes:',
        '  0  the file was read',
        '  1  refused, with the reason on stderr',
        '',
        'Reasons:',
        '  no-claude-md  the tree has no always-loaded file',
        '  no-rules      no path-scoped rule under .claude/rules/, so every path would',
        '                report as uncovered',
        '',
        'Reports rather than gates. Whether a bullet belongs in a rule is the',
        'judgment canon/context/context-model.md states, and naming a path is evidence for it',
        'rather than the answer.',
        '',
        'Examples:',
        '  canon claude routing',
        '  canon claude routing --json',
        '',
      ].join('\n'),
    )
    .action((path: string | undefined, opts: RoutingOptions) => {
      process.exitCode = runRouting(path, opts)
    })

  claude
    .command('plugin-update')
    .description(
      'Update the installed marketplace plugin cache to match this CLI',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Mechanics:',
        '  Reads the plugin name out of claude/.claude-plugin/plugin.json,',
        '  matches it against an installed row from `claude plugin list',
        '  --json` by id prefix (<name>@), then runs `claude plugin update',
        '  <id> -y`. There is no --json on the update call itself, so the',
        '  version is read back off `claude plugin list --json` again and',
        '  compared to what it was before.',
        '',
        'Exit codes:',
        '  0  current already, or the update ran',
        '  1  refused, with the reason on stderr',
        '',
        'Examples:',
        '  canon claude plugin-update',
        '  canon claude plugin-update --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: PluginUpdateOptions) => {
      process.exitCode = await runPluginUpdate(opts)
    })

  const skills = claude
    .command('skills')
    .description(
      'Plugin skill catalog (list, audit, drift, reach, callers, rank)',
    )
    .argument(
      '[subcommand]',
      "One of 'list', 'audit', 'drift', 'reach', 'callers', or 'rank'",
    )
    .helpOption('-h, --help', 'Show this help message')
    .action((subcommand: string | undefined) => {
      intro('canon claude')
      logError(
        subcommand === undefined
          ? "Missing subcommand. Use 'list', 'audit', 'drift', 'reach', 'callers', or 'rank'."
          : `Unknown subcommand: ${subcommand}. Use 'list', 'audit', 'drift', 'reach', 'callers', or 'rank'.`,
      )
      outro()
      process.exitCode = 1
    })

  skills
    .command('list')
    .description('List the plugin skills shipped under claude/skills/')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--json',
      'Emit JSON with each skill and the ordered family vocabulary',
    )
    .option('--names', 'Only list skill names, one per line')
    .option('--by-family', 'Group the listing under each family')
    .addHelpText(
      'after',
      [
        '',
        'Notes:',
        '  Internal skills under .claude/skills/ are excluded, since they',
        '  never install into a target project.',
        '  Each skill carries the family its frontmatter declares under',
        '  metadata.family, and --json lists the vocabulary as families.',
        '',
      ].join('\n'),
    )
    .action((opts: SkillsListOptions) => {
      process.exitCode = runSkillsList(opts)
    })

  skills
    .command('audit')
    .description(
      'Report both skill corpora against the mechanical rules in claude/skills/write-skill/references/skill.md',
    )
    .argument('[path]', 'Project root, defaulting to the current directory')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--requirements-only',
      'Run the gating requirement-presence check alone',
    )
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  the audit completed with every skill carrying a requirement',
        '  1  refused, with the reason on stderr',
        '  2  a skill folder carries no REQUIREMENT.md',
        '',
        'Refuses when neither claude/skills/ nor .claude/skills/ resolves.',
        '',
        'Only a missing REQUIREMENT.md sets a failing exit code. Name, description,',
        'folder, and requirement shape and limit findings are advisory.',
        '',
        'Examples:',
        '  canon claude skills audit',
        '  canon claude skills audit --json',
        '  canon claude skills audit --requirements-only',
        '',
      ].join('\n'),
    )
    .action(async (path: string | undefined, opts: SkillsAuditOptions) => {
      process.exitCode = await runSkillsAudit(path, opts)
    })

  skills
    .command('drift')
    .description('Name the shipped skill bodies rewritten since a given ref')
    .argument('<ref>', 'The commit a session started from')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  history was read, whether or not a body moved',
        '  1  the question could not be answered, with the reason on stderr',
        '',
        'Refuses on an absent shipped corpus, an absent repository, and a ref',
        'matching no commit, each with its own reason. A target loading the',
        'plugin from a marketplace cache has no history, so it refuses there.',
        '',
        'A moved body means the file changed, not that a session holds a stale',
        'copy. Passing a ref older than the oldest load over-reports, which is',
        'the safe direction. Confirm a name by reading the body.',
        '',
        'Every run also reports the installed version against the newest',
        'published one. That report never changes the exit code, so an offline',
        'machine reads it as unknown rather than as a failure.',
        '',
        'Examples:',
        '  canon claude skills drift HEAD~20',
        '  canon claude skills drift 02d7b265 --json',
        '',
      ].join('\n'),
    )
    .action(async (ref: string, opts: SkillsDriftOptions) => {
      process.exitCode = await runSkillsDrift(ref, opts)
    })

  skills
    .command('reach')
    .description('Report skill bodies citing a path no target receives')
    .argument('[path]', 'Project root, defaulting to the current directory')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Scope:',
        '  Every markdown file under claude/skills/, which is the tree that',
        '  installs into a target, or under .claude/skills/ in a project',
        '  carrying that corpus alone. A cited path counts when it sits under',
        '  an authoring root no install channel delivers and the project',
        '  holds it. A path under src/, scripts/, or bare docs/ names the',
        "  reader's own tree and is not measured, and canon/context/ joins",
        "  them when the corpus read is a project's own.",
        '',
        'Exit codes:',
        '  0  every citation names the toolkit as the owner',
        '  1  refused, with the reason on stderr',
        '  2  at least one citation is unqualified',
        '',
        'Refuses a tree carrying neither claude/skills/ nor .claude/skills/.',
        '',
        'Reports rather than gates. A toolkit-scoped instruction is sometimes',
        'meant for a session in this repository, so the verdict is a reading',
        'and the repair is to name the owner in the sentence.',
        '',
        'Examples:',
        '  canon claude skills reach',
        '  canon claude skills reach --json',
        '  canon claude skills reach ~/repos/my-project',
        '',
      ].join('\n'),
    )
    .action((path: string | undefined, opts: SkillsReachOptions) => {
      process.exitCode = runSkillsReach(path, opts)
    })

  skills
    .command('callers')
    .description('List the skill lines that run a canon verb')
    .argument('<verb...>', "The verb, such as 'tooling scaffold'")
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Scope:',
        '  Every SKILL.md and references/*.md under claude/skills/ and',
        '  .claude/skills/ of the current directory. A line counts when it',
        '  spells `canon <verb>` outside a fenced sample that is not a shell',
        '  block, and a family verb such as `claude skills` matches every verb',
        '  under it.',
        '',
        'Exit codes:',
        '  0  the listing completed, with or without a caller',
        '  1  refused, with the reason on stderr',
        '',
        'A verb named only in prose, such as "the lift verb", is not matched.',
        '',
        'Examples:',
        '  canon claude skills callers tooling scaffold',
        '  canon claude skills callers "pr drive-copy" --json',
        '',
      ].join('\n'),
    )
    .action((verb: string[], opts: SkillsCallersOptions) => {
      process.exitCode = runSkillsCallers(verb.join(' '), opts)
    })

  skills
    .command('rank')
    .description('Score a skill catalog against a routing case corpus')
    .argument('[path]', 'Project root, defaulting to the current directory')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--cases <path>',
      "A project's own case corpus as JSON, replacing the toolkit's",
    )
    .addHelpText(
      'after',
      [
        '',
        'Scope:',
        '  TF-IDF cosine similarity over every SKILL.md frontmatter',
        '  description under claude/skills/, or under .claude/skills/ in a',
        '  project carrying that corpus alone, scored against the',
        '  hand-authored corpus at src/claude/cases/. A necessary condition',
        '  rather than a report of real routing behavior: it asks whether the',
        '  descriptions are separable by the words they use, and Claude Code',
        '  does not route this way.',
        '',
        'The case corpus:',
        '  --cases takes a JSON array of { "prompt", "expect" } objects, the',
        '  shape src/claude/cases/ already holds, where expect is a skill',
        "  folder name. A project's own skills need its own prompts, so the",
        '  toolkit corpus is not a default anything else can measure against.',
        '  No standard stands behind the file until a third project needs one.',
        '',
        'Exit codes:',
        '  0  the catalog was read, whether or not a case missed rank one',
        '  1  refused, with the reason on stderr',
        '',
        'Reports rather than gates. The corpus is a first run with no',
        'baseline to fail a push against, so `canon audits run` registers',
        'this with no gating exit and joins the ratchet instead.',
        '',
        'Examples:',
        '  canon claude skills rank',
        '  canon claude skills rank --json',
        '  canon claude skills rank ~/repos/my-project --cases cases.json',
        '',
      ].join('\n'),
    )
    .action((path: string | undefined, opts: SkillsRankOptions) => {
      process.exitCode = runSkillsRank(path, opts)
    })
}

function succeed(message: string): number {
  outroSuccess(message)
  return 0
}

async function runInit(target: string): Promise<number> {
  intro('canon claude')

  const resolved = resolveTarget(target, PROJECT_ROOT)
  if (typeof resolved === 'number') return resolved

  logStep('Scanning .claude/')
  const seedEntries = planSeeds(PROJECT_ROOT, resolved)
  for (const entry of seedEntries) {
    if (entry.present) logInfo(entry.seed.scanLabel)
    else logAdd(entry.seed.scanLabel)
  }
  const seeds = pendingSeeds(seedEntries)

  logStep('Scanning .gitignore')
  const chain = claudeChain(PROJECT_ROOT)
  const gitignoreEntries = planGitignore(chain, resolved)
  for (const entry of gitignoreEntries) {
    if (entry.present) logInfo(entry.entry)
    else logAdd(entry.entry)
  }
  const missing = pendingEntries(gitignoreEntries)

  const total = seeds.length + missing.length
  if (total === 0) return succeed('Claude already initialized')

  const shouldApply = await select({
    message: `Apply ${total} change(s) (${summarize(seeds, missing.length)})?`,
    options: [
      { value: true, label: 'Apply all' },
      { value: false, label: 'Cancel' },
    ],
    nonInteractiveDefault: true,
  })

  if (!shouldApply) {
    logWarn('Cancelled')
    outro()
    return 0
  }

  logStep('Applying changes')
  for (const label of await applySeeds(seeds)) logAdd(label)
  if (missing.length > 0) await injectGitignore(chain, resolved)

  return succeed('Claude ready')
}

function summarize(seeds: readonly Seed[], gitignoreCount: number): string {
  const counts = countByScope(seeds)
  const parts: string[] = []
  if (counts.claude > 0) parts.push(`${counts.claude} .claude`)
  if (counts.root > 0) parts.push(`${counts.root} CLAUDE.md`)
  if (gitignoreCount > 0) parts.push(`${gitignoreCount} .gitignore`)
  return parts.join(', ')
}

async function runSync(target: string): Promise<number> {
  intro('canon claude')

  const resolved = resolveTarget(target, PROJECT_ROOT)
  if (typeof resolved === 'number') return resolved

  // A record folder resolves at either root, so a migrated target reads seeded.
  logStep('Seeded')
  for (const name of SEEDED_FILES) {
    if (existsSync(seededFilePath(resolved, name))) logInfo(name)
    else logWarn(`${name} missing. Run \`canon claude init\``)
  }
  for (const name of SEEDED_DIRS) {
    if (isDirectory(seededDirPath(resolved, name))) logInfo(`${name}/`)
    else logWarn(`${name}/ missing. Run \`canon claude init\``)
  }
  for (const run of await longKeyPathsRuns(resolved)) {
    logWarn(
      `CLAUDE.md:${run.line} runs ${run.count} Key paths bullets past ${CAP}. Group them under H3s, each opening on a lead sentence`,
    )
  }

  const defaults = await readSessionDefaults(resolved, PROJECT_ROOT)
  if (defaults.kind === 'planned') {
    for (const warning of sessionDefaultsWarnings(defaults.plan)) {
      logWarn(warning)
    }
  }

  logStep('Scanning hooks')
  const seeds = buildSeedsReport(
    PROJECT_ROOT,
    resolved,
    Object.keys(RETIRED_HOOKS),
  )
  const hooks = await readHookSync(PROJECT_ROOT, resolved, seeds)
  const hookChanges = renderHookSync(hooks, seeds.historyUnavailable)

  logStep('Scanning .gitignore')
  const chain = claudeChain(PROJECT_ROOT)
  const pruned = await pruneGitignore(chain, resolved)
  const gitignoreEntries = planGitignore(chain, resolved)
  for (const entry of gitignoreEntries) {
    if (entry.present) logInfo(entry.entry)
    else logAdd(entry.entry)
  }
  const missing = pendingEntries(gitignoreEntries)

  const total = missing.length + hookChanges
  if (total === 0 && pruned.length === 0) {
    return succeed('Claude workflow up to date')
  }

  if (total > 0) {
    if (isNonInteractive()) {
      logInfo(`Applying ${total} update(s) (non-interactive)`)
    } else {
      const shouldApply = await select({
        message: `Apply ${total} update(s) (${describeUpdates(missing.length, hookChanges)})?`,
        options: [
          { value: true, label: 'Apply all' },
          { value: false, label: 'Cancel' },
        ],
      })

      if (!shouldApply) {
        logWarn('Cancelled')
        outro()
        return 0
      }
    }

    logStep('Applying changes')
    await applyHookSync(PROJECT_ROOT, resolved, hooks)
    if (missing.length > 0) await injectGitignore(chain, resolved)
  }

  return succeed('Claude workflow synced')
}

function describeUpdates(gitignore: number, hooks: number): string {
  const parts: string[] = []
  if (hooks > 0) parts.push(`${hooks} hooks`)
  if (gitignore > 0) parts.push(`${gitignore} .gitignore`)
  return parts.join(', ')
}

/**
 * Lists each hook write and held hook, returning the count of changes the apply makes, with the
 * settings merge counted as one. A held hook names both ways to settle it.
 */
function renderHookSync(sync: HookSync, historyUnavailable: boolean): number {
  for (const write of sync.writes) {
    if (write.action === 'delete') logRemove(`${write.rel} (retired)`)
    else logAdd(`${write.rel} (${write.action === 'add' ? 'missing' : 'stale'})`)
  }
  for (const entry of sync.held) {
    logWarn(
      `${entry.rel} (${entry.state}, held). Merge it by hand against the toolkit copy, or run \`canon claude customize ${entry.rel}\` to keep it`,
    )
  }
  if (historyUnavailable) {
    logWarn(
      'This toolkit has no git history, so every hook that differs is held.',
    )
  }

  const { settings } = sync
  if (settings.state === 'unreadable') {
    logWarn(
      `settings.json could not be read, so no hook group is merged: ${settings.reason}`,
    )
    return sync.writes.length
  }
  if (settings.state === 'absent') return sync.writes.length

  for (const entry of settings.removed) {
    logRemove(`settings.json ${entry.event} entry running ${entry.script}`)
  }
  for (const entry of settings.wired) {
    logAdd(`settings.json ${entry.event} entry running ${entry.script}`)
  }
  return sync.writes.length + (settings.changed ? 1 : 0)
}

/**
 * Records one hook's disposition. A refusal names a stable reason on stdout under `--json`, the shape
 * `canon tooling decline` writes, so one parser reads both.
 */
async function runHookDisposition(
  action: 'decline' | 'customize',
  input: string,
  target: string,
  opts: HookDispositionOptions,
): Promise<number> {
  intro(`canon claude ${action}`)

  const resolved = resolveTarget(target, PROJECT_ROOT)
  if (typeof resolved === 'number') return resolved

  const hook = resolveHook(PROJECT_ROOT, input, Object.keys(RETIRED_HOOKS))
  const transition = transitionHook(
    action,
    stampedDispositions(readStamp(resolved), 'claude'),
    hook,
    hook !== undefined && existsSync(join(resolved, hook.rel)),
    opts.reason,
  )
  if (!transition.ok) {
    logWarn(transition.message)
    if (opts.json === true) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, reason: transition.reason, message: transition.message })}\n`,
      )
    }
    outro()
    return 1
  }

  const rel = hook?.rel ?? input
  await writeDispositions(
    resolved,
    { domain: 'claude', toolkitRoot: PROJECT_ROOT },
    transition.dispositions,
    new Date(),
  )
  const entry = transition.dispositions[rel]
  if (opts.json === true) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, action, path: rel, entry })}\n`,
    )
  }
  return succeed(
    `Recorded ${rel} as ${entry?.disposition ?? action}. \`canon claude sync\` leaves it alone.`,
  )
}

/**
 * Writes to the operator's own machine rather than a project, so the
 * destination is a parameter. That lets a test cover the merge without
 * pointing it at a real home directory.
 */
async function runSetup(dest: string): Promise<number> {
  intro('canon claude')

  const resolved = resolve(dest)
  if (resolved === join(PROJECT_ROOT, '.claude')) {
    logError(
      'Cannot run against the toolkit .claude/. Files here are the source of truth.',
    )
    outro()
    return 1
  }

  const userDir = join(PROJECT_ROOT, USER_DIR)
  const scriptSrc = join(userDir, STATUSLINE)
  const scriptDest = join(resolved, STATUSLINE)
  const settingsPath = join(resolved, 'settings.json')

  logStep('Statusline script')
  if (await sameContent(scriptSrc, scriptDest)) {
    logInfo(STATUSLINE)
  } else {
    await copyPreservingMode(scriptSrc, scriptDest)
    await chmod(scriptDest, 0o755)
    logAdd(STATUSLINE)
  }

  logStep('Settings')
  const template = await readSettings(join(userDir, 'settings.template.json'))

  let current: Awaited<ReturnType<typeof readSettings>>
  try {
    current = await readSettings(settingsPath)
  } catch (error) {
    logError(error instanceof Error ? error.message : String(error))
    logError('Fix the file by hand, or move it aside and rerun.')
    outro()
    return 1
  }

  const { value, indent } = current
  const plan = planSettings(value, template.value, `bash ${scriptDest}`)

  for (const key of plan.keys) {
    if (key.changed) logAdd(key.label)
    else logInfo(key.label)
  }

  if (plan.changed) {
    await writeSettings(settingsPath, serializeSettings(plan.next, indent))
  }

  return succeed('Claude user config ready')
}

async function sameContent(src: string, dest: string): Promise<boolean> {
  if (!existsSync(dest)) return false
  const [left, right] = await Promise.all([
    readFile(src, 'utf8'),
    readFile(dest, 'utf8'),
  ])
  return left === right
}

/**
 * `--json` and `--names` write to stdout so a skill can pipe them, while the
 * human listing stays on the timeline. Only the human mode opens a frame.
 */
async function runSeedsList(opts: SeedsListOptions): Promise<number> {
  // Read here, since it prints after `intro` on one path and bare on two.
  const mismatch = checkoutMismatchWarning(process.cwd())
  const listings = listSeeds(PROJECT_ROOT)

  if (opts.json) {
    if (mismatch !== undefined) logWarn(mismatch)
    const withContent = await readSeedContents(listings)
    process.stdout.write(`${JSON.stringify(withContent)}\n`)
    return 0
  }

  if (opts.names) {
    if (mismatch !== undefined) logWarn(mismatch)
    process.stdout.write(
      listings.map((listing) => listing.target).join('\n') + '\n',
    )
    return 0
  }

  const { GREY, NC } = palette(process.stderr)
  intro('canon claude')
  if (mismatch !== undefined) logWarn(mismatch)
  logStep('Seed docs')
  for (const listing of listings) {
    logInfo(`${listing.target} ${GREY}← ${listing.source}${NC}`)
  }
  outro()
  return 0
}

function runSkillsList(opts: SkillsListOptions): number {
  // Read here, since it prints after `intro` on one path and bare on two.
  const mismatch = checkoutMismatchWarning(process.cwd())
  const listings = listSkills(PROJECT_ROOT)

  if (opts.json) {
    if (mismatch !== undefined) logWarn(mismatch)
    process.stdout.write(
      `${JSON.stringify({ skills: listings, families: SKILL_FAMILIES })}\n`,
    )
    return 0
  }

  if (opts.names) {
    if (mismatch !== undefined) logWarn(mismatch)
    process.stdout.write(
      listings.map((listing) => listing.name).join('\n') + '\n',
    )
    return 0
  }

  intro('canon claude')
  if (mismatch !== undefined) logWarn(mismatch)
  if (opts.byFamily) {
    reportByFamily(groupByFamily(listings))
  } else {
    logStep('Plugin skills')
    for (const listing of listings) {
      logInfo(listing.name)
    }
  }
  outro()
  return 0
}

/**
 * One step per family in vocabulary order. A skill with a missing or unknown
 * family takes a trailing step rather than vanishing, so the view still
 * accounts for every listed skill.
 */
function reportByFamily(grouping: FamilyGrouping): void {
  for (const group of grouping.groups) {
    logStep(`${group.group} (${group.key})`)
    for (const name of group.skills) logInfo(name)
  }

  if (grouping.unassigned.length === 0) return
  logStep('No known family')
  for (const name of grouping.unassigned) logWarn(name)
}

/**
 * Measures the cwd as the audit does. The ref has no default, since `HEAD`,
 * the only defensible one, answers every run with nothing moved.
 */
async function runSkillsDrift(
  ref: string,
  opts: SkillsDriftOptions,
): Promise<number> {
  const root = process.cwd()
  const report = readDrift(root, ref)
  const skew = await readSkew()

  if (report.kind === 'measured') {
    intro('canon claude skills drift')
    reportSkew(skew)
    reportDrift(report, ref)
    outro()
  } else {
    frameError(report.reason)
    // Names the binary on refusal too, as an old binary can cause no history.
    if (skew.state === 'behind') {
      const { GREY, NC } = palette(process.stderr)
      process.stderr.write(`${GREY}${describeSkew(skew)}${NC}\n`)
    }
  }

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(
        report.kind === 'measured'
          ? {
              root,
              ref,
              base: report.base,
              head: report.head,
              moved: report.moved,
              skew,
            }
          : { root, ref, unreadable: report.reason, skew },
      )}\n`,
    )
  }

  return report.kind === 'measured' ? 0 : 1
}

/**
 * Reports ahead of the range, since a binary behind the published one is a
 * second way the tree a session reads differs from the tree it holds.
 */
function reportSkew(skew: SkewReport): void {
  logStep('Toolkit version')
  if (skew.state === 'behind') logWarn(describeSkew(skew))
  else logInfo(describeSkew(skew))
}

/** What a reader does about each way the reading cannot be taken. */
const ROUTING_REFUSALS: Record<RoutingRefusal, string> = {
  'no-claude-md': 'No CLAUDE.md here, so this tree has no always-loaded file.',
  'no-rules':
    'No path-scoped rules under .claude/rules/, so nothing covers a path yet.',
}

/**
 * Measures the cwd rather than the toolkit root, matching the reach and drift
 * verbs, so a linked worktree reads its own branch instead of `main`.
 */
function runRouting(path: string | undefined, opts: RoutingOptions): number {
  const root = resolve(path ?? process.cwd())
  const report = scanRouting(root)

  if (report.kind === 'refused') {
    frameError(ROUTING_REFUSALS[report.reason])
    if (opts.json) {
      process.stdout.write(
        `${JSON.stringify({
          root,
          reason: report.reason,
          message: ROUTING_REFUSALS[report.reason],
        })}\n`,
      )
    }
    return 1
  }

  intro('canon claude routing')
  reportRouting(report)
  outro()

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        rules: report.rules,
        sections: report.sections,
      })}\n`,
    )
  }

  return 0
}

/**
 * States the corpus on every run, so a section naming no path reads as
 * measured rather than as skipped. A reader deciding what to cut needs the
 * sections that stay as much as the ones that move.
 */
function reportRouting(
  report: Extract<RoutingReport, { kind: 'measured' }>,
): void {
  const bullets = report.sections.reduce(
    (total, section) => total + section.bullets,
    0,
  )
  const pathScoped = report.sections.reduce(
    (total, section) => total + section.pathScoped,
    0,
  )

  logStep('Corpus')
  logInfo(
    `${plural(report.sections.length, 'section')} carrying ${plural(bullets, 'bullet')}, read against ${plural(report.rules, 'path-scoped rule')}`,
  )

  logStep('Sections')
  logInfo(`${pathScoped} of ${bullets} bullets name a path`)
  pipeOutput(
    report.sections
      .map(
        (section) =>
          `${section.pathScoped}/${section.bullets} path-scoped, ${section.covered} covered  ${section.heading}${
            section.uncovered.length === 0
              ? ''
              : `  [uncovered: ${section.uncovered.join(', ')}]`
          }`,
      )
      .join('\n'),
  )
}

/**
 * Reads the version back off the installed list rather than trusting the
 * update's own report, since `claude plugin update` carries no `--json`.
 */
async function runPluginUpdate(opts: PluginUpdateOptions): Promise<number> {
  const mismatch = checkoutMismatchWarning(process.cwd())
  intro('canon claude plugin-update')
  if (mismatch !== undefined) logWarn(mismatch)

  const manifestPath = join(PROJECT_ROOT, PLUGIN_MANIFEST)
  let manifestText: string
  try {
    manifestText = await readFile(manifestPath, 'utf8')
  } catch {
    return refusePluginUpdate(
      opts,
      'no-manifest',
      `No manifest at ${manifestPath}, so there is no plugin name to update.`,
    )
  }

  const name = readPluginName(manifestText)
  if (name === undefined) {
    return refusePluginUpdate(
      opts,
      'no-name',
      `No name field in ${manifestPath}, so there is nothing to match against an installed plugin.`,
    )
  }

  logStep('Manifest')
  logInfo(`${name}, from ${manifestPath}`)

  const before = await listPluginInstalls()
  if (before.kind === 'missing') {
    return refusePluginUpdate(
      opts,
      'no-claude',
      'claude is not on PATH, so no installed plugin could be read.',
    )
  }
  if (before.kind === 'failed') {
    return refusePluginUpdate(
      opts,
      'list-failed',
      `\`claude plugin list --json\` failed. ${before.detail}`,
    )
  }

  const match = matchInstall(name, before.installs)
  if (match.kind === 'none') {
    return refusePluginUpdate(
      opts,
      'no-plugin',
      `No installed plugin carries the id prefix "${name}@". Install it with \`claude plugin install\` first.`,
    )
  }
  if (match.kind === 'many') {
    return refusePluginUpdate(
      opts,
      'ambiguous',
      `Multiple installed plugins share the name "${name}": ${match.installs
        .map((install) => install.id)
        .join(', ')}. Refusing rather than picking one.`,
    )
  }

  const { install } = match
  logStep('Installed')
  logInfo(`${install.id} ${install.version}`)

  logStep('Updating')
  const result = await execa('claude', ['plugin', 'update', install.id, '-y'], {
    reject: false,
    timeout: PLUGIN_UPDATE_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
  })

  if (result.exitCode !== 0) {
    return refusePluginUpdate(
      opts,
      'update-failed',
      `\`claude plugin update ${install.id} -y\` exited ${result.exitCode}. ${(result.stderr || result.stdout).trim()}`,
      install.id,
      install.version,
    )
  }

  const after = await listPluginInstalls()
  if (after.kind !== 'ok') {
    return refusePluginUpdate(
      opts,
      'after-list-failed',
      '`claude plugin update` ran, but `claude plugin list --json` failed to read the version back.',
      install.id,
      install.version,
    )
  }

  const afterVersion =
    after.installs.find((row) => row.id === install.id)?.version ??
    install.version
  const state = afterVersion === install.version ? 'current' : 'updated'

  logStep('Installed')
  logInfo(
    afterVersion === install.version
      ? `${afterVersion}, unchanged`
      : `${install.version} to ${afterVersion}`,
  )
  outro()

  emitPluginUpdate(opts, {
    root: PROJECT_ROOT,
    id: install.id,
    before: install.version,
    after: afterVersion,
    state,
    message: updatedMessage(install.version, afterVersion),
  })
  return 0
}

type ListInstallsResult =
  | { readonly kind: 'ok'; readonly installs: readonly PluginInstall[] }
  | { readonly kind: 'missing' }
  | { readonly kind: 'failed'; readonly detail: string }

/**
 * `missing` separates a `claude` absent from PATH, the one failure permanent
 * enough for the hook to silence. With `reject: false`, execa reports it as
 * `ENOENT` on the result rather than by throwing.
 */
async function listPluginInstalls(): Promise<ListInstallsResult> {
  const result = await execa('claude', ['plugin', 'list', '--json'], {
    reject: false,
    timeout: PLUGIN_LIST_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
  })

  if (result.code === 'ENOENT') return { kind: 'missing' }
  if (result.exitCode !== 0) {
    return { kind: 'failed', detail: (result.stderr || result.stdout).trim() }
  }

  try {
    return {
      kind: 'ok',
      installs: JSON.parse(result.stdout) as readonly PluginInstall[],
    }
  } catch {
    return {
      kind: 'failed',
      detail: '`claude plugin list --json` did not print valid JSON.',
    }
  }
}

function refusePluginUpdate(
  opts: PluginUpdateOptions,
  reason: PluginUpdateReason,
  message: string,
  id?: string,
  before?: string,
): number {
  outro()
  frameError(message)
  emitPluginUpdate(opts, {
    root: PROJECT_ROOT,
    ...(id === undefined ? {} : { id }),
    ...(before === undefined ? {} : { before }),
    state: 'refused',
    reason,
    message,
  })
  return 1
}

function emitPluginUpdate(
  opts: PluginUpdateOptions,
  record: PluginUpdateRecord,
): void {
  if (opts.json !== true) return
  process.stdout.write(
    `${JSON.stringify({ ...record, message: singleLine(record.message) })}\n`,
  )
}

interface SkillsCallersOptions {
  json?: boolean
}

function runSkillsCallers(verb: string, opts: SkillsCallersOptions): number {
  const root = process.cwd()
  if (resolveSkillsCorpus(root) === undefined) {
    const message =
      'Neither claude/skills/ nor .claude/skills/ here, so this project carries no skill body to read.'
    frameError(message)
    if (opts.json) {
      process.stdout.write(
        `${JSON.stringify({ root, reason: 'no-skills', message })}\n`,
      )
    }
    return 1
  }

  const callers = callersOf(readCallerIndex(root), verb)

  intro('canon claude skills callers')
  logStep(`canon ${verb}`)
  if (callers.length === 0) {
    logInfo('No skill line spells this verb.')
  } else {
    pipeOutput(
      callers
        .map((caller) => `${caller.skill}  ${caller.file}:${caller.line}`)
        .join('\n'),
    )
  }
  outro()

  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ root, verb, callers })}\n`)
  }

  return 0
}

/** What a reader does about the one way the corpus fails to build. */
const REACH_REFUSALS: Record<ReachRefusal, string> = {
  'no-skills':
    'Neither claude/skills/ nor .claude/skills/ here, so this project carries no skill body to measure.',
}

/**
 * Measures the cwd rather than the toolkit root, so a linked worktree reads
 * its own branch and a target carrying `.claude/skills/` alone is in scope.
 */
function runSkillsReach(
  path: string | undefined,
  opts: SkillsReachOptions,
): number {
  const root = resolve(path ?? process.cwd())
  const report = scanReach(root)

  if (report.kind === 'refused') {
    frameError(REACH_REFUSALS[report.reason])
    if (opts.json) {
      process.stdout.write(
        `${JSON.stringify({
          root,
          reason: report.reason,
          message: REACH_REFUSALS[report.reason],
        })}\n`,
      )
    }
    return 1
  }

  intro('canon claude skills reach')
  reportReach(report)
  outro()

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        corpus: report.corpus,
        bodies: report.bodies,
        qualified: report.qualified,
        unqualified: report.unqualified,
      })}\n`,
    )
  }

  return report.unqualified.length === 0 ? 0 : 2
}

/**
 * States the corpus on every run, including the clean one. A count of what
 * failed reads as a verdict on the catalog unless the run also says how many
 * bodies it opened and how many citations it already accepted.
 */
function reportReach(report: Extract<ReachReport, { kind: 'measured' }>): void {
  logStep('Corpus')
  logInfo(
    `${report.corpus}: ${plural(report.bodies, 'file')} read, ${plural(report.qualified.length, 'citation')} already naming the toolkit as owner`,
  )

  logStep('Unqualified citations')
  if (report.unqualified.length === 0) {
    logInfo('Every toolkit-owned path a shipped body cites names its owner.')
    return
  }

  logWarn(plural(report.unqualified.length, 'citation'))
  pipeOutput(
    report.unqualified
      .map((citation) => `${citation.file}:${citation.line}  ${citation.path}`)
      .join('\n'),
  )
}

/** What a reader does about each way the measure fails to build. */
const RANK_REFUSALS: Record<RankRefusal, string> = {
  'no-skills':
    'Neither claude/skills/ nor .claude/skills/ here, so this project carries no skill body to measure.',
  'no-cases': 'No case corpus at the path given to --cases.',
  'bad-cases':
    'The case corpus is not a JSON array of { "prompt", "expect" } objects.',
}

/**
 * Measures the cwd, as the reach verb does. The default cases answer for this
 * catalog alone, so a project supplies its own through `--cases`, since a
 * corpus written for other skills scores vocabulary it never uses.
 */
function runSkillsRank(
  path: string | undefined,
  opts: SkillsRankOptions,
): number {
  const root = resolve(path ?? process.cwd())

  let cases: readonly SkillCase[] = SKILL_CASES
  if (opts.cases !== undefined) {
    const corpus = loadCaseCorpus(resolve(opts.cases))
    if (corpus.kind === 'refused') {
      return refuseRank(root, corpus.reason, corpus.detail, opts)
    }
    cases = corpus.cases
  }

  const report = scanRank(root, cases)

  if (report.kind === 'refused') {
    return refuseRank(root, report.reason, '', opts)
  }

  intro('canon claude skills rank')
  reportRank(report)
  outro()

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        corpus: report.corpus,
        skills: report.skills,
        cases: report.cases,
        rank1: report.rank1,
        top3: report.top3,
        misses: report.misses,
        unmeasurable: report.unmeasurable,
      })}\n`,
    )
  }

  return 0
}

/**
 * Carries the detail beside the reason, since three refusals share one verb
 * and only one of them names a path the caller can correct without it.
 */
function refuseRank(
  root: string,
  reason: RankRefusal,
  detail: string,
  opts: SkillsRankOptions,
): number {
  const message = RANK_REFUSALS[reason]
  frameError(detail === '' ? message : `${message} ${detail}`)

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({ root, reason, message, detail })}\n`,
    )
  }

  return 1
}

/**
 * States the corpus and both counts on every run, including a clean one. A
 * miss list alone reads as a verdict on the catalog unless the run also says
 * how many skills and cases it measured against.
 */
function reportRank(report: Extract<RankReport, { kind: 'measured' }>): void {
  logStep('Corpus')
  logInfo(
    `${report.corpus}: ${plural(report.skills, 'skill')} scored against ${plural(report.cases, 'case')}`,
  )

  logStep('Score')
  logInfo(
    `rank one: ${report.rank1}/${report.cases}, top three: ${report.top3}/${report.cases}`,
  )

  if (report.unmeasurable.length > 0) {
    logWarn(plural(report.unmeasurable.length, 'unmeasurable case'))
    pipeOutput(
      report.unmeasurable
        .map((skillCase) => `${skillCase.expect}  ${skillCase.prompt}`)
        .join('\n'),
    )
  }

  if (report.misses.length === 0) {
    logInfo('Every measurable case ranked its expected skill first.')
    return
  }

  logWarn(plural(report.misses.length, 'collision'))
  pipeOutput(
    report.misses
      .map(
        (miss) =>
          `${miss.expect} lost to ${miss.won} (rank ${miss.rank})  ${miss.prompt}`,
      )
      .join('\n'),
  )
}

/**
 * States the bound on every run, including the run that names nothing. A report
 * listing only what moved reads as a verdict on what a session holds, and the
 * command has no access to that.
 */
function reportDrift(
  report: Extract<DriftReport, { kind: 'measured' }>,
  ref: string,
): void {
  logStep('Range')
  logInfo(`${ref} to HEAD, resolved as ${report.base}..${report.head}.`)
  logInfo(
    'A body here changed on disk. Whether a session still holds the old one is what reading it settles.',
  )

  logStep('Moved bodies')
  if (report.moved.length === 0) {
    logInfo('No shipped body changed in this range.')
    return
  }

  const count = report.moved.length
  logWarn(
    `${count} skill ${count === 1 ? 'body' : 'bodies'} rewritten since ${ref}`,
  )
  pipeOutput(
    report.moved
      .map((moved) => `${moved.name}  ${moved.commit.slice(0, 8)}`)
      .join('\n'),
  )
}

/**
 * Measures the tree at the cwd rather than the toolkit root the catalog reads,
 * so a linked worktree audits its own branch instead of reporting on `main`. A
 * target carrying `.claude/skills/` alone is in scope for the same reason.
 */
async function runSkillsAudit(
  path: string | undefined,
  opts: SkillsAuditOptions,
): Promise<number> {
  const root = resolve(path ?? process.cwd())
  const gateOnly = opts.requirementsOnly ?? false
  const report = await auditSkills(root)

  if (report.corpora.length === 0) {
    return refuseAudit(
      'no-corpus',
      `No skill corpus under ${root}. Looked for ${CORPORA.join(' and ')}.`,
      gateOnly,
      root,
      opts.json ?? false,
    )
  }

  if (gateOnly) {
    reportRequirementGate(report)
  } else {
    intro('canon claude skills audit')
    reportScope(report)
    reportRequirements(report)
    reportFrontmatter(report)
    reportFolder(report)
    reportRequirementShape(report)
    reportProvenance(report)
    reportPracticeShape(report)
    reportReferenceContents(report)
    reportFamily(report)
    reportUnmeasured()
    outro()
  }

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        corpora: report.corpora.map((corpus) => ({
          path: corpus.rel,
          skills: corpus.skills,
        })),
        skills: report.skills,
        findings: {
          missingRequirement: report.missingRequirement,
          nameMismatch: report.nameMismatch,
          missingDescription: report.missingDescription,
          longDescription: report.longDescription,
          readme: report.readme,
          folderName: report.folderName,
          requirementSections: report.requirementSections,
          requirementLimits: report.requirementLimits,
          datedProvenance: report.datedProvenance,
          practiceShape: report.practiceShape,
          referenceContents: report.referenceContents,
          family: report.family,
        },
        checkpoints: {
          descriptionLimit: DESCRIPTION_LIMIT,
          requirementSections: REQUIREMENT_SECTIONS,
          requirementLimits: REQUIREMENT_LIMITS,
          corpora: CORPORA,
          practiceSkills: PRACTICE_SKILLS,
          ledgerSkills: LEDGER_SKILLS,
          practiceSections: PRACTICE_SECTIONS,
          contentsThreshold: CONTENTS_THRESHOLD,
          families: familyKeys(),
        },
      })}\n`,
    )
  }

  return auditExitCode(report)
}

function refuseAudit(
  reason: SkillsAuditRefusal,
  message: string,
  gateOnly: boolean,
  root: string,
  emitJson: boolean,
): number {
  if (gateOnly) {
    frameError(message)
  } else {
    intro('canon claude skills audit')
    logStep('Refused')
    logWarn(message)
    outro()
  }

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ root, reason, message })}\n`)
  }

  return 1
}

/**
 * Prints nothing when every skill carries a requirement, since the merge gate
 * pipes `--requirements-only` into its own frame on every push, and a printed
 * pass would nest one frame inside the other.
 */
function reportRequirementGate(report: SkillsAudit): void {
  const missing = report.missingRequirement
  if (missing.length === 0) return

  intro('canon claude skills audit')
  logError(
    missing.length === 1
      ? '1 skill folder carries no REQUIREMENT.md'
      : `${missing.length} skill folders carry no REQUIREMENT.md`,
  )
  pipeOutput(missing.join('\n'))
  outro()
}

function reportFindings(findings: readonly SkillFinding[]): void {
  pipeOutput(
    findings.map((found) => `${found.rel}  ${found.detail}`).join('\n'),
  )
}

/**
 * Names each corpus that resolved, since a corpus the tree does not carry is
 * skipped silently and a count taken over one of the two reads as the whole.
 */
function reportScope(report: SkillsAudit): void {
  logStep('Scope')
  for (const corpus of report.corpora) {
    logInfo(`${corpus.rel}: ${plural(corpus.skills, 'skill')}`)
  }
}

function reportRequirements(report: SkillsAudit): void {
  logStep('Requirements')
  logInfo('Every skill folder carries REQUIREMENT.md beside SKILL.md.')
  logInfo('This is the only measure here that fails a run.')

  if (report.missingRequirement.length === 0) {
    logInfo('Every skill carries one.')
    return
  }

  logWarn(`${plural(report.missingRequirement.length, 'skill')} without one`)
  pipeOutput(report.missingRequirement.join('\n'))
}

function reportFrontmatter(report: SkillsAudit): void {
  logStep('Frontmatter')
  logInfo(
    `name matches the folder, and description is present and under ${DESCRIPTION_LIMIT} characters.`,
  )
  logInfo('A body whose frontmatter does not parse reads as declaring neither.')

  const findings =
    report.nameMismatch.length +
    report.missingDescription.length +
    report.longDescription.length
  if (findings === 0) {
    logInfo('Every body declares both fields.')
    return
  }

  if (report.nameMismatch.length > 0) {
    logWarn(
      `${plural(report.nameMismatch.length, 'body')} whose name does not match its folder`,
    )
    reportFindings(report.nameMismatch)
  }

  if (report.missingDescription.length > 0) {
    logWarn(
      `${plural(report.missingDescription.length, 'body')} without a description`,
    )
    pipeOutput(report.missingDescription.join('\n'))
  }

  if (report.longDescription.length > 0) {
    logWarn(
      `${plural(report.longDescription.length, 'description')} past the ${DESCRIPTION_LIMIT}-character ceiling`,
    )
    reportFindings(report.longDescription)
  }
}

function reportFolder(report: SkillsAudit): void {
  logStep('Folder')
  logInfo(
    'No README.md inside a skill folder, and a folder name in kebab-case carrying no capital or underscore.',
  )

  if (report.readme.length === 0 && report.folderName.length === 0) {
    logInfo('Every folder conforms.')
    return
  }

  if (report.readme.length > 0) {
    logWarn(`${plural(report.readme.length, 'folder')} carrying a README.md`)
    pipeOutput(report.readme.join('\n'))
  }

  if (report.folderName.length > 0) {
    logWarn(
      `${plural(report.folderName.length, 'folder name')} outside kebab-case`,
    )
    pipeOutput(report.folderName.join('\n'))
  }
}

function reportRequirementShape(report: SkillsAudit): void {
  logStep('Requirement shape')
  logInfo(
    `Each REQUIREMENT.md declares ${REQUIREMENT_SECTIONS.join(' and ')}, matched at any heading level.`,
  )
  logInfo(
    'A folder carrying no requirement is reported above rather than counted twice here.',
  )

  logInfo(
    `Each list holds at most ${REQUIREMENT_LIMITS.bullets} top-level bullets, the body at most ${REQUIREMENT_LIMITS.words} words, and Gap no date or issue number outside a code span.`,
  )
  logInfo(
    `A ## ${RETIRED_REQUIREMENT_SECTION} section is retired into Must not. These limits report and never fail the run.`,
  )

  if (
    report.requirementSections.length === 0 &&
    report.requirementLimits.length === 0
  ) {
    logInfo('Every requirement declares both and holds to the limits.')
    return
  }

  if (report.requirementSections.length > 0) {
    logWarn(
      `${plural(report.requirementSections.length, 'requirement')} short a declared section`,
    )
    reportFindings(report.requirementSections)
  }

  if (report.requirementLimits.length > 0) {
    logWarn(
      `${plural(report.requirementLimits.length, 'finding')} past a requirement limit`,
    )
    reportFindings(report.requirementLimits)
  }
}

/**
 * Names where the date belongs, since a reader deleting it should know git
 * still holds it, and reports without failing the run for the same reason the
 * frontmatter measures do.
 */
function reportProvenance(report: SkillsAudit): void {
  logStep('Provenance')
  logInfo(
    'A SKILL.md and its references state the current rule, with no ISO date outside a fence or code span.',
  )
  logInfo(
    'The incident and date that earned a rule stay in git, where the log of the file finds them.',
  )

  if (report.datedProvenance.length === 0) {
    logInfo('No body or reference carries a date.')
    return
  }

  logWarn(
    `${plural(report.datedProvenance.length, 'date')} in a body or reference`,
  )
  reportFindings(report.datedProvenance)
}

/**
 * Reports without failing the run for the reason provenance does. The list
 * names shipped folders alone, which the step says so a target reading a pass
 * knows its own skills were read only against a ledger it wrote.
 */
function reportPracticeShape(report: SkillsAudit): void {
  logStep('Practice shape')
  logInfo(
    `A listed practice skill closes with ${PRACTICE_SECTIONS.map((section) => `## ${section}`).join(', ')}, and every skill on the wider ledger list carries ${PRACTICE_LEDGER}.`,
  )
  logInfo(
    `A skill on the per-bullet list, ${plural(Object.keys(BULLET_LEDGER_SKILLS).length, 'skill')} here, also matches each reference it does not exempt, and a listed body, to a ledger under ${SKILL_LEDGERS}, one row per bullet under each H2.`,
  )
  logInfo(
    `Both lists are kept here and name ${plural(PRACTICE_SKILLS.length, 'practice skill')} and ${plural(LEDGER_SKILLS.length, 'ledger skill')}, so a skill outside ${SHIPPED_CORPUS} is never read against them.`,
  )
  logInfo(
    `A tree with no governance/rules/ has each file under ${PROJECT_SKILL_LEDGERS} matched to the skill file of its name, one row per bullet under each H2, and owes none.`,
  )

  if (report.practiceShape.length === 0) {
    logInfo('Every listed practice skill carries its shape.')
    return
  }

  logWarn(
    `${plural(report.practiceShape.length, 'missing part')} across the listed practice skills`,
  )
  reportFindings(report.practiceShape)
}

/** Reports without failing the run, the same judgment the practice shape is. */
function reportReferenceContents(report: SkillsAudit): void {
  logStep('Reference contents')
  logInfo(
    `A reference over ${CONTENTS_THRESHOLD} lines opens with a ## ${CONTENTS_SECTION} list, matched exactly outside fences.`,
  )

  if (report.referenceContents.length === 0) {
    logInfo('Every long reference opens with a contents list.')
    return
  }

  logWarn(
    `${plural(report.referenceContents.length, 'long reference')} with no contents list`,
  )
  reportFindings(report.referenceContents)
}

/**
 * Reports without failing the verb, the split the practice shape takes. The
 * Skill family stage of `canon gate run` is what fails a push on it.
 */
function reportFamily(report: SkillsAudit): void {
  logStep('Family')
  logInfo(
    `A skill under ${SHIPPED_CORPUS} declares metadata.family, one of ${familyKeys().join(', ')}.`,
  )

  if (report.family.length === 0) {
    logInfo('Every shipped skill declares a known family.')
    return
  }

  logWarn(
    `${plural(report.family.length, 'skill')} with a missing or unknown family`,
  )
  reportFindings(report.family)
}

/**
 * Stated on every run, including the run where everything above passed. A
 * report that lists only what it measured reads as a verdict on the standard
 * rather than on the half of it a parser can reach.
 */
function reportUnmeasured(): void {
  logStep('Unmeasured')
  logInfo(
    'The standard states rules no parser reads, and a pass above says nothing about them.',
  )
  logInfo(
    'Whether each Must traces to a stated gap, whether a gap reads as an observed failure rather than an intent, and whether a description routes.',
  )
  logInfo(
    'The 150-line body checkpoint is mechanical and still absent here, and it would print a count rather than a defect.',
  )
  logInfo(
    'Undated provenance, such as "a pull request dropped...", and a date written in words or without its day are not read.',
  )
}
