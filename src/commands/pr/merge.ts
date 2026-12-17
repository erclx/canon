import type { Command } from 'commander'
import { resolve } from 'node:path'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { fastForwardMain } from '@/git/worktree'
import { readBaseReading } from '@/pr/lift'
import {
  merge,
  type MergeApi,
  type MergeOutcome,
  type MergeRecord,
  type MergeRefusal,
  type MergeRequest,
} from '@/pr/merge'
import { intro, logInfo, logStep, outro } from '@/cli/ui'
import {
  GH_TIMEOUT_MS,
  PULL_REFUSALS,
  ReadOptions,
  gitRunner,
  noteRateLimit,
  rateLimitMessage,
  refuseWith,
  readPull,
  refusePull,
  resolvePullNumber,
  withRateLimit,
} from '@/commands/pr/pull'
import { readChecksGate, warnAdvisory, warnFailed } from '@/commands/pr/gates'

interface MergeCommandOptions extends ReadOptions {
  readonly dryRun?: boolean
  /** Commander sets this false on `--no-pull` and true otherwise. */
  readonly pull?: boolean
}

export function registerMerge(pr: Command): void {
  pr.command('merge')
    .description(
      "Squash-merge a ready pull request with a message carrying only the change: its Summary, Key changes, and Technical context, or a bot pull request's own changelog or package table",
    )
    .argument('[number]', 'Pull request to merge, defaulting to this branch')
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--dry-run', 'Print the title and description and merge nothing')
    .option(
      '--no-pull',
      'Leave the main worktree where it is after the merge, rather than fast-forwarding it',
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
        'UI pass line dropped. Technical context is optional. Testing, the',
        'reviewer requests, and every other section stay out of the trunk.',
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
        "The checks gate by the ones the base branch's rules require, the way",
        '`canon pr lift` reads them. A failing check outside that set is named',
        'in the record as `advisory` and does not refuse the merge. Rules that',
        'list no check gate by every check run and commit status on the head.',
        'A `ci-failing` refusal names each gating check that failed as `failed`,',
        'each `{ name, conclusion, url }` and sorted by name, so a `cancelled`',
        'conclusion tells a cancelled run from a real failure.',
        '',
        'Reasons:',
        '  merged, dry-run (--dry-run)',
        '  pull-closed, pull-draft, missing-summary, missing-key-changes,',
        '  ci-failing, ci-conflicted, ci-stalled, ci-pending, standing-stale',
        '  (with `moved`, and `bot` on a bot pull request, where a release-please',
        '  branch is told to run `gh pr update-branch`), standing-conflict, standing-unknown, head-moved,',
        '  not-mergeable, gh-failed, rate-limited, bad-input (a number that is not',
        '  a positive whole number), no-pull (a number naming no pull request)',
        '',
        'A read or the merge GitHub refused for a spent quota reports',
        '`rate-limited` with `bucket` and `resetAt` rather than `gh-failed`.',
        '',
        'The merge is the REST `PUT pulls/<number>/merge` with',
        '`merge_method=squash`, never `gh pr merge`, which runs on GraphQL.',
        '',
        'Exit codes:',
        '  0  merged, or every refusal clear under --dry-run',
        '  1  refused, with the reason in the JSON record',
        '',
        'Examples:',
        '  canon pr merge 1341 --dry-run',
        '  canon pr merge 1341 --json',
        '  canon pr merge 1341 --no-pull --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string | undefined, opts: MergeCommandOptions) => {
      process.exitCode = await runMerge(number, opts)
    })
}

const MERGE_REFUSALS: Record<MergeRefusal | 'gh-missing', string> = {
  'gh-missing': PULL_REFUSALS['gh-missing'],
  'pull-closed': 'The pull request is closed, so there is nothing to merge.',
  'pull-draft':
    'The pull request is a draft, so its reviews have not lifted the mark.',
  'missing-summary':
    'The body carries no `## Summary` with text under it, so the description has no change to state.',
  'missing-key-changes':
    'The body carries no `## Key changes` with text under it, so the description has no change to state.',
  'measurement-pending':
    'A results row in the Outcome table still reads pending, so the numbers are not in the body and the squash message would keep the old ones. Fill the row once the run ends, or write not measured with the reason.',
  'ci-failing': 'A check run on the head failed.',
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
  'head-moved':
    'The head moved after the read, so GitHub refused rather than merging unread commits.',
  'not-mergeable': 'GitHub answered that the pull request is not mergeable.',
  'gh-failed':
    'A read or the merge was refused, so nothing is reported as merged.',
  'no-pull': PULL_REFUSALS['no-pull'],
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
  return MERGE_REFUSALS[record.reason as MergeRefusal]
}

/**
 * The REST merge, never `gh pr merge`. gh reports the status only as the `(HTTP <code>)`
 * tail of its stderr, so 409 and 405 are read off it.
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
  if (result.exitCode !== 0) {
    await noteRateLimit(root, String(result.stderr))
    const status = /\(HTTP (\d{3})\)/.exec(String(result.stderr))?.[1]
    if (status === '409') return { kind: 'head-moved' }
    if (status === '405') return { kind: 'not-mergeable' }
    return { kind: 'failed' }
  }
  try {
    const body = JSON.parse(String(result.stdout)) as {
      merged?: unknown
      sha?: unknown
    }
    return body.merged === true && typeof body.sha === 'string'
      ? { kind: 'merged', sha: body.sha }
      : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}

function mergeApi(root: string, number: string): MergeApi {
  return {
    readPull: async () => {
      const read = await readPull(root, number)
      if (read.kind === 'refused') {
        return read.reason === 'no-pull' ? 'absent' : { kind: 'failed' }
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
    putMerge: (request) => putSquashMerge(root, number, request),
    pullMain: () => fastForwardMain(root),
  }
}

async function runMerge(
  number: string | undefined,
  opts: MergeCommandOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr merge')

  if (Bun.which('gh') === null) {
    return refuseWith(
      'gh-missing',
      MERGE_REFUSALS['gh-missing'],
      emitJson,
      root,
    )
  }

  const resolved = await resolvePullNumber(root, number)
  if (resolved.kind === 'refused') return refusePull(resolved, emitJson, root)

  const merged = await merge(mergeApi(root, resolved.number), {
    number: Number(resolved.number),
    isDryRun: opts.dryRun ?? false,
    isPull: opts.pull ?? true,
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
  warnAdvisory(record.advisory)
  warnFailed(record.failed)
  for (const row of record.pending ?? []) {
    logInfo(`pending: ${row.row}, ${row.run ?? 'no run linked'}`)
  }
  for (const path of record.moved ?? []) {
    logInfo(`base changed ${path}`)
  }
  if (record.pull !== undefined) {
    logInfo(`main worktree ${record.pull.outcome}: ${record.pull.reason}`)
  }
  outro()

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ root, ...record })}\n`)
  } else if (record.reason === 'dry-run') {
    process.stdout.write(`${record.title}\n\n${record.description}\n`)
  }

  return record.isOk ? 0 : 1
}
