import type { Command } from 'commander'
import { checkLift } from '@/commands/pr/lift'
import { readHeadRecord } from '@/commands/pr/head'
import { readReviewStateRecord } from '@/commands/pr/review-state'
import { readEvidenceGate } from '@/commands/pr/gates'
import {
  gh,
  listPages,
  readPages,
  readPull,
  waitSleep,
  withRateLimit,
} from '@/commands/pr/pull'
import type { Payload } from '@/pr/poll/classify'
import {
  mainRootOf,
  type PollIo,
  type PollReads,
  runCheck,
  runPoll,
} from '@/pr/poll/run'

interface PollCommandOptions {
  readonly check?: string
  readonly wait?: string
  readonly every?: string
  readonly reported?: boolean
  readonly record: boolean
}

/** The gap between reads in a wait, the interval the scheduled prompt used. */
const DEFAULT_EVERY_S = 180

export function registerPoll(pr: Command): void {
  pr.command('poll')
    .description('Report pull request movement since the last run')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--check <number>',
      'Print the standing line for one pull request and write nothing',
    )
    .option('--wait <seconds>', 'Hold until a line routes to an act or the cap')
    .option('--every <seconds>', 'Seconds between reads in a wait')
    .option(
      '--reported',
      'In a wait, end only on what no session reports by message',
    )
    .option('--no-record', 'Write neither the baseline nor the held lines')
    .addHelpText(
      'after',
      [
        '',
        'Reads every open pull request, classifies it against the baseline at',
        '.canon/tmp/pr/poll/baseline.txt under the main worktree root, and',
        'prints one line per movement, such as OPENED, MOVED, SEEN, RESPONSE,',
        'CODE-CLOSED, UI-CLOSED, READY, STALE, CONFLICT, OVERLAP, and GONE.',
        'A run with nothing to report prints `No movement.`',
        '',
        'Each line opens on a padded token the orchestrator routes on, so the',
        'text is a contract rather than a message. A read that failed prints a',
        '`poll:` line on stderr and the pull request keeps its last state.',
        '',
        `\`--wait <seconds>\` reads every \`--every\` seconds, ${DEFAULT_EVERY_S} by default,`,
        'and exits on the first line that routes to an act, holding the rest',
        'in held.txt beside the baseline until an exit prints them with a',
        'HELD count. It outlasts a foreground shell call, so run it in the',
        'background.',
        '',
        '`--reported` is for a wave whose builders and reviewers message the',
        'caller. It ends a wait only on STALLED, CONFLICT, OVERLAP, or',
        'UNMATCHED, and holds the rest to the cap. It needs `--wait`.',
        '',
        '`--check <number>` prints CLEAR, STALE, CONFLICT, or UNKNOWN for one',
        "pull request, read live through the lift's standing gate.",
        '',
        'Exit codes:',
        '  0  the pass ran, whether anything moved or not',
        '  1  the open list could not be read, a flag was malformed,',
        '     --reported came without --wait, or --check read no head',
        '',
        'Examples:',
        '  canon pr poll',
        '  canon pr poll --wait 1200',
        '  canon pr poll --wait 3600 --reported',
        '  canon pr poll --check 1341',
        '',
      ].join('\n'),
    )
    .action(async (opts: PollCommandOptions) => {
      process.exitCode = await runPollCommand(opts)
    })
}

/** A flag's value in seconds, null when absent and NaN when not positive. */
function seconds(value: string | undefined): null | number {
  if (value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : Number.NaN
}

const io: PollIo = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
  sleep: waitSleep,
}

async function runPollCommand(opts: PollCommandOptions): Promise<number> {
  const cwd = process.cwd()
  const root = await mainRootOf(cwd)
  if (root === null) {
    io.err('poll: not a git repository, so nothing is classified')
    return 1
  }

  if (opts.reported && opts.wait === undefined) {
    io.err('poll: --reported needs --wait')
    return 1
  }

  const reads = liveReads(cwd)
  if (opts.check !== undefined) return runCheck(cwd, opts.check, reads, io)

  const wait = seconds(opts.wait)
  const every = seconds(opts.every) ?? DEFAULT_EVERY_S
  if (Number.isNaN(wait) || Number.isNaN(every)) {
    io.err('poll: --wait and --every take a positive number of seconds')
    return 1
  }

  const mode = opts.reported ? 'reported' : 'plain'

  return runPoll(
    { cwd, root, record: opts.record, wait, every, mode },
    reads,
    io,
  )
}

const text = (value: unknown): null | string =>
  typeof value === 'string' ? value : null

/** Each read goes through the `canon pr` readers in this process, so a page GitHub answers 304 costs no quota. */
function liveReads(cwd: string): PollReads {
  return {
    listOpen: async () => {
      const read = await readPages(cwd, 'repos/{owner}/{repo}/pulls?state=open')
      if (read.kind === 'refused') return null
      return read.rows
        .flatMap((row) => (typeof row.number === 'number' ? [row.number] : []))
        .toSorted((a, b) => a - b)
        .map(String)
    },
    readThread: async (number): Promise<null | Payload> => {
      const [reviews, comments] = await Promise.all([
        listPages<Record<string, unknown>>(
          cwd,
          `repos/{owner}/{repo}/pulls/${number}/reviews`,
          ['body', 'commit_id', 'submitted_at'],
        ),
        listPages<Record<string, unknown>>(
          cwd,
          `repos/{owner}/{repo}/issues/${number}/comments`,
          ['body', 'created_at'],
        ),
      ])
      if (reviews.kind === 'refused' || comments.kind === 'refused') {
        return null
      }
      return {
        comments: comments.rows.map((row) => ({
          body: text(row.body),
          createdAt: text(row.created_at),
        })),
        reviews: reviews.rows.map((row) => ({
          body: text(row.body),
          commit: { oid: text(row.commit_id) },
          submittedAt: text(row.submitted_at),
        })),
      }
    },
    readHead: async (number) => {
      // The tip is authoritative, since the object lags the ref after a push.
      const read = await readHeadRecord(cwd, number)
      if (read.kind === 'read' && read.record.tip !== '') return read.record.tip
      const pull = await readPull(cwd, number)
      return pull.kind === 'read' ? (pull.row.head?.sha ?? '') : ''
    },
    readReviewState: (number) => readReviewStateRecord(cwd, number),
    readLift: async (number) => {
      const record = await checkLift(cwd, Number(number))
      return record === undefined ? undefined : withRateLimit(record)
    },
    readEvidence: (number) => readEvidenceGate(cwd, number),
    readDefaultBranch: async () =>
      (
        (await gh(cwd, [
          'api',
          'repos/{owner}/{repo}',
          '--jq',
          '.default_branch',
        ])) ?? ''
      ).trim(),
  }
}
