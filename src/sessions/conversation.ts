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
 * The messages a compaction carried over word for word, which its summary says
 * nothing about. Empty where it kept none, and null on an unknown shape.
 */
function keptBy(boundary: Entry): ReadonlySet<unknown> | null {
  const metadata = boundary.compactMetadata
  const kept = isRecord(metadata) ? metadata.preservedMessages : undefined
  if (kept === undefined || kept === null) return new Set()
  return isRecord(kept) && Array.isArray(kept.uuids)
    ? new Set(kept.uuids)
    : null
}

function turn(
  from: Speaker,
  text: string | null,
  at: unknown,
  question: string | null = null,
): ConversationTurn[] | null {
  if (text === null) return null
  if (text.trim() === '') return []
  return [{ at: stringOf(at), from, text: text.trim(), question }]
}

/** A peer's message carries the meta mark too, so its origin is read first. */
function promptTurns(
  source: Entry,
  content: unknown,
  at: unknown,
  isProgram: boolean,
): ConversationTurn[] | null {
  const kind = isRecord(source.origin) ? source.origin.kind : undefined
  if (kind === 'task-notification') return []
  if (kind === 'peer') return turn('other-session', typedText(content), at)
  if (source.isMeta === true) return []
  const isOperator = kind === 'human' && !isProgram
  return turn(isOperator ? 'operator' : 'unknown', typedText(content), at)
}

function pickedTurns(result: Entry, at: unknown): ConversationTurn[] | null {
  if (!isRecord(result.answers)) return null
  const notes = isRecord(result.annotations) ? result.annotations : {}
  const turns: ConversationTurn[] = []
  for (const [question, answer] of Object.entries(result.answers)) {
    const picked = stringOf(Array.isArray(answer) ? answer.join(', ') : answer)
    if (picked === null) return null
    const beside = notes[question]
    const note = isRecord(beside) ? (stringOf(beside.notes) ?? '') : ''
    turns.push(...(turn('operator', `${picked}\n${note}`, at, question) ?? []))
  }
  return turns
}

function userTurns(entry: Entry): ConversationTurn[] | null {
  const { content } = entryMessage(entry)
  const at = entry.timestamp
  if (entry.isCompactSummary === true) {
    return turn('summary', typedText(content), at)
  }
  const result = entry.toolUseResult
  if (isRecord(result) && 'questions' in result) return pickedTurns(result, at)
  if (isToolResult(content)) return []
  return promptTurns(entry, content, at, isFromProgram(entry))
}

/** What one entry says, empty where nobody spoke, null on an unknown shape. */
function turnsIn(entry: Entry): ConversationTurn[] | null {
  if (entry.type === 'user') return userTurns(entry)
  if (entry.type === 'assistant') {
    return turn(
      'session',
      wordsOf(entryMessage(entry).content),
      entry.timestamp,
    )
  }
  if (entry.type === 'attachment') {
    const { attachment } = entry
    if (!isRecord(attachment) || attachment.type !== 'queued_command') return []
    const { prompt, timestamp } = attachment
    return promptTurns(attachment, prompt, timestamp, false)
  }
  return isUnknownTurn(entry) ? null : []
}

/** What one entry gave, beside the id a compaction may keep it by. */
interface Heard {
  readonly uuid: unknown
  readonly turns: readonly ConversationTurn[]
  readonly doubt: ConversationUnread | null
}

/**
 * Collects the turns of one log. The format is the client's own and
 * unpublished, so a shape it does not know leaves doubt rather than being
 * dropped, and a compaction clears doubt about what it did not keep.
 */
class Conversation {
  compacted = false

  private heard: Heard[] = []
  private ids = new Set<unknown>()
  private kept: ReadonlySet<unknown> | null = new Set()

  constructor(private readonly all: boolean) {}

  get turns(): ConversationTurn[] {
    return this.heard.flatMap((entry) => entry.turns)
  }

  get doubt(): ConversationUnread | null {
    return this.heard.find((entry) => entry.doubt !== null)?.doubt ?? null
  }

  addBroken(): void {
    this.hear({ uuid: undefined, turns: [], doubt: 'broken-entry' })
  }

  /** A kept message can be logged again after the summary, and counts once. */
  add(entry: Entry): void {
    if (entry.isSidechain === true) return
    if (entry.subtype === 'compact_boundary') this.kept = keptBy(entry)

    const { uuid } = entry
    if (uuid !== undefined && this.ids.has(uuid)) return
    const turns = turnsIn(entry)
    const heard: Heard = {
      uuid,
      turns: turns ?? [],
      doubt: turns === null ? 'unknown-entry' : null,
    }
    if (entry.isCompactSummary === true) this.compact(heard)
    else this.hear(heard)
  }

  private hear(heard: Heard): void {
    if (heard.turns.length === 0 && heard.doubt === null) return
    this.heard.push(heard)
    if (heard.uuid !== undefined) this.ids.add(heard.uuid)
  }

  /** Puts the kept messages after the summary, which covers what ran before. */
  private compact(summary: Heard): void {
    const { kept } = this
    this.compacted = true
    this.kept = new Set()
    const doubt = kept === null ? 'unknown-entry' : summary.doubt
    if (this.all) {
      this.hear({ ...summary, doubt })
      return
    }
    const carried = this.heard.filter(({ uuid }) => kept?.has(uuid))
    this.heard = []
    this.ids = new Set()
    for (const heard of [{ ...summary, doubt }, ...carried]) this.hear(heard)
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
 * and what it kept word for word included. Tool output, thinking, and subagent
 * turns are left out. An unknown shape answers `unread`, never a partial read.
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
      else if (ended) conversation.addBroken()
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
