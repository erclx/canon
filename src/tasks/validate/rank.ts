/**
 * Kept free of imports, since `blockers.ts` builds a pattern from `RANK_VERB`
 * while it loads, inside the circle the files under `src/tasks/` import in.
 */

/** The verbs that rank a row, as words, so the finding can print the list the pattern is built from. */
export const RANK_VERB_WORDS = [
  'leads',
  'heads',
  'opens',
  'closes',
  'trails',
  'precedes',
  'follows',
  'outranks',
  'sits under',
  'sits above',
  'sits below',
  'ranked ahead of',
  'ranked above',
  'ranked below',
] as const

export const RANK_VERB = new RegExp(
  `\\b(?:${RANK_VERB_WORDS.map((verb) => verb.replaceAll(' ', '\\s+')).join('|')})\\b`,
  'i',
)
