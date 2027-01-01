import { basename } from 'node:path'
import { Option, type Command } from 'commander'
import { fileOnBoard, type ReportOrigin } from '@/feedback/board'
import {
  deriveDomainLabels,
  deriveTitle,
  followUpProblem,
  missingField,
  missingFieldMessage,
  titleWarning,
} from '@/feedback/body'
import {
  createGithubIssue,
  listFeedbackIssues,
  listRepoLabels,
  postIssueComment,
  readFeedbackIssue,
} from '@/feedback/github'
import {
  commentFailureMessage,
  issueFailureMessage,
  issueReadFailureMessage,
  keepExistingLabels,
} from '@/feedback/github-format'
import { readCheckout } from '@/feedback/checkout'
import {
  feedbackRoute,
  type ListFlags,
  listFlagProblem,
  listRecord,
} from '@/feedback/list'
import { frameError, frameSuccess, logWarn } from '@/cli/ui'
import { mainWorktreeRoot } from '@/git/worktree'
import { day } from '@/records/size'
import { callerIdentity, resolveSessions, selfOf } from '@/sessions/resolve'

function readStdin(): Promise<string> {
  return new Promise((resolveStream, rejectStream) => {
    const chunks: Buffer[] = []
    process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk))
    process.stdin.on('end', () =>
      resolveStream(Buffer.concat(chunks).toString('utf8')),
    )
    process.stdin.on('error', rejectStream)
  })
}

/**
 * `gh` refuses a whole issue over one label the repository lacks, so a topic is
 * sent only once the list confirms it. `feedback` always goes, since triage
 * finds reports by it.
 */
async function reportLabels(body: string): Promise<string[]> {
  const topics = deriveDomainLabels(body)
  if (topics.length === 0) return ['feedback']
  const list = await listRepoLabels()
  if (!list.ok) return ['feedback']
  return ['feedback', ...keepExistingLabels(topics, list.labels)]
}

/**
 * Triage lists open `feedback` issues only, so a comment anywhere else is
 * never read. Both checks run before the post, since a public comment cannot
 * be taken back by a later refusal.
 */
async function postFollowUp(issue: number, body: string): Promise<void> {
  const problem = followUpProblem(body)
  if (problem) {
    frameError(problem)
    process.exitCode = 1
    return
  }

  // An absent gh sends the block out for a hand paste. A failed read refuses.
  const read = await readFeedbackIssue(issue)
  if (!read.ok && read.reason === 'missing-binary') {
    frameError(commentFailureMessage(read, issue))
    process.stdout.write(`${body}\n`)
    process.exitCode = 1
    return
  }
  if (!read.ok) {
    frameError(issueReadFailureMessage(read, issue))
    process.exitCode = 1
    return
  }
  if (read.state !== 'OPEN') {
    frameError(
      `Issue #${issue} is ${read.state.toLowerCase()}, and triage reads open feedback issues only. File a new report instead.`,
    )
    process.exitCode = 1
    return
  }
  if (!read.labels.includes('feedback')) {
    frameError(
      `Issue #${issue} carries no feedback label, so it is not a toolkit feedback report. Check the number and re-run.`,
    )
    process.exitCode = 1
    return
  }

  const result = await postIssueComment(issue, body)
  if (result.ok) {
    frameSuccess('canon feedback', result.url)
    process.stdout.write(`${result.url}\n`)
    return
  }
  frameError(commentFailureMessage(result, issue))
  process.stdout.write(`${body}\n`)
  process.exitCode = 1
}

/** The caller's roster name beside its id, or the id alone when no row carries it. */
async function callerSession(): Promise<string | undefined> {
  const identity = callerIdentity()
  const roster = await resolveSessions().catch(() => undefined)
  if (roster?.kind === 'resolved') {
    const self = selfOf(roster.sessions, identity)
    if (self.kind === 'self') {
      const { name, sessionId } = self.session
      return sessionId === null ? name : `${name} (${sessionId})`
    }
  }
  return identity.sessionId ?? undefined
}

async function reportOrigin(): Promise<ReportOrigin> {
  const [root, session] = await Promise.all([
    mainWorktreeRoot(),
    callerSession(),
  ])
  return {
    project: basename(root),
    session,
    date: day(Date.now()),
  }
}

function handBack(reason: string, body: string): void {
  frameError(reason)
  process.stdout.write(`${body}\n`)
  process.exitCode = 1
}

/**
 * A refusal hands the report back and never falls through to GitHub, since a
 * report meant for a private board must not turn public over a held lock.
 */
async function fileTask(
  checkout: string | undefined,
  body: string,
): Promise<void> {
  if (checkout === undefined) {
    handBack(
      '--board found no toolkit checkout with a task board on this machine, and nothing went to GitHub. Run canon tasks list in the checkout once to record it, or drop --board to open an issue.',
      body,
    )
    return
  }
  const filed = await fileOnBoard(checkout, body, await reportOrigin())
  if (filed.ok) {
    const note = filed.indexed ? '' : ', though its index was not refreshed'
    frameSuccess('canon feedback', `${filed.path}${note}`)
    const warning = titleWarning(filed, { task: filed.path })
    if (warning) logWarn(warning)
    process.stdout.write(`${filed.path}\n`)
    return
  }
  handBack(
    `The board at ${checkout} did not take the report, and nothing went to GitHub. ${filed.message}`,
    body,
  )
}

async function listOpen(
  json: boolean,
  checkout: string | undefined,
): Promise<void> {
  const record = listRecord(
    await listFeedbackIssues(),
    feedbackRoute(process.cwd(), checkout),
    checkout,
  )
  if (!record.ok) {
    frameError(record.message)
    if (json) process.stdout.write(`${JSON.stringify(record)}\n`)
    process.exitCode = 1
    return
  }
  if (json) {
    process.stdout.write(`${JSON.stringify(record)}\n`)
    return
  }
  for (const issue of record.issues) {
    process.stdout.write(`#${issue.number}\t${issue.title}\n`)
  }
  frameSuccess(
    'canon feedback',
    `${record.issues.length} open feedback issue${record.issues.length === 1 ? '' : 's'}`,
  )
}

const ISSUE_NUMBER = /^[1-9]\d*$/

const HELP = [
  '',
  'A report may open on a "### Title" line naming the problem, which becomes',
  'the title. Without one the title comes from Surface. A title that was cut',
  'or taken from Surface still files, with the repair on stderr.',
  '',
  'Where a report goes:',
  '  default   a public GitHub issue on the toolkit repo',
  '  --board   a task on the backlog of the toolkit checkout on this machine,',
  '            with nothing public written, even when the board refuses it',
  '',
  'A canon tasks command run in that checkout is what records it here. With',
  '--list, --board names the checkout in board and reads route as checkout, or',
  'as issues when none is recorded.',
  '',
  'Stdout carries the path of the task, the URL of the issue or comment, or',
  'the report itself when it could not be filed, with the reason on stderr.',
  '',
].join('\n')

export function register(program: Command): void {
  program
    .command('feedback')
    .helpOption('-h, --help', 'Show this help message')
    .description(
      'Open a GitHub issue on the toolkit repo from a feedback block on stdin, or file it as a task with --board',
    )
    .option(
      '--on <issue>',
      'Post a follow-up block as a comment on an open feedback issue instead',
    )
    .option(
      '--list',
      'List the open feedback issues instead, reading nothing from stdin',
    )
    .option('--json', 'With --list, print the result as one JSON record')
    .option(
      '--board',
      'File a task on the board of the toolkit checkout on this machine instead',
    )
    // Hidden and accepted, since a cached plugin still pipes `--github`.
    .addOption(new Option('--github').hideHelp())
    .addHelpText('after', HELP)
    .action(async (opts: ListFlags) => {
      const flagProblem = listFlagProblem(opts)
      if (flagProblem) {
        frameError(flagProblem)
        process.exitCode = 1
        return
      }
      const checkout = opts.board ? readCheckout() : undefined
      if (opts.list) {
        await listOpen(opts.json ?? false, checkout)
        return
      }
      if (opts.on !== undefined && !ISSUE_NUMBER.test(opts.on)) {
        frameError(
          `--on takes an issue number, such as --on 2801, not "${opts.on}".`,
        )
        process.exitCode = 1
        return
      }
      if (process.stdin.isTTY) {
        frameError(
          'No feedback on stdin. Pipe a markdown block: pbpaste | canon feedback',
        )
        process.exitCode = 1
        return
      }
      const body = (await readStdin()).trim()
      if (!body) {
        frameError('Empty feedback body. Provide a markdown block on stdin.')
        process.exitCode = 1
        return
      }

      if (opts.on !== undefined) {
        await postFollowUp(Number(opts.on), body)
        return
      }

      // Validation runs before either route writes, so nothing half-formed is filed.
      const absent = missingField(body)
      if (absent) {
        frameError(missingFieldMessage(absent))
        process.exitCode = 1
        return
      }

      if (opts.board) {
        await fileTask(checkout, body)
        return
      }

      const titled = deriveTitle(body)
      const result = await createGithubIssue({
        title: titled.title,
        body,
        labels: await reportLabels(body),
      })
      if (result.ok) {
        frameSuccess('canon feedback', result.url)
        const warning = titleWarning(titled, { issue: result.url })
        if (warning) logWarn(warning)
        process.stdout.write(`${result.url}\n`)
        return
      }
      // The block goes to stdout for a hand paste, and the reason to stderr.
      frameError(issueFailureMessage(result))
      process.stdout.write(`${body}\n`)
      process.exitCode = 1
    })
}
