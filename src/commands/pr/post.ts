import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Command } from 'commander'
import { execa } from 'execa'
import { shellQuote } from '@/cli/shell-quote'
import { intro, logInfo, logStep, logWarn, outro, plural } from '@/cli/ui'
import {
  everyChangedPath,
  GH_TIMEOUT_MS,
  listPages,
  listPullFiles,
  parsePullNumber,
  POSITIVE_WHOLE,
  type ReadOptions,
  readPull,
  refusePull,
  refuseWith,
} from '@/commands/pr/pull'
import { gitEnv } from '@/git/env'
import type { BodyScan } from '@/labels/body-scan'
import { readReleaseTags, rewordAdvice } from '@/labels/release-tags'
import {
  type CalloutReport,
  post,
  type PostApi,
  type PostRead,
  type PostRefusal,
  type PostTarget,
  type ThreadReport,
  type WriteOutcome,
} from '@/pr/post'
import {
  commentRowOf,
  diffFileOf,
  INLINE_FIELDS,
  inlineThreadsOf,
  type RestComment,
  type RestCompareFile,
  type RestInline,
  type RestReview,
  reviewRowOf,
  reviewThreadOf,
} from '@/pr/rest'
import type { FindingName, NewThread } from '@/pr/threads'

interface PostCommandOptions extends ReadOptions {
  readonly bodyFile: string
  readonly review?: boolean
  readonly commit?: string
  readonly reply?: string
  readonly editReview?: string
  readonly editComment?: string
}

const POST_REFUSALS: Record<
  Exclude<PostRefusal, 'no-pull'> | 'file-missing',
  string
> = {
  'bad-input': 'Nothing was sent.',
  'file-missing':
    '--body-file names no readable file, so there is no text to send. Write it to a file first.',
  'scan-failed':
    'The text carries a phase label, a board identifier, a session link, or a banned character. Nothing was sent. Fix each hit in the file and run the verb again.',
  'pin-refused':
    'GitHub refused a review pinned behind the head, most likely because a rewrite dropped the commit. Nothing was sent. When the reason above names another cause, fix that. Otherwise say so in the file and run the verb again without --commit.',
  'already-closed':
    'Nothing was sent. Replace the text of that review instead, keeping any waiver line it holds that still applies:',
  'heading-changed':
    'An edit keeps the heading its review went up under, so nothing was sent. Restore that heading to fix the text in place. To change the verdict, leave that review as it is and post this text as a new one, adding --commit with the commit it read:',
  'post-failed': 'GitHub did not take the text, so nothing was sent.',
}

const MAY_HAVE_LANDED =
  'No answer came back from GitHub, so the text may have landed. Read the thread before running the verb again, since a second run would post it twice.'

const HALTED =
  'The comment was not posted, though a write to a thread before it may be up. Run the verb again, since it skips a thread already holding its text.'

export function registerPost(pr: Command): void {
  pr.command('post')
    .description(
      'Scan a body file and post that same text as a comment or a review, or replace either one',
    )
    .argument('<number>', 'Pull request to post on')
    .helpOption('-h, --help', 'Show this help message')
    .requiredOption('--body-file <path>', 'The text to post, as markdown')
    .option('--review', 'Post a review as COMMENT rather than a comment')
    .option('--commit <sha>', 'With --review, the full commit it is pinned to')
    .option('--reply <comment-id>', 'Reply in the thread this comment sits in')
    .option('--edit-review <id>', 'Replace the text of this review')
    .option('--edit-comment <id>', 'Replace the text of this comment')
    .option('--root <path>', 'Repository to post to, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Reads the file once, scans it, and sends what it scanned, so the path can',
        'be a variable and the file can be written by the same command. A relative',
        'path resolves against the cwd, not --root.',
        '',
        'With --review, a body opening on `## Review` is split. Each finding whose lines',
        'sit in the diff at the reviewed commit opens a thread there, in the same call,',
        'and everything else stays in the comment. When GitHub refuses a line, the whole',
        'text is posted as one review, and `threadFailure` says why.',
        '',
        'A `## Review response` comment is split the same way. Each line naming a file',
        'and a line goes out first as a reply in the one thread the posting account',
        'opened there under the same severity. Lines naming the same place take the',
        'threads there in order when there are as many of each. Any other line matching',
        'no thread or several, or a finding the newest review still lists in its',
        'comment, stays put.',
        '',
        'An edit of either updates the threads and replies it posted. It opens no new',
        'one, and leaves a thread its text no longer names as it is.',
        '',
        'Once a `## Review closed` or `## UI review closed` is up as a review, posted or',
        'edited, a red or yellow box turns blue on each earlier open review of the same',
        'kind that the posting account wrote and that ends on its marker line. The blue',
        'box says what was found and links the close. Nothing else in those reviews',
        'changes, and nothing that fails there costs the close.',
        '',
        'A review, a response, a close, or a rebase note goes out with links added:',
        '  a commit in backticks           to the commit, when GitHub knows it',
        '  a file and line in a response   to the line the review linked',
        '  a changed file in a close       to its diff in the pull request',
        '  "prior findings addressed"      to the newest response',
        'The review and the response are read from the account posting, and any other',
        'name stays plain. The heading, a waiver line, a marker line, a quote, and a',
        'fenced block go as written, and so does all of any other post. When a read',
        'for a link fails, the text is sent as written and `linkFailure` says why.',
        '',
        'The scan is the one `canon labels scan --body-file` runs. A phase label, a',
        'board identifier, a session link, or a banned character refuses the post.',
        'A version such as v1.2.3 passes when the repository has a tag of that exact',
        'name, read from the checkout and then from origin.',
        'Density on a post heading is reported in `density` and never blocks.',
        '',
        'An edit takes the id a post answered with. There is no edit of the last',
        'comment, since a person can post from the same account.',
        '',
        'A second `## Review closed` or `## UI review closed` is refused while the newest',
        'review of that kind by the posting account is already one. A reopened review',
        'after it, or a close the operator dismissed, lets the next close post. An edit',
        'of a review keeps the heading that review went up under.',
        '',
        'A write runs once. When no answer comes back, `post-failed` carries',
        '`mayHaveLanded: true`, so read the thread before running it again.',
        '',
        'A reply GitHub refuses stays in the comment, with why in `threadFailure`. One',
        'that gets no answer stops the post before the comment. A refusal carrying',
        '`threads` posted no comment, so run it again. A thread already holding its',
        'text is skipped.',
        '',
        'Record: number, reason, id, url, linked, threads, density, where `linked`',
        'counts the links added. `threads` holds `opened`, `replied`, `edited`, and',
        '`kept`, each a list of severity, file, and line, and `kept` is what stayed in',
        'the comment. A refusal carries `message`, and `detail` where GitHub gave one.',
        'A close adds `callouts`, where `cleared` lists the reviews whose box turned',
        'blue, `left` gives an `id` and a `detail` for each box still red or yellow,',
        'and `failure` says why the reviews could not be listed.',
        '',
        'Read `reason` on the JSON record:',
        '  posted           the comment or review is up',
        '  edited           the comment or review was replaced',
        '  scan-failed      the scan found a hit, with phaseLabels, boardReferences,',
        '                   sessionLinks, and bannedCharacters',
        '  file-missing     --body-file names no readable file',
        '  pin-refused      GitHub refused a review whose --commit is not the head, most',
        '                   likely after a rewrite dropped it, with its reason in `detail`',
        '  already-closed   the newest review of the same kind is already a close, named',
        '                   in `standing`, so replace it with --edit-review',
        '  heading-changed  the edit would swap the heading of a review, such as open to',
        '                   closed, so post the text as a new review instead',
        '  post-failed      GitHub refused the write or never answered, or a read the',
        '                   write depends on failed, with nothing sent',
        '  no-pull          no pull request carries the number',
        '  bad-input        a malformed number, id, or commit, flags that do not',
        '                   combine, an empty file, or an id on another thread',
        '',
        'Exit codes:',
        '  0  posted or edited',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr post 1341 --body-file reply.md --json',
        '  canon pr post 1341 --body-file review.md --review --commit <sha> --json',
        '  canon pr post 1341 --body-file reply.md --edit-comment 987 --json',
        '  canon pr post 1341 --body-file still-open.md --reply 654 --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: PostCommandOptions) => {
      process.exitCode = await runPost(number, opts)
    })
}

/** What the flags ask for, or the sentence saying why they ask for nothing. */
function readTarget(opts: PostCommandOptions): PostTarget | string {
  const { review = false, commit, reply, editReview, editComment } = opts
  const ids = [reply, editReview, editComment].filter((id) => id !== undefined)
  if (ids.length + Number(review) > 1) {
    return 'Pass one of --review, --reply, --edit-review, and --edit-comment.'
  }
  if (commit !== undefined && !review) return '--commit needs --review.'
  if (commit !== undefined && !/^[0-9a-f]{40}$/i.test(commit)) {
    return `--commit takes the full 40-character commit, not ${JSON.stringify(commit)}.`
  }

  const [id] = ids
  if (id !== undefined && !POSITIVE_WHOLE.test(id)) {
    return `${JSON.stringify(id)} is not a review or comment id, which is a positive whole number.`
  }
  if (reply !== undefined) return { kind: 'reply', to: Number(reply) }
  if (editReview !== undefined) {
    return { kind: 'edit-review', id: Number(editReview) }
  }
  if (editComment !== undefined) {
    return { kind: 'edit-comment', id: Number(editComment) }
  }
  if (!review) return { kind: 'comment' }
  return { kind: 'review', ...(commit !== undefined && { commit }) }
}

type GhAnswer =
  | { readonly kind: 'answered'; readonly row: Record<string, unknown> }
  | Exclude<WriteOutcome, { kind: 'sent' }>

/** The `errors` GitHub put in a refusal's body, which gh prints on stdout and leaves out of stderr. */
function githubErrors(stdout: string): string {
  try {
    const { errors } = JSON.parse(stdout) as { errors?: unknown }
    return errors === undefined ? '' : ` ${JSON.stringify(errors)}`
  } catch {
    return ''
  }
}

/** One `gh api` call, its JSON fields sent on stdin so no shell or flag reads the text. */
async function callGh(
  root: string,
  args: readonly string[],
  fields?: Record<string, unknown>,
): Promise<GhAnswer> {
  const result = await execa(
    'gh',
    ['api', ...args, ...(fields === undefined ? [] : ['--input', '-'])],
    {
      cwd: root,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
      reject: false,
      ...(fields !== undefined && { input: JSON.stringify(fields) }),
    },
  )
  const stderr = String(result.stderr ?? '').trim()

  if (result.failed) {
    if (result.code === 'ENOENT') {
      return { kind: 'refused', detail: 'gh is not on the path.' }
    }
    if (result.timedOut) {
      return {
        kind: 'unconfirmed',
        detail: `gh gave no answer in ${GH_TIMEOUT_MS / 1000} seconds.`,
      }
    }
    const status = Number(/\(HTTP (\d{3})\)/.exec(stderr)?.[1])
    const isClientError = status >= 400 && status < 500
    if (isClientError) {
      const detail = `${stderr}${githubErrors(String(result.stdout ?? ''))}`
      return { kind: 'refused', status, detail }
    }
    // gh exits 4 when it holds no login, before it sends anything.
    if (result.exitCode === 4) return { kind: 'refused', detail: stderr }
    return { kind: 'unconfirmed', detail: stderr }
  }

  try {
    const row: unknown = JSON.parse(String(result.stdout))
    if (typeof row === 'object' && row !== null) {
      return { kind: 'answered', row: row as Record<string, unknown> }
    }
  } catch {
    // Falls through, since text that is not JSON says nothing about the write.
  }
  return { kind: 'unconfirmed', detail: 'gh answered with no record.' }
}

const UNREAD = { kind: 'failed', detail: 'GitHub did not answer.' } as const

/** Whether a commit read's refusal means GitHub knows no such commit. */
function isUnknownCommit(status: number | undefined): boolean {
  return status === 404 || status === 422
}

/** The account every write goes out under. */
async function readLogin(root: string): Promise<PostRead<string>> {
  const account = await callGh(root, ['user', '--jq', '{login}'])
  if (account.kind !== 'answered') {
    return { kind: 'failed', detail: account.detail }
  }
  const { login } = account.row
  return typeof login === 'string' ? { kind: 'read', value: login } : UNREAD
}

/**
 * The rows of a listing the posting account wrote. Anyone can post under a
 * review heading on a public repository, so a link never follows a stranger's.
 */
async function ownRows<T>(
  root: string,
  path: string,
  fields: readonly string[],
): Promise<PostRead<readonly T[]>> {
  const [login, listing] = await Promise.all([
    readLogin(root),
    listPages<T & { user: { login?: unknown } | null }>(root, path, [
      ...fields,
      'user',
    ]),
  ])
  if (login.kind !== 'read') return login
  if (listing.kind === 'refused') return UNREAD
  const value = listing.rows.filter((row) => row.user?.login === login.value)
  return { kind: 'read', value }
}

/** The reads that only a link needs, each failing on its own. */
function linkReads(
  root: string,
  number: string,
): Pick<
  PostApi,
  'readCommit' | 'readChanged' | 'readReviews' | 'readComments'
> {
  return {
    readCommit: async (word): Promise<PostRead<string>> => {
      const read = await callGh(root, [
        `repos/{owner}/{repo}/commits/${word}`,
        '--jq',
        '{sha}',
      ])
      if (read.kind !== 'answered') {
        return read.kind === 'refused' && isUnknownCommit(read.status)
          ? { kind: 'absent' }
          : { kind: 'failed', detail: read.detail }
      }
      // The endpoint takes a branch name too, and a branch can be spelled like a sha.
      const { sha } = read.row
      return typeof sha === 'string' && sha.startsWith(word)
        ? { kind: 'read', value: sha }
        : { kind: 'absent' }
    },
    readChanged: async () => {
      const files = await listPullFiles(root, Number(number))
      return files === undefined
        ? UNREAD
        : { kind: 'read', value: everyChangedPath(files) }
    },
    readReviews: async () => {
      const own = await ownRows<RestReview & { readonly id: number }>(
        root,
        `repos/{owner}/{repo}/pulls/${number}/reviews`,
        ['id', 'body', 'submitted_at', 'state'],
      )
      return own.kind === 'read'
        ? {
            kind: 'read',
            value: own.value.map((row) => ({
              ...reviewRowOf(row),
              id: row.id,
            })),
          }
        : own
    },
    readComments: async () => {
      const own = await ownRows<RestComment>(
        root,
        `repos/{owner}/{repo}/issues/${number}/comments`,
        ['html_url', 'body'],
      )
      return own.kind === 'read'
        ? { kind: 'read', value: own.value.map(commentRowOf) }
        : own
    },
  }
}

/** The reads that decide which finding goes to a thread. */
function threadReads(
  root: string,
  number: string,
): Pick<PostApi, 'readDiff' | 'readThreads' | 'readInline'> {
  return {
    readDiff: async (base, commit) => {
      const read = await callGh(root, [
        `repos/{owner}/{repo}/compare/${encodeURIComponent(base)}...${commit}`,
        '--jq',
        '{files: [.files[]? | {filename, patch}]}',
      ])
      if (read.kind !== 'answered') {
        return { kind: 'failed', detail: read.detail }
      }
      const files = read.row.files as readonly RestCompareFile[]
      return { kind: 'read', value: files.map(diffFileOf) }
    },
    readThreads: async () => {
      const [login, listing] = await Promise.all([
        readLogin(root),
        listPages<RestInline>(
          root,
          `repos/{owner}/{repo}/pulls/${number}/comments`,
          INLINE_FIELDS,
        ),
      ])
      if (login.kind !== 'read') return login
      if (listing.kind === 'refused') return UNREAD
      const value = inlineThreadsOf(listing.rows).flatMap(
        (thread) => reviewThreadOf(thread, login.value) ?? [],
      )
      return { kind: 'read', value }
    },
    readInline: async (id) => {
      const read = await callGh(root, [
        `repos/{owner}/{repo}/pulls/comments/${id}`,
      ])
      if (read.kind !== 'answered') {
        return read.kind === 'refused' && read.status === 404
          ? { kind: 'absent' }
          : { kind: 'failed', detail: read.detail }
      }
      const { pull_request_url: pullUrl, in_reply_to_id: opener } = read.row
      const pull = /\/pulls\/(\d+)$/.exec(String(pullUrl))?.[1]
      return pull === undefined
        ? { kind: 'absent' }
        : {
            kind: 'read',
            value: {
              pull: Number(pull),
              root: typeof opener === 'number' ? opener : id,
            },
          }
    },
  }
}

function postApi(root: string, number: string): PostApi {
  return {
    ...linkReads(root, number),
    ...threadReads(root, number),
    readPull: async () => {
      const read = await readPull(root, number)
      if (read.kind === 'read') {
        const { base, head, html_url: url } = read.row
        const repoUrl = /^(.+)\/pull\/\d+$/.exec(url ?? '')?.[1]
        return {
          kind: 'read',
          value: {
            head: head?.sha ?? '',
            ...(base?.ref !== undefined && { base: base.ref }),
            ...(repoUrl !== undefined && { repoUrl }),
          },
        }
      }
      return read.reason === 'no-pull'
        ? { kind: 'absent' }
        : {
            kind: 'failed',
            detail: read.stderr?.trim() || 'The pull request was not read.',
          }
    },
    readComment: async (id) => {
      const read = await callGh(root, [
        `repos/{owner}/{repo}/issues/comments/${id}`,
      ])
      if (read.kind !== 'answered') {
        return read.kind === 'refused' && read.status === 404
          ? { kind: 'absent' }
          : { kind: 'failed', detail: read.detail }
      }
      const { issue_url: issueUrl, created_at: createdAt } = read.row
      const thread = /\/issues\/(\d+)$/.exec(String(issueUrl))?.[1]
      return thread === undefined
        ? { kind: 'absent' }
        : {
            kind: 'read',
            value: {
              thread: Number(thread),
              ...(typeof createdAt === 'string' && { createdAt }),
            },
          }
    },
    write: async (target, body) => {
      const { method, path, fields } = requestFor(target, number)
      const answer = await callGh(root, ['-X', method, path], {
        ...fields,
        body,
      })
      if (answer.kind !== 'answered') return answer
      const { id, html_url: url } = answer.row
      return typeof id === 'number' && typeof url === 'string'
        ? { kind: 'sent', posted: { id, url } }
        : { kind: 'unconfirmed', detail: 'gh answered with no id.' }
    },
  }
}

interface PostRequest {
  readonly method: 'POST' | 'PUT' | 'PATCH'
  readonly path: string
  readonly fields?: Record<string, unknown>
}

/** A thread as the review call takes it, on the diff's new side. */
function draftOf({ path, first, last, body }: NewThread) {
  return {
    path,
    line: last,
    side: 'RIGHT',
    ...(first !== last && { start_line: first, start_side: 'RIGHT' }),
    body,
  }
}

function requestFor(target: PostTarget, number: string): PostRequest {
  const repo = 'repos/{owner}/{repo}'
  switch (target.kind) {
    case 'comment':
      return { method: 'POST', path: `${repo}/issues/${number}/comments` }
    case 'review':
      return {
        method: 'POST',
        path: `${repo}/pulls/${number}/reviews`,
        fields: {
          event: 'COMMENT',
          ...(target.commit !== undefined && { commit_id: target.commit }),
          ...(target.threads !== undefined && {
            comments: target.threads.map(draftOf),
          }),
        },
      }
    case 'reply':
      return {
        method: 'POST',
        path: `${repo}/pulls/${number}/comments/${target.to}/replies`,
      }
    case 'edit-thread':
      return { method: 'PATCH', path: `${repo}/pulls/comments/${target.id}` }
    case 'edit-comment':
      return { method: 'PATCH', path: `${repo}/issues/comments/${target.id}` }
    case 'edit-review':
      return {
        method: 'PUT',
        path: `${repo}/pulls/${number}/reviews/${target.id}`,
      }
  }
}

function hitsOf(scan: BodyScan) {
  const { phaseLabels, boardReferences, sessionLinks } = scan.labels
  return {
    phaseLabels,
    boardReferences,
    sessionLinks,
    bannedCharacters: scan.bannedCharacters,
  }
}

/** Names each hit and density line on stderr, where a banned character carries its line. */
function warnScan(scan: BodyScan): void {
  const { phaseLabels, boardReferences, sessionLinks } = scan.labels
  for (const hit of [...phaseLabels, ...boardReferences, ...sessionLinks]) {
    logWarn(hit)
  }
  for (const { line, term } of scan.bans) logWarn(`line ${line}: ${term}`)
  if (scan.postDensity.length === 0) return
  logWarn(plural(scan.postDensity.length, 'density finding'))
  for (const { line, section, kind, value, limit } of scan.postDensity) {
    logWarn(
      `line ${line} in ${section ?? 'the opening'}: ${kind} (${value} over ${limit})`,
    )
  }
}

/** Says where the findings went, on a post that had any to place. */
function logThreads({ opened, replied, edited, kept }: ThreadReport): void {
  const say = (names: readonly FindingName[], what: string): void => {
    if (names.length > 0) logInfo(`${plural(names.length, 'finding')} ${what}`)
  }
  say(opened, 'opened as threads')
  say(replied, 'answered in threads')
  say(edited, 'updated in threads')
  say(kept, 'kept in the comment')
}

/** Says which earlier reviews had their box turned blue, and which kept its color. */
function logCallouts({ cleared, left, failure }: CalloutReport): void {
  if (cleared.length > 0) {
    logInfo(`box turned blue on review ${cleared.join(', ')}`)
  }
  for (const { id, detail } of left) {
    logWarn(`The box on review ${id} did not turn blue. ${detail}`)
  }
  if (failure !== undefined) {
    logWarn(`No earlier box was looked for. ${failure}`)
  }
}

/** The whole command that sends the same file to another target. */
function commandFor(
  number: string,
  { bodyFile, root }: PostCommandOptions,
  target: string,
): string {
  const at = root === undefined ? '' : ` --root ${shellQuote(root)}`
  return `canon pr post ${number} --body-file ${shellQuote(bodyFile)} ${target}${at} --json`
}

async function runPost(
  number: string,
  opts: PostCommandOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr post')

  const parsed = parsePullNumber(number)
  if (parsed.kind === 'refused') return refusePull(parsed, emitJson, root)

  const refuse = (
    reason: keyof typeof POST_REFUSALS,
    lead: string,
    extra: Record<string, unknown> = {},
  ): number =>
    refuseWith(reason, lead, emitJson, root, {
      number: Number(number),
      ...extra,
    })

  const target = readTarget(opts)
  if (typeof target === 'string') {
    return refuse('bad-input', `${target} ${POST_REFUSALS['bad-input']}`)
  }

  const path = resolve(opts.bodyFile)
  let body: string
  try {
    body = readFileSync(path, 'utf8')
  } catch {
    logWarn(`Could not read ${path}`)
    return refuse('file-missing', POST_REFUSALS['file-missing'], { file: path })
  }

  const releases = await readReleaseTags(root, {
    title: '',
    body,
    headRefName: '',
  })
  const record = await post(postApi(root, number), {
    number: Number(number),
    body,
    target,
    releaseTags: releases.tags,
  })
  warnScan(record.scan)
  const density = record.scan.postDensity

  if (!record.isOk) {
    const { reason, detail, mayHaveLanded, halted, standing } = record
    if (reason === 'no-pull') {
      return refusePull({ reason, number }, emitJson, root)
    }
    if (halted !== undefined) logThreads(halted)
    const message =
      halted !== undefined
        ? HALTED
        : mayHaveLanded
          ? MAY_HAVE_LANDED
          : POST_REFUSALS[reason]
    const advice =
      reason === 'scan-failed'
        ? rewordAdvice(record.scan.labels, releases.isUnread)
        : reason === 'already-closed'
          ? commandFor(number, opts, `--edit-review ${standing}`)
          : reason === 'heading-changed'
            ? commandFor(number, opts, '--review')
            : undefined
    return refuse(
      reason,
      [detail, message, advice].filter((part) => part !== undefined).join(' '),
      {
        density,
        ...(detail !== undefined && { detail }),
        ...(reason === 'scan-failed' && hitsOf(record.scan)),
        ...(reason === 'post-failed' && { mayHaveLanded }),
        ...(standing !== undefined && { standing }),
        ...(halted !== undefined && { threads: halted }),
      },
    )
  }

  const { reason, id, url, linked, linkFailure, threads, threadFailure } =
    record
  const { callouts } = record
  logStep(reason === 'posted' ? 'Posted' : 'Edited')
  logInfo(url)
  if (linked > 0) logInfo(plural(linked, 'link'))
  if (linkFailure !== undefined) {
    logWarn(`Sent as written, with no link added. ${linkFailure}`)
  }
  logThreads(threads)
  if (threadFailure !== undefined) {
    logWarn(`A finding due a thread stayed in the comment. ${threadFailure}`)
  }
  if (callouts !== undefined) logCallouts(callouts)
  outro()
  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ root, number: Number(number), reason, id, url, linked, ...(linkFailure !== undefined && { linkFailure }), threads, ...(threadFailure !== undefined && { threadFailure }), ...(callouts !== undefined && { callouts }), density })}\n`,
    )
  }
  return 0
}
