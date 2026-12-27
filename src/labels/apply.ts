import { RISK_LABELS, SIZE_LABELS } from '@/labels/grade'

/** Labels of which a pull request carries one at a time. */
const FAMILIES: readonly (readonly string[])[] = [
  Object.values(SIZE_LABELS).map(({ label }) => label),
  Object.values(RISK_LABELS).map(({ label }) => label),
]

/** An older graded label, and the one whose arrival lets it go. */
export interface ReplacedLabel {
  /** Spelled as the pull request carries it. */
  readonly label: string
  readonly replacedBy: string
}

/** What a label apply decided to do, before any write. */
export interface LabelDiff {
  /** Earned labels the pull request lacks and the remote carries, so addable. */
  readonly toAdd: readonly string[]
  /** Every earned label the pull request lacks, whether or not it is addable. */
  readonly owed: readonly string[]
  /** Owed labels the remote does not carry, which are reported and never created. */
  readonly missingOnRemote: readonly string[]
  /** Graded labels to take off, each only once its replacement is on. */
  readonly toRemove: readonly ReplacedLabel[]
}

/**
 * Diffs what a branch earns against what its pull request carries and the remote
 * can attach. A label the remote lacks is set apart, since the REST add endpoint
 * would create it. Only an older graded label is ever removed. Names ignore case.
 */
export function diffLabels(
  earned: readonly string[],
  present: readonly string[],
  remote: readonly string[],
): LabelDiff {
  const fold = (labels: readonly string[]): Set<string> =>
    new Set(labels.map((label) => label.toLowerCase()))
  const has = fold(present)
  const carried = fold(remote)

  const isCarried = (label: string): boolean => carried.has(label.toLowerCase())

  const owed = earned.filter((label) => !has.has(label.toLowerCase()))

  return {
    owed,
    toAdd: owed.filter(isCarried),
    missingOnRemote: owed.filter((label) => !isCarried(label)),
    toRemove: earned
      .filter(isCarried)
      .flatMap((label) => olderInFamily(label, present)),
  }
}

function olderInFamily(
  replacedBy: string,
  present: readonly string[],
): ReplacedLabel[] {
  const family = FAMILIES.find((labels) => labels.includes(replacedBy)) ?? []
  const older = new Set(
    family
      .filter((label) => label !== replacedBy)
      .map((label) => label.toLowerCase()),
  )
  return present
    .filter((label) => older.has(label.toLowerCase()))
    .map((label) => ({ label, replacedBy }))
}
