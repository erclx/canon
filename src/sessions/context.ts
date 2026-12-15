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
 * The tokens the session's last assistant turn held in context, being input
 * plus cache read plus cache creation, or what a later compaction kept. No
 * contract describes either entry, so a missing one or key reads null.
 */
export function contextTokens(tail: TranscriptTail | null): number | null {
  if (tail === null) return null

  const lines = tail.text.split('\n')
  // The first line of a cut window usually starts mid-entry, and one that parses cannot be told apart.
  const first = tail.cut ? 1 : 0

  for (let index = lines.length - 1; index >= first; index -= 1) {
    const entry = parseEntry(lines[index] ?? '')
    if (entry === null || entry.isSidechain === true) continue
    // A compaction replaces the context and writes no assistant entry until the next turn.
    if (entry.subtype === 'compact_boundary') return keptTokens(entry)
    if (entry.type !== 'assistant' || entry.isApiErrorMessage === true) continue

    const message = entryMessage(entry)
    // A restart marker and an API error carry a zeroed usage, which is no turn's context.
    if (message.model === '<synthetic>') continue

    return usageTotal(message.usage)
  }

  return null
}
