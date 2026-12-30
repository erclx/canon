import { bodyLines } from '@/markdown/scan'
import { type RecordLength, wordsBelowTitle } from '@/records/session-map'

/** The one file the preferences kind reads, beside `launch.md` in the dispatch folder. */
export const PREFERENCES_FILE = 'preferences.md'

/**
 * The most words the operator's preferences hold, which `orchestrator-preferences.md` states
 * as `at most 150 words`. It lives here because a consumer project carries no such page.
 */
export const PREFERENCES_WORD_CAP = 150

export function measurePreferences(
  record: string,
  source: string,
): RecordLength {
  const words = wordsBelowTitle(bodyLines(source))

  return {
    record,
    words,
    cap: PREFERENCES_WORD_CAP,
    over: words > PREFERENCES_WORD_CAP,
  }
}
