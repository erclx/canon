import {
  entryMessage,
  parseEntry,
  readHead,
  readTail,
  type TranscriptTail,
} from '@/sessions/tail'

type Entry = Record<string, unknown>

/** How the operator's words reached the session. */
export type SaidRoute = 'typed' | 'mid-turn' | 'picked'

export interface OperatorTurn {
  /** When the operator typed or picked it, or null where the log dates none. */
  readonly at: string | null
  readonly route: SaidRoute
  /** The whole turn, so a reader sees the sentence around the matched words. */
  readonly text: string
  /**
   * The last thing the session had written when the operator typed, or the
   * question a pick answered. Null where the log cannot say.
   */
  readonly answered: string | null
}

/** Why a log says nothing either way about the words. */
export type SaidUnread =
  | 'read-failed'
  | 'no-mark'
  | 'unmarked'
  | 'broken-entry'
  | 'window'

export type SaidReading =
  /** Newest first, since a later turn can take back an earlier one. */
  | { readonly state: 'matched'; readonly turns: readonly OperatorTurn[] }
  | { readonly state: 'none' }
  | { readonly state: 'unread'; readonly reason: SaidUnread }

/**
 * The largest transcript measured ran to 876 MB and the median to 2 MB, so the
 * read covers nearly every log whole and holds one string of this size at most.
 */
const WINDOW_BYTES = 64 * 1024 * 1024

/** The marks a turn carries when something other than the operator sent it. */
const OTHER_SENDERS = new Set(['peer', 'task-notification'])

const PASTED = /<pasted_content\b[^>]*>[\s\S]*?(?:<\/pasted_content\b[^>]*>|$)/g

/** A turn the operator sent, or an entry whose sender the log does not say. */
type Candidate =
  | { readonly kind: 'turn'; readonly turn: OperatorTurn }
  | { readonly kind: 'unmarked'; readonly text: string }

interface Prompt {
  readonly route: SaidRoute
  readonly origin: unknown
  readonly content: unknown
  readonly timestamp: unknown
}

function isRecord(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/** Null where the content holds no text in either shape the client writes. */
function textOf(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null
  const texts = content.flatMap((block: unknown) =>
    isRecord(block) && block.type === 'text' && typeof block.text === 'string'
      ? [block.text]
      : [],
  )
  return texts.length === 0 ? null : texts.join('\n')
}

function isToolResult(content: unknown): boolean {
  return (
    Array.isArray(content) &&
    content.some(
      (block: unknown) => isRecord(block) && block.type === 'tool_result',
    )
  )
}

/** The desktop app marks what a person types there `sdk`, as a script's is. */
function isFromProgram(entry: Entry): boolean {
  return entry.promptSource === 'sdk' && entry.entrypoint !== 'claude-desktop'
}

/**
 * Collects every operator turn in a log, beside each entry that might be one
 * under a mark this reader does not know. The log's format is the client's own
 * and unpublished, so an unknown shape is kept as doubt and never dropped.
 */
class OperatorLog {
  readonly candidates: Candidate[] = []
  isMarked = false
  isBroken = false

  private hasSkippedFirst = false
  private readonly replies: { readonly at: number; readonly text: string }[] =
    []
  private readonly queuedAt = new Map<string, string>()

  add(entry: Entry): void {
    if (entry.isSidechain === true || entry.isCompactSummary === true) return

    if (entry.type === 'assistant') this.addReply(entry)
    if (entry.type === 'queue-operation') this.addQueued(entry)
    if (entry.type === 'user') this.addUser(entry)
    if (entry.type === 'attachment') this.addAttachment(entry)
  }

  private addReply(entry: Entry): void {
    const text = textOf(entryMessage(entry).content)
    const at = Date.parse(stringOf(entry.timestamp) ?? '')
    if (text !== null && !Number.isNaN(at)) this.replies.push({ at, text })
  }

  private addQueued(entry: Entry): void {
    const content = stringOf(entry.content)
    const at = stringOf(entry.timestamp)
    if (entry.operation === 'enqueue' && content !== null && at !== null) {
      this.queuedAt.set(content.trim(), at)
    }
  }

  private addUser(entry: Entry): void {
    const result = entry.toolUseResult
    if (isRecord(result) && 'questions' in result) {
      this.addPicked(result, stringOf(entry.timestamp))
      return
    }

    const { content } = entryMessage(entry)
    if (entry.isMeta === true || isToolResult(content)) return
    if (entry.promptSource !== 'queued') {
      this.addPrompt(
        {
          route: 'typed',
          origin: entry.origin,
          content,
          timestamp: entry.timestamp,
        },
        isFromProgram(entry),
      )
      return
    }

    // The entry is dated by when the queue drained, often a whole reply later.
    const timestamp = this.queuedAt.get((textOf(content) ?? '').trim())
    this.addPrompt({ route: 'typed', origin: entry.origin, content, timestamp })
  }

  private addAttachment(entry: Entry): void {
    const { attachment } = entry
    if (!isRecord(attachment) || attachment.type !== 'queued_command') return
    if (attachment.isMeta === true) return
    this.addPrompt({
      route: 'mid-turn',
      origin: attachment.origin,
      content: attachment.prompt,
      timestamp: attachment.timestamp,
    })
  }

  /**
   * Skips the first human turn seen, since a launch writes its session's first
   * one and the log marks it human. A read starting mid-log cannot place that
   * turn, so it skips one there too.
   */
  private addPrompt(prompt: Prompt, isProgram = false): void {
    const sender = isRecord(prompt.origin) ? prompt.origin.kind : undefined
    const text = textOf(prompt.content)

    if (sender !== 'human') {
      if (typeof sender === 'string' && OTHER_SENDERS.has(sender)) return
      this.candidates.push({ kind: 'unmarked', text: text ?? '' })
      return
    }

    this.isMarked = true
    if (!this.hasSkippedFirst) {
      this.hasSkippedFirst = true
      return
    }
    if (isProgram) return
    if (text === null) {
      this.isBroken = true
      return
    }

    const at = stringOf(prompt.timestamp)
    this.candidates.push({
      kind: 'turn',
      turn: { at, route: prompt.route, text, answered: this.replyBefore(at) },
    })
  }

  /** No launch can answer a question dialog, so the first pick counts too. */
  private addPicked(result: Entry, at: string | null): void {
    if (!isRecord(result.answers)) {
      this.candidates.push({ kind: 'unmarked', text: JSON.stringify(result) })
      return
    }

    this.isMarked = true
    const notes = isRecord(result.annotations) ? result.annotations : {}
    for (const [question, answer] of Object.entries(result.answers)) {
      if (typeof answer !== 'string') {
        this.isBroken = true
        continue
      }
      const beside = notes[question]
      const note = isRecord(beside) ? stringOf(beside.notes) : null
      this.candidates.push({
        kind: 'turn',
        turn: {
          at,
          route: 'picked',
          text: note === null ? answer : `${answer}\n${note}`,
          answered: question,
        },
      })
    }
  }

  private replyBefore(at: string | null): string | null {
    const typedAt = Date.parse(at ?? '')
    if (Number.isNaN(typedAt)) return null
    return this.replies.findLast((reply) => reply.at <= typedAt)?.text ?? null
  }
}

/**
 * Tests a turn for the words as an exact quote, ignoring case and spacing. The
 * words never match inside a longer one, so "go" misses "good", nor inside a
 * block the operator pasted, which is text somebody else wrote.
 */
function matcher(words: string): (text: string) => boolean {
  const quote = words.trim()
  const literal = quote
    .replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
    .replace(/\s+/g, '\\s+')
  const before = /^[\p{L}\p{N}]/u.test(quote) ? '(?<![\\p{L}\\p{N}])' : ''
  const after = /[\p{L}\p{N}]$/u.test(quote) ? '(?![\\p{L}\\p{N}])' : ''
  const pattern = new RegExp(`${before}${literal}${after}`, 'iu')
  return (text) => pattern.test(text.replace(PASTED, '\0'))
}

function readLog(tail: TranscriptTail): OperatorLog {
  const lines = tail.text.split('\n')
  if (tail.cut) lines.shift()

  const log = new OperatorLog()
  for (const line of lines) {
    if (line === '') continue
    const entry = parseEntry(line)
    if (entry === null) log.isBroken = true
    else log.add(entry)
  }
  return log
}

/**
 * Finds the operator turns in one session's log that hold the quoted words. A
 * log that cannot settle it reads `unread` with a reason and never `none`,
 * which claims the operator did not say it.
 */
export function readSaid(
  path: string,
  words: string,
  windowBytes: number = WINDOW_BYTES,
): SaidReading {
  let tail: TranscriptTail
  try {
    tail = readTail(path, windowBytes)
  } catch {
    return { state: 'unread', reason: 'read-failed' }
  }

  const log = readLog(tail)
  const holds = matcher(words)
  const found = log.candidates.filter((candidate) =>
    holds(candidate.kind === 'turn' ? candidate.turn.text : candidate.text),
  )

  // An unmarked entry after the newest match may be the operator taking it back.
  if (found.at(-1)?.kind === 'unmarked') {
    return { state: 'unread', reason: 'unmarked' }
  }

  const turns = found.flatMap((candidate) =>
    candidate.kind === 'turn' ? [candidate.turn] : [],
  )
  if (turns.length > 0) return { state: 'matched', turns: turns.toReversed() }
  if (tail.cut) return { state: 'unread', reason: 'window' }
  if (!log.isMarked) return { state: 'unread', reason: 'no-mark' }
  if (log.isBroken) return { state: 'unread', reason: 'broken-entry' }
  return { state: 'none' }
}

/**
 * The directory a session launched in, which places it in a project. A later
 * entry may name a scratch folder or another checkout it only visited.
 */
export function launchCwd(path: string): string | null {
  let head: string
  try {
    head = readHead(path)
  } catch {
    return null
  }

  for (const line of head.split('\n')) {
    const cwd = stringOf(parseEntry(line)?.cwd)
    if (cwd !== null) return cwd
  }
  return null
}
