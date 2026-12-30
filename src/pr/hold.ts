/** The label that keeps a pull request out of every merge while it is on. */
export const HOLD_LABEL = 'hold'

export interface HeldPull {
  readonly state: 'open' | 'merged' | 'closed'
  readonly isHeld: boolean
}

/**
 * Everything the verb reads or writes, injected so it runs with no network. A
 * write answers nothing, since the read after it decides whether it landed.
 */
export interface HoldApi {
  /** Never answered from memory. `absent` is GitHub's 404, undefined a failed read. */
  readPull(): Promise<HeldPull | 'absent' | undefined>
  addLabel(): Promise<void>
  removeLabel(): Promise<void>
}

export type HoldRefusal =
  | 'no-pull'
  | 'gh-failed'
  /** The merge landed first, so there is nothing left to hold. */
  | 'already-merged'
  | 'pull-closed'
  /** GitHub answered, and the label does not read the way the write left it. */
  | 'label-failed'

export type HoldRecord =
  | {
      readonly reason: 'held' | 'released'
      readonly isOk: true
      readonly number: number
      /** False when the pull request already stood that way, so nothing was written. */
      readonly isChanged: boolean
    }
  | {
      readonly reason: HoldRefusal
      readonly isOk: false
      readonly number: number
    }

/** Whether a REST pull request's labels hold it. GitHub ignores case in a label's name. */
export function hasHoldLabel(
  labels: readonly { readonly name?: string }[] | undefined,
): boolean {
  return (labels ?? []).some(({ name }) => name?.toLowerCase() === HOLD_LABEL)
}

/** Holds one open pull request, reading it again after the write since a merge can win the race. */
export async function hold(api: HoldApi, number: number): Promise<HoldRecord> {
  const before = await api.readPull()
  const closed = holdRefusal(before)
  if (closed !== undefined) return refused(closed, number)
  if (isHeld(before)) return done('held', number, false)

  await api.addLabel()
  const after = await api.readPull()
  const lost = holdRefusal(after)
  if (lost !== undefined) return refused(lost, number)
  return isHeld(after)
    ? done('held', number, true)
    : refused('label-failed', number)
}

/** Takes the hold off, whatever state the pull request is in. */
export async function release(
  api: HoldApi,
  number: number,
): Promise<HoldRecord> {
  const before = await api.readPull()
  const unread = readRefusal(before)
  if (unread !== undefined) return refused(unread, number)
  if (!isHeld(before)) return done('released', number, false)

  await api.removeLabel()
  const after = await api.readPull()
  const lost = readRefusal(after)
  if (lost !== undefined) return refused(lost, number)
  return isHeld(after)
    ? refused('label-failed', number)
    : done('released', number, true)
}

type Read = HeldPull | 'absent' | undefined

function isHeld(read: Read): boolean {
  return typeof read === 'object' && read.isHeld
}

function readRefusal(read: Read): 'no-pull' | 'gh-failed' | undefined {
  if (read === undefined) return 'gh-failed'
  return read === 'absent' ? 'no-pull' : undefined
}

function holdRefusal(read: Read): HoldRefusal | undefined {
  if (typeof read !== 'object') return readRefusal(read)
  if (read.state === 'merged') return 'already-merged'
  return read.state === 'closed' ? 'pull-closed' : undefined
}

function refused(reason: HoldRefusal, number: number): HoldRecord {
  return { reason, isOk: false, number }
}

function done(
  reason: 'held' | 'released',
  number: number,
  isChanged: boolean,
): HoldRecord {
  return { reason, isOk: true, number, isChanged }
}
