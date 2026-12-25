import {
  entryMessage,
  parseEntry,
  readHead,
  readTail,
  type TranscriptTail,
} from '@/sessions/tail'

type Entry = Record<string, unknown>

/** How a turn reached the session, `unknown` where the log names no sender. */
export type SaidRoute = 'typed' | 'mid-turn' | 'picked' | 'unknown'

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
  | 'slash-command'
  | 'broken-entry'
  | 'window'

export type SaidReading =
  | {
      readonly state: 'matched'
      /** Newest first, since a later turn can take back an earlier one. */
      readonly turns: readonly OperatorTurn[]
      /**
       * Every turn after the newest match that is or may be the operator's,
       * newest first, since they can take a go back in other words.
       */
      readonly later: readonly OperatorTurn[]
    }
  | { readonly state: 'none' }
  | { readonly state: 'unread'; readonly reason: SaidUnread }

/**
 * The largest transcript measured ran to 876 MB and the median to 2 MB, so the
 * read covers nearly every log whole and holds one string of this size at most.
 */
const WINDOW_BYTES = 64 * 1024 * 1024

/** The marks a turn carries when something other than the operator sent it. */
const OTHER_SENDERS = new Set(['peer', 'task-notification'])

/**
 * A pasted block closes on the tag repeating its own id, since pasted text can
 * quote a closing tag of its own. A block with no such tag runs to the end.
 */
const PASTED =
  /<pasted_content\b(?:\s+id="([^"]+)")?[^>]*>[\s\S]*?(?:<\/pasted_content\s+id="\1"[^>]*>|$)/g

/** A shell command the operator ran, and what it printed. */
const SHELL = /<bash-(input|stdout|stderr)>[\s\S]*?(?:<\/bash-\1>|$)/g

/** A command as the client expands it, or as typed while a turn ran. */
const SLASH_COMMAND =
  /^\s*(?:<command-(?:message|name)>|\/[a-z][\w:-]*(?:\s|$))/i

/**
 * One entry the search weighs. A slash command is the operator's own act, and
 * its arguments are often a brief another session wrote for them to paste.
 */
type Candidate =
  | {
      readonly kind: 'turn' | 'slash-command' | 'unmarked'
      readonly turn: OperatorTurn
    }
  | { readonly kind: 'broken-entry' }

interface Prompt {
  readonly route: SaidRoute
  readonly origin: unknown
  readonly content: unknown
  readonly timestamp: unknown
}

export function isRecord(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function stringOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/**
 * The text of a question dialog's answer, or null on a shape it does not know.
 * The desktop app logs a pick of several as a list and the terminal joins it,
 * so a list is joined the same way.
 */
export function answerText(answer: unknown): string | null {
  if (!Array.isArray(answer)) return stringOf(answer)
  const isEveryString = answer.every((choice) => typeof choice === 'string')
  return isEveryString ? answer.join(', ') : null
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

function isImageOnly(content: unknown): boolean {
  return (
    Array.isArray(content) &&
    content.length > 0 &&
    content.every((block: unknown) => isRecord(block) && block.type === 'image')
  )
}

export function isToolResult(content: unknown): boolean {
  return (
    Array.isArray(content) &&
    content.some(
      (block: unknown) => isRecord(block) && block.type === 'tool_result',
    )
  )
}

/** The desktop app marks what a person types there `sdk`, as a script's is. */
export function isFromProgram(entry: Entry): boolean {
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

  private hasSkippedFirst = false
  private readonly replies: { readonly at: number; readonly text: string }[] =
    []
  private readonly queuedAt = new Map<string, string>()

  addBroken(): void {
    this.candidates.push({ kind: 'broken-entry' })
  }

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
    if (typeof sender === 'string' && OTHER_SENDERS.has(sender)) return

    const isOperator = sender === 'human'
    if (isOperator) {
      this.isMarked = true
      if (!this.hasSkippedFirst) {
        this.hasSkippedFirst = true
        return
      }
    }
    if (isProgram || isImageOnly(prompt.content)) return

    const text = textOf(prompt.content)
    if (text === null) {
      this.addBroken()
      return
    }

    const at = stringOf(prompt.timestamp)
    if (!isOperator) {
      this.addUnmarked(text, at)
      return
    }
    this.candidates.push({
      kind: SLASH_COMMAND.test(text) ? 'slash-command' : 'turn',
      turn: { at, route: prompt.route, text, answered: this.replyBefore(at) },
    })
  }

  private addUnmarked(text: string, at: string | null): void {
    this.candidates.push({
      kind: 'unmarked',
      turn: { at, route: 'unknown', text, answered: this.replyBefore(at) },
    })
  }

  /** No launch can answer a question dialog, so the first pick counts too. */
  private addPicked(result: Entry, at: string | null): void {
    if (!isRecord(result.answers)) {
      this.addUnmarked(JSON.stringify(result), at)
      return
    }

    this.isMarked = true
    const notes = isRecord(result.annotations) ? result.annotations : {}
    for (const [question, answer] of Object.entries(result.answers)) {
      const picked = answerText(answer)
      if (picked === null) {
        this.addBroken()
        continue
      }
      const beside = notes[question]
      const note = isRecord(beside) ? stringOf(beside.notes) : null
      this.candidates.push({
        kind: 'turn',
        turn: {
          at,
          route: 'picked',
          text: note === null ? picked : `${picked}\n${note}`,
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
 * Tests a turn for the words as an exact quote, ignoring case and spacing. They
 * never match inside a longer word, so "go" misses "good", nor in a pasted block
 * or a shell command, neither of which is the operator's word.
 */
function matcher(words: string): (text: string) => boolean {
  const quote = words.trim()
  const literal = quote
    .replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
    .replace(/\s+/g, '\\s+')
  const before = /^[\p{L}\p{N}]/u.test(quote) ? '(?<![\\p{L}\\p{N}])' : ''
  const after = /[\p{L}\p{N}]$/u.test(quote) ? '(?![\\p{L}\\p{N}])' : ''
  const pattern = new RegExp(`${before}${literal}${after}`, 'iu')
  return (text) => pattern.test(text.replace(PASTED, '\0').replace(SHELL, '\0'))
}

function readLog(tail: TranscriptTail): OperatorLog {
  const lines = tail.text.split('\n')
  if (tail.cut) lines.shift()

  const log = new OperatorLog()
  for (const line of lines) {
    if (line === '') continue
    const entry = parseEntry(line)
    if (entry === null) log.addBroken()
    else log.add(entry)
  }
  return log
}

/**
 * Finds the operator turns holding the quoted words. The newest entry that
 * holds them, or may, decides the state, since one this reader cannot vouch for
 * may take an older go back. Only a log read whole and clean answers `none`.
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

  const { candidates, isMarked } = readLog(tail)
  const holds = matcher(words)
  const mayHold = (candidate: Candidate): boolean => {
    return candidate.kind === 'broken-entry' || holds(candidate.turn.text)
  }

  const newest = candidates.findLastIndex(mayHold)
  const decider = candidates[newest]
  if (decider === undefined) {
    if (tail.cut) return { state: 'unread', reason: 'window' }
    if (!isMarked) return { state: 'unread', reason: 'no-mark' }
    return { state: 'none' }
  }
  if (decider.kind !== 'turn') return { state: 'unread', reason: decider.kind }

  return {
    state: 'matched',
    turns: candidates
      .flatMap((candidate) =>
        candidate.kind === 'turn' && mayHold(candidate) ? [candidate.turn] : [],
      )
      .toReversed(),
    later: candidates
      .slice(newest + 1)
      .flatMap((candidate) => ('turn' in candidate ? [candidate.turn] : []))
      .toReversed(),
  }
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
