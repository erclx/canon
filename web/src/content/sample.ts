/**
 * The test on the first screen, line for line as an agent wrote it, less the
 * indent of the two blocks around it. It is a copy taken at `commit`, so a
 * later edit to that file leaves it.
 */
export const sample = {
  file: 'reply-check.test.ts',
  path: 'src/hooks/reply-check.test.ts',
  commit: 'a23d6aecd',
}

/** One run of a line, colored as a string or as a keyword where it is one. */
export interface Run {
  readonly text: string
  readonly kind?: 'string' | 'keyword'
}

const plain = (text: string): Run => ({ text })
const string = (text: string): Run => ({ text, kind: 'string' })
const keyword = (text: string): Run => ({ text, kind: 'keyword' })

export const sampleLines: readonly (readonly Run[])[] = [
  [
    plain('it('),
    string("'should pass a link that resolves on disk'"),
    plain(', '),
    keyword('async'),
    plain(' () => {'),
  ],
  [
    plain('  '),
    keyword('const'),
    plain(' check = '),
    keyword('await'),
    plain(' checkReply('),
  ],
  [plain('    '), string("'See [it](src/real.ts).'"), plain(',')],
  [
    plain('    inputs({ exists: (path) => path === '),
    string("'/main/src/real.ts'"),
    plain(' }),'),
  ],
  [plain('  )')],
  [],
  [plain('  expect(check.ok).toBe('), keyword('true'), plain(')')],
  [plain('})')],
]
