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
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: ReadOptions) => {
      process.exitCode = await runThread(number, opts)
    })
}

async function runThread(number: string, opts: ReadOptions): Promise<number> {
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

  const [reviews, comments] = await Promise.all([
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
  ])
  const refuse = (reason: keyof typeof LISTING_REFUSALS): number =>
    refuseWith(reason, LISTING_REFUSALS[reason], emitJson, root)
  if (reviews.kind === 'refused') return refuse(reviews.reason)
  if (comments.kind === 'refused') return refuse(comments.reason)

  logStep('Thread')
  logInfo(
    `#${parsed.number} carries ${reviews.rows.length} review(s) and ${comments.rows.length} comment(s)`,
  )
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
      })}\n`,
    )
  }
  return 0
}
