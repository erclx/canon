import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fixtureReads } from '@/pr/poll/fixtures/reads'
import { runCheck, runPoll } from '@/pr/poll/run'

const HEAD = '1111111111111111111111111111111111111111'

// The commit a raced pass read, which the head moved off before that pass was
// posted. Only the marker names it, so a run that reads the submission stamp
// instead never sees this value at all.
const READ_HEAD = '2222222222222222222222222222222222222222'

// A pass, the worker's answer, and a close-out seconds later. Fixed values keep
// the derived age far past `STALE_AFTER`, so a case reaching STALLED reports
// rather than passing by drifting under the threshold.
const FIRST_PASS = '2026-08-20T02:00:00Z'
const RESPONSE_AT = '2026-08-20T02:02:16Z'
const CLOSE_OUT = '2026-08-20T02:03:52Z'

let root: string

// A git hook exports GIT_DIR, so a run under pre-push would resolve the fixture
// against the toolkit's own repository and every case would answer for the
// wrong tree.
const inheritedEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  )

const buildEnv = (): NodeJS.ProcessEnv => ({
  ...inheritedEnv(),
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_AUTHOR_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
})

const sh = (script: string): string =>
  execFileSync('bash', ['-c', script], {
    cwd: root,
    encoding: 'utf8',
    env: buildEnv(),
  })

interface Review {
  heading: string
  // The head a UI pass names in its own marker, which can trail the stamp.
  marker?: string
  // The commit GitHub pinned the review to, which a `PUT` rewrite never moves.
  stamp?: string
  submittedAt: string
}

const CODE_HEADINGS = new Set(['## Review', '## Review closed'])

interface Comment {
  createdAt: string
  heading: string
}

// On disk so one run rewrites the thread and the next reads it against the
// baseline. The scope record mirrors `pr review-state` for an unmarked thread, so
// a case fails on its behavior rather than on the read having moved.
const writeThread = (
  reviews: Review[],
  comments: Comment[],
  head = HEAD,
): void => {
  const lines = (rows: unknown[]): string =>
    rows.map((row) => `${JSON.stringify(row)}\n`).join('')

  writeFileSync(
    join(root, 'fixtures', 'reviews-7.jsonl'),
    lines(
      reviews.map((review) => ({
        body:
          review.marker === undefined
            ? `${review.heading}\n\nbody`
            : `${review.heading}\n\nbody\n\n<!-- review-ui: head=${review.marker} -->`,
        commit_id: review.stamp ?? head,
        submitted_at: review.submittedAt,
      })),
    ),
  )
  writeFileSync(
    join(root, 'fixtures', 'comments-7.jsonl'),
    lines(
      comments.map((comment) => ({
        body: `${comment.heading}\n\nbody`,
        created_at: comment.createdAt,
      })),
    ),
  )
  writeFileSync(join(root, 'fixtures', 'head-7.txt'), `${head}\n`)

  // Code family on top, UI in `ui`, covered when its marker or else its stamp names the head.
  const last = reviews
    .filter((review) => CODE_HEADINGS.has(review.heading))
    .at(-1)
  const lastUi = reviews
    .filter((review) => review.heading.startsWith('## UI review'))
    .at(-1)
  const uiCommit = lastUi?.marker ?? lastUi?.stamp ?? head
  const ui =
    lastUi === undefined
      ? { source: 'none', state: 'none', isCovered: false }
      : {
          commit: uiCommit,
          heading: lastUi.heading,
          isCovered: head.startsWith(uiCommit),
          source: lastUi.marker === undefined ? 'fallback' : 'marker',
          state: lastUi.heading === '## UI review' ? 'open' : 'closed',
        }
  writeScope({
    ...(last === undefined
      ? { source: 'none', state: 'none' }
      : {
          commit: head,
          heading: last.heading,
          source: 'fallback',
          state: last.heading === '## Review' ? 'open' : 'closed',
          submittedAt: last.submittedAt,
        }),
    ui,
  })
}

/** Overrides what the review-state read answers, which is how a marker reaches the poll. */
const writeScope = (record: Record<string, unknown>): void => {
  writeFileSync(join(root, 'fixtures', 'scope-7.json'), JSON.stringify(record))
}

interface PollResult {
  status: number
  stderr: string
  stdout: string
}

/** What a test does between two reads of a wait, in place of the timer alone. */
type Between = (ms: number) => Promise<void>

const pause: Between = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * One run in process, taking the verb's flags. `between` stands in for the
 * sleep, so a case changes the board at a known point in a wait.
 */
const poll = async (...args: (Between | string)[]): Promise<PollResult> => {
  const flags = args.filter((arg): arg is string => typeof arg === 'string')
  const between = args.find((arg): arg is Between => typeof arg === 'function')
  const value = (flag: string): null | number => {
    const at = flags.indexOf(flag)
    return at === -1 ? null : Number(flags[at + 1])
  }
  const out: string[] = []
  const err: string[] = []
  const cwd = join(root, 'repo')
  const status = await runPoll(
    {
      cwd,
      root: cwd,
      record: !flags.includes('--no-record'),
      wait: value('--wait'),
      every: value('--every') ?? 180,
      mode: flags.includes('--reported') ? 'reported' : 'plain',
    },
    fixtureReads(join(root, 'fixtures')),
    {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      sleep: between ?? pause,
    },
  )

  return { status, stderr: err.join('\n'), stdout: out.join('\n') }
}

/** The standing check in process. */
const check = async (number: string): Promise<PollResult> => {
  const out: string[] = []
  const err: string[] = []
  const status = await runCheck(
    join(root, 'repo'),
    number,
    fixtureReads(join(root, 'fixtures')),
    {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      sleep: pause,
    },
  )

  return { status, stderr: err.join('\n'), stdout: out.join('\n') }
}

/** How many reads a counter file holds since it was last cleared. */
const readCount = (path: string): number =>
  existsSync(path)
    ? readFileSync(path, 'utf8')
        .split('\n')
        .filter((line) => line !== '').length
    : 0

// The fake refuses the reviews and comments reads while this file exists, which
// is how a run reaches the carry-forward path without needing the network to
// fail.
const breakView = (): void => {
  writeFileSync(join(root, 'fixtures', 'unreadable'), '')
}

// The fake refuses the comments read alone, leaving the reviews read healthy.
const breakComments = (): void => {
  writeFileSync(join(root, 'fixtures', 'comments-unreadable'), '')
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'poll-run-'))
  mkdirSync(join(root, 'fixtures'), { recursive: true })
  sh('git init -q repo')
  sh('git -C repo commit -q --allow-empty -m init')
})

afterEach(() => {
  rmSync(root, { force: true, recursive: true })
})

describe('poll', () => {
  it('should report only the close when the response predates the last review pass', async () => {
    writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
    expect((await poll()).stdout).toContain('SEEN')

    writeThread(
      [
        { heading: '## Review', submittedAt: FIRST_PASS },
        { heading: '## Review closed', submittedAt: CLOSE_OUT },
      ],
      [{ createdAt: RESPONSE_AT, heading: '## Review response' }],
    )
    expect((await poll()).stdout).toBe('CODE-CLOSED #7 at 1111111')
  })

  it('should report a response that lands after the last review pass', async () => {
    writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
    expect((await poll()).stdout).toContain('SEEN')

    writeThread(
      [{ heading: '## Review', submittedAt: FIRST_PASS }],
      [{ createdAt: RESPONSE_AT, heading: '## Review response' }],
    )
    expect((await poll()).stdout).toContain('RESPONSE  #7')
  })

  it('should report a response on a pull request carrying no review pass', async () => {
    writeThread([], [])
    expect((await poll()).stdout).toContain('OPENED')

    writeThread([], [{ createdAt: RESPONSE_AT, heading: '## Review response' }])
    expect((await poll()).stdout).toContain('RESPONSE  #7')
  })

  // A carried line has no stamps, so only the count test keeps them from reading as numbers.
  it('should classify nothing when a carried line supplies no stamps', async () => {
    writeThread(
      [{ heading: '## Review', submittedAt: FIRST_PASS }],
      [{ createdAt: RESPONSE_AT, heading: '## Review response' }],
    )
    expect((await poll()).stdout).toContain('SEEN')

    breakView()
    const carried = await poll()

    expect(carried.status).toBe(0)
    expect(carried.stdout).toBe('No movement.')
    expect(carried.stderr).toContain('#7 could not be read')
  })

  it('should report a comment posted under a heading outside the known set', async () => {
    writeThread([], [])
    expect((await poll()).stdout).toContain('OPENED')

    writeThread(
      [],
      [{ createdAt: RESPONSE_AT, heading: '## Something Unexpected' }],
    )
    const unmatched = await poll()
    expect(unmatched.stdout).toContain('UNMATCHED #7')
    expect(unmatched.stdout).toContain('## Something Unexpected')

    // The count caught up, so the same comment does not report a second time.
    expect((await poll()).stdout).toBe('No movement.')
  })

  it('should not report an evidence comment as unmatched or as a reply', async () => {
    writeThread([], [])
    expect((await poll()).stdout).toContain('OPENED')

    writeThread([], [{ createdAt: RESPONSE_AT, heading: '## Evidence' }])
    expect((await poll()).stdout).toBe('No movement.')
  })

  // The folded closing confirmation's shape must reach no classification at all.
  it('should report nothing when a comment carries no heading at all', async () => {
    writeThread([], [])
    expect((await poll()).stdout).toContain('OPENED')

    writeThread(
      [],
      [
        {
          createdAt: RESPONSE_AT,
          heading: '✅ All review findings addressed, CI green.',
        },
      ],
    )
    expect((await poll()).stdout).toBe('No movement.')
  })

  // A push between a pass's read and its post moves the stamp, and only the marker holds.
  it('should report a head the stamp claims is covered as seen', async () => {
    writeThread(
      [{ heading: '## Review', submittedAt: FIRST_PASS }],
      [],
      READ_HEAD,
    )
    expect((await poll()).stdout).toContain('SEEN')

    // GitHub stamps a review submitted after a push with the new head.
    writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [], HEAD)

    expect((await poll()).stdout).toContain(
      'SEEN      #7 -> 1111111, already covered by the last pass',
    )
  })

  it('should report a head the marker leaves uncovered as moved', async () => {
    writeThread(
      [{ heading: '## Review', submittedAt: FIRST_PASS }],
      [],
      READ_HEAD,
    )
    expect((await poll()).stdout).toContain('SEEN')

    // Only the marker still names the commit that pass actually read.
    writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [], HEAD)
    writeScope({
      commit: READ_HEAD,
      heading: '## Review',
      readAt: FIRST_PASS,
      source: 'marker',
      state: 'open',
      submittedAt: FIRST_PASS,
    })

    expect((await poll()).stdout).toContain('MOVED     #7')
  })

  it('should route a post-review-findings comment the same as a review response', async () => {
    writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
    expect((await poll()).stdout).toContain('SEEN')

    writeThread(
      [{ heading: '## Review', submittedAt: FIRST_PASS }],
      [{ createdAt: RESPONSE_AT, heading: '## Post-review findings' }],
    )
    expect((await poll()).stdout).toContain('RESPONSE  #7')
  })

  // A baseline the bash script wrote reads with no first-run flood.
  it('should read a baseline line the bash script wrote without reporting it', async () => {
    writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
    mkdirSync(join(root, 'repo', '.canon', 'tmp', 'pr', 'poll'), {
      recursive: true,
    })
    writeFileSync(
      join(root, 'repo', '.canon', 'tmp', 'pr', 'poll', 'baseline.txt'),
      `7 ${HEAD} ${HEAD} 0 unknown closed 0 none\n`,
    )

    expect((await poll()).stdout).toBe('No movement.')
  })

  // A timing run must leave the movement it saw for the next real run.
  it('should report movement without recording it under --no-record', async () => {
    writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
    const baseline = join(root, 'repo', '.canon', 'tmp', 'pr', 'poll')

    const inspected = await poll('--no-record')

    expect(inspected.stdout).toContain('#7')
    expect(existsSync(join(baseline, 'baseline.txt'))).toBe(false)
    expect((await poll()).stdout).toBe(inspected.stdout)
  })

  describe('a wait over held lines', () => {
    const REVIEW_AT = '2026-08-20T02:00:00Z'

    // A reply with no new commit is a RESPONSE, a line that routes to no act of the poll's own.
    const answered = (): void =>
      writeThread(
        [{ heading: '## Review closed', submittedAt: CLOSE_OUT }],
        [{ createdAt: '2026-08-20T03:00:00Z', heading: '## Review response' }],
      )

    it('should hold a RESPONSE to the cap and print it with the held count', async () => {
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      await poll()
      answered()
      const started = Date.now()

      const waited = await poll('--wait', '2', '--every', '1')

      expect(waited.status).toBe(0)
      expect(waited.stdout).toBe(
        'RESPONSE  #7 answered with no new commit\nHELD      1 line(s) above ended no wait',
      )
      expect(Date.now() - started).toBeGreaterThanOrEqual(2000)
    }, 10_000)

    it('should carry a held line into the exit an actionable line ends', async () => {
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      await poll()
      answered()

      // The RESPONSE is held on the first read, and the unmatched comment then ends the wait.
      const waited = await poll('--wait', '30', '--every', '1', async () =>
        writeThread(
          [{ heading: '## Review closed', submittedAt: CLOSE_OUT }],
          [
            {
              createdAt: '2026-08-20T03:00:00Z',
              heading: '## Review response',
            },
            { createdAt: '2026-08-20T03:01:00Z', heading: '## Surprise' },
          ],
        ),
      )

      expect(waited.status).toBe(0)
      expect(waited.stdout).toContain('RESPONSE  #7')
      expect(waited.stdout).toContain('UNMATCHED #7')
      expect(waited.stdout).toContain('HELD      1 line(s) above ended no wait')
    })

    it('should print every line in a once run with no wait, as before', async () => {
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      await poll()
      answered()

      const once = await poll()

      expect(once.stdout).toBe('RESPONSE  #7 answered with no new commit')
    })

    it('should print CODE-CLOSED once at its head and again on each later close', async () => {
      writeThread([{ heading: '## Review', submittedAt: REVIEW_AT }], [])
      expect((await poll()).stdout).toContain('SEEN')

      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      expect((await poll()).stdout).toBe('CODE-CLOSED #7 at 1111111')
      expect((await poll()).stdout).toBe('No movement.')

      writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
      await poll()
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      expect((await poll()).stdout).toBe('CODE-CLOSED #7 at 1111111')
    })

    it('should not print CODE-CLOSED again after a failed read of a closed review', async () => {
      writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
      await poll()
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      expect((await poll()).stdout).toBe('CODE-CLOSED #7 at 1111111')

      breakView()
      await poll()
      rmSync(join(root, 'fixtures', 'unreadable'))

      expect((await poll()).stdout).toBe('No movement.')
    })

    it('should print held lines a stopped wait never printed on the next run', async () => {
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      await poll()
      answered()
      const held = join(root, 'repo', '.canon', 'tmp', 'pr', 'poll', 'held.txt')
      // The process is stopped at its first sleep, after the held line was written.
      const stopped = new Error('stopped')
      await expect(
        poll('--wait', '30', '--every', '1', async () => {
          throw stopped
        }),
      ).rejects.toBe(stopped)
      expect(existsSync(held)).toBe(true)

      const next = await poll()

      expect(next.stdout).toBe('RESPONSE  #7 answered with no new commit')
      expect(existsSync(held)).toBe(false)
      expect((await poll()).stdout).toBe('No movement.')
    })

    it('should print held lines at the cap when the last read failed', async () => {
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      await poll()
      answered()
      const waited = await poll('--wait', '2', '--every', '0.5', async (ms) => {
        writeFileSync(join(root, 'fixtures', 'list-unreadable'), '')
        await pause(ms)
      })

      expect(waited.status).toBe(1)
      expect(waited.stdout).toContain('RESPONSE  #7')
    }, 10_000)

    it('should print no CODE-CLOSED on a first sighting of a closed review', async () => {
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])

      expect((await poll()).stdout).not.toContain('CODE-CLOSED')
    })
  })

  describe('a reported wait', () => {
    const closed: Review = {
      heading: '## Review closed',
      submittedAt: CLOSE_OUT,
    }
    const surprise: Comment = {
      createdAt: '2026-08-20T03:00:00Z',
      heading: '## Surprise',
    }

    it('should end on a review nobody answered', async () => {
      writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
      expect((await poll()).stdout).toContain('SEEN')

      const waited = await poll('--wait', '30', '--reported', async () => {
        throw new Error('slept past a line that ends the wait')
      })

      expect(waited.stdout).toMatch(/^STALLED {3}#7 open at 1111111/)
    })

    it('should end on an unknown comment and print the held close with it', async () => {
      writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
      await poll()
      writeThread([closed], [])

      const waited = await poll('--wait', '30', '--reported', async () =>
        writeThread([closed], [surprise]),
      )

      expect(waited.stdout).toBe(
        "CODE-CLOSED #7 at 1111111\nUNMATCHED #7 posted under '## Surprise'\nHELD      1 line(s) above ended no wait",
      )
    })

    it('should keep a held close for the next run when it is stopped', async () => {
      writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
      await poll()
      writeThread([closed], [])
      const stopped = new Error('stopped')
      await expect(
        poll('--wait', '30', '--reported', async () => {
          throw stopped
        }),
      ).rejects.toBe(stopped)

      expect((await poll()).stdout).toBe('CODE-CLOSED #7 at 1111111')
    })

    it('should hold past a pull request that fails every read', async () => {
      writeThread([closed], [])
      await poll()
      breakView()

      const waited = await poll('--wait', '1', '--every', '60', '--reported')

      expect(waited.stdout).toBe('No movement.')
      expect(waited.stderr).toContain('#7 could not be read')
    })
  })

  // A still board holds the wait to its cap and leaves the baseline as a plain run did.
  it('should print one No movement line at the wait cap and record nothing new', async () => {
    writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
    await poll()
    const baseline = join(
      root,
      'repo',
      '.canon',
      'tmp',
      'pr',
      'poll',
      'baseline.txt',
    )
    const settled = readFileSync(baseline, 'utf8')

    const waited = await poll('--wait', '1', '--every', '60')

    expect(waited.status).toBe(0)
    expect(waited.stdout).toBe('No movement.')
    expect(readFileSync(baseline, 'utf8')).toBe(settled)
  })

  // An interval as long as the cap once ended the wait after its first read.
  it('should hold a quiet wait to its cap when the interval matches it', async () => {
    writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
    await poll()
    const started = Date.now()

    const waited = await poll('--wait', '2', '--every', '2')

    expect(waited.stdout).toBe('No movement.')
    expect(Date.now() - started).toBeGreaterThanOrEqual(2000)
  }, 10_000)

  it('should exit on the first run that reports an actionable line', async () => {
    writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
    await poll()
    writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
    const started = Date.now()

    const waited = await poll('--wait', '60', '--every', '30')

    expect(waited.stdout).toContain('CODE-CLOSED #7')
    expect(waited.stdout).not.toContain('No movement.')
    expect(Date.now() - started).toBeLessThan(20_000)
  })

  it('should keep reading until a later run reports movement', async () => {
    writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
    await poll()
    const reads = join(root, 'fixtures', 'list-reads')
    rmSync(reads, { force: true })

    // The reply lands after the first pass wrote the baseline, so only a later read exits.
    const waited = await poll('--wait', '30', '--every', '1', async () =>
      writeThread(
        [{ heading: '## Review closed', submittedAt: CLOSE_OUT }],
        [{ createdAt: '2026-08-20T03:00:00Z', heading: '## Surprise' }],
      ),
    )

    expect(waited.status).toBe(0)
    expect(waited.stdout).toContain('UNMATCHED #7')
    expect(readCount(reads)).toBe(2)
  })

  it('should hold a wait past an open list that fails every read', async () => {
    writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
    writeFileSync(join(root, 'fixtures', 'list-unreadable'), '')
    const reads = join(root, 'fixtures', 'list-reads')
    rmSync(reads, { force: true })
    const started = Date.now()

    const waited = await poll('--wait', '2', '--every', '0.5')

    expect(waited.status).toBe(1)
    expect(waited.stderr).toContain('open pull request list could not be read')
    expect(readCount(reads)).toBeGreaterThanOrEqual(2)
    expect(Date.now() - started).toBeGreaterThanOrEqual(2000)
  }, 10_000)

  it('should hold a wait past a pull request that fails every read', async () => {
    writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
    await poll()
    breakView()

    const waited = await poll('--wait', '1', '--every', '60')

    expect(waited.stdout).toBe('No movement.')
    expect(waited.stderr).toContain('#7 could not be read')
  })

  // A failed comments read must not read as a thread with no replies.
  it('should carry a pull request forward when only the comments read fails', async () => {
    writeThread(
      [{ heading: '## Review', submittedAt: FIRST_PASS }],
      [{ createdAt: RESPONSE_AT, heading: '## Review response' }],
    )
    expect((await poll()).stdout).toContain('SEEN')

    breakComments()
    const carried = await poll()

    expect(carried.status).toBe(0)
    expect(carried.stdout).toBe('No movement.')
    expect(carried.stderr).toContain('#7 could not be read')
  })

  it('should read a review with no submission stamp as a pass with no age', async () => {
    writeThread([], [])
    writeFileSync(
      join(root, 'fixtures', 'reviews-7.jsonl'),
      `${JSON.stringify({ body: '## Review\n\nbody', commit_id: HEAD, submitted_at: null })}\n`,
    )
    writeScope({ reason: 'no-marker' })

    expect((await poll()).stdout).toContain('SEEN      #7 at 1111111')
  })

  // A blanked count would report every existing comment as UNMATCHED next run.
  it('should keep the unmatched count, UI token, and close on a carried line', async () => {
    const dir = join(root, 'repo', '.canon', 'tmp', 'pr', 'poll')
    const baseline = join(dir, 'baseline.txt')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      baseline,
      `7 ${HEAD} none 0 unknown closed 2 open-head-1111111\n`,
    )
    writeThread([], [])
    breakView()

    const carried = await poll()

    expect(carried.stdout).toBe('No movement.')
    expect(readFileSync(baseline, 'utf8')).toBe(
      `7 ${HEAD} none 0 unknown closed 2 open-head-1111111\n`,
    )
  })

  // Both refusal shapes fall back without changing the status.
  it('should fall back when the verb answers a refusal record', async () => {
    writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
    writeScope({ reason: 'no-marker' })

    const run = await poll()

    expect(run.status).toBe(0)
    expect(run.stdout).toContain('SEEN      #7 at 1111111')
  })

  it('should fall back when the verb exits nonzero', async () => {
    writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
    rmSync(join(root, 'fixtures', 'scope-7.json'))

    const run = await poll()

    expect(run.status).toBe(0)
    expect(run.stdout).toContain('SEEN      #7 at 1111111')
  })

  describe('UI review state', () => {
    const UI_AT = '2026-08-20T02:05:00Z'

    it('should report nothing about a UI pass when none was posted', async () => {
      writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
      expect((await poll()).stdout).toContain('SEEN')

      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])

      expect((await poll()).stdout).not.toContain('UI-')
    })

    it('should read the UI family as unread when the verb record carries no ui', async () => {
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      expect((await poll()).stdout).toContain('SEEN')

      writeThread(
        [
          { heading: '## Review closed', submittedAt: CLOSE_OUT },
          { heading: '## UI review closed', marker: HEAD, submittedAt: UI_AT },
        ],
        [],
      )
      writeScope({
        commit: HEAD,
        heading: '## Review closed',
        source: 'fallback',
        state: 'closed',
        submittedAt: CLOSE_OUT,
      })

      expect((await poll()).stdout).not.toContain('UI-')
    })

    it('should report an open UI pass at the head', async () => {
      writeThread([{ heading: '## Review', submittedAt: FIRST_PASS }], [])
      expect((await poll()).stdout).toContain('SEEN')

      writeThread(
        [
          { heading: '## Review', submittedAt: FIRST_PASS },
          { heading: '## UI review', marker: HEAD, submittedAt: UI_AT },
        ],
        [],
      )

      expect((await poll()).stdout).toContain('UI-OPEN   #7 open at 1111111')
    })

    it('should report a closed UI pass at the head', async () => {
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      expect((await poll()).stdout).toContain('SEEN')

      writeThread(
        [
          { heading: '## Review closed', submittedAt: CLOSE_OUT },
          { heading: '## UI review closed', marker: HEAD, submittedAt: UI_AT },
        ],
        [],
      )

      expect((await poll()).stdout).toContain('UI-CLOSED #7 closed at 1111111')
    })

    it('should report an edited UI close at the head its marker names', async () => {
      writeThread([{ heading: '## Review closed', submittedAt: CLOSE_OUT }], [])
      expect((await poll()).stdout).toContain('SEEN')

      // A `PUT` rewrite keeps the old stamp and moves the marker to the re-driven head.
      writeThread(
        [
          { heading: '## Review closed', submittedAt: CLOSE_OUT },
          {
            heading: '## UI review closed',
            marker: HEAD,
            stamp: READ_HEAD,
            submittedAt: UI_AT,
          },
        ],
        [],
      )

      expect((await poll()).stdout).toContain('UI-CLOSED #7 closed at 1111111')
    })

    describe('a rebase under both closes', () => {
      const closes: Review[] = [
        { heading: '## Review closed', submittedAt: CLOSE_OUT },
        {
          heading: '## UI review closed',
          marker: READ_HEAD,
          submittedAt: UI_AT,
        },
      ]
      const rebasedScope = (ui: Record<string, unknown>) => ({
        commit: READ_HEAD,
        heading: '## Review closed',
        readAt: CLOSE_OUT,
        review: {
          carriedAcross: 'rebase',
          carriedFrom: READ_HEAD,
          isCovered: true,
        },
        source: 'marker',
        state: 'closed',
        submittedAt: CLOSE_OUT,
        ui: {
          commit: READ_HEAD,
          heading: '## UI review closed',
          source: 'marker',
          state: 'closed',
          ...ui,
        },
      })

      it('should print one quiet line when both verdicts carried', async () => {
        writeThread(closes, [], READ_HEAD)
        expect((await poll()).stdout).toContain('SEEN')

        writeThread(closes, [], HEAD)
        writeScope(
          rebasedScope({
            carriedAcross: 'rebase',
            carriedFrom: READ_HEAD,
            isCovered: true,
          }),
        )
        const rebased = (await poll()).stdout

        expect(rebased).toContain('REBASED   #7 -> 1111111, verdicts carried')
        expect(rebased).not.toContain('MOVED')
        expect(rebased).not.toContain('UI-STALE')
      })

      it('should print one quiet line when the code close carried across a merge', async () => {
        writeThread(closes, [], READ_HEAD)
        expect((await poll()).stdout).toContain('SEEN')

        writeThread(closes, [], HEAD)
        writeScope({
          ...rebasedScope({ isBound: false, isCovered: true }),
          review: {
            carriedAcross: 'merge',
            carriedFrom: READ_HEAD,
            isCovered: true,
          },
        })
        const merged = (await poll()).stdout

        expect(merged).toContain('REBASED   #7 -> 1111111, verdicts carried')
        expect(merged).not.toContain('MOVED')
      })

      it('should keep MOVED when the code close carried across a merge and the UI close did not', async () => {
        writeThread(closes, [], READ_HEAD)
        expect((await poll()).stdout).toContain('SEEN')

        writeThread(closes, [], HEAD)
        writeScope({
          ...rebasedScope({ isCovered: false, reason: 'ui-behind' }),
          review: {
            carriedAcross: 'merge',
            carriedFrom: READ_HEAD,
            isCovered: true,
          },
        })
        const merged = (await poll()).stdout

        expect(merged).toContain('MOVED     #7 -> 1111111')
        expect(merged).not.toContain('REBASED')
      })

      it('should keep MOVED and UI-STALE when the rebase changed a driven path', async () => {
        writeThread(closes, [], READ_HEAD)
        expect((await poll()).stdout).toContain('SEEN')

        writeThread(closes, [], HEAD)
        writeScope(rebasedScope({ isCovered: false, reason: 'ui-behind' }))
        const rebased = (await poll()).stdout

        expect(rebased).toContain('MOVED     #7 -> 1111111')
        expect(rebased).toContain(
          'UI-STALE  #7 closed at 2222222, behind 1111111',
        )
        expect(rebased).not.toContain('REBASED')
      })
    })

    it('should report a closed UI pass a later push left behind the head', async () => {
      writeThread(
        [
          { heading: '## Review closed', submittedAt: CLOSE_OUT },
          {
            heading: '## UI review closed',
            marker: READ_HEAD,
            submittedAt: UI_AT,
          },
        ],
        [],
        READ_HEAD,
      )
      expect((await poll()).stdout).toContain('SEEN')

      // Only the marker says the verdict is about the older commit.
      writeThread(
        [
          { heading: '## Review closed', submittedAt: CLOSE_OUT },
          {
            heading: '## UI review closed',
            marker: READ_HEAD,
            submittedAt: UI_AT,
          },
        ],
        [],
        HEAD,
      )

      expect((await poll()).stdout).toContain(
        'UI-STALE  #7 closed at 2222222, behind 1111111',
      )
    })

    describe('a push landing between the payload read and the verb read', () => {
      const closes: Review[] = [
        { heading: '## Review closed', submittedAt: CLOSE_OUT },
        {
          heading: '## UI review closed',
          marker: READ_HEAD,
          submittedAt: UI_AT,
        },
      ]
      // The verb read the tip after the push, the payload before it.
      const pushedScope = {
        commit: READ_HEAD,
        head: HEAD,
        heading: '## Review closed',
        source: 'fallback',
        state: 'closed',
        submittedAt: CLOSE_OUT,
        ui: {
          commit: READ_HEAD,
          heading: '## UI review closed',
          isCovered: false,
          source: 'marker',
          state: 'closed',
        },
      }

      it('should print no UI line when the two reads name different heads', async () => {
        writeThread(closes, [], READ_HEAD)
        expect((await poll()).stdout).toContain('SEEN')

        writeThread(closes, [], READ_HEAD)
        writeScope(pushedScope)

        expect((await poll()).stdout).not.toContain('UI-')
      })

      it('should print UI-STALE on the next run once both reads agree', async () => {
        writeThread(closes, [], READ_HEAD)
        expect((await poll()).stdout).toContain('SEEN')
        writeThread(closes, [], READ_HEAD)
        writeScope(pushedScope)
        await poll()

        writeThread(closes, [], HEAD)
        writeScope(pushedScope)

        expect((await poll()).stdout).toContain(
          'UI-STALE  #7 closed at 2222222, behind 1111111',
        )
      })
    })
  })

  describe('evidence state', () => {
    const writeEvidence = (record: Record<string, unknown>): void => {
      writeFileSync(
        join(root, 'fixtures', 'evidence-7.json'),
        JSON.stringify(record),
      )
    }

    const baselineLine = (): string =>
      readFileSync(
        join(root, 'repo', '.canon', 'tmp', 'pr', 'poll', 'baseline.txt'),
        'utf8',
      ).trim()

    it('should report proof that settles after a reading owed it', async () => {
      writeThread([], [])
      writeEvidence({ owed: ['evidence'], reason: 'owed', uncaptured: [] })
      expect((await poll()).stdout).toContain('OPENED')

      writeEvidence({ owed: [], reason: 'settled', uncaptured: [] })

      expect((await poll()).stdout).toBe(
        'EVIDENCE  #7 proof settled at 1111111',
      )
    })

    it('should report proof settling after an uncaptured path', async () => {
      writeThread([], [])
      writeEvidence({ owed: [], reason: 'settled', uncaptured: ['src/a.tsx'] })
      expect((await poll()).stdout).toContain('OPENED')

      writeEvidence({ owed: [], reason: 'settled', uncaptured: [] })

      expect((await poll()).stdout).toBe(
        'EVIDENCE  #7 proof settled at 1111111',
      )
    })

    it('should read a deploy wait alone as settled proof', async () => {
      writeThread([], [])
      writeEvidence({ owed: ['evidence'], reason: 'owed', uncaptured: [] })
      expect((await poll()).stdout).toContain('OPENED')

      writeEvidence({ owed: ['preview'], reason: 'owed', uncaptured: [] })

      expect((await poll()).stdout).toBe(
        'EVIDENCE  #7 proof settled at 1111111',
      )
    })

    it('should record a first sighting already settled and print nothing for it', async () => {
      writeThread([], [])
      writeEvidence({ owed: [], reason: 'settled', uncaptured: [] })

      const first = await poll()

      expect(first.stdout).not.toContain('EVIDENCE')
      expect(baselineLine().split(' ')[10]).toBe('settled')
    })

    it('should print nothing when an older ten-field line meets settled proof', async () => {
      writeThread([], [])
      writeEvidence({ owed: [], reason: 'settled', uncaptured: [] })
      mkdirSync(join(root, 'repo', '.canon', 'tmp', 'pr', 'poll'), {
        recursive: true,
      })
      writeFileSync(
        join(root, 'repo', '.canon', 'tmp', 'pr', 'poll', 'baseline.txt'),
        `7 ${HEAD} none 0 unknown none 0 none unknown none\n`,
      )

      const run = await poll()

      expect(run.stdout).not.toContain('EVIDENCE')
      expect(baselineLine().split(' ')[10]).toBe('settled')
    })

    it('should keep the last reading standing when the check refuses', async () => {
      writeThread([], [])
      writeEvidence({ owed: ['evidence'], reason: 'owed', uncaptured: [] })
      expect((await poll()).stdout).toContain('OPENED')

      writeEvidence({ message: 'gh could not read', reason: 'gh-failed' })
      expect((await poll()).stdout).toBe('No movement.')
      expect(baselineLine().split(' ')[10]).toBe('owed')

      writeEvidence({ owed: [], reason: 'settled', uncaptured: [] })

      expect((await poll()).stdout).toBe(
        'EVIDENCE  #7 proof settled at 1111111',
      )
    })

    it('should store unread when the check refuses on a head that moved off settled proof', async () => {
      writeThread([], [])
      writeEvidence({ owed: [], reason: 'settled', uncaptured: [] })
      await poll()
      writeThread([], [], READ_HEAD)
      writeEvidence({ message: 'gh could not read', reason: 'gh-failed' })

      await poll()

      expect(baselineLine().split(' ')[10]).toBe('unread')
    })

    it('should keep an owed reading when the check refuses on a moved head', async () => {
      writeThread([], [])
      writeEvidence({ owed: ['evidence'], reason: 'owed', uncaptured: [] })
      await poll()
      writeThread([], [], READ_HEAD)
      writeEvidence({ message: 'gh could not read', reason: 'gh-failed' })

      await poll()

      expect(baselineLine().split(' ')[10]).toBe('owed')
    })

    it('should skip the read once proof settled at an unmoved head', async () => {
      writeThread([], [])
      writeEvidence({ owed: [], reason: 'settled', uncaptured: [] })
      await poll()
      rmSync(join(root, 'fixtures', 'evidence-reads.txt'))

      await poll()

      expect(readCount(join(root, 'fixtures', 'evidence-reads.txt'))).toBe(0)
    })
  })

  // The lift verb's check answers readiness, so the poll and the lift agree on it.
  describe('merge readiness', () => {
    const UI_AT = '2026-08-20T02:05:00Z'
    const closedAtHead: Review[] = [
      { heading: '## Review closed', submittedAt: CLOSE_OUT },
      { heading: '## UI review closed', marker: HEAD, submittedAt: UI_AT },
    ]

    const writeLift = (record: Record<string, unknown>): void => {
      writeFileSync(
        join(root, 'fixtures', 'lift-7.json'),
        JSON.stringify({ gates: [], head: HEAD, waitedSeconds: 0, ...record }),
      )
    }

    it('should report a ready pull request green with both closes at its head', async () => {
      writeThread(closedAtHead, [])
      expect((await poll()).stdout).toContain('SEEN')

      writeLift({
        isLifted: false,
        isOk: true,
        isReady: true,
        reason: 'already-ready',
      })

      expect((await poll()).stdout).toBe(
        'READY     #7 at 1111111, waiting only on the merge',
      )
    })

    it('should report a ready pull request once at the same head', async () => {
      writeThread(closedAtHead, [])
      writeLift({
        isLifted: false,
        isOk: true,
        isReady: true,
        reason: 'already-ready',
      })
      expect((await poll()).stdout).toContain('READY     #7')

      expect((await poll()).stdout).toBe('No movement.')
    })

    it('should not report a ready pull request whose check is pending', async () => {
      writeThread(closedAtHead, [])
      expect((await poll()).stdout).toContain('SEEN')

      writeLift({
        isLifted: false,
        isOk: false,
        isReady: true,
        reason: 'ci-pending',
      })

      expect((await poll()).stdout).not.toContain('READY')
    })

    it('should hold READY while a results row is pending and report it once filled', async () => {
      writeThread(closedAtHead, [])
      expect((await poll()).stdout).toContain('SEEN')
      writeLift({
        isLifted: false,
        isOk: false,
        isReady: true,
        reason: 'measurement-pending',
        pending: [
          { row: 'scan', run: 'https://github.com/o/r/actions/runs/1' },
        ],
      })
      expect((await poll()).stdout).not.toContain('READY')

      writeLift({
        isLifted: false,
        isOk: true,
        isReady: true,
        reason: 'already-ready',
      })

      expect((await poll()).stdout).toBe(
        'READY     #7 at 1111111, waiting only on the merge',
      )
    })

    // The lift gates on the required set alone, so READY waits on its running list for every other check.
    it('should hold READY while a non-required check runs and report it once that settles', async () => {
      writeThread(closedAtHead, [])
      expect((await poll()).stdout).toContain('SEEN')
      writeLift({
        isLifted: false,
        isOk: true,
        isReady: true,
        reason: 'already-ready',
        running: ['🍎 macOS Unit Tests'],
      })
      expect((await poll()).stdout).not.toContain('READY')

      writeLift({
        isLifted: false,
        isOk: true,
        isReady: true,
        reason: 'already-ready',
      })

      expect((await poll()).stdout).toBe(
        'READY     #7 at 1111111, waiting only on the merge',
      )
    })

    it('should name a failed non-required check on the READY line', async () => {
      writeThread(closedAtHead, [])
      expect((await poll()).stdout).toContain('SEEN')

      writeLift({
        advisory: ['🍎 macOS Unit Tests', '🐧 Linux Unit Tests'],
        isLifted: false,
        isOk: true,
        isReady: true,
        reason: 'already-ready',
      })

      expect((await poll()).stdout).toBe(
        'READY     #7 at 1111111, waiting only on the merge, advisory failed: 🍎 macOS Unit Tests, 🐧 Linux Unit Tests',
      )
    })

    it('should not report a draft every gate clears', async () => {
      writeThread(closedAtHead, [])
      expect((await poll()).stdout).toContain('SEEN')

      writeLift({ isLifted: false, isOk: true, reason: 'clear' })

      expect((await poll()).stdout).not.toContain('READY')
    })

    it('should report a ready pull request again once a push readies a new head', async () => {
      writeThread(closedAtHead, [])
      writeLift({
        isLifted: false,
        isOk: true,
        isReady: true,
        reason: 'already-ready',
      })
      expect((await poll()).stdout).toContain('READY     #7 at 1111111')

      writeThread(
        [
          { heading: '## Review closed', submittedAt: CLOSE_OUT },
          {
            heading: '## UI review closed',
            marker: READ_HEAD,
            submittedAt: UI_AT,
          },
        ],
        [],
        READ_HEAD,
      )
      writeLift({
        head: READ_HEAD,
        isLifted: false,
        isOk: true,
        isReady: true,
        reason: 'already-ready',
      })

      expect((await poll()).stdout).toContain('READY     #7 at 2222222')
    })
  })

  // Real commits on a bare origin, with a five-line file two sides can share.
  describe('base movement', () => {
    const LINES = ['one', 'two', 'three', 'four', 'five']

    const fileWith = (line: number, text: string): string =>
      LINES.map((original, index) => (index === line ? text : original)).join(
        '\n',
      )

    /** Commits files onto a branch cut from `start` and returns its sha. */
    const commit = (
      start: string,
      branch: string,
      files: Record<string, string>,
    ): string => {
      sh(`git -C repo checkout -q -B ${branch} ${start}`)
      for (const [path, content] of Object.entries(files)) {
        writeFileSync(join(root, 'repo', path), `${content}\n`)
      }
      sh(`git -C repo add -A -- ${Object.keys(files).join(' ')}`)
      sh(`git -C repo commit -q -m ${branch}`)

      return sh('git -C repo rev-parse HEAD').trim()
    }

    const pushMain = (sha: string): void => {
      sh(`git -C repo push -q -f origin ${sha}:refs/heads/main`)
    }

    /** Publishes a pull request at `head` with an empty thread. */
    const openPull = (number: string, head: string): void => {
      sh(`git -C repo push -q -f origin ${head}:refs/pull/${number}/head`)
      writeFileSync(join(root, 'fixtures', `reviews-${number}.jsonl`), '')
      writeFileSync(join(root, 'fixtures', `comments-${number}.jsonl`), '')
      writeFileSync(join(root, 'fixtures', `head-${number}.txt`), `${head}\n`)
      writeFileSync(
        join(root, 'fixtures', `scope-${number}.json`),
        JSON.stringify({ source: 'none', state: 'none' }),
      )
    }

    const listOpen = (...numbers: string[]): void => {
      writeFileSync(
        join(root, 'fixtures', 'open.txt'),
        `${numbers.join('\n')}\n`,
      )
    }

    let base: string

    beforeEach(() => {
      sh('git init -q --bare origin.git')
      sh(`git -C repo remote add origin "${join(root, 'origin.git')}"`)
      base = commit('HEAD', 'base', {
        'a.txt': LINES.join('\n'),
        'b.txt': LINES.join('\n'),
      })
      pushMain(base)
    })

    it('should report a branch main moved under on a path it writes', async () => {
      openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
      pushMain(commit(base, 'main2', { 'a.txt': fileWith(4, 'theirs') }))

      const first = (await poll()).stdout

      expect(first).toContain(
        'STALE     #7 main changed 1 file(s) it writes since its base: a.txt',
      )
      expect((await poll()).stdout).toBe('No movement.')
    })

    // More pull requests than the read pool, so out-of-order reads would print out of order.
    it('should report pull requests in list order however their reads finish', async () => {
      const numbers = ['3', '5', '7', '9', '11']
      for (const number of numbers) {
        openPull(number, commit(base, `pr${number}`, { 'a.txt': number }))
      }
      listOpen(...numbers)

      const opened = (await poll()).stdout
        .split('\n')
        .filter((line) => line.startsWith('OPENED'))
        .map((line) => /#(\d+)/.exec(line)?.[1])

      expect(opened).toEqual(numbers)
    })

    it('should not report a branch main moved under only on paths it does not write', async () => {
      openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
      pushMain(commit(base, 'main2', { 'b.txt': fileWith(4, 'theirs') }))

      expect((await poll()).stdout).not.toContain('STALE')
    })

    it('should report a conflicted branch once rather than also as stale', async () => {
      openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
      pushMain(commit(base, 'main2', { 'a.txt': fileWith(0, 'theirs') }))

      const run = (await poll()).stdout

      expect(run).toContain('conflict against main')
      expect(run).not.toContain('STALE')
    })

    it('should report a branch that turns stale after its first sighting', async () => {
      openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
      expect((await poll()).stdout).toContain('OPENED    #7')

      pushMain(commit(base, 'main2', { 'a.txt': fileWith(4, 'theirs') }))

      expect((await poll()).stdout).toContain('STALE     #7')
    })

    // The lift waits for a MOVED with no STALE, so a branch left behind says so again.
    it('should report a stale branch again when a push leaves it behind', async () => {
      const first = commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') })
      openPull('7', first)
      const main2 = commit(base, 'main2', { 'a.txt': fileWith(4, 'theirs') })
      pushMain(main2)
      expect((await poll()).stdout).toContain('STALE     #7')

      openPull('7', commit(first, 'pr7', { 'b.txt': fileWith(2, 'fix') }))
      const pushed = (await poll()).stdout

      expect(pushed).toContain('MOVED     #7')
      expect(pushed).toContain('STALE     #7')
    })

    it('should report a conflicted branch again when a push leaves it conflicting', async () => {
      const first = commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') })
      openPull('7', first)
      expect((await poll()).stdout).toContain('OPENED    #7')
      pushMain(commit(base, 'main2', { 'a.txt': fileWith(0, 'theirs') }))
      expect((await poll()).stdout).toContain('CONFLICT  #7')

      openPull('7', commit(first, 'pr7', { 'b.txt': fileWith(2, 'fix') }))
      const pushed = (await poll()).stdout

      expect(pushed).toContain('MOVED     #7')
      expect(pushed).toContain('CONFLICT  #7')
    })

    it('should not report a branch rebased onto main as stale', async () => {
      openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
      const main2 = commit(base, 'main2', { 'a.txt': fileWith(4, 'theirs') })
      pushMain(main2)
      expect((await poll()).stdout).toContain('STALE     #7')

      openPull(
        '7',
        commit(main2, 'rebased', {
          'a.txt': fileWith(0, 'mine').replace('five', 'theirs'),
        }),
      )
      const rebased = (await poll()).stdout

      expect(rebased).toContain('MOVED     #7')
      expect(rebased).not.toContain('STALE')
    })

    describe('a reported wait', () => {
      const fixture = (name: string, record: object): void =>
        writeFileSync(join(root, 'fixtures', name), JSON.stringify(record))

      it('should hold what a session reports and print it at the cap', async () => {
        const head = commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') })
        listOpen('7', '8', '9')
        openPull('7', head)
        openPull('8', commit(base, 'pr8', { 'b.txt': fileWith(0, 'mine') }))
        openPull('9', commit(base, 'pr9', { 'c.txt': 'new' }))
        fixture('evidence-7.json', {
          owed: ['evidence'],
          reason: 'owed',
          uncaptured: [],
        })
        await poll()

        listOpen('7', '8')
        pushMain(commit(base, 'main2', { 'b.txt': fileWith(4, 'theirs') }))
        fixture('scope-7.json', {
          commit: head,
          heading: '## Review closed',
          source: 'fallback',
          state: 'closed',
          submittedAt: CLOSE_OUT,
        })
        fixture('evidence-7.json', {
          owed: [],
          reason: 'settled',
          uncaptured: [],
        })
        fixture('lift-7.json', {
          gates: [],
          head,
          isOk: true,
          isReady: true,
          reason: 'already-ready',
        })

        const waited = await poll('--wait', '1', '--every', '60', '--reported')

        const lines = waited.stdout.split('\n')
        expect(lines.map((line) => line.split(/\s+/)[0]).toSorted()).toEqual([
          'CODE-CLOSED',
          'EVIDENCE',
          'GONE',
          'HELD',
          'READY',
          'STALE',
        ])
        expect(lines.at(-1)).toBe('HELD      5 line(s) above ended no wait')
      })

      it('should end on a conflict and print a held push with it', async () => {
        const first = commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') })
        openPull('7', first)
        await poll()
        openPull('7', commit(first, 'pr7', { 'b.txt': fileWith(2, 'fix') }))

        const waited = await poll('--wait', '30', '--reported', async () =>
          pushMain(commit(base, 'main2', { 'a.txt': fileWith(0, 'theirs') })),
        )

        expect(waited.stdout).toContain('MOVED     #7')
        expect(waited.stdout).toContain('CONFLICT  #7')
        expect(waited.stdout).toContain(
          'HELD      1 line(s) above ended no wait',
        )
      })

      it('should end on two pull requests that conflict with each other', async () => {
        openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
        await poll()
        openPull('8', commit(base, 'pr8', { 'a.txt': fileWith(0, 'yours') }))
        listOpen('7', '8')

        const waited = await poll('--wait', '30', '--reported', async () => {
          throw new Error('slept past a line that ends the wait')
        })

        expect(waited.stdout).toContain('OPENED    #8')
        expect(waited.stdout).toContain('OVERLAP   #7 #8 conflict on a.txt')
        expect(waited.stdout).toContain(
          'HELD      1 line(s) above ended no wait',
        )
      })
    })

    // The lift reads standing long after it was reported, so the check reads live.
    describe('standing check', () => {
      const baselinePath = (): string =>
        join(root, 'repo', '.canon', 'tmp', 'pr', 'poll', 'baseline.txt')

      it('should report a stale branch as standing', async () => {
        openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
        pushMain(commit(base, 'main2', { 'a.txt': fileWith(4, 'theirs') }))

        expect((await check('7')).stdout).toMatch(
          /^STALE {5}#7 standing at [0-9a-f]{7}$/,
        )
      })

      it('should report a conflicted branch as standing', async () => {
        openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
        pushMain(commit(base, 'main2', { 'a.txt': fileWith(0, 'theirs') }))

        expect((await check('7')).stdout).toMatch(
          /^CONFLICT {2}#7 standing at /,
        )
      })

      it('should report a branch rebased onto main as clear', async () => {
        const main2 = commit(base, 'main2', { 'a.txt': fileWith(4, 'theirs') })
        pushMain(main2)
        openPull(
          '7',
          commit(main2, 'rebased', { 'a.txt': fileWith(0, 'mine') }),
        )

        expect((await check('7')).stdout).toMatch(/^CLEAR {5}#7 at /)
      })

      it('should report a branch main moved under since the last poll as stale', async () => {
        openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
        expect((await poll()).stdout).toContain('OPENED    #7')
        const written = readFileSync(baselinePath(), 'utf8')

        pushMain(commit(base, 'main2', { 'a.txt': fileWith(4, 'theirs') }))
        const run = await check('7')

        expect(run.stdout).toMatch(/^STALE {5}#7 standing at /)
        expect(readFileSync(baselinePath(), 'utf8')).toBe(written)
      })

      // The stub exits 1 with its record, as the lift verb does on every refusal.
      const liftRecord = (number: string, gates: object[]): void => {
        writeFileSync(
          join(root, 'fixtures', `lift-${number}.json`),
          JSON.stringify({
            gates,
            head: HEAD,
            isLifted: false,
            isOk: false,
            reason: 'review-open',
            waitedSeconds: 0,
          }),
        )
      }

      it('should take the standing the lift verb reads over its own', async () => {
        const main2 = commit(base, 'main2', { 'a.txt': fileWith(4, 'theirs') })
        pushMain(main2)
        openPull(
          '7',
          commit(main2, 'rebased', { 'a.txt': fileWith(0, 'mine') }),
        )
        liftRecord('7', [
          { gate: 'review', isOk: false, reason: 'review-open' },
          { gate: 'standing', isOk: false, reason: 'standing-conflict' },
        ])

        expect((await check('7')).stdout).toBe(
          `CONFLICT  #7 standing at ${HEAD.slice(0, 7)}`,
        )
      })

      it('should read its own standing when the lift record carries none', async () => {
        openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
        pushMain(commit(base, 'main2', { 'a.txt': fileWith(4, 'theirs') }))
        liftRecord('7', [])

        expect((await check('7')).stdout).toMatch(/^STALE {5}#7 standing at /)
      })

      it('should refuse a pull request whose head it cannot read', async () => {
        const run = await check('9')

        expect(run.status).toBe(1)
        expect(run.stderr).toContain('#9 returned no head')
      })
    })

    it('should report nothing for two open pull requests that merge together cleanly', async () => {
      listOpen('7', '8')
      openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
      openPull('8', commit(base, 'pr8', { 'a.txt': fileWith(4, 'yours') }))

      expect((await poll()).stdout).not.toContain('OVERLAP')
    })

    it('should report two open pull requests that conflict on a shared path', async () => {
      listOpen('7', '8')
      openPull('7', commit(base, 'pr7', { 'a.txt': fileWith(0, 'mine') }))
      openPull('8', commit(base, 'pr8', { 'a.txt': fileWith(0, 'yours') }))

      expect((await poll()).stdout).toContain(
        'OVERLAP   #7 #8 conflict on a.txt',
      )
      expect((await poll()).stdout).toBe('No movement.')
    })
  })

  // A carried line misreads the unmatched count too, so nothing may read it as a number.
  it('should classify nothing when a carried line supplies no unmatched count', async () => {
    writeThread([], [])
    expect((await poll()).stdout).toContain('OPENED')

    writeThread(
      [],
      [{ createdAt: RESPONSE_AT, heading: '## Something Unexpected' }],
    )
    expect((await poll()).stdout).toContain('UNMATCHED #7')

    breakView()
    const carried = await poll()

    expect(carried.status).toBe(0)
    expect(carried.stdout).toBe('No movement.')
    expect(carried.stderr).toContain('#7 could not be read')
  })
})
