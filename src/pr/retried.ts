import { stripVTControlCharacters } from 'node:util'

/** A test that failed and then passed on a retry, which leaves its check green. */
export interface RetriedTest {
  /** As the runner prints it, from the folder its config sits in. */
  readonly file: string
  readonly line: number
  readonly title: string
  /** The browser or project it ran under, absent when the config names none. */
  readonly project?: string
}

export interface RetriedRead {
  readonly tests: readonly RetriedTest[]
  /** False when the log counts more retried tests than this could read, so the list is short. */
  readonly isWhole: boolean
}

const TIMESTAMP = /^\uFEFF?\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/

/** The count Playwright opens its list with, behind an annotation or a task runner's prefix at most. */
const COUNT = /^(?:\S+\s+)?\s*(\d+) flaky$/

const TEST = /(?:^|\s)(?:\[([^\]]+)\] › )?([^\s›][^›]*?):(\d+):\d+ › (.+)$/

/** The line Playwright opens a run with, matched anywhere in a line since a false hit only costs a wait. */
const START = /\bRunning \d+ tests? using \d+ workers?\b/

/** The rule Playwright draws after a title to fill the line. */
const RULE = /\s*─+$/

/**
 * The retried tests a job log's Playwright summary lists, each once though an
 * annotation repeats it. Vitest prints nothing for a retried pass, so an empty
 * answer says nothing about unit tests.
 */
export function parseRetried(log: string): RetriedRead {
  const lines = stripVTControlCharacters(log)
    .split('\n')
    .map((line) => line.replace(TIMESTAMP, '').trimEnd())

  const found = new Map<string, RetriedTest>()
  let isWhole = true
  for (const [at, line] of lines.entries()) {
    const count = Number(COUNT.exec(line)?.[1] ?? 0)
    const tests = lines.slice(at + 1, at + 1 + count).flatMap(readTest)
    if (tests.length < count) isWhole = false
    for (const test of tests) {
      const { project, file, line: row, title } = test
      found.set(JSON.stringify([project, file, row, title]), test)
    }
  }
  return { tests: [...found.values()], isWhole }
}

/** Whether a job log shows Playwright ran, so a later run of the job could hold a retried test. */
export function startedPlaywright(log: string): boolean {
  return START.test(stripVTControlCharacters(log))
}

function readTest(line: string): RetriedTest[] {
  const match = TEST.exec(line)
  if (match === null) return []
  const [, project, file, row, title] = match
  return [
    {
      file,
      line: Number(row),
      title: title.replace(RULE, ''),
      ...(project !== undefined && { project }),
    },
  ]
}
