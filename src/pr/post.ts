import { type BodyScan, scanBody } from '@/labels/body-scan'
import {
  answeredReview,
  headingOf,
  type LinkedPost,
  linkPost,
  namesIn,
  OPEN,
  type PostFacts,
  type PostNames,
  RESPONSE,
} from '@/pr/post-links'
import { passKindOf, type ReviewRow } from '@/pr/review-scope'
import {
  answersLines,
  type DiffFile,
  type Finding,
  type FindingName,
  findingsIn,
  type Item,
  markReply,
  type NewThread,
  type ReviewThread,
  splitResponse,
  splitReview,
  splitReviewEdit,
  splitStandingResponse,
  without,
} from '@/pr/threads'

/** Why the verb published nothing it can vouch for. */
export type PostRefusal =
  | 'bad-input'
  | 'scan-failed'
  | 'no-pull'
  | 'pin-refused'
  | 'already-closed'
  | 'heading-changed'
  | 'post-failed'

/** What one write creates or replaces. */
export type PostTarget =
  | { readonly kind: 'comment' }
  | {
      readonly kind: 'review'
      readonly commit?: string
      /** The threads the same call opens, so GitHub takes both or neither. */
      readonly threads?: readonly NewThread[]
    }
  /** A reply in the thread this comment sits in. */
  | { readonly kind: 'reply'; readonly to: number }
  | { readonly kind: 'edit-comment'; readonly id: number }
  | { readonly kind: 'edit-review'; readonly id: number }
  /** One comment inside a thread, which only another post's split writes. */
  | { readonly kind: 'edit-thread'; readonly id: number }

export interface Posted {
  readonly id: number
  readonly url: string
}

/**
 * How a write ended. `refused` means GitHub answered no, so nothing landed, and
 * `unconfirmed` means no answer came back, so it may have.
 */
export type WriteOutcome =
  | { readonly kind: 'sent'; readonly posted: Posted }
  | {
      readonly kind: 'refused'
      readonly status?: number
      readonly detail: string
    }
  | { readonly kind: 'unconfirmed'; readonly detail: string }

/** A read ahead of the write. `absent` is GitHub's 404, which no retry changes. */
export type PostRead<T> =
  | { readonly kind: 'read'; readonly value: T }
  | { readonly kind: 'absent' }
  | { readonly kind: 'failed'; readonly detail: string }

export interface PostPull {
  /** The head commit. */
  readonly head: string
  /** The branch it merges into, absent when GitHub's answer held none. */
  readonly base?: string
  /** The repository's web address, absent when GitHub's answer held none. */
  readonly repoUrl?: string
}

export interface PostedComment {
  /** The number of the thread the comment sits on. */
  readonly thread: number
  readonly createdAt?: string
}

export interface PostedInline {
  /** The number of the pull request the thread sits on. */
  readonly pull: number
  /** The comment that opened the thread, which is the only one GitHub takes a reply to. */
  readonly root: number
}

/** A review with the id an edit names. */
export interface NumberedReview extends ReviewRow {
  readonly id: number
}

/** Everything the verb reads or writes, injected so every refusal runs without a network. */
export interface PostApi {
  readPull(): Promise<PostRead<PostPull>>
  readComment(id: number): Promise<PostRead<PostedComment>>
  /** The full sha of a commit GitHub knows by this word. */
  readCommit(word: string): Promise<PostRead<string>>
  /** Every path the pull request changed. */
  readChanged(): Promise<PostRead<PostFacts['changed']>>
  /** The reviews the posting account wrote, since anyone can review a public repository. */
  readReviews(): Promise<PostRead<readonly NumberedReview[]>>
  /** The comments the posting account wrote. */
  readComments(): Promise<PostRead<PostFacts['comments']>>
  /** What the pull request changes at one commit, against the branch it merges into. */
  readDiff(base: string, commit: string): Promise<PostRead<readonly DiffFile[]>>
  /** The threads the posting account opened on a line, oldest first, with every reply in each. */
  readThreads(): Promise<PostRead<readonly ReviewThread[]>>
  readInline(id: number): Promise<PostRead<PostedInline>>
  write(target: PostTarget, body: string): Promise<WriteOutcome>
}

export interface PostOptions {
  readonly number: number
  /** The file's text, read once by the caller and scanned as written. */
  readonly body: string
  readonly target: PostTarget
  /** The real releases the body names, with none given every version is refused. */
  readonly releaseTags?: ReadonlySet<string>
}

/** Where each finding of a review or a response went. */
export interface ThreadReport {
  readonly opened: readonly FindingName[]
  readonly replied: readonly FindingName[]
  readonly edited: readonly FindingName[]
  readonly kept: readonly FindingName[]
}

/** What a close did to the red or yellow box on each earlier open review of its kind. */
export interface CalloutReport {
  /** Each review whose box turned blue. */
  readonly cleared: readonly number[]
  /** Each review whose box kept its color, with why. */
  readonly left: readonly { readonly id: number; readonly detail: string }[]
  /** Why no review was looked at, when the listing went unread. */
  readonly failure?: string
}

interface RefusedPost {
  readonly isOk: false
  readonly reason: PostRefusal
  readonly scan: BodyScan
  /** The review that already closes the pull request, on `already-closed` alone. */
  readonly standing?: number
  /** What landed in threads ahead of a comment that did not, so a rerun is safe. */
  readonly halted?: ThreadReport
  readonly detail?: string
  /** True only when a failed write got no answer, so the thread may hold it. */
  readonly mayHaveLanded: boolean
}

interface SentPost extends Posted {
  readonly isOk: true
  readonly reason: 'posted' | 'edited'
  readonly scan: BodyScan
  /** How many names went out as links. */
  readonly linked: number
  /** Why the text went out with no link added, when a read for one failed. */
  readonly linkFailure?: string
  readonly threads: ThreadReport
  /** Why a finding due a thread stayed in the comment. */
  readonly threadFailure?: string
  /** Present on a close alone. */
  readonly callouts?: CalloutReport
}

export type PostRecord = SentPost | RefusedPost

const UNPROCESSABLE = 422
const NOT_FOUND = 404

/** The most characters GitHub takes in one comment or review. */
const MAX_BODY = 65_536

/** Stands in for a read the text did not need. */
const NOTHING: PostRead<never[]> = { kind: 'read', value: [] }

/** Turns one text into what is sent, reading each fact the texts share once. */
interface Linker {
  link(text: string): LinkedPost
  readonly failure?: string
}

/**
 * Links each text of one post, or leaves them as written when a read fails or
 * the links would carry one past GitHub's limit, since a link is never worth the
 * post. Each read runs only when a text names something it settles.
 */
async function readLinks(
  api: PostApi,
  number: number,
  heading: string,
  texts: readonly string[],
  repoUrl: string | undefined,
  answeredBy: string | undefined,
): Promise<Linker> {
  const asWritten = (failure?: string): Linker => ({
    link: (body) => ({ body, linked: 0 }),
    ...(failure !== undefined && { failure }),
  })
  const names = mergeNames(
    texts.map((text) => namesIn(underHeading(heading, text))),
  )
  const needsRead =
    names.commits.length > 0 ||
    names.hasFindings ||
    names.hasFiles ||
    names.hasResponse
  if (!needsRead) return asWritten()
  if (repoUrl === undefined) {
    return asWritten('The pull request carried no web address.')
  }

  const [commits, changed, reviews, comments] = await Promise.all([
    Promise.all(
      names.commits.map(async (word) => ({
        word,
        read: await api.readCommit(word),
      })),
    ),
    names.hasFiles || names.hasFindings ? api.readChanged() : NOTHING,
    names.hasFindings ? api.readReviews() : NOTHING,
    names.hasResponse ? api.readComments() : NOTHING,
  ])

  const failed = [
    ...commits.map(({ read }) => read),
    changed,
    reviews,
    comments,
  ].find((read) => read.kind === 'failed')
  if (failed?.kind === 'failed') return asWritten(failed.detail)

  const facts: PostFacts = {
    repoUrl,
    number,
    commits: new Map(
      commits.flatMap(({ word, read }) =>
        read.kind === 'read' ? [[word, read.value] as const] : [],
      ),
    ),
    changed: changed.kind === 'read' ? changed.value : [],
    reviews: reviews.kind === 'read' ? reviews.value : [],
    comments: comments.kind === 'read' ? comments.value : [],
    ...(answeredBy !== undefined && { answeredBy }),
  }
  const link = (text: string): LinkedPost => {
    const { body, linked } = linkPost(underHeading(heading, text), facts)
    const own = text.startsWith(heading) ? body : body.slice(heading.length + 1)
    return { body: own, linked }
  }
  if (texts.some((text) => link(text).body.length > MAX_BODY)) {
    return asWritten("The links would carry the text past GitHub's limit.")
  }
  return { link }
}

/** A thread's text as the post it was split from would read, since the heading decides what is linked. */
function underHeading(heading: string, text: string): string {
  return text.startsWith(heading) ? text : `${heading}\n${text}`
}

function mergeNames(names: readonly PostNames[]): PostNames {
  return {
    commits: [...new Set(names.flatMap(({ commits }) => commits))],
    hasFindings: names.some(({ hasFindings }) => hasFindings),
    hasFiles: names.some(({ hasFiles }) => hasFiles),
    hasResponse: names.some(({ hasResponse }) => hasResponse),
  }
}

/** One write inside a thread, sent ahead of the comment it was split from. */
interface ThreadWrite {
  readonly target: Extract<PostTarget, { kind: 'reply' | 'edit-thread' }>
  readonly text: string
  readonly finding: FindingName
  /** The lines the comment loses once this lands. */
  readonly item: Item
  /** What the thread already holds there, so a write that changes nothing is skipped. */
  readonly standing?: string
}

/** A post cut into its comment and what goes to threads. */
interface Arrangement {
  readonly body: string
  readonly open: readonly NewThread[]
  readonly ahead: readonly ThreadWrite[]
  readonly opened: readonly FindingName[]
  readonly kept: readonly FindingName[]
  readonly failure?: string
}

/** A response or an edit whose threads went unread, so sending it could repeat one. */
interface Unarranged {
  readonly unread: string
}

/** The threads a response or an edit is matched against, or why they went unread. */
async function threadsFor(
  api: PostApi,
): Promise<readonly ReviewThread[] | Unarranged> {
  const read = await api.readThreads()
  if (read.kind === 'read') return read.value
  const detail = read.kind === 'failed' ? ` ${read.detail}` : ''
  return {
    unread: `The threads could not be read, so the text might repeat one.${detail}`,
  }
}

/**
 * Cuts a new review into its comment and the threads it opens. One whose diff
 * cannot be read goes out whole, which loses no finding.
 */
async function arrangeReview(
  api: PostApi,
  whole: Arrangement,
  commit: string,
  pull: PostPull,
): Promise<Arrangement> {
  const findings = findingsIn(whole.body, pull.repoUrl)
  const kept = findings.map(({ name }) => name)
  if (!findings.some(({ at }) => at !== undefined)) return { ...whole, kept }
  if (pull.base === undefined) {
    const failure = 'The pull request carried no base branch.'
    return { ...whole, kept, failure }
  }
  const files = await api.readDiff(pull.base, commit)
  if (files.kind !== 'read') {
    const failure =
      files.kind === 'failed'
        ? files.detail
        : 'GitHub knows no diff at the reviewed commit.'
    return { ...whole, kept, failure }
  }
  const { threads, ...split } = splitReview(whole.body, findings, {
    commit,
    files: files.value,
  })
  return { ...whole, ...split, open: threads }
}

/** Cuts an edited review into its comment and new text for the threads it opened. */
async function arrangeReviewEdit(
  api: PostApi,
  whole: Arrangement,
  review: number,
  repoUrl: string | undefined,
): Promise<Arrangement | Unarranged> {
  const findings = findingsIn(whole.body, repoUrl)
  if (!findings.some(({ at }) => at !== undefined)) {
    return { ...whole, kept: findings.map(({ name }) => name) }
  }
  const threads = await threadsFor(api)
  if ('unread' in threads) return threads
  const own = threads.filter((thread) => thread.review === review)
  const { edits, ...split } = splitReviewEdit(whole.body, findings, own)
  return {
    ...whole,
    ...split,
    ahead: edits.map(({ id, body: text, finding, item }) => ({
      target: { kind: 'edit-thread', id },
      text,
      finding,
      item,
      standing: own.find((thread) => thread.id === id)?.body,
    })),
  }
}

/** Cuts a response into its comment and a reply per thread, or an edit into new text for the replies it sent. */
async function arrangeResponse(
  api: PostApi,
  whole: Arrangement,
  isEdit: boolean,
  postedAt: string | undefined,
  repoUrl: string | undefined,
): Promise<Arrangement | Unarranged> {
  if (!answersLines(whole.body)) return whole
  const threads = await threadsFor(api)
  if ('unread' in threads) return threads
  if (threads.length === 0) {
    return { ...whole, kept: splitResponse(whole.body, threads).kept }
  }

  const reviews = await api.readReviews()
  if (reviews.kind !== 'read') {
    const detail = reviews.kind === 'failed' ? ` ${reviews.detail}` : ''
    return {
      unread: `The review could not be read, so an answer might reach the wrong thread.${detail}`,
    }
  }
  const review = answeredReview(reviews.value, postedAt)
  const listed: readonly Finding[] = findingsIn(review?.body ?? '', repoUrl)

  if (isEdit) {
    const { edits, ...split } = splitStandingResponse(
      whole.body,
      threads,
      { postedAt, reviewedAt: review?.submittedAt ?? undefined },
      listed,
    )
    const replies = threads.flatMap((thread) => thread.replies)
    return {
      ...whole,
      ...split,
      ahead: edits.map(({ id, body: text, finding, item }) => ({
        target: { kind: 'edit-thread', id },
        text: markReply(text),
        finding,
        item,
        standing: replies.find((reply) => reply.id === id)?.body,
      })),
    }
  }

  const { replies, ...split } = splitResponse(whole.body, threads, listed)
  return {
    ...whole,
    ...split,
    ahead: replies.map(({ thread, text, finding, item }) => {
      // Only the newest reply counts, since the reviewer answering it asks for another.
      const last = thread.replies.at(-1)
      return {
        target: { kind: 'reply', to: thread.id },
        text: markReply(text),
        finding,
        item,
        ...(last?.isResponse === true && { standing: last.body }),
      }
    }),
  }
}

/** Decides where each finding goes. Only a review and the response to one are ever split. */
async function arrange(
  api: PostApi,
  { body, target }: Pick<PostOptions, 'body' | 'target'>,
  pull: PostPull,
  answeredBy: string | undefined,
): Promise<Arrangement | Unarranged> {
  const whole = { body, open: [], ahead: [], opened: [], kept: [] }
  const heading = headingOf(body)
  if (heading === OPEN && target.kind === 'review') {
    return arrangeReview(api, whole, target.commit ?? pull.head, pull)
  }
  if (heading === OPEN && target.kind === 'edit-review') {
    return arrangeReviewEdit(api, whole, target.id, pull.repoUrl)
  }
  if (heading === RESPONSE && target.kind === 'comment') {
    return arrangeResponse(api, whole, false, undefined, pull.repoUrl)
  }
  if (heading === RESPONSE && target.kind === 'edit-comment') {
    return arrangeResponse(api, whole, true, answeredBy, pull.repoUrl)
  }
  return whole
}

/** A comment's words alone, so one whose links went out differently still reads as the same text. */
function wordsOf(text: string): string {
  return text.replace(/\[(`[^`]+`[^\]]*)\]\([^)\s]*\)/g, '$1').trim()
}

interface SentAhead {
  readonly replied: readonly FindingName[]
  readonly edited: readonly FindingName[]
  readonly linked: number
  /** The writes GitHub refused, whose text stays in the comment. */
  readonly refused: readonly ThreadWrite[]
  /** GitHub's reason for the first of those. */
  readonly refusal?: string
  /** Why no answer came back, which stops the rest and the comment after them. */
  readonly stopped?: string
}

/**
 * Sends each thread write in order, skipping one whose words the thread already
 * holds. A refusal moves on, since it posted nothing and would refuse every
 * rerun too, while a missing answer stops, since the reply may be up.
 */
async function sendAhead(
  api: PostApi,
  ahead: readonly ThreadWrite[],
  linker: Linker,
): Promise<SentAhead> {
  const replied: FindingName[] = []
  const edited: FindingName[] = []
  const refused: ThreadWrite[] = []
  let refusal: string | undefined
  let linked = 0
  for (const write of ahead) {
    const { target, text, finding, standing } = write
    if (standing === undefined || wordsOf(standing) !== wordsOf(text)) {
      const sending = linker.link(text)
      const outcome = await api.write(target, sending.body)
      if (outcome.kind === 'unconfirmed') {
        return { replied, edited, linked, refused, stopped: outcome.detail }
      }
      if (outcome.kind === 'refused') {
        refused.push(write)
        refusal ??= outcome.detail
        continue
      }
      linked += sending.linked
    }
    const landed = target.kind === 'reply' ? replied : edited
    landed.push(finding)
  }
  return {
    replied,
    edited,
    linked,
    refused,
    ...(refusal !== undefined && { refusal }),
  }
}

interface SentMain {
  readonly outcome: WriteOutcome
  readonly linked: number
  /** GitHub's reason when it refused a line, so the whole text went out as one review. */
  readonly refusedLine?: string
}

/**
 * Sends the comment or the review, with its threads in the same call. GitHub
 * refuses the whole review over one line it will not take, so on that refusal
 * nothing landed and the full text goes out once more with no thread.
 */
async function sendMain(
  api: PostApi,
  { body: whole, target }: Pick<PostOptions, 'body' | 'target'>,
  { body, open }: Arrangement,
  linker: Linker,
  head: string,
): Promise<SentMain> {
  const main = linker.link(body)
  if (target.kind !== 'review' || open.length === 0) {
    return {
      outcome: await api.write(target, main.body),
      linked: main.linked,
    }
  }

  const threads = open.map((thread) => ({
    thread,
    text: linker.link(thread.body),
  }))
  const commit = target.commit ?? head
  const outcome = await api.write(
    {
      kind: 'review',
      commit,
      threads: threads.map(({ thread, text }) => ({
        ...thread,
        body: text.body,
      })),
    },
    main.body,
  )
  const isLineRefused =
    outcome.kind === 'refused' &&
    outcome.status === UNPROCESSABLE &&
    commit === head
  if (isLineRefused) {
    const text = linker.link(whole)
    return {
      outcome: await api.write(target, text.body),
      linked: text.linked,
      refusedLine: outcome.detail,
    }
  }
  return {
    outcome,
    linked: threads.reduce((sum, { text }) => sum + text.linked, main.linked),
  }
}

const ODD_BOX = 'The box is not the two lines a review writes.'

/** A box that reads as something owed now. */
const OWED_BOX = /^> \[!(?:WARNING|CAUTION)\]/

/** What a box's sentence found, without the words that say it is still owed. */
function foundIn(sentence: string): string {
  return sentence
    .replace(/^\*\*(.*)\*\*$/, '$1')
    .replace(/ to (?:fix|answer)$/, '')
    .replace(/ needs? your eyes$/, ' for your eyes')
}

/**
 * A review's text with the red or yellow box on its third line turned blue and
 * linking the close, `none` when no such box opens there, or `odd` when what
 * follows is not the two lines a review writes.
 */
function settledCallout(
  body: string,
  closeUrl: string,
): string | { readonly not: 'none' | 'odd' } {
  const lines = body.split('\n')
  const [type = '', sentence = '', gap] = lines.slice(2, 5)
  if (!OWED_BOX.test(type)) return { not: 'none' }
  if (!sentence.startsWith('> ') || gap?.trim() !== '') return { not: 'odd' }
  const eol = type.endsWith('\r') ? '\r' : ''
  const found = foundIn(sentence.slice(2).trim())
  return [
    ...lines.slice(0, 2),
    `> [!NOTE]${eol}`,
    `> **Settled: ${found}, see the [closing review](${closeUrl})**${eol}`,
    ...lines.slice(4),
  ].join('\n')
}

/**
 * Turns the box blue on each earlier open review of the kind a close closes,
 * since a red or yellow one there reads as something owed. It runs once the
 * close is up, so nothing here costs the close.
 */
async function settleCallouts(
  api: PostApi,
  close: string,
  posted: Posted,
): Promise<CalloutReport | undefined> {
  const pass = passKindOf(close)
  if (pass === undefined || pass.isOpen) return undefined
  const reviews = await api.readReviews()
  if (reviews.kind !== 'read') {
    const failure =
      reviews.kind === 'failed' ? reviews.detail : 'GitHub listed no reviews.'
    return { cleared: [], left: [], failure }
  }

  const cleared: number[] = []
  const left: CalloutReport['left'][number][] = []
  for (const { id, body = '' } of reviews.value) {
    const kind = passKindOf(body)
    const isDue =
      id < posted.id &&
      kind?.family === pass.family &&
      kind.isOpen &&
      kind.isMarked
    if (!isDue) continue
    const text = settledCallout(body, posted.url)
    if (typeof text !== 'string') {
      if (text.not === 'odd') left.push({ id, detail: ODD_BOX })
      continue
    }
    const outcome = await api.write({ kind: 'edit-review', id }, text)
    if (outcome.kind === 'sent') cleared.push(id)
    else left.push({ id, detail: outcome.detail })
  }
  return { cleared, left }
}

/** Why a review may not be written over the reviews already up. */
interface StandingRefusal {
  readonly reason: Extract<
    PostRefusal,
    'already-closed' | 'heading-changed' | 'post-failed'
  >
  readonly detail: string
  readonly standing?: number
}

/**
 * Refuses a close already standing, and an edit erasing that a review was open
 * or closed. A dismissed newest review lets a close post, since the lift reads
 * that row whatever its state and a rewrite below it would leave it held.
 */
async function refuseStanding(
  api: PostApi,
  { body, target }: Pick<PostOptions, 'body' | 'target'>,
): Promise<StandingRefusal | undefined> {
  const pass = passKindOf(body)
  const isClose = target.kind === 'review' && pass?.isOpen === false
  if (!isClose && target.kind !== 'edit-review') return undefined

  const reviews = await api.readReviews()
  if (reviews.kind !== 'read') {
    const detail = reviews.kind === 'failed' ? ` ${reviews.detail}` : ''
    return {
      reason: 'post-failed',
      detail: `The reviews already up could not be read, so the text might conflict with one.${detail}`,
    }
  }

  if (target.kind === 'edit-review') {
    // An id missing here goes on to the write, where GitHub answers for it.
    const edited = reviews.value.find(({ id }) => id === target.id)
    return edited === undefined
      ? undefined
      : refuseHeadingSwap(target.id, edited.body ?? '', body)
  }

  const newest = reviews.value.findLast(
    (row) => passKindOf(row.body ?? '')?.family === pass?.family,
  )
  if (newest === undefined || newest.state === 'DISMISSED') return undefined
  if (passKindOf(newest.body ?? '')?.isOpen !== false) return undefined
  return {
    reason: 'already-closed',
    detail: `Review ${newest.id} already closes this pull request, with no reopened review after it.`,
    standing: newest.id,
  }
}

function refuseHeadingSwap(
  id: number,
  before: string,
  after: string,
): StandingRefusal | undefined {
  const isPass =
    passKindOf(before) !== undefined || passKindOf(after) !== undefined
  if (!isPass || headingOf(before) === headingOf(after)) return undefined
  return {
    reason: 'heading-changed',
    detail: `Review ${id} opens on \`${headingOf(before)}\` and the text opens on \`${headingOf(after)}\`.`,
  }
}

/**
 * Scans one body and sends that string, split into threads and linked. A write
 * runs once, since a second one after a timeout would publish the text twice,
 * and the one resend follows a refusal, which posted nothing.
 */
export async function post(
  api: PostApi,
  opts: PostOptions,
): Promise<PostRecord> {
  const { number, body } = opts
  let { target } = opts
  const scan = scanBody({ title: '', body, headRefName: '' }, opts.releaseTags)
  const refuse = (
    reason: PostRefusal,
    detail?: string,
    extra: Partial<
      Pick<RefusedPost, 'mayHaveLanded' | 'halted' | 'standing'>
    > = {},
  ): RefusedPost => ({
    isOk: false,
    reason,
    scan,
    mayHaveLanded: false,
    ...extra,
    ...(detail !== undefined && { detail }),
  })

  if (body.trim() === '') return refuse('bad-input', 'The body file is empty.')
  if (!scan.isPublishable) return refuse('scan-failed')

  // GitHub takes a comment on an issue through the same endpoint, so the number is read as a pull request first.
  const pull = await api.readPull()
  if (pull.kind === 'absent') return refuse('no-pull')
  if (pull.kind === 'failed') return refuse('post-failed', pull.detail)
  const { head, repoUrl } = pull.value

  // A comment's edit endpoint carries no number, so a mistyped id would replace text on another thread.
  let answeredBy: string | undefined
  if (target.kind === 'edit-comment') {
    const comment = await api.readComment(target.id)
    if (comment.kind === 'failed') return refuse('post-failed', comment.detail)
    if (comment.kind === 'absent' || comment.value.thread !== number) {
      return refuse('bad-input', notHere('comment', target.id, number))
    }
    answeredBy = comment.value.createdAt
  }
  if (target.kind === 'reply') {
    const comment = await api.readInline(target.to)
    if (comment.kind === 'failed') return refuse('post-failed', comment.detail)
    if (comment.kind === 'absent' || comment.value.pull !== number) {
      return refuse('bad-input', notHere('review thread', target.to, number))
    }
    target = { kind: 'reply', to: comment.value.root }
  }

  const conflict = await refuseStanding(api, { body, target })
  if (conflict !== undefined) {
    const { reason, detail, standing } = conflict
    return refuse(reason, detail, standing === undefined ? {} : { standing })
  }

  const arranged = await arrange(api, { body, target }, pull.value, answeredBy)
  if ('unread' in arranged) return refuse('post-failed', arranged.unread)
  const { open, ahead, opened, kept } = arranged
  const linker = await readLinks(
    api,
    number,
    headingOf(body),
    [
      arranged.body,
      ...open.map((thread) => thread.body),
      ...ahead.map(({ text }) => text),
      ...(open.length > 0 ? [body] : []),
    ],
    repoUrl,
    answeredBy,
  )

  const first = await sendAhead(api, ahead, linker)
  const { replied, edited, refused, refusal, stopped } = first
  const halted: ThreadReport = { opened: [], replied, edited, kept }
  if (stopped !== undefined) {
    return refuse('post-failed', stopped, { mayHaveLanded: true, halted })
  }

  // A refused write's text goes back where it stood in the comment.
  const settled =
    refused.length === 0
      ? arranged
      : {
          ...arranged,
          body: without(
            body,
            ahead
              .filter((write) => !refused.includes(write))
              .map(({ item }) => item),
          ),
        }
  const main = await sendMain(api, { body, target }, settled, linker, head)
  const { outcome, refusedLine } = main
  if (outcome.kind === 'sent') {
    const isEdit =
      target.kind === 'edit-comment' || target.kind === 'edit-review'
    const threadFailure = refusedLine ?? refusal ?? arranged.failure
    const isReview = target.kind === 'review' || target.kind === 'edit-review'
    const callouts = isReview
      ? await settleCallouts(api, body, outcome.posted)
      : undefined
    return {
      isOk: true,
      reason: isEdit ? 'edited' : 'posted',
      ...outcome.posted,
      scan,
      linked: first.linked + main.linked,
      ...(linker.failure !== undefined && { linkFailure: linker.failure }),
      threads:
        refusedLine === undefined
          ? {
              opened,
              replied,
              edited,
              kept: [...kept, ...refused.map(({ finding }) => finding)],
            }
          : {
              opened: [],
              replied,
              edited,
              kept: findingsIn(body, repoUrl).map(({ name }) => name),
            },
      ...(threadFailure !== undefined && { threadFailure }),
      ...(callouts !== undefined && { callouts }),
    }
  }
  if (outcome.kind === 'unconfirmed') {
    return refuse('post-failed', outcome.detail, { mayHaveLanded: true })
  }
  if (target.kind === 'edit-review' && outcome.status === NOT_FOUND) {
    return refuse('bad-input', notHere('review', target.id, number))
  }
  // A 422 also answers other bad posts, and a pin on the live head is one GitHub cannot refuse as gone.
  const isPinRefused =
    target.kind === 'review' &&
    target.commit !== undefined &&
    target.commit !== head &&
    outcome.status === UNPROCESSABLE
  if (isPinRefused) return refuse('pin-refused', outcome.detail)
  const hasLanded = replied.length > 0 || edited.length > 0
  return refuse('post-failed', outcome.detail, hasLanded ? { halted } : {})
}

function notHere(what: string, id: number, number: number): string {
  return `No ${what} ${id} sits on pull request #${number}.`
}
