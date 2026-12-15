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

/**
 * The tokens the session's last assistant turn held in context, being input
 * plus cache read plus cache creation. No contract describes the usage entry,
 * so a missing tail, entry, or key reads null and never zero.
 */
export function contextTokens(tail: TranscriptTail | null): number | null {
  if (tail === null) return null

  const lines = tail.text.split('\n')
  // The first line of a cut window usually starts mid-entry, and one that parses cannot be told apart.
  const first = tail.cut ? 1 : 0

  for (let index = lines.length - 1; index >= first; index -= 1) {
    const entry = parseEntry(lines[index] ?? '')
    if (entry === null || entry.isSidechain === true) continue
    if (entry.type !== 'assistant' || entry.isApiErrorMessage === true) continue

    const message = entryMessage(entry)
    // A restart marker and an API error carry a zeroed usage, which is no turn's context.
    if (message.model === '<synthetic>') continue

    return usageTotal(message.usage)
  }

  return null
}
