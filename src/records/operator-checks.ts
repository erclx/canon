import { shorten } from '@/records/counterpart'

export interface OperatorCheckFinding {
  readonly kind: 'operator-check-unreasoned'
  readonly subject: string
  readonly message: string
}

/** The two sections a plan writes an operator check in. */
const CHECKED_SECTIONS = ['Outcomes', 'Verification'] as const

const OPERATOR_CHECK =
  /^-[ \t]+(?:\[[ xX]\][ \t]+)?Operator check(?:[ \t]*\([^)]*\))?[ \t]*:/

/**
 * The reason follows the colon, since the task board's readers match
 * `Operator check:` with the colon attached.
 */
const REASONED = /Operator check:[ \t]+\((?:decision|taste|access)\)[ \t]+\S/

/**
 * Reports each operator check naming none of the three reasons one can have.
 * The sections arrive with fenced lines already dropped.
 */
export function checkOperatorChecks(
  sections: ReadonlyMap<string, readonly string[]>,
): OperatorCheckFinding[] {
  return CHECKED_SECTIONS.flatMap((section) => sections.get(section) ?? [])
    .map((line) => line.trim())
    .filter((line) => OPERATOR_CHECK.test(line) && !REASONED.test(line))
    .map((line) => ({
      kind: 'operator-check-unreasoned' as const,
      subject: shorten(line),
      message:
        'gives no reason it needs the operator. Write it as "- Operator check: (decision|taste|access) <what they confirm>", or as an ordinary outcome with how to run it when a session can run it.',
    }))
}
