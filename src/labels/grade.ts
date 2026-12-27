import { matchesPrefix } from '@/labels/coverage'
import type { SizeLimits } from '@/labels/map'

export type SizeLevel = 'S' | 'M' | 'L'
export type RiskLevel = 'low' | 'medium' | 'high'

/** A label canon names itself, with the color it is created in. */
export interface GradedLabel {
  readonly label: string
  readonly color: string
}

/** The size labels, smallest first. */
export const SIZE_LABELS: Record<SizeLevel, GradedLabel> = {
  S: { label: 'size: S', color: 'd0d7de' },
  M: { label: 'size: M', color: '8c959f' },
  L: { label: 'size: L', color: '57606a' },
}

/** The risk labels, lowest first. */
export const RISK_LABELS: Record<RiskLevel, GradedLabel> = {
  low: { label: 'risk: low', color: '2da44e' },
  medium: { label: 'risk: medium', color: 'd29922' },
  high: { label: 'risk: high', color: 'cf222e' },
}

const RISK_ORDER: readonly RiskLevel[] = ['low', 'medium', 'high']

/** A changed file, whose `lines` is 0 for a pure rename or a binary file. */
export interface ChangedFile {
  readonly path: string
  readonly lines: number
}

/**
 * Test files across the languages a target project uses. A folder counts only as
 * a whole segment, so `contest/` is no test.
 */
const TEST_PATHS: readonly RegExp[] = [
  /\.(?:test|spec)\.[^/]+$/,
  /_test\.[^/.]+$/,
  /(?:^|\/)test_[^/]+\.py$/,
  /(?:^|\/)(?:tests?|e2e|__tests__|__fixtures__|__snapshots__|fixtures|testdata)\//,
]

function isTestPath(path: string): boolean {
  return TEST_PATHS.some((pattern) => pattern.test(path))
}

export interface SizeOptions {
  readonly limits: SizeLimits
  /** Prefixes the map declines, which nobody reviews line by line. */
  readonly declined: readonly string[]
  /** True when GitHub listed fewer files than the change holds. */
  readonly isPartial: boolean
}

/**
 * Grades how much a reviewer reads. Tests are left out because they pad a change
 * that is easy to follow, unless they are all there is.
 */
export function gradeSize(
  files: readonly ChangedFile[],
  { limits, declined, isPartial }: SizeOptions,
): SizeLevel {
  if (isPartial) return 'L'

  const read = files.filter((file) => !matchesPrefix(file.path, declined))
  const source = read.filter((file) => !isTestPath(file.path))
  const counted = source.length > 0 ? source : read
  const lines = counted.reduce((total, file) => total + file.lines, 0)

  if (lines <= limits.small) return 'S'
  return lines <= limits.medium ? 'M' : 'L'
}

export interface RiskInput {
  /** The level the plan or the builder names. */
  readonly named?: RiskLevel
  /** Labels already on the pull request, whose risk is never lowered. */
  readonly present: readonly string[]
  readonly paths: readonly string[]
  readonly highPrefixes: readonly string[]
}

/**
 * The highest of the level named, the level already present, and `high` for a
 * listed path. Undefined when none of the three speaks, since a guess at `low`
 * would tell a reviewer to relax.
 */
export function gradeRisk(input: RiskInput): RiskLevel | undefined {
  const levels = new Set<RiskLevel | undefined>([
    input.named,
    presentRisk(input.present),
  ])
  if (input.paths.some((path) => matchesPrefix(path, input.highPrefixes))) {
    levels.add('high')
  }
  return RISK_ORDER.findLast((level) => levels.has(level))
}

/** The highest risk a pull request already carries. */
export function presentRisk(present: readonly string[]): RiskLevel | undefined {
  const held = new Set(present.map((label) => label.toLowerCase()))
  return RISK_ORDER.findLast((level) => held.has(RISK_LABELS[level].label))
}

export function parseRiskLevel(value: string): RiskLevel | undefined {
  return RISK_ORDER.find((level) => level === value)
}

export function isHigherRisk(level: RiskLevel, than?: RiskLevel): boolean {
  if (than === undefined) return true
  return RISK_ORDER.indexOf(level) > RISK_ORDER.indexOf(than)
}
