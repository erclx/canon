import { namesMeasurement } from '@/labels/measurement'
import { findBacktickSpans } from '@/markdown/backticks'
import { type DensityKind, densityFindings } from '@/markdown/density'
import { bodyLines, visibleText } from '@/markdown/scan'
import { bulletStacks } from '@/markdown/stacks'
import {
  BLOCKQUOTE,
  CHECKPOINTS,
  HEADING,
  isSectionMarker,
  LIST_ITEM,
  TABLE_ROW,
} from '@/markdown/structure'

/**
 * The criteria `plan.md`'s `### Structure` states for every hand-written
 * record. `S6`, a full path in a section a parser reads, is not here, since
 * `canon tasks plan-reach` already reports a bare filename as unclaimed.
 */
export const STRUCTURE_CRITERIA = ['S1', 'S2', 'S3', 'S4', 'S5'] as const

export type StructureCriterion = (typeof STRUCTURE_CRITERIA)[number]

/** One place a record misses a criterion, an intake field spilling past its line, a bundle row no reader resolves, or a measured run with no place. */
export interface StructureEntry {
  readonly criterion:
    | StructureCriterion
    | 'intake-spill'
    | 'bundle-unresolved'
    | 'measured-run-unplaced'
  /** The line as an editor numbers it, frontmatter included. */
  readonly line: number
  readonly message: string
}

/**
 * The density limits a record criterion takes over. The paragraph limits are
 * left out, since the record standard caps no paragraph and names no run.
 */
const CRITERION_OF: Partial<Record<DensityKind, StructureCriterion>> = {
  'bullet-run': 'S2',
  'h3-opening': 'S3',
  'bullet-length': 'S4',
  'heading-depth': 'S5',
}

const MESSAGE: Record<StructureCriterion, string> = {
  S1: 'is a bold label standing alone as a section marker. Write it as an H2.',
  S2: 'opens a run of more than 5 plain bullets. Group them under H3s.',
  S3: 'opens with no lead sentence carrying what its bullets share.',
  S4: 'is a bullet past 200 characters. Make it a short paragraph, or split it.',
  S5: 'is an H4 or deeper. Fold it into its H3.',
}

/**
 * Every place a record misses `S1` to `S5`, in line order. `S2` to `S5` are the markdown
 * density limits, and `S1` is any line `isSectionMarker` reads as a bold section marker.
 */
export function structureFindings(text: string): StructureEntry[] {
  const lines = bodyLines(text)
  const found: StructureEntry[] = []

  for (const line of lines) {
    if (!line.fenced && isSectionMarker(line.text)) {
      found.push({ criterion: 'S1', line: line.number, message: MESSAGE.S1 })
    }
  }

  for (const density of densityFindings(lines)) {
    const criterion = CRITERION_OF[density.kind]
    if (criterion) {
      found.push({ criterion, line: density.line, message: MESSAGE[criterion] })
    }
  }

  return found.sort((a, b) => a.line - b.line)
}

/** An item heading, as `readItems` in `src/intake/items.ts` reads one. */
const ITEM_HEADING = /^###\s+\d+[a-z]*\.\s/i

/** A bolded field bullet, the one line `readItems` takes from a field. */
const FIELD = /^-\s+\*\*([^*]+):\*\*/

/** A groundwork lean or its falsifier, a bold-labeled bullet at any indent. */
const LEAN_FIELD = /^\s*-\s+\*\*(Leaning|Overturned by):\*\*/

/** Any heading, which closes the item above it. */
const SECTION = /^#{1,6}\s/

/**
 * Every block of content sitting under an intake field rather than on its line, one entry at
 * the block's first line. `canon intake list` reads a field's own line and nothing under it,
 * so a nested list or trailing paragraph never reaches the operator.
 */
export function intakeSpill(text: string): StructureEntry[] {
  const found: StructureEntry[] = []
  let item: string | undefined
  let field: string | undefined
  let spilling = false

  for (const line of bodyLines(text)) {
    if (line.fenced) continue

    const heading = ITEM_HEADING.exec(line.text)
    if (heading || SECTION.test(line.text)) {
      item = heading
        ? line.text.replace(/^###\s+/, '').split('.')[0]
        : undefined
      field = undefined
      spilling = false
      continue
    }

    if (item === undefined || line.text.trim() === '') continue

    const match = FIELD.exec(line.text)
    if (match) {
      field = match[1].trim()
      spilling = false
      continue
    }

    if (spilling) continue
    spilling = true

    const under = field ? `the ${field} field of item ${item}` : `item ${item}`
    found.push({
      criterion: 'intake-spill',
      line: line.number,
      message: `sits under ${under}, and canon intake list reads only a field's own line. Keep the content on the line, or split the item.`,
    })
  }

  return found
}

/**
 * The structure report for an app drive's log. A finding carries the measured number beside
 * every claim, so `S4` skips a labeled field. Spill is a cluster check, so it is not added.
 */
export function driveLogStructure(text: string): StructureEntry[] {
  const lines = text.split('\n')

  return structureFindings(text).filter(
    (entry) =>
      !(entry.criterion === 'S4' && FIELD.test(lines[entry.line - 1] ?? '')),
  )
}

/**
 * The structure report for a groundwork track's file. A bold `Leaning` or `Overturned by` bullet
 * at any indent skips `S4`, since the close copies it whole, and `S4` counts outside code spans.
 */
export function groundworkStructure(text: string): StructureEntry[] {
  const lines = text.split('\n')

  return structureFindings(text).filter(
    (entry) =>
      !(
        entry.criterion === 'S4' &&
        (LEAN_FIELD.test(lines[entry.line - 1] ?? '') ||
          withinProse(lines, entry))
      ),
  )
}

/**
 * The structure report for an intake cluster file. Item headings open on
 * their fields by the template's design, so `S3` skips them, and a field
 * carries its whole content on one line, so `S4` skips it.
 */
export function intakeStructure(text: string): StructureEntry[] {
  const lines = text.split('\n')
  const exempt = (entry: StructureEntry): boolean => {
    const source = lines[entry.line - 1] ?? ''
    if (entry.criterion === 'S3') return ITEM_HEADING.test(source)
    if (entry.criterion === 'S4') return FIELD.test(source)
    return false
  }

  return [
    ...structureFindings(text).filter((entry) => !exempt(entry)),
    ...intakeSpill(text),
  ].sort((a, b) => a.line - b.line)
}

/** The bullet at a line as the density scan reads it, with its lazy continuation lines joined. */
function bulletAt(lines: readonly string[], index: number): string {
  const parts = [(lines[index] ?? '').replace(LIST_ITEM, '').trim()]
  for (let next = index + 1; next < lines.length; next++) {
    const raw = lines[next]
    if (
      raw.trim() === '' ||
      LIST_ITEM.test(raw) ||
      HEADING.test(raw) ||
      TABLE_ROW.test(raw) ||
      BLOCKQUOTE.test(raw)
    ) {
      break
    }
    parts.push(raw.trim())
  }
  return parts.join(' ')
}

/** The characters of a bullet outside its code spans, an unclosed backtick run counting as text. */
function proseLength(bullet: string): number {
  const text = visibleText(bullet)
  let kept = text
  for (const span of findBacktickSpans(text).reverse()) {
    kept = kept.slice(0, span.start) + kept.slice(span.end)
  }
  return kept.length
}

/** Whether an `S4` entry's bullet holds within the limit once its code spans are left out. */
function withinProse(lines: readonly string[], entry: StructureEntry): boolean {
  return proseLength(bulletAt(lines, entry.line - 1)) <= CHECKPOINTS.bullet
}

const PLACE = /`(?:test|CI|operator)`/
const TIME_LIMIT = /\btimed[ -]out\b/gi
const VERIFICATION_HEADING = /^##\s+Verification\s*$/

/**
 * Each Verification bullet naming a measurement with none of the three places written as a code
 * span. It reports under structure alone, so no plan written before it is refused.
 */
function measuredRunUnplaced(text: string): StructureEntry[] {
  const lines = text.split('\n')
  const found: StructureEntry[] = []
  let inVerification = false

  for (const line of bodyLines(text)) {
    if (line.fenced) continue
    if (/^##\s/.test(line.text)) {
      inVerification = VERIFICATION_HEADING.test(line.text)
      continue
    }
    if (!inVerification || !LIST_ITEM.test(line.text)) continue

    const bullet = bulletAt(lines, line.number - 1)
    if (!namesMeasurement(bullet.replace(TIME_LIMIT, '')) || PLACE.test(bullet))
      continue

    found.push({
      criterion: 'measured-run-unplaced',
      line: line.number,
      message:
        'names a measured run with no place. Write `test`, `CI`, or `operator` as a code span beside it.',
    })
  }

  return found
}

/**
 * The most plain bullets one plan section may carry before it is reported. A plan is
 * amended after it is written, so it has room past the groups of 5 it is written in.
 */
export const PLAN_BULLET_CAP = 8

/**
 * The structure report for a plan, holding `S2` to `PLAN_BULLET_CAP`. A path with its reason, or a command with what it showed, is
 * what the plan standard asks a bullet to carry, and a writer cannot shorten the path or the
 * command, so `S4` counts a bullet outside its code spans.
 */
export function planStructure(text: string): StructureEntry[] {
  const lines = text.split('\n')

  return [
    ...structureFindings(text).filter(
      (entry) =>
        entry.criterion !== 'S2' &&
        !(entry.criterion === 'S4' && withinProse(lines, entry)),
    ),
    ...bulletStacks(bodyLines(text), PLAN_BULLET_CAP).map(
      (stack): StructureEntry => ({
        criterion: 'S2',
        line: stack.line,
        message: `opens a run of more than ${PLAN_BULLET_CAP} plain bullets. Group them under H3s.`,
      }),
    ),
    ...measuredRunUnplaced(text),
  ].sort((a, b) => a.line - b.line)
}
