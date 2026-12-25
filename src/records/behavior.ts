import { type BehaviorRow, normalizeBehaviorText } from '@/design/behavior'
import { splitAtColon } from '@/records/ceiling'
import { readBullets, shorten } from '@/records/counterpart'

export interface BehaviorFinding {
  readonly kind: 'behavior-unstated'
  readonly subject: string
  readonly message: string
}

/**
 * The first colon followed by a mark ends the row text, so a row whose own
 * text carries a colon still reads whole.
 */
const BULLET = /^-[ \t]*(.+?):[ \t]*(here|out)\b[ \t]*,?[ \t]*(.*)$/i

const BULLET_FORM =
  'Write it under ## Behavior rows as "- <row>: here, <the check that proves it>" or "- <row>: out, <why>".'

/** Words alone, so `home/theme-menu` and "the home theme menu" compare equal. */
function asWords(text: string): string {
  return ` ${text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(' ')} `
}

/** The text after each entry's colon, where a plan names the surface a frame governs. */
function governedSurfaces(designReferences: readonly string[]): string[] {
  return readBullets(designReferences).map((entry) =>
    asWords(splitAtColon(entry)[1]),
  )
}

/** Row text the section states with a reason, keyed by its normalized form. */
function statedRows(section: readonly string[]): Map<string, boolean> {
  const stated = new Map<string, boolean>()
  for (const bullet of readBullets(section)) {
    const match = BULLET.exec(bullet)
    if (match === null) continue
    stated.set(normalizeBehaviorText(match[1]), match[3].trim() !== '')
  }
  return stated
}

/**
 * Reports each Behavior row of a surface named under `## Design references`
 * that `## Behavior rows` neither builds nor rules out with a reason. A surface
 * whose record holds no rows owes the section nothing.
 */
export function checkBehaviorRows(
  designReferences: readonly string[],
  section: readonly string[] | undefined,
  rows: readonly BehaviorRow[],
): BehaviorFinding[] {
  const governed = governedSurfaces(designReferences)
  const stated = statedRows(section ?? [])

  return rows
    .filter((row) => {
      const surface = asWords(row.surface)
      return governed.some((text) => text.includes(surface))
    })
    .flatMap((row): BehaviorFinding[] => {
      const reasoned = stated.get(row.behavior)
      if (reasoned === true) return []

      return [
        {
          kind: 'behavior-unstated',
          subject: shorten(`${row.surface}: ${row.behavior}`),
          message:
            reasoned === false
              ? `is marked with no check or reason after it. ${BULLET_FORM}`
              : `is a Behavior row of a surface the plan cites a design for and does not name. ${BULLET_FORM}`,
        },
      ]
    })
}
