import { entryMessage, parseEntry, type TranscriptTail } from '@/sessions/tail'

const USAGE_KEYS = [
  'input_tokens',
  'cache_read_input_tokens',
  'cache_creation_input_tokens',
] as const

function usageTotal(usage: unknown): number | null {
  if (typeof usage !== 'object' || usage === null) return null

  let total = 0
  for (const key of USAGE_KEYS) {
    const count = (usage as Record<string, unknown>)[key]
    if (typeof count !== 'number' || !Number.isFinite(count)) return null
    total += count
  }
  return total
}

function keptTokens(boundary: Record<string, unknown>): number | null {
  const metadata = boundary.compactMetadata
  if (typeof metadata !== 'object' || metadata === null) return null

  const kept = (metadata as Record<string, unknown>).postTokens
  return typeof kept === 'number' && Number.isFinite(kept) ? kept : null
}

/**
 * Walks the tail from its end over a session's own compactions and the replies
 * a model wrote, the two entries that say what the session holds or runs at.
 */
function* fromLast(
  tail: TranscriptTail | null,
): Generator<Record<string, unknown>> {
  if (tail === null) return

  const lines = tail.text.split('\n')
  // The first line of a cut window usually starts mid-entry, and one that parses cannot be told apart.
  const first = tail.cut ? 1 : 0

  for (let index = lines.length - 1; index >= first; index -= 1) {
    const entry = parseEntry(lines[index] ?? '')
    if (entry === null || entry.isSidechain === true) continue
    if (entry.subtype === 'compact_boundary') {
      yield entry
      continue
    }
    if (entry.type !== 'assistant' || entry.isApiErrorMessage === true) continue
    // A restart marker is no model's reply, and carries a zeroed usage.
    if (entryMessage(entry).model === '<synthetic>') continue

    yield entry
  }
}

/**
 * The tokens the session's last assistant turn held in context, being input
 * plus cache read plus cache creation, or what a later compaction kept. No
 * contract describes either entry, so a missing one or key reads null.
 */
export function contextTokens(tail: TranscriptTail | null): number | null {
  for (const entry of fromLast(tail)) {
    // A compaction replaces the context and writes no assistant entry until the next turn.
    return entry.subtype === 'compact_boundary'
      ? keptTokens(entry)
      : usageTotal(entryMessage(entry).usage)
  }
  return null
}

export interface RunsAt {
  readonly model: string | null
  readonly effort: string | null
}

/**
 * The model and effort of the last reply a model wrote, which a compaction
 * leaves standing. No contract describes either field, so a missing one reads
 * null rather than taking an older reply's value.
 */
export function runsAt(tail: TranscriptTail | null): RunsAt {
  for (const entry of fromLast(tail)) {
    if (entry.subtype === 'compact_boundary') continue

    return {
      model: stringOrNull(entryMessage(entry).model),
      effort: stringOrNull(entry.effort),
    }
  }
  return { model: null, effort: null }
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}
