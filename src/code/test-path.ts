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

export function isTestPath(path: string): boolean {
  return TEST_PATHS.some((pattern) => pattern.test(path))
}
