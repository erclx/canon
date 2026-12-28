import { createInterface } from 'node:readline'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { formatBytes } from '@/records/size'
import { readRetryNotice } from '@/version/install-retry'

/**
 * One child `canon` call. Each step runs as its own process rather than
 * in-process, so the plugin update after a reinstall runs the binary the
 * upgrade just installed, and every verb keeps its own gates.
 */
export interface StepCall {
  readonly args: readonly string[]
  readonly cwd: string
  readonly env: Record<string, string>
  /** Called per stderr line while the child runs, for a step that can outlast a silent wait. */
  readonly onStderrLine?: (line: string) => void
}

export interface StepResult {
  readonly stdout: string
  readonly exitCode: number
}

export type StepRunner = (call: StepCall) => Promise<StepResult>

export interface PostMergeInput {
  /** The main worktree root, where the board and the records live. */
  readonly root: string
  /** The worktree the pull happened in, which the reclaim refuses to remove. */
  readonly cwd: string
  readonly subjects: readonly string[]
  /** Read for the `CANON_SKIP_*` switches. */
  readonly env: Readonly<Record<string, string | undefined>>
  readonly run: StepRunner
  readonly write: (text: string) => void
}

/**
 * The child verb each step runs, in run order. The command's help lists these
 * and the landing page reads that help to say what a merge does, so the
 * figure follows the steps this module actually runs.
 */
export const STEP_VERBS = {
  archive: ['tasks', 'archive'],
  push: ['records', 'push'],
  scratch: ['records', 'prune-tmp'],
  members: ['worktrees', 'retire-members'],
  reclaim: ['worktrees', 'reclaim'],
  upgrade: ['upgrade'],
  pluginUpdate: ['claude', 'plugin-update'],
} as const satisfies Record<string, readonly string[]>

type Fields = Record<string, unknown>

const GIT_TIMEOUT_MS = 10_000

/**
 * Every pull request number the merge brought in. A squash carries `(#NNN)` at
 * the end of its subject, and a release or a merge naming none yields nothing,
 * which is what keeps the archive quiet on runs it has nothing to say about.
 */
export function pullRequestNumbers(subjects: readonly string[]): number[] {
  return subjects.flatMap((subject) => {
    const match = /\(#(\d+)\)\s*$/.exec(subject)
    return match ? [Number(match[1])] : []
  })
}

/**
 * Every subject the pull brought in, from ORIG_HEAD to the tip, since one pull
 * can fast-forward over several merges. Reads go through `gitEnv()`, since a
 * hook exports `GIT_DIR`, which beats `-C`.
 */
export async function readMergedSubjects(cwd: string): Promise<string[]> {
  const options = {
    reject: false,
    timeout: GIT_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
  } as const

  const origHead = await execa(
    'git',
    ['-C', cwd, 'rev-parse', '--verify', '--quiet', 'ORIG_HEAD'],
    options,
  )
  const range = origHead.exitCode === 0 ? ['ORIG_HEAD..HEAD'] : ['-1', 'HEAD']
  const log = await execa(
    'git',
    ['-C', cwd, 'log', ...range, '--pretty=%s', '--'],
    options,
  )
  if (log.exitCode !== 0) return []

  return log.stdout.split('\n').filter((line) => line.length > 0)
}

export const runCanon: StepRunner = async (call) => {
  const child = execa('canon', [...call.args], {
    cwd: call.cwd,
    env: call.env,
    extendEnv: false,
    reject: false,
  })
  if (call.onStderrLine !== undefined) {
    createInterface({ input: child.stderr }).on('line', call.onStderrLine)
  }
  const result = await child
  return { stdout: result.stdout, exitCode: result.exitCode ?? 1 }
}

/**
 * A child producing no parseable record is an older global binary carrying no
 * such subcommand or flag, which stays quiet until a release lands.
 */
function parseRecord(stdout: string): Fields | undefined {
  try {
    const parsed: unknown = JSON.parse(stdout.trim())
    return parsed !== null && typeof parsed === 'object'
      ? (parsed as Fields)
      : undefined
  } catch {
    return undefined
  }
}

function text(fields: Fields, key: string): string | undefined {
  const value = fields[key]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function count(fields: Fields, key: string): number {
  const value = fields[key]
  return typeof value === 'number' ? value : 0
}

function archiveLines(
  number: number,
  result: StepResult,
  fields: Fields,
): string | undefined {
  if (result.exitCode === 0) {
    const task = text(fields, 'task')
    if (task === undefined) return undefined

    // A binary predating the relink pass carries no `relinkFailed`, read as empty.
    const failed = Array.isArray(fields.relinkFailed)
      ? fields.relinkFailed.flatMap((entry: unknown) =>
          entry !== null &&
          typeof entry === 'object' &&
          typeof (entry as Fields).file === 'string'
            ? [(entry as Fields).file as string]
            : [],
        )
      : []
    const relink =
      failed.length > 0
        ? `🔗 Links not repointed in: ${failed.join(',')}\n`
        : ''
    return `\n📦 Archived ${task}, closed by #${number}.\n${relink}\n`
  }

  // A refusal is ordinary here, since most merges close no task.
  const reason = text(fields, 'reason')
  if (reason === undefined || reason === 'no-match' || reason === 'no-board') {
    return undefined
  }
  // A merged slice moves its own plan while the task stays open.
  const slice =
    fields.slice !== null && typeof fields.slice === 'object'
      ? text(fields.slice as Fields, 'from')
      : undefined
  const moved =
    slice === undefined
      ? ''
      : `🗂️  Archived the slice plan ${slice}, and the task stays open.\n`
  return (
    `\n📋 Task not archived for #${number}: ${text(fields, 'message') ?? reason}\n` +
    moved +
    `Run /task-complete archive #${number} to resolve it by hand.\n\n`
  )
}

/** A binary predating the skip carries no `skipped`, read as empty. */
function skippedLines(fields: Fields): string[] {
  const entries = Array.isArray(fields.skipped) ? fields.skipped : []
  const named = entries.flatMap((entry: unknown) => {
    if (entry === null || typeof entry !== 'object') return []
    const { path, bytes } = entry as Fields
    if (typeof path !== 'string' || typeof bytes !== 'number') return []
    return [`  ${path} (${formatBytes(bytes)})`]
  })
  if (named.length === 0) return []

  return [
    `Skipped ${named.length} oversized record(s), not backed up:`,
    ...named,
    'Move each out of the record folders, such as into .canon/tmp/, or shrink it.',
  ]
}

function pushLines(result: StepResult, fields: Fields): string | undefined {
  if (result.exitCode === 0) {
    const changed = count(fields, 'changed')
    const lines = [
      ...(changed > 0 ? [`Backed up ${changed} record path(s).`] : []),
      ...skippedLines(fields),
    ]
    return lines.length > 0 ? `\n🗄️  ${lines.join('\n')}\n\n` : undefined
  }

  // No records history, which is every checkout that never ran the setup.
  const reason = text(fields, 'reason') ?? 'unknown'
  if (reason === 'no-repository') return undefined
  const since = text(fields, 'refusedSince')
  const heading = since
    ? `${reason}, refused since ${since.slice(0, 10)}`
    : reason
  const blocked = blockedLines(fields)
  const hint =
    blocked.length > 0
      ? blocked.join('\n')
      : reason === 'unsafe-payload'
        ? 'Run canon records push to see the blocked paths.'
        : reason === 'busy'
          ? 'Another session was pushing. Run canon records push once it finishes.'
          : 'Run canon records push when the remote is reachable.'
  return `\n🗄️  Records not backed up: ${heading}\n${hint}\n\n`
}

/**
 * The path alone, never the finding's `detail`, which the verb's own output
 * carries. A binary predating the list carries no `blocked`, read as empty.
 */
function blockedLines(fields: Fields): string[] {
  const entries = Array.isArray(fields.blocked) ? fields.blocked : []
  const named = entries.flatMap((entry: unknown) => {
    if (entry === null || typeof entry !== 'object') return []
    const { path } = entry as Fields
    return typeof path === 'string' ? [`  ${path}`] : []
  })
  if (named.length === 0) return []

  return [
    `Blocked ${named.length} record(s) carrying a credential:`,
    ...named,
    'Remove the credential, or move each out of the record folders, such as into .canon/tmp/.',
  ]
}

/** Below this the space is not worth a sentence on every merge. */
const SCRATCH_NOTICE_BYTES = 1024 ** 3

/** The bytes a list of units holds, or undefined on a record carrying no such list. */
function listedBytes(fields: Fields, key: string): number | undefined {
  const units = fields[key]
  if (!Array.isArray(units)) return undefined
  return units.reduce(
    (total: number, unit: unknown) =>
      unit !== null && typeof unit === 'object'
        ? total + count(unit as Fields, 'bytes')
        : total,
    0,
  )
}

/**
 * Reads the list and never passes `--write`, so a merge deletes nothing. A record with no `cited`
 * is an older binary, whose `candidates` count what a record still names, so it stays quiet.
 */
function scratchLine(fields: Fields): string | undefined {
  const free = listedBytes(fields, 'candidates')
  const cited = listedBytes(fields, 'cited')
  if (free === undefined || cited === undefined) return undefined

  const total = free + cited
  return total < SCRATCH_NOTICE_BYTES
    ? undefined
    : `\n🗑️  Old scratch holds ${formatBytes(total)}. Run canon records prune-tmp to see what can go.\n\n`
}

/**
 * One line per branch the reclaim deleted, naming its tip. `git branch -D`
 * drops the branch's reflog with it and the verb's own lines go to a stderr the
 * hook never prints, so this is where the restore point survives.
 */
function deletedBranchLines(fields: Fields): string {
  const entries = Array.isArray(fields.branches) ? fields.branches : []
  let lines = ''
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object') continue
    const { branch, tip, pullRequest, removed } = entry as Fields
    if (removed !== true || typeof branch !== 'string') continue
    if (typeof tip !== 'string') continue
    const merged = typeof pullRequest === 'number' ? ` #${pullRequest}` : ''
    lines += `  ${branch} ${tip}${merged}\n`
  }
  return lines
}

/**
 * The exit decides nothing here and the fields decide everything. A run that
 * removes one worktree and fails on another exits 1 with a directory already
 * deleted, so a report keyed on the exit would never name the removal.
 */
function reclaimLines(fields: Fields): string | undefined {
  let lines = ''
  const removed = count(fields, 'removed')
  if (removed > 0) {
    lines += `\n🧹 Reclaimed ${removed} worktree(s) whose pull request merged.\n\n`
  }

  // `gh-missing` would answer on every merge forever, so the hook header carries it.
  const reason = text(fields, 'reason')
  const failed = count(fields, 'failed')
  if (reason !== undefined && reason !== 'gh-missing') {
    lines +=
      `\n🧹 Worktrees not reclaimed: ${reason}\n` +
      'Run canon worktrees list to read the state by hand.\n\n'
  } else if (failed > 0) {
    lines +=
      `\n🧹 ${failed} worktree(s) could not be removed.\n` +
      'Run canon worktrees reclaim to read which step failed.\n\n'
  }

  // An older binary carries none of these fields, which `count` reads as zero.
  const branchesRemoved = count(fields, 'branchesRemoved')
  if (branchesRemoved > 0) {
    lines += `\n🧹 Deleted ${branchesRemoved} merged branch(es) no worktree held.\n${deletedBranchLines(fields)}\n`
  }

  const branchesFailed = count(fields, 'branchesFailed')
  if (reason === undefined && fields.branchesReclaimable === null) {
    lines +=
      '\n🧹 Merged branches not read, so none was deleted.\n' +
      'Run canon worktrees reclaim --dry-run to read why.\n\n'
  } else if (branchesFailed > 0) {
    lines +=
      `\n🧹 ${branchesFailed} merged branch(es) could not be deleted.\n` +
      'Run canon worktrees reclaim to read why.\n\n'
  }
  return lines.length > 0 ? lines : undefined
}

/**
 * Keyed on the fields, like the reclaim, since a run that retires one member
 * and fails on another exits 1 with a branch already deleted. A body naming no
 * members is every merge but an integrator's, so it stays quiet.
 */
function memberLines(number: number, fields: Fields): string | undefined {
  let lines = ''
  const retired = count(fields, 'retired')
  if (retired > 0) {
    lines += `\n🌿 Retired ${retired} fan-in member(s) of #${number}.\n\n`
  }

  const hint = `Run canon worktrees retire-members --pull-request ${number} --dry-run to read why.\n\n`
  const reason = text(fields, 'reason')
  const unfinished = count(fields, 'kept') + count(fields, 'failed')
  if (
    reason !== undefined &&
    reason !== 'no-members' &&
    reason !== 'gh-missing'
  ) {
    lines += `\n🌿 Fan-in members of #${number} not retired: ${reason}\n${hint}`
  } else if (unfinished > 0) {
    lines += `\n🌿 ${unfinished} fan-in member(s) of #${number} kept or not fully deleted.\n${hint}`
  }
  return lines.length > 0 ? lines : undefined
}

/**
 * Shared by the reinstall and the plugin update. `current` stays quiet,
 * `quiet` names the reasons for a permanent condition on the machine, and
 * `icon` carries its own spacing, since the two glyphs differ in width.
 */
function moveLines(
  result: StepResult,
  fields: Fields,
  icon: string,
  failure: string,
  quiet: readonly string[],
): string | undefined {
  const message = text(fields, 'message')
  if (message === undefined) return undefined

  if (result.exitCode === 0) {
    return fields.state === 'current' ? undefined : `\n${icon}${message}\n\n`
  }

  const reason = text(fields, 'reason')
  if (reason !== undefined && quiet.includes(reason)) return undefined
  return `\n${icon}${failure}: ${message}\n\n`
}

async function step(
  input: PostMergeInput,
  call: StepCall,
  render: (result: StepResult, fields: Fields) => string | undefined,
): Promise<void> {
  let result: StepResult
  try {
    result = await input.run(call)
  } catch {
    return
  }

  const fields = parseRecord(result.stdout)
  if (fields === undefined) return

  const lines = render(result, fields)
  if (lines !== undefined) input.write(lines)
}

/**
 * Runs the `STEP_VERBS` in order: retirement ahead of the reclaim so the two
 * never race, and both ahead of the upgrade, which reinstalls the binary later
 * children run under. Never throws.
 */
export async function runPostMerge(input: PostMergeInput): Promise<void> {
  const env = gitEnv()
  const at = (args: string[], extra: Record<string, string> = {}) => ({
    args,
    cwd: input.cwd,
    env: { ...env, ...extra },
  })
  const isSkipped = (name: string) => (input.env[name] ?? '').length > 0

  for (const number of pullRequestNumbers(input.subjects)) {
    await step(
      input,
      at([
        ...STEP_VERBS.archive,
        '--pull-request',
        String(number),
        '--root',
        input.root,
        '--json',
      ]),
      (result, fields) => archiveLines(number, result, fields),
    )
  }

  await step(
    input,
    at([...STEP_VERBS.push, '--root', input.root, '--json']),
    pushLines,
  )

  await step(
    input,
    at([...STEP_VERBS.scratch, '--root', input.root, '--json']),
    (_, fields) => scratchLine(fields),
  )

  // No `--root`, since each verb refuses its own worktree and a pull would delete it.
  if (!isSkipped('CANON_SKIP_RECLAIM')) {
    for (const number of pullRequestNumbers(input.subjects)) {
      await step(
        input,
        at([...STEP_VERBS.members, '--pull-request', String(number), '--json']),
        (_, fields) => memberLines(number, fields),
      )
    }

    await step(input, at([...STEP_VERBS.reclaim, '--json']), (_, fields) =>
      reclaimLines(fields),
    )
  }

  if (!isSkipped('CANON_SKIP_UPGRADE')) {
    await step(
      input,
      {
        ...at([...STEP_VERBS.upgrade, '--json']),
        onStderrLine: (line) => {
          const notice = readRetryNotice(line)
          if (notice !== undefined) input.write(`⬆️  ${notice}\n`)
        },
      },
      (result, fields) =>
        moveLines(result, fields, '⬆️  ', 'CLI not upgraded', []),
    )
  }

  if (!isSkipped('CANON_SKIP_PLUGIN_UPDATE')) {
    await step(
      input,
      at([...STEP_VERBS.pluginUpdate, '--json']),
      (result, fields) =>
        moveLines(result, fields, '🔌 ', 'Plugin not updated', [
          'no-claude',
          'no-plugin',
        ]),
    )
  }
}
