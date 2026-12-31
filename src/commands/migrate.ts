import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Command } from 'commander'
import { cliRunner } from '@/gate/sequencer'
import { listRepositoryFiles } from '@/git/files'
import { APP_CONFIG_REL } from '@/config/app'
import { indexSourceRules } from '@/gov/adapter'
import { applyRecordsMove, applyRename, readSources } from '@/migrate/apply'
import { isToolkitOwned, planRename, type RenamePlan } from '@/migrate/plan'
import { AITK_RULES, type RenameRules } from '@/migrate/rename'
import {
  applyRecordTree,
  planRecordTree,
  readRecordTree,
  type RecordTreePlan,
  walkRecordTree,
} from '@/migrate/record-tree'
import {
  ignoresDestination,
  isRecordArtifact,
  planRecordsMove,
  type RecordsPlan,
} from '@/migrate/records'
import {
  applyRuleLayout,
  planRuleLayout,
  type RuleLayoutPlan,
  walkFlatRules,
} from '@/migrate/rule-layout'
import {
  applySessionDefaults,
  readSessionDefaults,
  type SessionDefaultsRead,
} from '@/migrate/session-defaults'
import {
  SKILL_CITATION_MAP,
  SKILL_NAME_MAP,
  SKILL_NAME_RULES,
} from '@/migrate/skill-names'
import {
  applyAppConfig,
  planAppConfig,
  scanAppConfigCitations,
} from '@/migrate/app-config'
import {
  applyBacklogFolder,
  type BacklogFolderPlan,
  type BacklogFolderResult,
  planBacklogFolder,
} from '@/migrate/backlog-folder'
import { readMigrationStatus, statusExitCode } from '@/migrate/status'
import {
  planSurfaceRootsMove,
  type SurfaceRootsPlan,
} from '@/migrate/surface-roots'
import {
  applyRecordLayout,
  planRecordLayout,
  readRecordLayoutCorpus,
  type RecordLayoutPlan,
  walkRecordLayoutCorpus,
} from '@/migrate/record-layout'
import {
  applyScratchEvidence,
  planScratchEvidence,
  readScratchEvidenceCorpus,
  type ScratchEvidencePlan,
  walkScratchEvidenceCorpus,
} from '@/migrate/scratch-evidence'
import { checkoutMismatchWarning, PROJECT_ROOT } from '@/roots/project'
import { readStamp, stampedHashes } from '@/sync/stamp'
import { logAdd, logError, logInfo, logStep, logWarn, plural } from '@/cli/ui'

interface SweepOptions {
  readonly json?: boolean
  readonly write?: boolean
  readonly root?: string
}

interface RenameOptions extends SweepOptions {
  readonly scope?: string
}

const SCOPES = ['self', 'target'] as const

type Scope = (typeof SCOPES)[number]

function isScope(value: string): value is Scope {
  return (SCOPES as readonly string[]).includes(value)
}

/**
 * The `aitk` sweep, which is the one rename with a second population to name.
 * A target holds toolkit-owned folders whose content came from here beside
 * prose that project wrote, and the scope is what separates them.
 */
async function runRename(opts: RenameOptions): Promise<number> {
  const scope = opts.scope ?? 'self'

  if (!isScope(scope)) {
    logError(`Unknown scope ${scope}. Use one of ${SCOPES.join(', ')}.`)
    return 1
  }

  return runSweep(opts, AITK_RULES, scope)
}

/**
 * The skill rename owns no scope. Every folder it moves is authored here, and
 * no target holds a copy of this repository's skill catalog, so there is no
 * second population for a caller to name.
 */
async function runSkillNames(opts: SweepOptions): Promise<number> {
  return runSweep(opts, SKILL_NAME_RULES, undefined)
}

/**
 * One sweep over a repository's tracked files under the rules it was handed.
 * Reports without `--write`, since a rename this wide has no undo short of
 * the branch it ran on, so the safe outcome sits on the default path.
 */
async function runSweep(
  opts: SweepOptions,
  rules: RenameRules,
  scope: Scope | undefined,
): Promise<number> {
  const root = opts.root ?? process.cwd()

  const files = await listRepositoryFiles(root)
  if (files === undefined) {
    logError(`Could not list files under ${root}. Is it a git repository?`)
    return 1
  }

  const scoped = scope === 'target' ? files.filter(isToolkitOwned) : files
  const sources = await readSources(root, scoped)
  const plan = planRename(sources, rules)

  // A target scope reports these rather than rewriting prose the project owns.
  const citations =
    scope === 'target'
      ? planRename(
          await readSources(
            root,
            files.filter((f) => !isToolkitOwned(f)),
          ),
          rules,
        ).entries.length
      : 0

  // stdout keeps the record clean, since `pipeOutput` frames the report to stderr.
  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(toRecord(plan, scope, citations, opts.write), null, 2)}\n`,
    )
  }

  report(plan, scope, citations)

  if (plan.entries.length === 0) return 0
  if (!opts.write) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  const applied = await applyRename(root, plan)
  logStep(
    `Rewrote ${plural(applied.written, 'file')} and moved ${plural(applied.moved, 'path')}.`,
  )

  if (applied.failed.length > 0) {
    logError(`Could not move ${plural(applied.failed.length, 'path')}.`)
    for (const path of applied.failed) logError(`  ${path}`)
    return 1
  }

  return 0
}

function report(
  plan: RenamePlan,
  scope: Scope | undefined,
  citations: number,
): void {
  if (scope !== undefined) logInfo(`Scope ${scope}.`)
  logInfo(
    `${plural(plan.entries.length, 'file')} to change, ${plural(plan.renamed, 'occurrence')} to rewrite.`,
  )
  logInfo(`${plural(plan.moves, 'path')} to move.`)
  logInfo(
    `${plural(plan.protectedCount, 'occurrence')} protected and left alone.`,
  )

  if (plan.excluded.length > 0) {
    logInfo(`Excluded: ${plan.excluded.join(', ')}.`)
  }

  if (citations > 0) {
    logWarn(
      `${plural(citations, 'file')} outside toolkit-owned folders still cite the old name. They are yours to change.`,
    )
  }
}

function toRecord(
  plan: RenamePlan,
  scope: Scope | undefined,
  citations: number,
  wrote: boolean | undefined,
): unknown {
  return {
    ...(scope === undefined ? {} : { scope }),
    wrote: wrote === true,
    files: plan.entries.length,
    renamed: plan.renamed,
    moves: plan.moves,
    protected: plan.protectedCount,
    excluded: plan.excluded,
    citations,
    paths: plan.entries.map((entry) => ({
      path: entry.path,
      ...(entry.movesTo === undefined ? {} : { movesTo: entry.movesTo }),
      renamed: entry.renamed,
    })),
  }
}

interface RecordsOptions {
  readonly json?: boolean
  readonly write?: boolean
  readonly root?: string
}

/**
 * Moves a project's session records to `.canon/` and repoints what cites them.
 * The ignore gate runs before planning, since landing ignored folders under an
 * unignored root would publish them in the next commit.
 */
async function runRecords(opts: RecordsOptions): Promise<number> {
  const root = opts.root ?? process.cwd()

  const gitignore = readGitignore(root)
  if (gitignore === undefined) {
    logError(
      `No .gitignore at ${root}, so the records cannot be moved somewhere they stay ignored.`,
    )
    return 1
  }

  if (!ignoresDestination(gitignore)) {
    logError(
      'This project does not ignore .canon/, and every record folder being moved is ignored where it stands.',
    )
    logError(
      'Run canon tooling sync --write to take the ignore entry, then run this again.',
    )
    return 1
  }

  const files = await listRepositoryFiles(root)
  if (files === undefined) {
    logError(`Could not list files under ${root}. Is it a git repository?`)
    return 1
  }

  // Filtered before the read, since records are the largest thing `readSources` awaits.
  const toSweep = files.filter((path) => !isRecordArtifact(path))
  const records = files.length - toSweep.length

  const plan = planRecordsMove(root, await readSources(root, toSweep))

  // stdout keeps the record clean, since `pipeOutput` frames the report to stderr.
  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(toRecordsRecord(plan, records, opts.write))}\n`,
    )
  }

  reportRecords(plan, records)

  if (plan.collisions.length > 0) {
    logError(
      `${plural(plan.collisions.length, 'destination')} already exist under .canon/. Merging two record folders is not a call this verb takes.`,
    )
    for (const path of plan.collisions) logError(`  ${path}`)
    return 1
  }

  if (plan.moves.length === 0 && plan.entries.length === 0) return 0

  if (!opts.write) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  const applied = await applyRecordsMove(root, plan)
  logStep(
    `Rewrote ${plural(applied.written, 'file')} and moved ${plural(applied.moved, 'folder')}.`,
  )

  // `failed` holds rejected writes too, so the line names a path, not a folder.
  if (applied.failed.length > 0) {
    logError(`Could not write ${plural(applied.failed.length, 'path')}.`)
    for (const path of applied.failed) logError(`  ${path}`)
    return 1
  }

  return 0
}

function readGitignore(root: string): string | undefined {
  try {
    return readFileSync(join(root, '.gitignore'), 'utf8')
  } catch {
    return undefined
  }
}

function reportRecords(plan: RecordsPlan, records: number): void {
  logInfo(`${plural(plan.moves.length, 'folder')} to move.`)
  for (const move of plan.moves) logInfo(`  ${move.from} -> ${move.to}`)
  logInfo(
    `${plural(plan.entries.length, 'file')} to change, ${plural(plan.rewritten, 'citation')} to rewrite.`,
  )
  if (plan.dropped > 0) {
    logInfo(
      `${plural(plan.dropped, 'ignore line')} dropped, already covered by .canon/.`,
    )
  }
  logInfo(`${plural(plan.kept, 'citation')} marked to keep the old root.`)

  // A count on its own line, since `excluded` is a hand-check list it would bury.
  if (records > 0) {
    logInfo(`${plural(records, 'file')} under a record root, left alone.`)
  }

  if (plan.excluded.length > 0) {
    logInfo(`${plural(plan.excluded.length, 'file')} excluded from the sweep.`)
  }

  // A list, since a coupled file is one an operator must open by hand.
  if (plan.coupled.length > 0) {
    logInfo(
      `${plural(plan.coupled.length, 'file')} couple to an excluded path:`,
    )
    for (const path of plan.coupled) logInfo(`  ${path}`)
  }

  // Named one by one, since a rewritten glob stops matching silently.
  if (plan.frontmatterGlobs.length > 0) {
    logInfo(
      `${plural(plan.frontmatterGlobs.length, 'file')} carry a frontmatter paths: glob left alone:`,
    )
    for (const entry of plan.frontmatterGlobs) {
      for (const line of entry.lines) {
        logInfo(`  ${entry.path}:${line.line}  ${excerpt(line.text)}`)
      }
    }
  }

  // Named one by one, since a rewritten boundary or tense judgment vanishes silently.
  if (plan.crossRepoCitations.length > 0) {
    logInfo(
      `${plural(plan.crossRepoCitations.length, 'file')} carry a citation into another repository, left alone:`,
    )
    for (const entry of plan.crossRepoCitations) {
      for (const line of entry.lines) {
        logInfo(`  ${entry.path}:${line.line}  ${excerpt(line.text)}`)
      }
    }
  }

  if (plan.datedCitations.length > 0) {
    logInfo(
      `${plural(plan.datedCitations.length, 'file')} carry a dated citation, left alone:`,
    )
    for (const entry of plan.datedCitations) {
      for (const line of entry.lines) {
        logInfo(`  ${entry.path}:${line.line}  ${excerpt(line.text)}`)
      }
    }
  }
}

function toRecordsRecord(
  plan: RecordsPlan,
  records: number,
  wrote: boolean | undefined,
): unknown {
  return {
    ok: plan.collisions.length === 0,
    wrote: wrote === true,
    moves: plan.moves,
    collisions: plan.collisions,
    files: plan.entries.length,
    rewritten: plan.rewritten,
    dropped: plan.dropped,
    kept: plan.kept,
    excluded: plan.excluded.length,
    coupled: plan.coupled,
    frontmatterGlobs: plan.frontmatterGlobs,
    crossRepoCitations: plan.crossRepoCitations,
    datedCitations: plan.datedCitations,
    globs: plan.globs,
    crossRepo: plan.crossRepo,
    dated: plan.dated,
    records,
    paths: plan.entries.map((entry) => ({
      path: entry.path,
      rewritten: entry.rewritten,
      dropped: entry.dropped,
    })),
  }
}

/**
 * Moves the tracked toolkit surfaces to `canon/` through `applyRename`, so
 * history follows each file. A destination already on disk refuses the whole
 * plan, since a per-file `mv` failure leaves the tree split across both roots.
 */
async function runSurfaceRoots(opts: SweepOptions): Promise<number> {
  const root = opts.root ?? process.cwd()

  const files = await listRepositoryFiles(root)
  if (files === undefined) {
    logError(`Could not list files under ${root}. Is it a git repository?`)
    return 1
  }

  const toSweep = files.filter((path) => !isRecordArtifact(path))
  const plan = planSurfaceRootsMove(await readSources(root, toSweep))
  const taken = plan.entries
    .map((entry) => entry.movesTo)
    .filter((to): to is string => to !== undefined)
    .filter((to) => existsSync(join(root, to)))

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(toSurfaceRootsRecord(plan, taken, opts.write))}\n`,
    )
  }

  reportSurfaceRoots(plan)

  if (taken.length > 0) {
    logError(
      `${plural(taken.length, 'destination')} already exist under canon/. Merging two copies of a surface is not a call this verb takes.`,
    )
    for (const path of taken) logError(`  ${path}`)
    return 1
  }

  if (plan.entries.length === 0) return 0

  if (!opts.write) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  const applied = await applyRename(root, {
    entries: plan.entries.map((entry) => ({
      path: entry.path,
      ...(entry.movesTo === undefined ? {} : { movesTo: entry.movesTo }),
      ...(entry.text === undefined ? {} : { text: entry.text }),
      renamed: entry.rewritten,
      protectedCount: entry.kept,
    })),
    excluded: plan.excluded,
    renamed: plan.rewritten,
    protectedCount: plan.kept,
    moves: plan.moves,
  })
  logStep(
    `Rewrote ${plural(applied.written, 'file')} and moved ${plural(applied.moved, 'file')}.`,
  )

  if (applied.failed.length > 0) {
    logError(`Could not move ${plural(applied.failed.length, 'path')}.`)
    for (const path of applied.failed) logError(`  ${path}`)
    return 1
  }

  return 0
}

function reportSurfaceRoots(plan: SurfaceRootsPlan): void {
  logInfo(`${plural(plan.moves, 'file')} to move.`)
  logInfo(
    `${plural(plan.entries.filter((entry) => entry.text !== undefined).length, 'file')} to change, ${plural(plan.rewritten, 'citation')} to rewrite.`,
  )
  logInfo(`${plural(plan.kept, 'citation')} marked to keep the old root.`)

  if (plan.excluded.length > 0) {
    logInfo(`${plural(plan.excluded.length, 'file')} excluded from the sweep:`)
    for (const path of plan.excluded) logInfo(`  ${path}`)
  }

  if (plan.coupled.length > 0) {
    logInfo(
      `${plural(plan.coupled.length, 'file')} couple to an excluded path:`,
    )
    for (const path of plan.coupled) logInfo(`  ${path}`)
  }

  for (const [label, held] of [
    ['a frontmatter paths: glob', plan.frontmatterGlobs],
    ['a citation into another repository', plan.crossRepoCitations],
    ['a dated citation', plan.datedCitations],
  ] as const) {
    if (held.length === 0) continue
    logInfo(`${plural(held.length, 'file')} carry ${label}, left alone:`)
    for (const entry of held) {
      for (const line of entry.lines) {
        logInfo(`  ${entry.path}:${line.line}  ${excerpt(line.text)}`)
      }
    }
  }
}

function toSurfaceRootsRecord(
  plan: SurfaceRootsPlan,
  collisions: readonly string[],
  wrote: boolean | undefined,
): unknown {
  return {
    ok: collisions.length === 0,
    wrote: wrote === true,
    moves: plan.moves,
    collisions,
    files: plan.entries.length,
    rewritten: plan.rewritten,
    kept: plan.kept,
    excluded: plan.excluded,
    coupled: plan.coupled,
    frontmatterGlobs: plan.frontmatterGlobs,
    crossRepoCitations: plan.crossRepoCitations,
    datedCitations: plan.datedCitations,
    globs: plan.globs,
    crossRepo: plan.crossRepo,
    dated: plan.dated,
    paths: plan.entries.map((entry) => ({
      path: entry.path,
      ...(entry.movesTo === undefined ? {} : { movesTo: entry.movesTo }),
      rewritten: entry.rewritten,
    })),
  }
}

interface RecordTreeOptions {
  readonly json?: boolean
  readonly write?: boolean
  readonly root?: string
}

/**
 * Repoints old-root citations inside the gitignored record tree, which the
 * sibling sweep never reaches, scoped to folders a session still follows a
 * path into. No ignore gate, since nothing moves.
 */
async function runRecordTree(opts: RecordTreeOptions): Promise<number> {
  const root = opts.root ?? process.cwd()

  const walk = await walkRecordTree(root)
  const plan = planRecordTree(
    await readRecordTree(root, walk.files),
    walk.excluded,
    walk.skipped,
  )

  // stdout keeps the record clean, since `pipeOutput` frames the report to stderr.
  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(toRecordTreeRecord(plan, walk.files.length, opts.write))}\n`,
    )
  }

  reportRecordTree(plan, walk.files.length)

  if (plan.entries.length === 0) return 0

  if (!opts.write) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  const applied = await applyRecordTree(root, plan)
  logStep(`Rewrote ${plural(applied.written, 'file')}.`)

  if (applied.failed.length > 0) {
    logError(`Could not write ${plural(applied.failed.length, 'file')}.`)
    for (const path of applied.failed) logError(`  ${path}`)
    return 1
  }

  return 0
}

/** How much of a citation's line the report prints before it wraps. */
const LINE_WIDTH = 160

function excerpt(text: string): string {
  return text.length <= LINE_WIDTH ? text : `${text.slice(0, LINE_WIDTH)}…`
}

/**
 * Names every citation with its line, since the record tree is untracked and
 * a wrong rewrite has no undo, so a bare count gives a reader nothing to judge.
 * The excluded corpora are counted alone, being thousands of unchecked files.
 */
function reportRecordTree(plan: RecordTreePlan, swept: number): void {
  logInfo(`${plural(swept, 'file')} in the live record surface.`)
  logInfo(
    `${plural(plan.entries.length, 'file')} to change, ${plural(plan.rewritten, 'citation')} to rewrite.`,
  )

  for (const entry of plan.entries) {
    for (const line of entry.lines) {
      logInfo(`  ${entry.path}:${line.line}  ${excerpt(line.text)}`)
    }
  }

  logInfo(`${plural(plan.kept, 'citation')} marked to keep the old root.`)

  for (const corpus of plan.excluded) {
    logInfo(`  ${corpus.path}: ${plural(corpus.files, 'file')}, left alone.`)
  }

  for (const path of plan.skipped) {
    logInfo(`  ${path}: a git object store, skipped by name.`)
  }
}

function toRecordTreeRecord(
  plan: RecordTreePlan,
  swept: number,
  wrote: boolean | undefined,
): unknown {
  return {
    ok: true,
    wrote: wrote === true,
    swept,
    files: plan.entries.length,
    rewritten: plan.rewritten,
    kept: plan.kept,
    excluded: plan.excluded,
    skipped: plan.skipped,
    paths: plan.entries.map((entry) => ({
      path: entry.path,
      rewritten: entry.rewritten,
      lines: entry.lines,
    })),
  }
}

interface ScratchEvidenceOptions {
  readonly json?: boolean
  readonly write?: boolean
  readonly root?: string
}

/**
 * Moves the nine cited-and-unwritten folders under `.canon/tmp/` to
 * `.canon/evidence/`, and repoints the citations that name them,
 * archives included.
 */
async function runScratchEvidence(
  opts: ScratchEvidenceOptions,
): Promise<number> {
  const root = opts.root ?? process.cwd()

  const files = await walkScratchEvidenceCorpus(root)
  const sources = await readScratchEvidenceCorpus(files)
  const plan = planScratchEvidence(root, sources)

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(toScratchEvidenceRecord(plan, opts.write))}\n`,
    )
  }

  reportScratchEvidence(plan)

  if (plan.collisions.length > 0) {
    logError(
      `${plural(plan.collisions.length, 'destination')} already occupied. Neither side moved.`,
    )
    for (const collision of plan.collisions) logError(`  ${collision}`)
  }

  if (plan.moves.length === 0 && plan.entries.length === 0) {
    return plan.collisions.length > 0 ? 1 : 0
  }

  if (!opts.write) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  const applied = await applyScratchEvidence(plan)
  logStep(
    `Moved ${plural(applied.moved, 'folder')} and rewrote ${plural(applied.written, 'file')}.`,
  )

  if (applied.failed.length > 0) {
    logError(`Could not write ${plural(applied.failed.length, 'file')}.`)
    for (const path of applied.failed) logError(`  ${path}`)
    return 1
  }

  return plan.collisions.length > 0 ? 1 : 0
}

function reportScratchEvidence(plan: ScratchEvidencePlan): void {
  logInfo(`${plural(plan.moves.length, 'folder')} to move.`)
  for (const move of plan.moves) {
    logInfo(`  ${move.from} -> ${move.to}`)
  }

  logInfo(
    `${plural(plan.entries.length, 'file')} to change, ${plural(plan.rewritten, 'citation')} to rewrite.`,
  )
  for (const entry of plan.entries) {
    logInfo(`  ${entry.path}: ${plural(entry.rewritten, 'citation')}`)
  }
}

function toScratchEvidenceRecord(
  plan: ScratchEvidencePlan,
  wrote: boolean | undefined,
): unknown {
  return {
    ok: true,
    wrote: wrote === true,
    moves: plan.moves,
    collisions: plan.collisions,
    files: plan.entries.length,
    rewritten: plan.rewritten,
    paths: plan.entries.map((entry) => ({
      path: entry.path,
      rewritten: entry.rewritten,
    })),
  }
}

interface RecordLayoutOptions {
  readonly json?: boolean
  readonly write?: boolean
  readonly root?: string
}

/**
 * Moves every row of `RECORD_LAYOUT_MOVES` out of `.canon/memory/` and
 * `.canon/review/` into its own folder, then repoints the citations to them.
 */
async function runRecordLayout(opts: RecordLayoutOptions): Promise<number> {
  const root = opts.root ?? process.cwd()

  const files = await walkRecordLayoutCorpus(root)
  const sources = await readRecordLayoutCorpus(files)
  const plan = planRecordLayout(root, sources)

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(toRecordLayoutRecord(plan, opts.write))}\n`,
    )
  }

  reportRecordLayout(plan)

  if (plan.collisions.length > 0) {
    logError(
      `${plural(plan.collisions.length, 'destination')} already occupied. Neither side moved.`,
    )
    for (const collision of plan.collisions) logError(`  ${collision}`)
  }

  if (plan.moves.length === 0 && plan.entries.length === 0) {
    return plan.collisions.length > 0 ? 1 : 0
  }

  if (!opts.write) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  const applied = await applyRecordLayout(plan)
  logStep(
    `Moved ${plural(applied.moved, 'path')} and rewrote ${plural(applied.written, 'file')}.`,
  )

  if (applied.failed.length > 0) {
    logError(`Could not write ${plural(applied.failed.length, 'file')}.`)
    for (const path of applied.failed) logError(`  ${path}`)
    return 1
  }

  return plan.collisions.length > 0 ? 1 : 0
}

function reportRecordLayout(plan: RecordLayoutPlan): void {
  logInfo(`${plural(plan.moves.length, 'path')} to move.`)
  for (const move of plan.moves) {
    const label = move.classified === undefined ? '' : ` (${move.classified})`
    logInfo(`  ${move.from} -> ${move.to}${label}`)
  }

  logInfo(
    `${plural(plan.entries.length, 'file')} to change, ${plural(plan.rewritten, 'citation')} to rewrite.`,
  )
  for (const entry of plan.entries) {
    logInfo(`  ${entry.path}: ${plural(entry.rewritten, 'citation')}`)
  }

  if (plan.strays.length > 0) {
    logWarn(
      `${plural(plan.strays.length, 'stray receipt')} at the flat review/ root. Not moved, move by hand into memory/review/.`,
    )
    for (const stray of plan.strays) logWarn(`  ${stray}`)
  }
}

function toRecordLayoutRecord(
  plan: RecordLayoutPlan,
  wrote: boolean | undefined,
): unknown {
  return {
    ok: true,
    wrote: wrote === true,
    moves: plan.moves.map((move) => ({
      from: move.from,
      to: move.to,
      ...(move.classified === undefined ? {} : { classified: move.classified }),
    })),
    collisions: plan.collisions,
    files: plan.entries.length,
    rewritten: plan.rewritten,
    strays: plan.strays,
    paths: plan.entries.map((entry) => ({
      path: entry.path,
      rewritten: entry.rewritten,
    })),
  }
}

interface BacklogFolderOptions {
  readonly json?: boolean
  readonly write?: boolean
  readonly root?: string
}

/** Moves each task a `backlog.md` lists into `.canon/tasks/backlog/`, then deletes the list. */
async function runBacklogFolder(opts: BacklogFolderOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const read = await planBacklogFolder(root)
  const applied =
    opts.write && read.refusals.length === 0
      ? await applyBacklogFolder(root)
      : undefined
  // A write reads the list again under the lock, and that plan is the one it ran.
  const plan = applied?.plan ?? read

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(toBacklogFolderRecord(plan, applied))}\n`,
    )
  }

  if (!plan.pending) {
    logInfo('No .canon/tasks/backlog.md, so there is nothing to move.')
    return 0
  }

  logInfo(`${plural(plan.moves.length, 'task')} to park in a file of its own.`)
  for (const { stem, note } of plan.moves) {
    logInfo(`  ${stem}${note ? `, keeping its note: ${note}` : ''}`)
  }

  if (plan.refusals.length > 0) {
    logError(
      `${plural(plan.refusals.length, 'line')} in backlog.md cannot move, so nothing will.`,
    )
    for (const { line, message } of plan.refusals) {
      logError(`  "${line}" ${message}`)
    }
    return 1
  }

  if (!applied) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  if (!applied.ok) {
    logError(`${applied.message} Run this again to finish.`)
    return 1
  }
  logStep(`Moved ${plural(applied.moved, 'task')} and deleted backlog.md.`)

  if (applied.failed.length > 0) {
    logError(
      `${plural(applied.failed.length, 'file')} still links a task's old folder.`,
    )
    for (const { file, message } of applied.failed) {
      logError(`  ${file}: ${message}`)
    }
    return 1
  }

  return 0
}

function toBacklogFolderRecord(
  plan: BacklogFolderPlan,
  applied: BacklogFolderResult | undefined,
): unknown {
  const isRefused = plan.refusals.length > 0
  return {
    ok: !isRefused && applied?.ok !== false,
    // A write that stopped after its checks may have moved some tasks.
    wrote: applied?.plan?.pending === true && !isRefused,
    moves: plan.moves.map(({ stem, note }) => ({
      task: stem,
      note: note ?? null,
    })),
    refusals: plan.refusals,
  }
}

interface RuleLayoutOptions {
  readonly json?: boolean
  readonly write?: boolean
  readonly root?: string
}

/**
 * Moves a target's flat `.claude/rules/<subdir>/` onto
 * `.claude/rules/canon/<subdir>/`. No ignore gate, unlike `runRecords`, since an
 * installed rule is tracked and moving it publishes nothing new.
 */
async function runRuleLayout(opts: RuleLayoutOptions): Promise<number> {
  const root = opts.root ?? process.cwd()

  const mismatch = checkoutMismatchWarning(process.cwd())
  if (mismatch !== undefined) logWarn(mismatch)

  const files = await walkFlatRules(root)
  const hashes = stampedHashes(readStamp(root), 'governance')
  const catalog = new Set(indexSourceRules(PROJECT_ROOT).keys())
  const plan = planRuleLayout(root, files, hashes, catalog)

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(toRuleLayoutRecord(plan, opts.write))}\n`,
    )
  }

  reportRuleLayout(plan)

  if (plan.collisions.length > 0) {
    logError(
      `${plural(plan.collisions.length, 'file')} collide with an existing canon/ copy carrying different bytes. Neither side moved.`,
    )
    for (const collision of plan.collisions) {
      logError(`  ${collision.path} -> ${collision.destination}`)
    }
  }

  if (plan.moves.length === 0 && plan.duplicates.length === 0) {
    return plan.collisions.length > 0 ? 1 : 0
  }

  if (!opts.write) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  const applied = await applyRuleLayout(root, plan, PROJECT_ROOT)
  logStep(
    `Moved ${plural(applied.moved, 'file')} and deleted ${plural(applied.deleted, 'duplicate')}.`,
  )

  if (applied.failed.length > 0) {
    logError(`Could not move ${plural(applied.failed.length, 'file')}.`)
    for (const path of applied.failed) logError(`  ${path}`)
    return 1
  }

  return plan.collisions.length > 0 ? 1 : 0
}

function reportRuleLayout(plan: RuleLayoutPlan): void {
  logInfo(`${plural(plan.moves.length, 'file')} to move.`)
  for (const move of plan.moves) {
    logInfo(`  ${move.from} -> ${move.to} (${move.status})`)
  }

  if (plan.duplicates.length > 0) {
    logInfo(
      `${plural(plan.duplicates.length, 'file')} already duplicated at their destination, to delete.`,
    )
    for (const duplicate of plan.duplicates) logInfo(`  ${duplicate.path}`)
  }

  if (plan.unclaimed.length > 0) {
    logWarn(
      `${plural(plan.unclaimed.length, 'file')} neither the stamp nor the current catalog can vouch for. Left in place.`,
    )
    for (const path of plan.unclaimed) logWarn(`  ${path}`)
  }
}

function toRuleLayoutRecord(
  plan: RuleLayoutPlan,
  wrote: boolean | undefined,
): unknown {
  return {
    ok: plan.collisions.length === 0,
    wrote: wrote === true,
    moves: plan.moves,
    duplicates: plan.duplicates,
    collisions: plan.collisions,
    unclaimed: plan.unclaimed,
  }
}

interface SessionDefaultsOptions {
  readonly json?: boolean
  readonly write?: boolean
  readonly root?: string
}

/**
 * Adds the seeded session defaults to a target settings file that predates
 * them. A missing file is nothing to do, since `canon claude init` seeds the
 * whole file with the defaults already in it.
 */
async function runSessionDefaults(
  opts: SessionDefaultsOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())

  const mismatch = checkoutMismatchWarning(process.cwd())
  if (mismatch !== undefined) logWarn(mismatch)

  const read = await readSessionDefaults(root, PROJECT_ROOT)

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(toSessionDefaultsRecord(read, opts.write))}\n`,
    )
  }

  if (read.kind === 'refused') {
    logError(read.reason)
    return 1
  }

  if (read.kind === 'absent') {
    logInfo(`No ${read.path}, so there is nothing to migrate.`)
    return 0
  }

  for (const key of read.plan.keys) {
    if (key.changed) logAdd(key.label)
    else logInfo(key.label)
  }

  if (!read.plan.changed) {
    logInfo('Session defaults already present.')
    return 0
  }

  if (!opts.write) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  await applySessionDefaults(read)
  logStep(`Wrote ${read.path}.`)
  return 0
}

function toSessionDefaultsRecord(
  read: SessionDefaultsRead,
  wrote: boolean | undefined,
): unknown {
  if (read.kind === 'refused') {
    return { ok: false, wrote: false, reason: read.reason }
  }
  if (read.kind === 'absent') {
    return { ok: true, wrote: false, path: read.path, keys: [] }
  }
  return {
    ok: true,
    wrote: wrote === true && read.plan.changed,
    path: read.path,
    keys: read.plan.keys,
  }
}

interface AppConfigOptions {
  readonly json?: boolean
  readonly write?: boolean
  readonly root?: string
}

/**
 * Moves the old app config files into `canon/config/app.toml`. It runs in the
 * toolkit too, since the toolkit keeps its own painted globs there.
 */
async function runAppConfig(opts: AppConfigOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())

  const mismatch = checkoutMismatchWarning(process.cwd())
  if (mismatch !== undefined) logWarn(mismatch)

  const plan = planAppConfig(root)
  const citations =
    plan.kind === 'planned' && plan.moves.length > 0
      ? await scanAppConfigCitations(root)
      : []
  const write = opts.write === true && plan.kind === 'planned'

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(
        plan.kind === 'refused'
          ? {
              ok: false,
              wrote: false,
              reason: plan.reason,
              message: plan.message,
            }
          : {
              ok: true,
              wrote: write && plan.moves.length > 0,
              path: APP_CONFIG_REL,
              moves: plan.moves,
              citations: citations ?? null,
            },
      )}\n`,
    )
  }

  if (plan.kind === 'refused') {
    logError(plan.message)
    return 1
  }

  if (plan.moves.length === 0) {
    logInfo('No old app config file, so there is nothing to move.')
    return 0
  }

  for (const move of plan.moves) {
    logAdd(`[${move.table}] from ${move.from}`)
  }
  if (citations === undefined) {
    logWarn(
      'Git could not be read, so no citation of the old files was looked for.',
    )
  } else if (citations.length > 0) {
    logWarn(
      `${plural(citations.length, 'tracked line')} still name an old file. Reword each by hand:`,
    )
    for (const citation of citations) {
      logInfo(`${citation.path}:${citation.line}`)
    }
  }

  if (!write) {
    logWarn('Nothing was written. Pass --write to apply this plan.')
    return 2
  }

  applyAppConfig(root, plan)
  logStep(
    `Wrote ${APP_CONFIG_REL} and removed ${plural(plan.moves.length, 'old file')}.`,
  )
  return 0
}

interface StatusOptions {
  readonly json?: boolean
  readonly root?: string
}

/**
 * Lists every migration a project still needs by running each subcommand's own
 * dry run, so it reads the contract they share and writes nothing.
 */
async function runStatus(opts: StatusOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())

  const mismatch = checkoutMismatchWarning(process.cwd())
  if (mismatch !== undefined) logWarn(mismatch)

  const report = await readMigrationStatus(cliRunner(root), root)

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({ ok: report.refused === 0, ...report })}\n`,
    )
  }

  for (const entry of report.migrations) {
    if (entry.state === 'pending') logInfo(`Pending: ${entry.verb}`)
    if (entry.state === 'refused') {
      logError(`Refused: ${entry.verb}: ${entry.reason ?? 'no reason given'}`)
    }
  }

  for (const caller of report.retiredCallers) {
    logWarn(
      `Retired: ${caller.verb} at ${caller.file}:${caller.line}, retired in v${caller.release}, moved to ${caller.movedTo}`,
    )
  }

  if (report.pending === 0 && report.refused === 0) {
    logInfo('No migration is pending.')
  }

  return statusExitCode(report)
}

export function register(program: Command): void {
  const migrate = program
    .command('migrate')
    .description('Move a project off a retired name or layout')
    .helpOption('-h, --help', 'Show this help message')

  migrate
    .command('records')
    .description('Move the gitignored session records to .canon/')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  nothing to move, or --write applied the whole plan',
        '  1  refused, or a move failed',
        '  2  a plan exists and --write was not passed',
        '',
        'The project has to ignore .canon/ before anything moves. Every folder',
        'this relocates is ignored where it stands, and landing one under a root',
        'the project tracks publishes the memory pen into the next commit.',
        '',
        'A line carrying canon-keep-record-root, or the nearest non-blank line',
        'below it, keeps the old root. Prose that dates a decision needs it; a',
        'live path does not.',
        '',
        'A rule frontmatter paths: glob naming a moved root is reported and left',
        'alone rather than rewritten, since a rewritten glob stops matching',
        'silently. No marker is needed; the YAML shape is enough.',
        '',
        'A citation shaped like a path into another repository, or one sitting',
        'inside a dated paragraph, is reported and left alone rather than',
        'rewritten. The first is an ownership judgment and the second a tense',
        'one, neither of which a regular expression makes reliably.',
        '',
        'The records themselves are never swept. Everything under .canon/ and',
        'every .claude/ record folder is left alone and reported as a count, so',
        'a run after the ignore entries collapse touches the same files as one',
        'before it.',
        '',
        'Examples:',
        '  canon migrate records',
        '  canon migrate records --write',
        '  canon migrate records --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: RecordsOptions) => {
      process.exitCode = await runRecords(opts)
    })

  migrate
    .command('surface-roots')
    .description('Move the tracked toolkit surfaces to canon/')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  nothing to move, or --write applied the whole plan',
        '  1  refused, or a move failed',
        '  2  a plan exists and --write was not passed',
        '',
        'Moves canon/context/, canon/wireframes/, and the ARCHITECTURE.md,',
        'REQUIREMENTS.md, and DESIGN.md documents to canon/ with git mv, and',
        'rewrites every tracked citation of them. .claude/canon/, rules/,',
        'skills/, hooks/, and settings.json stay where the vendor reads them.',
        '',
        'A line carrying canon-keep-surface-root, or the nearest non-blank line',
        'above it, keeps the old root. A frontmatter paths: glob, a citation',
        'into another repository, and one inside a dated paragraph are reported',
        'and left alone rather than rewritten.',
        '',
        'Examples:',
        '  canon migrate surface-roots',
        '  canon migrate surface-roots --write',
        '  canon migrate surface-roots --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: SweepOptions) => {
      process.exitCode = await runSurfaceRoots(opts)
    })

  migrate
    .command('record-tree')
    .description('Repoint old-root citations inside the records themselves')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Run this after canon migrate records. That verb sweeps a git listing,',
        'so it reaches every tracked file and none of the records, which are',
        'gitignored by construction. This one walks the new root itself.',
        '',
        'Scope: diagrams, memory, plans, proposals, review, tasks, and teach,',
        'each minus its own archive subtree. The closed trails under groundwork',
        'and intake, the scratch folder, and the backup history are reported as',
        'counts and never rewritten, since a path inside a closed trail is part',
        'of a sentence about work that already ended.',
        '',
        'Exit codes:',
        '  0  nothing to rewrite, or --write applied the whole plan',
        '  1  a write failed',
        '  2  a plan exists and --write was not passed',
        '',
        'Every citation is reported with its file, its line, and the line text.',
        'The records are untracked and unbacked, so a wrong rewrite has no undo',
        'and the report is what a reader judges before passing --write.',
        '',
        'A line carrying canon-keep-record-root, or the nearest non-blank line',
        'below it, keeps the old root. Prose that dates a decision needs it; a',
        'live path does not.',
        '',
        'Examples:',
        '  canon migrate record-tree',
        '  canon migrate record-tree --write',
        '  canon migrate record-tree --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: RecordTreeOptions) => {
      process.exitCode = await runRecordTree(opts)
    })

  migrate
    .command('scratch-evidence')
    .description('Promote cited measurement folders out of tmp into evidence')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Moves nine folders cited as measurement evidence from .canon/tmp/ to',
        '.canon/evidence/<nn>-<folder>/, numbered by first appearance, and',
        'repoints every citation that names one, live or archived.',
        '',
        'A promoted folder is one a durable record cites and no source file',
        'under claude/, scripts/, src/, or governance/ names by',
        'path. A folder a script still writes into stays in scratch, since',
        'moving it needs a code change first.',
        '',
        'Exit codes:',
        '  0  nothing to move, or --write applied the whole plan',
        '  1  a write failed, or an unresolved collision remains',
        '  2  a plan exists and --write was not passed',
        '',
        'Examples:',
        '  canon migrate scratch-evidence',
        '  canon migrate scratch-evidence --write',
        '  canon migrate scratch-evidence --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: ScratchEvidenceOptions) => {
      process.exitCode = await runScratchEvidence(opts)
    })

  migrate
    .command('record-layout')
    .description('Move record folders to their batch layout')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Moves review receipts from .canon/review/memory/ to',
        '.canon/memory/review/, and retired entries from',
        '.canon/tmp/memory-archive/ to .canon/memory/archive/, backed for',
        'the first time.',
        '',
        'Leaves .canon/review/ holding only reviews:',
        '  review/feedback/                -> feedback/',
        '  review/{design,board,slides,diagrams}/ -> tmp/render/<kind>/',
        '  review/references/              -> picks/references/',
        '  review/branch/review-<slug>.md  -> review/branch-<slug>.md',
        '  review/ui-checklist-<slug>.md   -> tmp/handoff/ui-checklist/<slug>.md',
        '  review/evidence/<slug>/         -> picks/<slug>/ or evidence/<nn>-<slug>/',
        '',
        'An evidence folder is a pick when it directly holds an arm-<id>',
        'capture or a design-handoff.md, and evidence otherwise. Evidence',
        'folders are numbered by the oldest file each holds, continuing past',
        'any ordinal evidence/ already carries. The dry run labels every',
        'derived destination, so check the split before passing --write.',
        '',
        'Moves the design board to the folder Frameboard names:',
        '  canvas/                         -> board/',
        '',
        'Stop a frameboard serve on canvas/ before --write. A project holding',
        'both folders gets a collision.',
        '',
        'A citation reaching into a moved folder or naming a moved file is',
        'repointed, live or archived. A bare mention of an emptied folder, such',
        'as review/evidence/ with no slug, matches no row and stays as written.',
        '',
        'A receipt sitting at the flat review/ root, the shape memory-review',
        'wrote before review/memory/ existed, is reported rather than moved.',
        '',
        'Exit codes:',
        '  0  nothing to move, or --write applied the whole plan',
        '  1  a write failed, or an unresolved collision remains',
        '  2  a plan exists and --write was not passed',
        '',
        'Examples:',
        '  canon migrate record-layout',
        '  canon migrate record-layout --write',
        '  canon migrate record-layout --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: RecordLayoutOptions) => {
      process.exitCode = await runRecordLayout(opts)
    })

  migrate
    .command('backlog-folder')
    .description('Move each parked task into .canon/tasks/backlog/')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Moves each task .canon/tasks/backlog.md lists into a file of its own',
        'under .canon/tasks/backlog/, fixes the links in it and to it, and',
        'generates the index.md there. The list is deleted last.',
        '',
        "Words a line holds beside its link land under the task's ## Findings",
        'as a `Backlog note` dated the day of the move.',
        '',
        'The board folder is ignored by git, so read the report before --write.',
        'A run that stopped partway is finished by running it again.',
        '',
        'These lines stop the whole move, and nothing is written:',
        '  a line naming no task file',
        '  a line naming a task that also holds a row in priority.md',
        '  text no task can take, being a bullet with no link or added prose',
        '',
        'Exit codes:',
        '  0  no backlog.md, or --write applied the whole plan',
        '  1  a line was refused, or a write failed',
        '  2  a plan exists and --write was not passed',
        '',
        'Examples:',
        '  canon migrate backlog-folder',
        '  canon migrate backlog-folder --write',
        '  canon migrate backlog-folder --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: BacklogFolderOptions) => {
      process.exitCode = await runBacklogFolder(opts)
    })

  migrate
    .command('rename')
    .description('Rewrite every unprotected aitk token to canon')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .option('--scope <scope>', `What to rewrite: ${SCOPES.join(', ')}`, 'self')
    .addHelpText(
      'after',
      [
        '',
        'Scopes:',
        '  self    every tracked file, for the toolkit repository itself',
        '  target  toolkit-owned folders only, reporting the rest as citations',
        '',
        'Exit codes:',
        '  0  nothing to rewrite, or --write applied the whole plan',
        '  1  refused, or a move failed',
        '  2  a plan exists and --write was not passed',
        '',
        'The changelog is never rewritten. Its entries record what shipped',
        'under the old name, and GitHub redirects the links they carry.',
        'aitk-sandbox, the old name of erclx/canon-sandbox, is left alone.',
        '',
        'Examples:',
        '  canon migrate rename',
        '  canon migrate rename --write',
        '  canon migrate rename --scope target --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: RenameOptions) => {
      process.exitCode = await runRename(opts)
    })

  migrate
    .command('skill-names')
    .description('Move the prefixed skill folders onto their two-word names')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        `Rewrites ${Object.keys(SKILL_NAME_MAP).length} skill names and moves the folders that carry them.`,
        `It also carries ${Object.keys(SKILL_CITATION_MAP).length} namespaced-only rows for a skill renamed from a single word.`,
        'The seven draft- skills move onto verb-first names, such as',
        // The old spellings below are the rename itself. canon-keep-retired
        'draft-doc to write-doc and draft-slides to make-deck, and a',
        'pointer left under each old name is never moved. Four skills then',
        'moved into the family their job belongs to, such as',
        // canon-keep-retired
        'ux-audit to ui-audit and pick-by-eye to design-pick. Seven took',
        'a name for the job they do, such as',
        // canon-keep-retired
        'plan-feature to plan-change and create-skill to write-skill.',
        'It takes no scope. The skill folders it moves are authored in the',
        'toolkit and no target holds a copy of that catalog, so in a target it',
        'rewrites citations of a renamed skill and moves nothing.',
        '',
        'Exit codes:',
        '  0  nothing to rewrite, or --write applied the whole plan',
        '  1  refused, or a move failed',
        '  2  a plan exists and --write was not passed',
        '',
        'The changelog is never rewritten, and neither is an eval transcript.',
        'Each records what shipped or what a session ran under the name that',
        'was current then.',
        '',
        'Examples:',
        '  canon migrate skill-names',
        '  canon migrate skill-names --write',
        '  canon migrate skill-names --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: SweepOptions) => {
      process.exitCode = await runSkillNames(opts)
    })

  migrate
    .command('rule-layout')
    .description('Move installed rules from the flat layout onto canon/')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Moves .claude/rules/<subdir>/<rule>.md to',
        '.claude/rules/canon/<subdir>/<rule>.md. A file is never overwritten:',
        'this verb only relocates a rule, even one classified as edited.',
        '',
        'Classification: clean when the target stamp still hashes to the',
        'installed content, edited when it does not, and unclaimed when',
        'neither the stamp nor the current rule catalog can vouch for the',
        'name. An unclaimed file is reported and never moved.',
        '',
        'A destination already holding the same bytes marks the flat file a',
        'duplicate, which --write deletes rather than moves. A destination',
        'holding different bytes is a collision: neither file is touched,',
        'it is reported by name, and every other planned move still applies.',
        '',
        'Exit codes:',
        '  0  nothing to move, or --write applied the whole plan clean',
        '  1  a move failed, or an unresolved collision remains',
        '  2  a plan exists and --write was not passed',
        '',
        'Examples:',
        '  canon migrate rule-layout',
        '  canon migrate rule-layout --write',
        '  canon migrate rule-layout --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: RuleLayoutOptions) => {
      process.exitCode = await runRuleLayout(opts)
    })

  migrate
    .command('session-defaults')
    .description('Add the seeded session defaults to a target settings file')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Adds Agent, Task, Bash(gh pr merge:*), and the REST merge form',
        'Bash(gh api *pulls/*/merge*) to permissions.deny in',
        '.claude/settings.json, so an agent reaches a merge only through canon',
        'pr merge. Each list gains only the entries it lacks, in its own order.',
        'autoMemoryEnabled is set to false only when the key is absent, and an',
        'existing value is never changed.',
        '',
        'No entry is ever removed. A file still asking before or denying canon',
        'pr merge keeps that entry, and canon claude sync names it with the',
        'hand removal, since an ask prompts on every merge and a deny blocks',
        'one the operator named.',
        '',
        'Adds the two exact git push --force-with-lease forms and the verbs a',
        'UI pass runs to permissions.allow: canon drive and canon pr head,',
        'checks, evidence, local, drive-copy, frames, tick, and lift. It adds',
        'canon pr review-copy too, which a code review runs, and asks on its',
        '--head, which clears the outside-author check. canon browser gets',
        'no allow entry. The deny list gains a browser install in any session',
        'form and canon pr frames --drop and --prune, which a deny',
        'keeps ahead of the frames allow. An allow entry is never removed.',
        '',
        'Wires no hook, since the canon plugin runs the session checks. The',
        'write inserts text in place, so every line it does not add stays as',
        'written.',
        '',
        'A missing settings file is nothing to do. A file that is not valid',
        'JSON, or whose permissions, deny, allow, ask, hooks, or a seeded event has',
        'an unexpected shape, is refused by name and never partly written.',
        '',
        'Exit codes:',
        '  0  nothing to add, or --write applied the plan',
        '  1  refused: the toolkit root, or an unreadable settings file',
        '  2  a plan exists and --write was not passed',
        '',
        'Examples:',
        '  canon migrate session-defaults',
        '  canon migrate session-defaults --write',
        '  canon migrate session-defaults --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: SessionDefaultsOptions) => {
      process.exitCode = await runSessionDefaults(opts)
    })

  migrate
    .command('app-config')
    .description('Move the app config files into canon/config/app.toml')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--write', 'Apply the plan rather than reporting it')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Moves each old file under canon/config/ into its table of app.toml,',
        'in this order:',
        '  app-drive.toml       [drive], its [targets.<name>] tables becoming',
        '                       [drive.targets.<name>]',
        '  preview.json         [preview]',
        '  local.toml           [health], with health becoming paths',
        '  painted.json         [painted], with painted, unpainted, and',
        '                       reelInputs becoming paths, exclude, and',
        '                       reel-inputs',
        '  device-classes.toml  [device-classes], as written',
        '',
        'A TOML file moves as text, so its comments stay beside their keys, and',
        'a JSON file is written as TOML. An existing app.toml keeps its text,',
        'and the new tables follow it. Each moved table is read back and',
        'compared with what its old file reads as before anything is written,',
        'and --write then removes the old files.',
        '',
        'The move rewrites no citation. It lists each tracked line naming an',
        'old file, since a citation usually names a key or a shape the move',
        'changes and needs a person to reword it. The readers still fall back',
        'to an old file a project has not moved.',
        '',
        'Refuses, writing nothing, when app.toml or an old file does not',
        'parse, when app.toml already holds a table whose old file still',
        'exists, when a JSON value has no TOML form, or when a moved table would',
        'read differently.',
        '',
        'Exit codes:',
        '  0  nothing to move, or --write applied the plan',
        '  1  refused: a file that does not parse, a table held twice, a',
        '     value TOML cannot hold, or a read-back that differs',
        '  2  a plan exists and --write was not passed',
        '',
        'Examples:',
        '  canon migrate app-config',
        '  canon migrate app-config --write',
        '  canon migrate app-config --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: AppConfigOptions) => {
      process.exitCode = await runAppConfig(opts)
    })

  migrate
    .command('status')
    .description('List every migration a project still needs, in run order')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--root <path>',
      'Project root, defaulting to the working directory',
    )
    .addHelpText(
      'after',
      [
        '',
        'Runs each migrate subcommand as a dry run and sorts it by its exit',
        'code, in the order a project runs them, records first. It passes',
        'no --write and writes nothing. A migration is pending or not, with',
        "the subcommand's own record attached, since the records share no",
        'count field.',
        '',
        "Each dry run reads today's tree, so a clean entry can turn pending",
        'once an earlier one is applied. Run status again after each --write.',
        '',
        'Exit codes:',
        '  0  no migration is pending',
        '  1  a subcommand refused, which outranks a pending plan',
        '  2  at least one migration is pending',
        '',
        'Examples:',
        '  canon migrate status',
        '  canon migrate status --json',
        '  canon migrate status --root ../project',
        '',
      ].join('\n'),
    )
    .action(async (opts: StatusOptions) => {
      process.exitCode = await runStatus(opts)
    })
}
