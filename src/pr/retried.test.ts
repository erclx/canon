import { describe, expect, it } from 'vitest'
import { parseRetried } from '@/pr/retried'

/** A log line as GitHub serves it, behind the runner's own timestamp. */
const at = (text: string): string => `2026-12-28T09:20:30.8309980Z ${text}`

const RULE = '─'.repeat(50)

/** The end of a real Playwright 1.66 run, colors included, with one failed, one retried, and two skipped. */
const RETRIED = [
  '\u001b[31m  1 failed\u001b[39m',
  `\u001b[31m    [webkit] › tests/a.spec.ts:4:1 › broken \u001b[2m${RULE}\u001b[22m\u001b[39m`,
  '\u001b[33m  1 flaky\u001b[39m',
  `\u001b[33m    [chromium] › tests/a.spec.ts:2:31 › menu › should open › on click \u001b[2m${RULE}\u001b[22m\u001b[39m`,
  '\u001b[33m  2 skipped\u001b[39m',
  '\u001b[32m  4 passed\u001b[39m\u001b[2m (1.1s)\u001b[22m',
].map(at)

const FOUND = {
  file: 'tests/a.spec.ts',
  line: 2,
  title: 'menu › should open › on click',
  project: 'chromium',
}

describe('parseRetried', () => {
  it('should give the file and title of a retried test and leave a failed one out', () => {
    expect(parseRetried(RETRIED.join('\n'))).toEqual({
      tests: [FOUND],
      isWhole: true,
    })
  })

  it('should read a test the runner also annotated once', () => {
    const annotated = [
      at('##[notice]  1 flaky'),
      `    [chromium] › tests/a.spec.ts:2:31 › menu › should open › on click ${RULE}`,
      '  4 passed (1.1s)',
    ]

    expect(parseRetried([...RETRIED, ...annotated].join('\n')).tests).toEqual([
      FOUND,
    ])
  })

  it('should read a test from a config naming no project', () => {
    const log = [
      at('  1 flaky'),
      at(`    tests/b.spec.ts:9:3 › saves ${RULE}`),
      at('  1 passed (2s)'),
    ].join('\r\n')

    expect(parseRetried(log).tests).toEqual([
      { file: 'tests/b.spec.ts', line: 9, title: 'saves' },
    ])
  })

  it('should find nothing in a log with no retried test', () => {
    const log = [
      at(' Test Files  15 passed (15)'),
      at(`    [webkit] › tests/a.spec.ts:4:1 › broken ${RULE}`),
      at('  4 passed (1.1s)'),
    ].join('\n')

    expect(parseRetried(log)).toEqual({ tests: [], isWhole: true })
  })

  it('should say the list is not whole when it names fewer tests than it counts', () => {
    const log = [
      at('  2 flaky'),
      at(`    [chromium] › tests/a.spec.ts:2:31 › opens ${RULE}`),
      at('    a line in a shape this reader does not know'),
    ].join('\n')

    expect(parseRetried(log)).toMatchObject({
      tests: [{ title: 'opens' }],
      isWhole: false,
    })
  })
})
