import { resolve } from 'node:path'
import type { Command } from 'commander'
import { intro, logInfo, logStep, outro } from '@/cli/ui'
import { LISTING_REFUSALS } from '@/commands/pr/list'
import {
  listPages,
  parsePullNumber,
  type ReadOptions,
  refusePull,
  refuseWith,
} from '@/commands/pr/pull'
import { readThreadStates, type ThreadState } from '@/commands/pr/resolve'
import {
  INLINE_FIELDS,
  type InlineThread,
  inlineThreadsOf,
  type RestInline,
} from '@/pr/rest'
import { severityOf } from '@/pr/threads'

interface ThreadOptions extends ReadOptions {
  readonly threads?: boolean
}

interface ReviewRow {
  readonly body: string | null
  readonly commit_id: string | null
  readonly submitted_at: string | null
}

interface CommentRow {
  readonly body: string | null
  readonly created_at: string | null
}

export function registerThread(pr: Command): void {
  pr.command('thread')
    .description(
      "Read a pull request's reviews and comments, each page read through the etag store",
    )
    .argument('<number>', 'Pull request to read')
    .helpOption('-h, --help', 'Show this help message')
    .option('--threads', 'Add the threads opened on lines of the diff')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Walks the review listing and the issue comment listing to the last',
        'page, one conditional GET per page, so a thread nothing was added to',
        'costs no core quota. Either listing failing refuses the whole read,',
        'since a thread missing half its rows reads as one nobody answered.',
        '',
        'Record: number, reviews (body, commitId, submittedAt), comments (body,',
        'createdAt). A pending review carries a null submittedAt.',
        '',
        '`--threads` adds `threads`, each with id, url, author, path, line,',
        'startLine, originalLine, originalStartLine, severity, state, body,',
        'createdAt, and replies (id, author, body, createdAt), oldest first. The id is',
        'the comment that opened the thread, which `canon pr post --reply` and',
        '`canon pr resolve` take. `line` is null once a push changed it, and the',
        'original lines never move. `severity` is null on a thread no review opened,',
        'and `state` is `open` or `resolved`, read over GraphQL since REST has none.',
        '',
        'Refusals, read off `reason`:',
        '  bad-input     the number named is not a positive whole number,',
        '                refused before any call to GitHub',
        '  gh-missing    `gh` is not on the path',
        '  gh-failed     a page could not be read, so no short thread is reported',
        '  rate-limited  GitHub refused a read for a spent quota, named with',
        '                `bucket` and `resetAt`, so wait for the reset',
        '  unparsed      a page was not a JSON array of objects',
        '',
        'Exit codes:',
        '  0  both listings were read whole',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr thread 3348',
        '  canon pr thread 3348 --json',
        '  canon pr thread 3348 --threads --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: ThreadOptions) => {
      process.exitCode = await runThread(number, opts)
    })
}

/** One thread of the record, open when no state names it, since only a newer thread is missing. */
function threadRecord(
  { root, replies }: InlineThread,
  states: ReadonlyMap<number, ThreadState>,
) {
  return {
    id: root.id,
    url: root.html_url,
    author: root.user?.login ?? null,
    path: root.path,
    line: root.line,
    startLine: root.start_line,
    originalLine: root.original_line,
    originalStartLine: root.original_start_line,
    severity: severityOf(root.body ?? '') ?? null,
    state: states.get(root.id)?.isResolved === true ? 'resolved' : 'open',
    body: root.body,
    createdAt: root.created_at,
    replies: replies.map((reply) => ({
      id: reply.id,
      author: reply.user?.login ?? null,
      body: reply.body,
      createdAt: reply.created_at,
    })),
  }
}

type ThreadRecord = ReturnType<typeof threadRecord>

/** Every thread on the pull request, or the reason one of its two reads failed. */
async function readThreads(
  root: string,
  number: string,
): Promise<readonly ThreadRecord[] | keyof typeof LISTING_REFUSALS> {
  const [listing, states] = await Promise.all([
    listPages<RestInline>(
      root,
      `repos/{owner}/{repo}/pulls/${number}/comments`,
      INLINE_FIELDS,
    ),
    readThreadStates(root, number),
  ])
  if (listing.kind === 'refused') return listing.reason
  if (states === undefined) return 'gh-failed'
  const byComment = new Map(states.map((state) => [state.comment, state]))
  return inlineThreadsOf(listing.rows).map((thread) =>
    threadRecord(thread, byComment),
  )
}

async function runThread(number: string, opts: ThreadOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr thread')

  const parsed = parsePullNumber(number)
  if (parsed.kind === 'refused') return refusePull(parsed, emitJson, root)

  if (Bun.which('gh') === null) {
    return refuseWith(
      'gh-missing',
      LISTING_REFUSALS['gh-missing'],
      emitJson,
      root,
    )
  }

  const [reviews, comments, threads] = await Promise.all([
    listPages<ReviewRow>(
      root,
      `repos/{owner}/{repo}/pulls/${parsed.number}/reviews`,
      ['body', 'commit_id', 'submitted_at'],
    ),
    listPages<CommentRow>(
      root,
      `repos/{owner}/{repo}/issues/${parsed.number}/comments`,
      ['body', 'created_at'],
    ),
    opts.threads === true ? readThreads(root, parsed.number) : undefined,
  ])
  const refuse = (reason: keyof typeof LISTING_REFUSALS): number =>
    refuseWith(reason, LISTING_REFUSALS[reason], emitJson, root)
  if (reviews.kind === 'refused') return refuse(reviews.reason)
  if (comments.kind === 'refused') return refuse(comments.reason)
  if (typeof threads === 'string') return refuse(threads)

  logStep('Thread')
  logInfo(
    `#${parsed.number} carries ${reviews.rows.length} review(s) and ${comments.rows.length} comment(s)`,
  )
  if (threads !== undefined) {
    const open = threads.filter(({ state }) => state === 'open').length
    logInfo(`${threads.length} thread(s), ${open} open`)
  }
  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        number: Number(parsed.number),
        reviews: reviews.rows.map((row) => ({
          body: row.body,
          commitId: row.commit_id,
          submittedAt: row.submitted_at,
        })),
        comments: comments.rows.map((row) => ({
          body: row.body,
          createdAt: row.created_at,
        })),
        ...(threads !== undefined && { threads }),
      })}\n`,
    )
  }
  return 0
}
