import type { Command } from 'commander'
import { resolve } from 'node:path'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { fastForwardMain, mainWorktreeRoot } from '@/git/worktree'
import { hasHoldLabel } from '@/pr/hold'
import { readBaseReading } from '@/pr/lift'
import {
  type GhAnswer,
  merge,
  type MergeApi,
  type MergeOutcome,
  type MergeRecord,
  type MergeRefusal,
  type MergeRequest,
} from '@/pr/merge'
import type { RestCommit } from '@/pr/rest'
import { settleTask, type TaskSettlement } from '@/tasks/settle'
import { intro, logInfo, logStep, logWarn, outro } from '@/cli/ui'
import {
  GH_TIMEOUT_MS,
  PULL_REFUSALS,
  ReadOptions,
  forgetGhReads,
  gitRunner,
  listPages,
  noteRateLimit,
  rateLimitMessage,
  refuseWith,
  readPull,
  refusePull,
  resolvePullNumber,
  withRateLimit,
} from '@/commands/pr/pull'
import { handOver, readMainCode } from '@/commands/pr/main-code'
import { runWave, waveInputProblem } from '@/commands/pr/merge-wave'
import {
  readChecksGate,
  readFullRun,
  warnAdvisory,
  warnFailed,
  warnNotStarted,
  warnRerun,
} from '@/commands/pr/gates'

interface MergeCommandOptions extends ReadOptions {
  readonly dryRun?: boolean
  /** Commander sets this false on `--no-pull` and true otherwise. */
  readonly pull?: boolean
  readonly whenReady?: boolean
  readonly release?: boolean
  readonly wait?: string
  readonly allowCiNotStarted?: boolean
}

export function registerMerge(pr: Command): void {
  pr.command('merge')
    .description(
      "Squash-merge a ready pull request with a message carrying only the change: its Summary, Key changes, and Technical context, or a bot pull request's own changelog or package table",
    )
    .argument(
      '[pulls...]',
      'Pull request number to merge, defaulting to this branch, or several numbers and branches with --when-ready',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--dry-run',
      'Print the title and description, on a refusal too, and merge nothing',
    )
    .option(
      '--no-pull',
      'Leave the main worktree where it is after the merge, rather than fast-forwarding it',
    )
    .option(
      '--allow-ci-not-started',
      "Merge past checks GitHub never started, on the operator's word alone",
    )
    .option(
      '--when-ready',
      'Wait on each named pull request and merge it once its gates clear',
    )
    .option(
      '--release',
      'With --when-ready, merge the release after the last one, and in canon upgrade every install',
    )
    .option(
      '--wait <seconds>',
      'With --when-ready, how long to wait in all, defaulting to 4 hours',
    )
    .addHelpText(
      'after',
      [
        '',
        'The operator runs this verb, or an orchestrator runs it on the',
        "operator's word for one named pull request. A deny on `gh pr merge`",
        'and the REST merge keeps an agent off the other forms. The seeded',
        'settings carry no rule on this verb, so the permission mode decides',
        'whether a call prompts.',
        '',
        'The title is the pull request title plus ` (#<number>)`. The',
        "description is the body's `## Summary`, `## Key changes`, and",
        '`## Technical context`, in that order under their headings, with the',
        'UI pass line dropped, whatever order the page takes. Technical context',
        'is optional. Testing, the reviewer requests, and every other section',
        'stay out of the trunk. Outside a fence, Key changes and Technical',
        'context lose the `<details>` and `<summary>` lines that fold them, and',
        'each Key changes path linked to its diff goes back to a code span. A',
        '`🤖` line ending the body is left out of whichever section it closes.',
        '',
        'The description ends on each `Co-Authored-By:` line the last paragraph',
        "of the branch's commits carries, once per address. Canon writes no",
        'credit of its own, and commits that could not be read warn on stderr',
        'and merge with none.',
        '',
        'A description still holding page markup outside code refuses',
        '`page-markup` with what it found as `markup`, being a fold tag, an image,',
        'a comment, or a link to a diff. Every merge prints its whole message on',
        'stderr just before the write.',
        '',
        'A results row of the `## Outcome` table reading `pending` in its Result',
        'column refuses `measurement-pending` with the rows as `pending`, read',
        'before the checks and never for a bot pull request. The way past is to',
        'fill the row, or write `not measured` with the reason.',
        '',
        'A release-please or Dependabot pull request is read off its head',
        'branch, plus the release body opening or a bot author, and needs no',
        'flag. A release composes to its changelog without the robot line, the',
        'dividers, and the footer. Dependabot composes to its lead and package',
        'table, cut at the first `Updates ` line or `<details>` block. A bot body with nothing left',
        'refuses missing-summary.',
        '',
        'A pull request held by `canon pr hold` refuses `held`. The hold is read',
        'first and again just before the write, so one placed while the checks are',
        'read still stands.',
        '',
        '--dry-run prints the message, credit included, over a refusal too, such',
        'as a draft or failing checks, and still exits 1 with that reason. The',
        'record carries it as `title` and `description`. A body that composes to',
        'no message prints none.',
        '',
        'Refusals are read before the one write, which sends the head it read',
        'as `sha`, so a push after the read refuses rather than merging. The',
        'verb reads the draft flag and not the reviews. It reads the standing',
        '`canon pr lift` gates on again once the checks pass, since a sibling',
        'merged after the lift can leave the head stale. Stale means the base',
        'changed a file the branch writes, or a standard its examples stamp,',
        'since the two forked, and the record names those files as `moved`. A',
        'stale, conflicted, or unread base refuses, and the branch updates and',
        'reruns CI before it lands. No flag merges past it. It does not wait on',
        'checks or delete the branch.',
        '',
        'Where the base branch names a workflow under `[full-run]`, the verb last',
        'reads the run `canon pr lift --help` describes, since a merge can run',
        'with no lift before it. It refuses `full-run-missing` and',
        '`full-run-failing` with the command that starts one as `next`, and',
        '`full-run-pending` with no wait. `full-run-misconfigured` carries what',
        'is wrong with the table as `message`. `run` links a run that holds the merge,',
        'and `rerun` one that passed only after a rerun. A release owes none.',
        '',
        "In canon's own checkout the verb hands itself to the CLI in the main",
        "worktree, so main's code writes every commit whichever canon you typed.",
        'It refuses `checkout-behind` when that worktree sits off main, holds',
        'edited code, or differs in code from `origin/main`, with the files as',
        '`files` and the command that fixes it as `message`. No other project',
        'takes this step.',
        '',
        'After a merge lands, the verb fast-forwards the checkout at --root when',
        'it is the main worktree on the trunk, which fires the `post-merge` hook',
        'as a hand pull does, with git and hook output on stderr. The record',
        'carries `pull` as `{ outcome, reason }`, and no pull outcome changes the',
        "merge's reason or exit code. --dry-run and a refusal pull nothing.",
        '  pulled:  fast-forwarded, up-to-date',
        '  skipped: no-pull (--no-pull), linked-worktree, off-trunk, not-a-repo',
        '  refused: dirty-tree, diverged, pull-failed, with the checkout left as',
        '           it was, so pull by hand once the cause is cleared. A ref-lock',
        '           error is retried first, so pull-failed means it held throughout',
        '',
        'The hook archives the finished task, so a pull that did not run leaves it',
        'on the board. After the pull the record carries `board`, read from the',
        'main worktree with nothing moved, as `{ state, tasks, next }`. No board',
        "outcome changes the merge's reason or exit code. The states:",
        '  archived: the task sits in the archive, so nothing is owed',
        '  ready:    nothing blocks the task, and `next` archives it, or finishes',
        '            an archive that stopped with its row still on the board',
        "  blocked:  with the archive's own `reason` and `message`, such as",
        '            open-outcomes, or ambiguous when `tasks` holds several. Clear',
        '            the reason, then run `next`',
        '  no-task, no-board: nothing names this pull request, or no board exists',
        '  unread:   the read failed, with why as `message`',
        '',
        "The checks gate by the ones the base branch's rules require, the way",
        '`canon pr lift` reads them. A failing check outside that set is named',
        'in the record as `advisory` and does not refuse the merge. Rules that',
        'list no check gate by every check run and commit status on the head.',
        'A `ci-failing` refusal names each gating check that failed as `failed`,',
        'each `{ name, conclusion, url }` and sorted by name, so a `cancelled`',
        'conclusion tells a cancelled run from a real failure.',
        '',
        'When GitHub started none of the failing checks and every other gating',
        'check passed, the refusal is `ci-not-started`, and each entry of',
        '`failed` carries what GitHub said as `message`. `canon pr lift --help`',
        'says how that is read. --allow-ci-not-started merges past that one',
        'reason with every other refusal standing, and the record names the',
        'checks it went past as `notStarted`. The operator decides it for one',
        'pull request at a time, so it is refused beside --when-ready.',
        "The flag passes canon's gate and never GitHub's. Where the base's rules",
        'require a check that never started, GitHub still refuses the merge and',
        'the verb answers `not-mergeable`. Clear the cause GitHub names, such as',
        'the spending limit, then rerun the jobs.',
        '',
        'Reasons:',
        '  merged, dry-run (--dry-run)',
        '  pull-closed, pull-draft, held, missing-summary, missing-key-changes,',
        '  page-markup, measurement-pending, ci-failing, ci-not-started,',
        '  ci-conflicted, ci-stalled, ci-pending, standing-stale',
        '  (with `moved`, and `bot` on a bot pull request, where a release-please',
        '  branch is told to run `gh pr update-branch`), standing-conflict, standing-unknown,',
        '  full-run-missing, full-run-pending, full-run-failing,',
        '  full-run-misconfigured, head-moved,',
        '  not-mergeable, gh-failed, rate-limited, bad-input (a number that is not',
        '  a positive whole number), checkout-behind, no-pull (a number naming no',
        '  pull request)',
        '',
        'A read or the merge GitHub refused for a spent quota reports',
        '`rate-limited` with `bucket` and `resetAt` rather than `gh-failed`.',
        '',
        'A refusal a GitHub call made carries `failure` as',
        '`{ step, status, message }`, with status and message present when',
        'GitHub gave them, and prints it under the reason. It rides on',
        'gh-failed, head-moved, not-mergeable, and rate-limited.',
        '  pull:   the pull request read, with what GitHub answered it',
        '  checks: the checks read, with the step alone',
        '  full-run: the full run read, with the step alone',
        '  merge:  the squash write. A timeout, a 5xx, or a reply naming no',
        '          merged commit may have landed, so read the pull request',
        '          before trying again. The verb retries nothing.',
        '',
        'With --when-ready the verb takes a list of numbers and branches and has no',
        'form meaning every open pull request. A branch with no pull request yet is',
        'waited on, and one that merged already is listed first with its number and',
        'date, then skipped. Each lift read and each merge runs as its own canon',
        'call, so every gate above still holds each merge.',
        '  waits:   an open review, a draft, a hold, checks or a full run still',
        '           going, an unread row, up to --wait',
        '  10 minutes to be fixed, then the run ends: failing or canceled checks, a',
        '           full run missing or failed, named with its command, a broken',
        '           `[full-run]` table, a conflict, a stale base, a cleared pull',
        '           request nobody marked ready, and any refusal a person has to',
        '           clear. A missing full run uses none of it while another named',
        '           row has one going, since rows take theirs in turn. A push or',
        '           a new reason starts the time over, and so does a rerun once',
        '           no failed check is left. A fix not pushed yet does not stop',
        '           it, and running checks are waited on without using it',
        '  checks the base does not require never hold a merge, and are named',
        '',
        'A run starts by clearing the board of what a stopped run left: a row whose',
        'task is archived already, and the task of each named row that merged',
        'before. --no-pull skips this.',
        '',
        '--release waits for the release that accounts for the last merge, then',
        'merges it on its own checks. Several open releases stop the run and none',
        'merges. A project with no release succeeds and says so. Only',
        'release-please is recognized. Without the flag the release stays open.',
        "In canon's own checkout the run then waits up to 20 minutes for npm,",
        'runs `upgrade` on each canon on PATH, and updates the Claude plugins.',
        '',
        'The --when-ready record is `{ root, reason, isOk, stage, rows, release,',
        'upgrade }`. Each row is `{ name, number, title, state, reason, message }`',
        'with state merged, already-merged, or left. `stage` is the last step',
        'reached, being rows, release, or upgrade, and `reason` is why it ended:',
        '  merged, needs-someone, timeout, no-pull, several-releases,',
        '  release-named (a release listed beside other rows, where --release',
        '  belongs), already-released (a branch under --release whose only match',
        '  an earlier release shipped), unread, release-behind, not-served,',
        '  incomplete, no-version, checkout-behind,',
        '  bad-input, gh-missing',
        '',
        'The merge is the REST `PUT pulls/<number>/merge` with',
        '`merge_method=squash`, never `gh pr merge`, which runs on GraphQL.',
        '',
        'Exit codes:',
        '  0  merged, or every refusal clear under --dry-run. With --when-ready,',
        '     every step asked for finished',
        '  1  refused or stopped, with the reason in the JSON record',
        '',
        'Examples:',
        '  canon pr merge 1341 --dry-run',
        '  canon pr merge 1341 --json',
        '  canon pr merge 1341 --no-pull --json',
        '  canon pr merge 1341 --allow-ci-not-started --json',
        '  canon pr merge 1341 feat/next-row --when-ready --json',
        '  canon pr merge 1341 1342 --when-ready --release --wait 7200 --json',
        '',
      ].join('\n'),
    )
    .action(async (pulls: string[], opts: MergeCommandOptions) => {
      process.exitCode = await runMerge(pulls, opts)
    })
}

const MERGE_REFUSALS: Record<MergeRefusal | 'gh-missing', string> = {
  'gh-missing': PULL_REFUSALS['gh-missing'],
  'pull-closed': 'The pull request is closed, so there is nothing to merge.',
  'pull-draft':
    'The pull request is a draft, so its reviews have not lifted the mark.',
  held: 'The pull request is held, so nothing merges it. Take the hold off with `canon pr hold <number> --off` once it may merge.',
  'missing-summary':
    'The body carries no `## Summary` with text under it, so the description has no change to state.',
  'missing-key-changes':
    'The body carries no `## Key changes` with text under it, so the description has no change to state.',
  'page-markup':
    'The message still holds markup only the pull request page renders, being a fold tag, an image, a comment, or a diff link outside code. Take it out of the body, or put it in a code span, and run the verb again.',
  'measurement-pending':
    'A results row in the Outcome table still reads pending, so the numbers are not in the body and the squash message would keep the old ones. Fill the row once the run ends, or write not measured with the reason.',
  'ci-failing': 'A check run on the head failed.',
  'ci-not-started':
    'GitHub never started the failing checks on the head, so CI says nothing about the change. Clear the cause it names and rerun them. The operator alone may merge past it, with `--allow-ci-not-started`.',
  'ci-conflicted': 'The branch conflicts with its base.',
  'ci-stalled':
    'A workflow run on the head has sat queued with no job past 10 minutes. Close and reopen the pull request to start a fresh run.',
  'ci-pending':
    'A check run on the head has yet to conclude. Run the verb again once it does.',
  'standing-stale':
    'The base changed a file this branch writes, or a standard its examples stamp, since the two forked. Update the branch and wait for CI, rather than retrying the merge.',
  'standing-conflict':
    'The head no longer merges cleanly into the base. Rebase the branch and wait for CI.',
  'standing-unknown':
    'The standing against the base could not be read, so nothing is merged. Check the remote and run the verb again.',
  'full-run-missing':
    'The base branch names a workflow under `[full-run]` whose whole run a merge needs, and none was started by hand at the head. Start one, then lift and merge once it passes.',
  'full-run-pending':
    'The full run at the head has yet to finish. Run the verb again once it does.',
  'full-run-failing':
    'The full run at the head did not pass. Fix what failed and push, which owes a new run.',
  'full-run-misconfigured':
    'The base branch carries a `[full-run]` table the gate cannot follow, so no run can clear it. Fix the table, and merge that fix on GitHub, since this gate holds it too.',
  'head-moved':
    'The head moved after the read, so GitHub refused rather than merging unread commits.',
  'not-mergeable': 'GitHub answered that the pull request is not mergeable.',
  'gh-failed':
    'A read or the merge was refused, so nothing is reported as merged.',
  'no-pull': PULL_REFUSALS['no-pull'],
}

/** The message a dry run prints, refused or not, undefined when the body composed to none. */
export function messageText(
  record: Pick<MergeRecord, 'title' | 'description'>,
): string | undefined {
  return record.description === undefined
    ? undefined
    : `${record.title}\n\n${record.description}\n`
}

const RELEASE_STALE_HINT =
  'The base changed a file this branch writes, or a standard its examples stamp, since the two forked. The release tool will not refresh this branch itself, so run `gh pr update-branch <number>` and wait for CI, rather than retrying the merge.'

/** The line a refusal prints, naming the update command where no bot refreshes the branch. */
export function refusalText(
  record: Pick<MergeRecord, 'reason' | 'number' | 'bot'>,
): string {
  if (record.reason === 'standing-stale' && record.bot === 'release-please') {
    return RELEASE_STALE_HINT.replace('<number>', String(record.number))
  }
  return MERGE_REFUSALS[record.reason as MergeRefusal].replace(
    '<number>',
    String(record.number),
  )
}

/** The line for a merge refusal's code, undefined for a code no merge refusal has. */
function mergeRefusalText(reason: string): string | undefined {
  return Object.entries(MERGE_REFUSALS).find(([code]) => code === reason)?.[1]
}

/**
 * GitHub's answer off a refused gh call's stderr. gh prints `gh: <message> (HTTP <code>)`
 * for a JSON error, with the tail on the last line of a multi-line message, and a bare
 * `gh: HTTP <code>` for any other body. Hint lines after the status line are dropped.
 */
export function ghAnswer(stderr: string): GhAnswer {
  const lines = stderr
    .split('\n')
    .map((text) => text.trim())
    .filter((text) => text !== '')
  if (lines.length === 0) return {}
  const at = lines.findIndex((text) =>
    /\(HTTP \d{3}\)$|^gh: HTTP \d{3}$/.test(text),
  )
  const kept = at === -1 ? lines.slice(0, 1) : lines.slice(0, at + 1)
  const text = kept.join(' ').replace(/^gh:\s*/, '')
  const tail = /^(.*?)\s*\(HTTP (\d{3})\)$/.exec(text)
  const bare = /^HTTP (\d{3})$/.exec(text)
  const status = tail?.[2] ?? bare?.[1]
  const message = bare === null ? (tail?.[1] ?? text) : ''
  return {
    ...(status !== undefined && { status: Number(status) }),
    ...(message !== '' && { message }),
  }
}

const LANDED_WARNING =
  'The merge may have landed behind this answer. Read the pull request before trying again.'

/**
 * The lines a refusal prints under its reason, naming the call that failed and what
 * GitHub answered. A write with no answer or a server error may still have merged.
 */
export function failureLines(
  record: Pick<MergeRecord, 'failure'> & { readonly reason: string },
): string[] {
  const { failure } = record
  if (failure === undefined || record.reason === 'rate-limited') return []
  const head =
    failure.status === undefined
      ? `${failure.step} call`
      : `${failure.step} call answered HTTP ${failure.status}`
  const line =
    failure.message !== undefined
      ? `${head}: ${failure.message}`
      : failure.status === undefined
        ? `${head} got no answer it could read`
        : head
  const unclear =
    failure.step === 'merge' &&
    record.reason === 'gh-failed' &&
    (failure.status === undefined || failure.status >= 500)
  return unclear ? [line, LANDED_WARNING] : [line]
}

/**
 * The REST merge, never `gh pr merge`. The status is read off gh's stderr, so 409 and
 * 405 are told apart from a merge, and every refusal keeps what GitHub answered.
 */
async function putSquashMerge(
  root: string,
  number: string,
  request: MergeRequest,
): Promise<MergeOutcome> {
  const result = await execa(
    'gh',
    [
      'api',
      '-X',
      'PUT',
      `repos/{owner}/{repo}/pulls/${number}/merge`,
      '-f',
      `commit_title=${request.title}`,
      '-f',
      `commit_message=${request.description}`,
      '-f',
      `sha=${request.sha}`,
      '-f',
      'merge_method=squash',
    ],
    {
      cwd: root,
      reject: false,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
    },
  )
  if (result.timedOut) {
    return {
      kind: 'failed',
      answer: {
        message: `No answer came within ${GH_TIMEOUT_MS / 1000} seconds`,
      },
    }
  }
  if (result.exitCode !== 0) {
    await noteRateLimit(root, String(result.stderr))
    const answer = ghAnswer(String(result.stderr))
    if (answer.status === 409) return { kind: 'head-moved', answer }
    if (answer.status === 405) return { kind: 'not-mergeable', answer }
    return { kind: 'failed', answer }
  }
  try {
    const body = JSON.parse(String(result.stdout)) as {
      merged?: unknown
      sha?: unknown
    }
    return body.merged === true && typeof body.sha === 'string'
      ? { kind: 'merged', sha: body.sha }
      : { kind: 'failed', answer: { message: UNREAD_MERGE } }
  } catch {
    return { kind: 'failed', answer: { message: UNREAD_MERGE } }
  }
}

const UNREAD_MERGE =
  'GitHub answered the merge with a body that names no merged commit'

/** The branch's commit messages, warning when unread, since the squash then credits nobody. */
async function readCommitMessages(
  root: string,
  number: string,
): Promise<string[] | undefined> {
  const read = await listPages<RestCommit>(
    root,
    `repos/{owner}/{repo}/pulls/${number}/commits`,
    ['commit'],
  )
  if (read.kind === 'refused') {
    logWarn(
      "GitHub could not list the branch's commits, so the squash message credits no co-author",
    )
    return undefined
  }
  return read.rows.flatMap((row) => row.commit?.message ?? [])
}

function mergeApi(root: string, number: string): MergeApi {
  return {
    readPull: async () => {
      const read = await readPull(root, number)
      if (read.kind === 'refused') {
        if (read.reason === 'no-pull') return 'absent'
        return read.stderr === undefined
          ? { kind: 'failed' }
          : { kind: 'failed', answer: ghAnswer(read.stderr) }
      }
      const { row } = read
      if (
        row.head?.sha === undefined ||
        typeof row.title !== 'string' ||
        typeof row.number !== 'number'
      ) {
        return { kind: 'failed' }
      }
      return {
        isOpen: row.state === 'open',
        isDraft: row.draft === true,
        isHeld: hasHoldLabel(row.labels),
        title: row.title,
        body: row.body ?? '',
        head: row.head.sha,
        branch: row.head.ref ?? '',
        base: row.base?.ref ?? '',
        isBotAuthor: row.user?.type === 'Bot',
        number: row.number,
      }
    },
    readChecks: (head) => readChecksGate(root, number, head),
    // A pull read with no base names nothing to measure against, so it refuses.
    readStanding: async (head, base) =>
      base === ''
        ? { standing: 'unknown' }
        : readBaseReading(
            gitRunner(root),
            Number(number),
            head,
            `origin/${base}`,
          ),
    readFullRun: (pull) => readFullRun(root, pull),
    readCommitMessages: () => readCommitMessages(root, number),
    readHold: async () => {
      forgetGhReads()
      const read = await readPull(root, number)
      if (read.kind === 'read') return hasHoldLabel(read.row.labels)
      const stderr = 'stderr' in read ? read.stderr : undefined
      return {
        kind: 'failed',
        ...(stderr !== undefined && { answer: ghAnswer(stderr) }),
      }
    },
    // Written past the frame, which --json quiets, since every merge shows its message.
    showMessage: ({ title, description }) => {
      process.stderr.write(
        `Commit message for #${number}\n\n${title}\n\n${description}\n\n`,
      )
    },
    putMerge: (request) => putSquashMerge(root, number, request),
    pullMain: () => fastForwardMain(root),
    // The board lives at the main root, which --root names a linked worktree of.
    readBoard: async () =>
      settleTask(await mainWorktreeRoot(root), Number(number)),
  }
}

/** The lines the board prints under the pull, the command last so it copies whole. */
function boardLines(board: TaskSettlement): string[] {
  const named =
    'tasks' in board
      ? `board ${board.state}: ${board.tasks.join(', ')}`
      : `board ${board.state}`
  return [
    named,
    ...('message' in board ? [board.message] : []),
    ...('next' in board ? [board.next] : []),
  ]
}

async function runMerge(
  pulls: readonly string[],
  opts: MergeCommandOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  const problem = waveInputProblem(pulls, opts)
  if (problem !== undefined) {
    intro('canon pr merge')
    return refuseWith('bad-input', problem, emitJson, root)
  }

  const code = await readMainCode(root)
  if (code.kind === 'hand-over') {
    return handOver(code.cli, process.argv.slice(2))
  }

  intro('canon pr merge')

  if (code.kind === 'behind') {
    return refuseWith('checkout-behind', code.message, emitJson, root, {
      files: code.files,
    })
  }

  if (Bun.which('gh') === null) {
    return refuseWith(
      'gh-missing',
      MERGE_REFUSALS['gh-missing'],
      emitJson,
      root,
    )
  }

  if (opts.whenReady) {
    return runWave(root, pulls, opts, mergeRefusalText)
  }

  const [number] = pulls
  const resolved = await resolvePullNumber(root, number)
  if (resolved.kind === 'refused') return refusePull(resolved, emitJson, root)

  const merged = await merge(mergeApi(root, resolved.number), {
    number: Number(resolved.number),
    isDryRun: opts.dryRun ?? false,
    isPull: opts.pull ?? true,
    allowsNotStarted: opts.allowCiNotStarted ?? false,
  })
  const record = withRateLimit(merged)
  if (record.reason === 'no-pull') {
    return refusePull(
      { reason: 'no-pull', number: resolved.number },
      emitJson,
      root,
    )
  }

  logStep(record.reason)
  logInfo(
    record.reason === 'merged'
      ? `#${record.number} squash-merged as ${record.sha?.slice(0, 8)}`
      : record.reason === 'dry-run'
        ? `#${record.number} would merge with the message below`
        : record.reason === 'rate-limited'
          ? rateLimitMessage(record)
          : refusalText(record),
  )
  for (const line of failureLines(record)) logInfo(line)
  warnAdvisory(record.advisory)
  warnFailed(record.failed)
  warnNotStarted(record.notStarted)
  warnRerun(record.rerun)
  if (record.run !== undefined) logWarn(`run: ${record.run}`)
  if (record.message !== undefined) logWarn(record.message)
  if (record.next !== undefined) logInfo(record.next)
  for (const found of record.markup ?? []) {
    logInfo(`markup: ${found}`)
  }
  for (const row of record.pending ?? []) {
    logInfo(`pending: ${row.row}, ${row.run ?? 'no run linked'}`)
  }
  for (const path of record.moved ?? []) {
    logInfo(`base changed ${path}`)
  }
  if (record.pull !== undefined) {
    logInfo(`main worktree ${record.pull.outcome}: ${record.pull.reason}`)
  }
  if (record.board !== undefined) {
    for (const line of boardLines(record.board)) logInfo(line)
  }
  outro()

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ root, ...record })}\n`)
  } else if (opts.dryRun) {
    process.stdout.write(messageText(record) ?? '')
  }

  return record.isOk ? 0 : 1
}
