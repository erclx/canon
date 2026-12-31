import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseRetried, startedPlaywright } from '@/pr/retried'

/** A log line as GitHub serves it, behind the runner's own timestamp. */
const at = (text: string): string => `2026-12-28T09:20:30.8309980Z ${text}`

const RULE = '─'.repeat(50)

/** The end of a real Playwright 1.66 run, colors included, with one failed, one retried, and two skipped. */
const RETRIED = readFileSync(
  new URL('./fixtures/playwright-retried.txt', import.meta.url),
  'utf8',
)

const FOUND = {
  file: 'tests/a.spec.ts',
  line: 2,
  title: 'menu › should open › on click',
  project: 'chromium',
}

describe('parseRetried', () => {
  it('should give the file and title of a retried test and leave a failed one out', () => {
    expect(parseRetried(RETRIED)).toEqual({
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

    expect(parseRetried([RETRIED, ...annotated].join('\n')).tests).toEqual([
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

describe('startedPlaywright', () => {
  it.each([
    [
      'colors',
      at(
        '\u001B[2mRunning \u001B[22m261\u001B[2m tests using \u001B[22m2\u001B[2m workers\u001B[22m',
      ),
    ],
    ['one test', at('Running 1 test using 1 worker')],
    ['a shard', at('Running 40 tests using 4 workers, shard 2 of 3')],
    ['a task runner prefix', at('web:e2e: Running 3 tests using 1 worker')],
  ])('should find the start line with %s', (_name, line) => {
    expect(startedPlaywright([at('$ test'), line, ''].join('\r\n'))).toBe(true)
  })

  it('should find none in a Vitest log', () => {
    const log = [
      at(
        '\u001B[1m\u001B[46m RUN \u001B[49m\u001B[22m v4.1.0 /home/runner/work',
      ),
      at(' ✓ src/a.e2e.test.ts (12 tests) 900ms'),
      at(' Test Files  15 passed (15)'),
      at('      Tests  120 passed (120)'),
    ].join('\n')

    expect(startedPlaywright(log)).toBe(false)
  })
})
