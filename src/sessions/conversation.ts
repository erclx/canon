import { closeSync, openSync, readSync } from 'node:fs'
import {
  isFromProgram,
  isRecord,
  isToolResult,
  stringOf,
} from '@/sessions/said'
import { entryMessage, parseEntry } from '@/sessions/tail'

type Entry = Record<string, unknown>

/** Who a turn came from, `unknown` where the log names no sender. */
export type Speaker =
  | 'operator'
  | 'session'
  | 'other-session'
  | 'summary'
  | 'unknown'

export interface ConversationTurn {
  readonly at: string | null
  readonly from: Speaker
  readonly text: string
  /** The question a picked answer replied to, and null on every other turn. */
  readonly question: string | null
}

/** Why a log cannot be read as a conversation. */
export type ConversationUnread =
  | 'read-failed'
  | 'broken-entry'
  | 'unknown-entry'
  | 'no-turns'

export type ConversationReading =
  | {
      readonly state: 'read'
      /** Whether the log was ever compacted, not whether a turn was dropped. */
      readonly compacted: boolean
      readonly cut: boolean
      /** Oldest first, as the conversation ran. */
      readonly turns: readonly ConversationTurn[]
    }
  | { readonly state: 'unread'; readonly reason: ConversationUnread }

export interface ConversationOptions {
  /** Go back past the last compaction to the start of the log. */
  readonly all?: boolean
  readonly maxChars?: number
  readonly chunkBytes?: number
}

/** About 30,000 tokens, over four times the median orchestrator's conversation. */
export const MAX_CHARS = 120_000

const CHUNK_BYTES = 8 * 1024 * 1024
const NEWLINE = 0x0a

/** The blocks that carry no words, being work the session did between turns. */
const SILENT_BLOCKS = new Set([
  'document',
  'image',
  'redacted_thinking',
  'thinking',
  'tool_result',
  'tool_use',
])

const COMMAND = /<command-name>([\s\S]*?)<\/command-name>/
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/

/** What a command the operator ran printed back, with nothing they typed. */
const PRINTED =
  /^\s*(?:<(bash-stdout|bash-stderr|local-command-stdout|local-command-stderr)>[\s\S]*?<\/\1>\s*)+$/

/**
 * The words in an entry's content, empty where it holds none, and null where
 * the shape is not one the client is known to write.
 */
function wordsOf(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null

  const texts: string[] = []
  let hasImage = false
  for (const block of content as unknown[]) {
    if (!isRecord(block)) return null
    if (block.type === 'text' && typeof block.text === 'string') {
      texts.push(block.text)
    } else if (
      typeof block.type !== 'string' ||
      !SILENT_BLOCKS.has(block.type)
    ) {
      return null
    }
    hasImage ||= block.type === 'image'
  }
  return texts.length === 0 && hasImage ? '[image]' : texts.join('\n')
}

/**
 * A prompt as the person typed it, with a slash command folded back from the
 * tags the client expands it into. Empty where they typed none of it.
 */
export function typedText(content: unknown): string | null {
  const words = wordsOf(content)
  if (words === null) return null
  if (PRINTED.test(words)) return ''

  const command = COMMAND.exec(words)?.[1]?.trim()
  if (command === undefined || !words.trimStart().startsWith('<command-')) {
    return words.trim()
  }
  const args = COMMAND_ARGS.exec(words)?.[1]?.trim() ?? ''
  return `${command} ${args}`.trim()
}

/**
 * Yields each line of a log of any size, holding one chunk and one line at a
 * time. `ended` is false on a last line still missing its newline.
 */
function* readLines(
  path: string,
  chunkBytes: number,
): Generator<{ readonly line: string; readonly ended: boolean }> {
  const fd = openSync(path, 'r')
  try {
    const chunk = Buffer.alloc(chunkBytes)
    let pending: Buffer[] = []
    for (;;) {
      const read = readSync(fd, chunk, 0, chunkBytes, null)
      if (read === 0) break

      let start = 0
      let end = chunk.subarray(0, read).indexOf(NEWLINE)
      while (end !== -1) {
        pending.push(chunk.subarray(start, end))
        yield { line: Buffer.concat(pending).toString('utf8'), ended: true }
        pending = []
        start = end + 1
        end = chunk.subarray(0, read).indexOf(NEWLINE, start)
      }
      // Copied, since the next read overwrites the chunk.
      pending.push(Buffer.from(chunk.subarray(start, read)))
    }
    yield { line: Buffer.concat(pending).toString('utf8'), ended: false }
  } finally {
    closeSync(fd)
  }
}

/**
 * A message under a type this reader does not know. The client also logs copies
 * of what it sent the model, which carry a message and no `uuid`.
 */
function isUnknownTurn(entry: Entry): boolean {
  return isRecord(entry.message) && 'uuid' in entry
}

/**
 * Collects the turns of one log. The format is the client's own and
 * unpublished, so a shape it does not know sets `doubt` rather than being
 * dropped, and a compaction clears doubt about what it left behind.
 */
class Conversation {
  turns: ConversationTurn[] = []
  doubt: ConversationUnread | null = null
  compacted = false

  constructor(private readonly all: boolean) {}

  add(entry: Entry): void {
    if (entry.isSidechain === true) return
    if (entry.type === 'user') this.addUser(entry)
    else if (entry.type === 'assistant') this.addReply(entry)
    else if (entry.type === 'attachment') this.addAttachment(entry)
    else if (isUnknownTurn(entry)) this.doubt = 'unknown-entry'
  }

  private push(
    from: Speaker,
    text: string | null,
    at: unknown,
    question: string | null = null,
  ): void {
    if (text === null) {
      this.doubt = 'unknown-entry'
      return
    }
    if (text.trim() === '') return
    this.turns.push({ at: stringOf(at), from, text, question })
  }

  private addReply(entry: Entry): void {
    const words = wordsOf(entryMessage(entry).content)
    this.push('session', words?.trim() ?? null, entry.timestamp)
  }

  private addUser(entry: Entry): void {
    const { content } = entryMessage(entry)
    if (entry.isCompactSummary === true) {
      this.compacted = true
      if (!this.all) {
        this.turns = []
        this.doubt = null
      }
      this.push('summary', typedText(content), entry.timestamp)
      return
    }

    const result = entry.toolUseResult
    if (isRecord(result) && 'questions' in result) {
      this.addPicked(result, entry.timestamp)
      return
    }
    if (isToolResult(content)) return
    this.addPrompt(entry, content, entry.timestamp, isFromProgram(entry))
  }

  private addAttachment(entry: Entry): void {
    const { attachment } = entry
    if (!isRecord(attachment) || attachment.type !== 'queued_command') return
    this.addPrompt(attachment, attachment.prompt, attachment.timestamp, false)
  }

  /** A peer's message carries the meta mark too, so its origin is read first. */
  private addPrompt(
    source: Entry,
    content: unknown,
    at: unknown,
    isProgram: boolean,
  ): void {
    const kind = isRecord(source.origin) ? source.origin.kind : undefined
    if (kind === 'task-notification') return
    if (kind === 'peer') {
      this.push('other-session', typedText(content), at)
      return
    }
    if (source.isMeta === true) return
    const isOperator = kind === 'human' && !isProgram
    this.push(isOperator ? 'operator' : 'unknown', typedText(content), at)
  }

  private addPicked(result: Entry, at: unknown): void {
    if (!isRecord(result.answers)) {
      this.doubt = 'unknown-entry'
      return
    }
    const notes = isRecord(result.annotations) ? result.annotations : {}
    for (const [question, answer] of Object.entries(result.answers)) {
      const picked = Array.isArray(answer) ? answer.join(', ') : answer
      const beside = notes[question]
      const note = isRecord(beside) ? stringOf(beside.notes) : null
      const text = stringOf(picked)
      this.push(
        'operator',
        text === null || note === null ? text : `${text}\n${note}`,
        at,
        question,
      )
    }
  }
}

function lengthOf(turn: ConversationTurn): number {
  return turn.text.length + (turn.question?.length ?? 0)
}

/**
 * Drops the oldest turns past the limit. The last summary stays, since it
 * stands for everything before it, and so does the newest turn at any length.
 */
function fit(
  turns: readonly ConversationTurn[],
  maxChars: number,
): readonly ConversationTurn[] {
  const pinned = turns.findLastIndex((turn) => turn.from === 'summary')
  const summary = turns[pinned]
  let left = maxChars
  let start = turns.length
  while (start > 0) {
    const turn = turns[start - 1]
    if (turn === undefined) break
    const reserved = summary && pinned < start - 1 ? lengthOf(summary) : 0
    const isNewest = start === turns.length
    if (!isNewest && lengthOf(turn) + reserved > left) break
    left -= lengthOf(turn)
    start -= 1
  }
  const kept = turns.slice(start)
  return summary && pinned < start ? [summary, ...kept] : kept
}

/**
 * Reads what was said in a session since its last compaction, that summary
 * included. Tool output, thinking, and subagent turns are left out. A shape it
 * does not know answers `unread`, so a partial read never passes for a whole one.
 */
export function readConversation(
  path: string,
  options: ConversationOptions = {},
): ConversationReading {
  const { all = false, maxChars = MAX_CHARS } = options
  const conversation = new Conversation(all)
  try {
    for (const { line, ended } of readLines(
      path,
      options.chunkBytes ?? CHUNK_BYTES,
    )) {
      if (line === '') continue
      const entry = parseEntry(line)
      if (entry !== null) conversation.add(entry)
      else if (ended) conversation.doubt = 'broken-entry'
    }
  } catch {
    return { state: 'unread', reason: 'read-failed' }
  }

  const { compacted, doubt, turns } = conversation
  if (doubt !== null) return { state: 'unread', reason: doubt }
  if (turns.length === 0) return { state: 'unread', reason: 'no-turns' }

  const kept = fit(turns, maxChars)
  return {
    state: 'read',
    compacted,
    cut: kept.length < turns.length,
    turns: kept,
  }
}
