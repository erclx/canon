import {
  type BackgroundDeps,
  backgroundDeps,
  launchBackground,
  liveSession,
} from '@/dispatch/background'
import { readSavedLines } from '@/dispatch/lines'
import {
  checkInput,
  findTask,
  type PromptRefusal,
  sessionName,
  sharedReviewerCommand,
} from '@/dispatch/prompts'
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

/**
 * Starts the one reviewer a wave shares and records it on every row named.
 * Every check runs before the launch, since nothing takes a started session
 * back, and a failure after it names the session rather than inviting a retry.
 */
export async function startReviewer(
  root: string,
  input: StartInput,
  deps: BackgroundDeps = backgroundDeps(root),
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
  const running = liveSession(name, live, [...rows.values()])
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
  const launched = await launchBackground(
    { name, model, effort, prompt },
    deps.launch,
  )
  if (!launched.ok) {
    return { ok: false, reason: 'launch-failed', message: launched.message }
  }

  return recordOnRows(
    root,
    { name, id: launched.id, stems: [...rows.keys()] },
    deps,
  )
}

async function recordOnRows(
  root: string,
  started: {
    readonly name: string
    readonly id: string
    readonly stems: readonly string[]
  },
  deps: BackgroundDeps,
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
