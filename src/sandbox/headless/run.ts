import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { constants, tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import {
  describeBranchCli,
  installCanonShim,
  type BranchCli,
} from '@/sandbox/headless/branch-cli'
import {
  describeSession,
  installDispatchShim,
  processGroupOf,
  reapProcessGroup,
  sessionsBetween,
  sessionsConcurrent,
  sessionsDir,
  snapshotSessions,
  type ReapState,
} from '@/sandbox/headless/dispatch'
import {
  attributeEscapes,
  escapeRoots,
  snapshotRoot,
  snapshotTree,
  writesBetween,
} from '@/sandbox/headless/watch'
import { reduceStream } from '@/sandbox/headless/stream'
import { mintSandboxRunId, sandboxTree } from '@/sandbox/tree'
import {
  intro,
  logError,
  logInfo,
  logRemove,
  logStep,
  logWarn,
  outro,
} from '@/cli/ui'

/**
 * The flags and budget every run takes, each overridable through its
 * `CANON_SKILL_TEST_*` variable. `maxTurns` is the only budget, since `max_turns`
 * in `expect.toml` is asserted after the run. `bypassPermissions` is the only mode that writes under `.claude/`.
 */
export function runSettings(env: NodeJS.ProcessEnv): {
  readonly model: string
  readonly allowedTools: string
  readonly maxTurns: string
  readonly permissionMode: string
} {
  const read = (name: string, fallback: string): string => {
    const value = env[name]
    return value === undefined || value === '' ? fallback : value
  }

  return {
    model: read('CANON_SKILL_TEST_MODEL', 'sonnet'),
    allowedTools: read(
      'CANON_SKILL_TEST_TOOLS',
      'Bash,Read,Glob,Grep,Edit,Write',
    ),
    maxTurns: read('CANON_SKILL_TEST_MAX_TURNS', '30'),
    permissionMode: read(
      'CANON_SKILL_TEST_PERMISSION_MODE',
      'bypassPermissions',
    ),
  }
}

/** Narrows the arguments to a run that can start, or names why they cannot. */
export function parseRunArgs(
  target: string,
  prompt: string | undefined,
):
  | { readonly isValid: true; readonly prompt: string }
  | { readonly isValid: false; readonly reason: string } {
  if (!target.includes(':'))
    return {
      isValid: false,
      reason: 'Invalid target. Use <category>:<command>, e.g. git:commit.',
    }
  if (prompt === undefined || prompt === '')
    return {
      isValid: false,
      reason:
        'Missing prompt. Pass the skill invocation, e.g. "/canon:git-commit".',
    }

  return { isValid: true, prompt }
}

/**
 * The four facts about nested sessions, kept in one field. `watched` false means
 * the registry was absent, so an empty `new` says nothing. `concurrent` is a
 * witness, never a verdict, and `reap` carries the group's outcome.
 */
export interface SessionsReport {
  readonly watched: boolean
  readonly new: readonly string[]
  readonly concurrent: readonly string[]
  readonly reap: ReapState | 'inherited' | 'no-session'
}

/**
 * The envelope stays on stdout with the verdict merged in. Output that does not
 * parse as an object still emits its verdict, with `isParsed` false forcing exit
 * 1. An escape rides beside the verdict, and `canon` and `skills` name the CLI and skills loaded.
 */
export function mergeEnvelope(
  out: string,
  verdict: unknown,
  escapes: readonly string[],
  sessions: SessionsReport,
  canon: BranchCli,
  skills: readonly string[],
): { readonly merged: Record<string, unknown>; readonly isParsed: boolean } {
  const envelope = parseObject(out)
  if (envelope === undefined)
    return {
      merged: { is_error: true, verdict, escapes, sessions, canon, skills },
      isParsed: false,
    }

  return {
    merged: { ...envelope, verdict, escapes, sessions, canon, skills },
    isParsed: true,
  }
}

/**
 * The record for a session that exited non-zero, such as one stopped by the turn
 * cap. The output is stamped as text, since a dying session's stdout can be
 * partial, and `skills` is still read from the stream.
 */
export function deadRunRecord(
  exitCode: number,
  out: string,
  canon: BranchCli,
): Record<string, unknown> {
  return {
    is_error: true,
    exit_code: exitCode,
    raw_output: out,
    canon,
    skills: reduceStream(out).skills,
  }
}

function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

/** One envelope field as the result line prints it, `null` when absent. */
function envelopeField(
  envelope: Record<string, unknown> | undefined,
  key: string,
  fallback: string,
): string {
  if (envelope === undefined) return fallback
  const value = envelope[key]
  if (value === undefined || value === null) return 'null'

  return typeof value === 'string' ? value : JSON.stringify(value)
}

function denialCount(envelope: Record<string, unknown> | undefined): string {
  if (envelope === undefined) return '?'
  const denials = envelope.permission_denials
  if (denials === undefined || denials === null) return '0'
  if (Array.isArray(denials) || typeof denials === 'string')
    return String(denials.length)
  if (typeof denials === 'object') return String(Object.keys(denials).length)

  return '?'
}

function stamp(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')

  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}T${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

function recordPath(
  projectRoot: string,
  target: string,
  arm: string | undefined,
): { readonly dir: string; readonly file: string } {
  const dir = join(projectRoot, '.canon/tmp/runs/sandbox')
  const name = `${target}${arm === undefined ? '' : `-${arm}`}`.replaceAll(
    ':',
    '-',
  )

  return { dir, file: join(dir, `${name}-${stamp(new Date())}.json`) }
}

/**
 * Writes one run record to stderr and disk only, since
 * `docs/agents/output-shape.md` makes stdout the data contract, so a failure
 * here warns and lets the verdict print regardless.
 */
function writeRecord(
  projectRoot: string,
  target: string,
  arm: string | undefined,
  record: Record<string, unknown>,
  noun: 'run' | 'dead run',
): void {
  const { dir, file } = recordPath(projectRoot, target, arm)
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    logWarn(`Could not create ${dir}. The ${noun} was not recorded.`)
    return
  }

  try {
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
    logInfo(
      `${noun === 'run' ? 'Run' : 'Dead run'} recorded at ${relative(projectRoot, file)}`,
    )
  } catch {
    rmSync(file, { force: true })
    logWarn(`Could not record the ${noun} at ${file}.`)
  }
}

/**
 * Exits through every path out of a run, as a bash `trap ... EXIT` does. Each
 * step runs at most once and is synchronous, so a signal handler can run it all
 * before the process exits.
 */
class RunCleanup {
  reap: SessionsReport['reap'] = 'no-session'
  sessionPgid: number | undefined
  harnessPgid: string | undefined
  shimDir: string | undefined
  workDir: string | undefined
  private isReaped = false
  private isClosed = false

  /**
   * The one place that decides whether a group is safe to signal, so the ordinary
   * path and an early exit agree. An absent group is `no-session`, not a clean reap.
   */
  reapSession(): void {
    if (this.isReaped) return
    this.isReaped = true
    if (this.sessionPgid === undefined) return

    if (String(this.sessionPgid) === this.harnessPgid) {
      this.reap = 'inherited'
      logWarn(
        "The session ran in this process's own group, so nothing was signalled.",
      )
      return
    }

    this.reap = reapProcessGroup(this.sessionPgid)
    if (this.reap === 'reaped-term' || this.reap === 'reaped-kill')
      logWarn(
        `The session left a process behind. Reaped its group (${this.reap}).`,
      )
    else if (this.reap === 'survived')
      logWarn(
        `A process in the session's group survived SIGKILL. Check pgid ${this.sessionPgid} by hand.`,
      )
    else if (this.reap === 'refused-own-group')
      logWarn(
        "The reap refused a group matching this process's own. Nothing was signalled.",
      )
  }

  removeShim(): void {
    if (this.shimDir !== undefined)
      rmSync(this.shimDir, { force: true, recursive: true })
    this.shimDir = undefined
  }

  close(): void {
    if (this.isClosed) return
    this.isClosed = true
    this.reapSession()
    this.removeShim()
    if (this.workDir !== undefined)
      rmSync(this.workDir, { force: true, recursive: true })
    outro()
  }
}

export interface RunRequest {
  readonly projectRoot: string
  readonly target: string
  readonly prompt: string | undefined
  readonly arm: string | undefined
}

/**
 * Provisions a scenario, drives one `claude -p` session over it, scores it with
 * `canon sandbox check`, and prints the envelope with the verdict merged in.
 * Resolves to the exit code: provisioning's or the dead session's, otherwise the verdict's.
 */
export async function runHeadless(request: RunRequest): Promise<number> {
  const { projectRoot, target, prompt } = request
  const arm = request.arm === '' ? undefined : request.arm

  intro('canon skill-test')
  const cleanup = new RunCleanup()

  // The session leads a group of its own and takes no terminal signal, so the runner reaps it.
  const onSignal = (signal: NodeJS.Signals): void => {
    cleanup.close()
    process.exit(128 + constants.signals[signal])
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)

  try {
    return await drive(projectRoot, target, prompt, arm, cleanup)
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    cleanup.close()
  }
}

async function drive(
  projectRoot: string,
  target: string,
  rawPrompt: string | undefined,
  arm: string | undefined,
  cleanup: RunCleanup,
): Promise<number> {
  if (!process.cwd().startsWith(projectRoot)) {
    logError('Run this from inside the toolkit repository.')
    return 1
  }
  const realClaude = Bun.which('claude')
  if (realClaude === null) {
    logError('claude CLI not found on PATH.')
    return 1
  }
  const args = parseRunArgs(target, rawPrompt)
  if (!args.isValid) {
    logError(args.reason)
    return 1
  }
  const { prompt } = args

  // The agent pushes from inside the session this spawns, so the guard must reach that environment.
  process.env.GIT_TERMINAL_PROMPT = '0'

  // Minted into this process's env before any child starts, so all resolve one tree.
  mintSandboxRunId()
  const settings = runSettings(process.env)
  const branchCli = describeBranchCli(projectRoot)
  const { cli } = branchCli

  const sandbox = sandboxTree()
  logStep(`Sandbox: ${sandbox}`)
  logStep(`Canon: ${cli} at ${branchCli.head ?? 'an unread commit'}`)

  // Created before provisioning, which runs on the shim PATH too, while the session's launch calls the real binary by path.
  cleanup.shimDir = mkdtempSync(join(tmpdir(), 'canon-dispatch-shim-'))
  installDispatchShim(cleanup.shimDir, realClaude)
  installCanonShim(cleanup.shimDir, process.execPath, cli)
  const shimPath = `${cleanup.shimDir}:${process.env.PATH ?? ''}`

  // The session loads the branch's skills whole through --plugin-dir, so provisioning injects nothing.
  logStep(`Provisioning ${target}`)
  const provision = spawnSync(
    process.execPath,
    [cli, 'sandbox', '--no-header', target, arm ?? ''],
    {
      env: { ...process.env, PATH: shimPath, SANDBOX_SKIP_SKILL_INJECT: '1' },
      stdio: ['inherit', 2, 'inherit'],
    },
  )
  const provisionCode = provision.status ?? 1
  if (provisionCode !== 0) {
    logWarn(
      `Provisioning exited ${provisionCode} before the session could start.`,
    )
    return provisionCode
  }

  const workDir = mkdtempSync(join(tmpdir(), 'canon-skill-test-'))
  cleanup.workDir = workDir
  const before = snapshotTree(sandbox)

  let isEscapeWatched = false
  const roots = escapeRoots(projectRoot)
    .filter((root) => existsSync(root))
    .map((root) => {
      const snapshot = snapshotRoot(root)
      isEscapeWatched ||= snapshot.isWatched
      return { root, manifest: snapshot.manifest }
    })

  // Taken after provisioning, so a session record a scenario stages is not reported as this run's dispatch.
  const registry = sessionsDir()
  const sessionsBefore = snapshotSessions(registry)

  logStep(`Running ${prompt} on ${settings.model}`)

  // Detached, so the reap signals a group this run created, with stdout to a file since a child holding a pipe would stall the read.
  const sessionOut = join(workDir, 'session.out')
  const outFd = openSync(sessionOut, 'w')
  const session: ChildProcess = spawn(
    realClaude,
    [
      '-p',
      prompt,
      '--plugin-dir',
      join(projectRoot, 'claude'),
      '--model',
      settings.model,
      // Stream-json carries every tool call, which is how `skills` is read, and `-p` requires `--verbose` for it.
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      settings.permissionMode,
      '--allowedTools',
      settings.allowedTools,
      '--max-turns',
      settings.maxTurns,
    ],
    {
      cwd: sandbox,
      detached: true,
      env: { ...process.env, PATH: shimPath },
      stdio: ['ignore', outFd, 'inherit'],
    },
  )
  closeSync(outFd)

  const exit = new Promise<number>((resolve) => {
    session.once('error', () => resolve(127))
    session.once('exit', (code, signal) =>
      resolve(code ?? 128 + constants.signals[signal ?? 'SIGTERM']),
    )
  })

  // Read rather than assumed, and compared against this process's group, which keeps the reap off the operator's terminal.
  if (session.pid !== undefined) {
    cleanup.harnessPgid = processGroupOf(process.pid)
    const pgid = processGroupOf(session.pid)
    cleanup.sessionPgid = pgid === undefined ? session.pid : Number(pgid)
  }

  const sessionCode = await exit
  const out = readFileSync(sessionOut, 'utf8').replace(/\n+$/, '')

  if (sessionCode !== 0) {
    logWarn(
      `The session exited ${sessionCode} before a verdict could be taken.`,
    )
    writeRecord(
      projectRoot,
      target,
      arm,
      deadRunRecord(sessionCode, out, branchCli),
      'dead run',
    )
    return sessionCode
  }

  // Every reader below takes the result message alone, so none meets the stream's other lines.
  const stream = reduceStream(out)
  const envelope = parseObject(stream.result)
  const isError = envelopeField(envelope, 'is_error', 'unknown')
  const turns = envelopeField(envelope, 'num_turns', '?')
  const cost = envelopeField(envelope, 'total_cost_usd', '?')
  logStep(
    `Result: error=${isError} turns=${turns} cost=$${cost} denials=${denialCount(envelope)}`,
  )
  process.stderr.write(`${envelopeField(envelope, 'result', '')}\n`)

  const writes = writesBetween(before, snapshotTree(sandbox))

  // Taken before the verdict runs, since `canon sandbox check` and the run record both write under a watched root.
  const escapes = roots.flatMap(({ root, manifest }) => {
    const after = snapshotRoot(root)
    isEscapeWatched ||= after.isWatched
    return writesBetween(manifest, after.manifest).map(
      (path) => `${root.replace(/\/+$/, '')}/${path}`,
    )
  })

  // Beside the escape snapshot and ahead of the reap, so a session that outlived the run is recorded as it was.
  const sessionsAfter = snapshotSessions(registry)
  const newSessions = sessionsBetween(sessionsBefore, sessionsAfter).map(
    (name) => describeSession(registry, name),
  )
  const concurrent = sessionsConcurrent(sessionsBefore, sessionsAfter).map(
    (name) => describeSession(registry, name),
  )

  const { tied, untied } = attributeEscapes(escapes, stream)

  const verdict = takeVerdict(cli, target, arm, workDir, {
    envelope: stream.result,
    writes,
    escapes: tied,
    untiedEscapes: untied,
    concurrent,
    skills: stream.skills,
    isEscapeWatched,
  })

  // After the verdict, the last read of what the run left. A survivor is a fact about the machine, so nothing here fails the run.
  cleanup.reapSession()
  cleanup.removeShim()

  // A tied escape fails an arm declaring `escape_scope` and an untied one skips there. Both print for every arm.
  if (tied.length > 0) {
    logWarn('This session wrote shared scratch under a toolkit root:')
    for (const path of tied) logRemove(path)
  }
  if (untied.length > 0) {
    logWarn(
      'Shared scratch changed under a toolkit root, named by no call of this session:',
    )
    for (const path of untied) logRemove(path)
    if (concurrent.length > 0) {
      logWarn(
        'A session was live throughout the run and may account for these:',
      )
      for (const record of concurrent) logRemove(record)
    }
  }

  if (newSessions.length > 0) {
    logWarn('A session record appeared while this run was in flight:')
    for (const record of newSessions) logRemove(record)
    logWarn(
      'No arm dispatches a session. Read these against what else started.',
    )
  }

  const { merged, isParsed } = mergeEnvelope(
    stream.result,
    verdict.record,
    escapes,
    {
      watched: sessionsBefore.isWatched || sessionsAfter.isWatched,
      new: newSessions,
      concurrent,
      reap: cleanup.reap,
    },
    branchCli,
    stream.skills,
  )
  if (!isParsed)
    logWarn('Envelope was not valid JSON. Emitting the verdict alone.')

  writeRecord(projectRoot, target, arm, { ...merged, writes }, 'run')
  cleanup.close()
  process.stdout.write(`${JSON.stringify(merged, null, 2)}\n`)

  return isParsed ? verdict.code : 1
}

/**
 * The verdict decides the outcome. The envelope can only fail a run the
 * expectations would otherwise have passed, never pass one on its own.
 */
function takeVerdict(
  cli: string,
  target: string,
  arm: string | undefined,
  workDir: string,
  run: {
    readonly envelope: string
    readonly writes: readonly string[]
    readonly escapes: readonly string[]
    readonly untiedEscapes: readonly string[]
    readonly concurrent: readonly string[]
    readonly skills: readonly string[]
    readonly isEscapeWatched: boolean
  },
): { readonly record: unknown; readonly code: number } {
  const fileArgs = verdictFiles(run).flatMap(({ flag, name, body }) => {
    const path = join(workDir, name)
    writeFileSync(path, body, 'utf8')
    return [flag, path]
  })

  const check = spawnSync(
    process.execPath,
    checkArgs(cli, target, arm, fileArgs, run.isEscapeWatched),
    { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] },
  )

  let record: unknown = null
  try {
    record = JSON.parse(check.stdout ?? '')
  } catch {
    record = null
  }

  return { record, code: check.status ?? 1 }
}

/**
 * The arguments of the `canon sandbox check` a run ends on. `--strict` makes an
 * arm that declares nothing exit 1, since a billed run asserting nothing has
 * earned no pass.
 */
export function checkArgs(
  cli: string,
  target: string,
  arm: string | undefined,
  fileArgs: readonly string[],
  isEscapeWatched: boolean,
): string[] {
  return [
    cli,
    'sandbox',
    'check',
    target,
    arm ?? '',
    ...fileArgs,
    ...(isEscapeWatched ? ['--escapes-watched'] : []),
    '--strict',
    '--json',
  ]
}

export interface VerdictFile {
  readonly flag: string
  readonly name: string
  readonly body: string
}

/** The files `canon sandbox check` reads a run's data from, one per flag. */
export function verdictFiles(run: {
  readonly envelope: string
  readonly writes: readonly string[]
  readonly escapes: readonly string[]
  readonly untiedEscapes: readonly string[]
  readonly concurrent: readonly string[]
  readonly skills: readonly string[]
}): VerdictFile[] {
  const lines = (list: readonly string[]): string =>
    list.map((line) => `${line}\n`).join('')
  const parsed = parseObject(run.envelope)
  // The result message carries no skills, so the stream's list joins it for the check to read.
  const envelope =
    parsed === undefined
      ? run.envelope
      : JSON.stringify({ ...parsed, skills: run.skills })

  return [
    { flag: '--envelope', name: 'envelope.json', body: envelope },
    { flag: '--writes', name: 'writes.txt', body: lines(run.writes) },
    { flag: '--escapes', name: 'escapes.txt', body: lines(run.escapes) },
    {
      flag: '--untied-escapes',
      name: 'untied-escapes.txt',
      body: lines(run.untiedEscapes),
    },
    {
      flag: '--concurrent-sessions',
      name: 'concurrent.txt',
      body: lines(run.concurrent),
    },
  ]
}
