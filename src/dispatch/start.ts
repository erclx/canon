import { stripVTControlCharacters } from 'node:util'
import { execa } from 'execa'
import { readSavedLines } from '@/dispatch/lines'
import {
  checkInput,
  findTask,
  type PromptRefusal,
  sessionName,
  sharedReviewerCommand,
} from '@/dispatch/prompts'
import {
  projectRoster,
  type RosterReader,
  type RosterSession,
} from '@/dispatch/roster'
import { readSessions } from '@/tasks/archive'
import { recordSession, resolveSessionId } from '@/tasks/record'

export interface StartInput {
  /** The rows of the wave, each by stem or label. */
  readonly tasks: readonly string[]
  readonly wave: string
  readonly role: string
  readonly model: string
  readonly effort: string
  readonly controller: string
  /** Starts a second reviewer beside a live one that is nearly full. */
  readonly another?: boolean
}

export interface StartedSession {
  readonly name: string
  /** The 8-character id the launch printed when the session never registered. */
  readonly sessionId: string
}

export interface ReviewerStarted {
  readonly ok: true
  readonly session: StartedSession
  /** The stems now naming the session. */
  readonly recorded: readonly string[]
}

export type StartRefused =
  | {
      readonly ok: false
      readonly reason: PromptRefusal | 'no-roster' | 'launch-failed'
      readonly message: string
    }
  | {
      readonly ok: false
      readonly reason: 'live'
      readonly message: string
      readonly session: StartedSession
    }
  | {
      /** The session runs, so a retry would start a second one. */
      readonly ok: false
      readonly reason: 'unrecorded'
      readonly message: string
      readonly session: StartedSession
      readonly recorded: readonly string[]
      readonly left: readonly string[]
    }

export type StartOutcome = ReviewerStarted | StartRefused

export interface LaunchOutput {
  readonly stdout: string
  readonly stderr: string
}

export interface StartDeps {
  /** Runs `claude` with these arguments and never throws. */
  readonly launch: (args: readonly string[]) => Promise<LaunchOutput>
  readonly roster: RosterReader
  readonly sleep: (ms: number) => Promise<void>
}

/** A background launch returns once the session is handed over. */
const LAUNCH_TIMEOUT_MS = 60_000

function liveDeps(root: string): StartDeps {
  return {
    launch: async (args) => {
      const run = await execa('claude', args, {
        cwd: root,
        reject: false,
        stdin: 'ignore',
        timeout: LAUNCH_TIMEOUT_MS,
      })
      return {
        stdout: run.stdout ?? '',
        stderr: run.stderr || (run.failed ? (run.shortMessage ?? '') : ''),
      }
    },
    roster: projectRoster(root),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  }
}

/** The id leads the first line, ahead of a name that could hold hex of its own. */
function printedId(stdout: string): string | undefined {
  return /\b[0-9a-f]{8}\b/.exec(stripVTControlCharacters(stdout))?.[0]
}

/**
 * Starts the one reviewer a wave shares and records it on every row named.
 * Every check runs before the launch, since nothing takes a started session
 * back, and a failure after it names the session rather than inviting a retry.
 */
export async function startReviewer(
  root: string,
  input: StartInput,
  deps: StartDeps = liveDeps(root),
): Promise<StartOutcome> {
  const command = sharedReviewerCommand(input.role, input.wave)
  if (input.tasks.length === 0 || command === null) {
    return {
      ok: false,
      reason: 'bad-input',
      message:
        'Name each row of the wave, with --role reviewer or --role ui-reviewer.',
    }
  }
  const { role, wave, model, effort, controller } = input
  const invalid = checkInput({ role, wave, model, effort, controller })
  if (invalid) return invalid

  const rows = new Map<string, string>()
  for (const reference of input.tasks) {
    const task = await findTask(root, reference)
    if ('ok' in task) return task
    rows.set(task.stem, task.text)
  }
  const saved = await readSavedLines(root)
  if ('ok' in saved) return saved

  const live = await deps.roster()
  if (live === null) {
    return {
      ok: false,
      reason: 'no-roster',
      message:
        'The live sessions could not be read, so a reviewer already running for the wave would go unseen.',
    }
  }
  const name = sessionName(root, command.role, `wave${wave}`)
  const running = liveReviewer(name, live, [...rows.values()])
  if (running !== undefined && input.another !== true) {
    return {
      ok: false,
      reason: 'live',
      message: `${running.name} (${running.sessionId}) already reviews wave ${wave}. Record a joining row with canon tasks session, or pass --another when it is nearly full.`,
      session: { name: running.name, sessionId: running.sessionId },
    }
  }

  const prompt = [
    command.text,
    `Controller: ${controller}`,
    ...saved[command.role],
  ].join('\n')
  const printed = await deps.launch([
    '--bg',
    '--model',
    model,
    '--effort',
    effort,
    '--disallowedTools',
    'AskUserQuestion',
    '-n',
    name,
    prompt,
  ])
  const id = printedId(printed.stdout)
  if (id === undefined) {
    return {
      ok: false,
      reason: 'launch-failed',
      message: `claude printed no session id${printed.stderr ? ` (${printed.stderr.trim()})` : ''}. Check canon sessions list for ${name} before starting it again.`,
    }
  }

  return recordOnRows(root, { name, id, stems: [...rows.keys()] }, deps)
}

/** One the roster names, or one a row recorded under that name before a rename. */
function liveReviewer(
  name: string,
  live: readonly RosterSession[],
  taskTexts: readonly string[],
): RosterSession | undefined {
  const recorded = new Set(
    taskTexts
      .flatMap(readSessions)
      .filter((entry) => entry.name === name)
      .map((entry) => entry.sessionId),
  )

  return live.find(
    (session) => session.name === name || recorded.has(session.sessionId),
  )
}

async function recordOnRows(
  root: string,
  started: {
    readonly name: string
    readonly id: string
    readonly stems: readonly string[]
  },
  deps: StartDeps,
): Promise<StartOutcome> {
  const { name, id, stems } = started
  const resolved = await resolveSessionId(
    id,
    async () => (await deps.roster()) ?? [],
    deps,
  )
  if (!resolved.ok) {
    return unrecorded({ name, sessionId: id }, [], stems, resolved.message)
  }

  const session = { name, sessionId: resolved.sessionId }
  const recorded: string[] = []
  const problems: string[] = []
  for (const stem of stems) {
    const problem = await recordOne(root, stem, session)
    if (problem === undefined) recorded.push(stem)
    else problems.push(problem)
  }
  if (problems.length === 0) return { ok: true, session, recorded }

  const left = stems.filter((stem) => !recorded.includes(stem))
  return unrecorded(session, recorded, left, problems.join(' '))
}

/** What stopped the write, caught so a throw never loses the started session. */
async function recordOne(
  root: string,
  stem: string,
  { name, sessionId }: StartedSession,
): Promise<string | undefined> {
  try {
    const selector = { kind: 'stem', stem } as const
    const outcome = await recordSession(root, selector, sessionId, name)
    return outcome.ok ? undefined : outcome.message
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function unrecorded(
  session: StartedSession,
  recorded: readonly string[],
  left: readonly string[],
  cause: string,
): StartRefused {
  return {
    ok: false,
    reason: 'unrecorded',
    message: `${session.name} (${session.sessionId}) started, and ${left.join(', ')} does not name it yet. ${cause} Run canon tasks session ${session.sessionId} <task> for each rather than starting it again.`,
    session,
    recorded,
    left,
  }
}
