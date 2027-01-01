import type { MainPull } from '@/git/worktree'
import type { FailedCheck } from '@/pr/checks'
import {
  fullRunDetail,
  type FullRunReading,
  type FullRunRefusal,
  fullRunRefusal,
} from '@/pr/full-run'
import {
  type PendingMeasurement,
  pendingMeasurements,
} from '@/labels/measurement'
import { findBacktickSpans } from '@/markdown/backticks'
import { bodyLines } from '@/markdown/scan'
import {
  advisoryOf,
  type BaseReading,
  type ChecksGate,
  clearsChecks,
  failingReason,
  notStartedOf,
} from '@/pr/lift'
import { unlinkPaths } from '@/pr/links'
import { KEY_CHANGES, readSection } from '@/pr/paths'
import type { RestCommit } from '@/pr/rest'
import { UI_PASS_MARKER } from '@/pr/tick'
import type { TaskSettlement } from '@/tasks/settle'

/** Why the verb did not merge, in the order the refusals are read. */
export type MergeRefusal =
  | 'pull-closed'
  | 'pull-draft'
  /** The pull request carries the hold label, which stands until someone takes it off. */
  | 'held'
  | 'missing-summary'
  | 'missing-key-changes'
  | 'page-markup'
  | 'measurement-pending'
  | 'ci-failing'
  /** GitHub started none of the failing checks, and every other gating check passed. */
  | 'ci-not-started'
  | 'ci-conflicted'
  | 'ci-stalled'
  | 'ci-pending'
  | 'standing-stale'
  | 'standing-conflict'
  | 'standing-unknown'
  | FullRunRefusal
  | 'head-moved'
  | 'not-mergeable'
  | 'gh-failed'
  | 'no-pull'

export interface MergePull {
  readonly isOpen: boolean
  readonly isDraft: boolean
  readonly isHeld: boolean
  readonly title: string
  readonly body: string
  /** The head the merge is pinned to, so a push after the read refuses. */
  readonly head: string
  /** The head branch name, which a bot pull request is recognized by. */
  readonly branch: string
  /** The base branch name, which the standing is read against. */
  readonly base: string
  /** Whether the author is a bot account, which a release pull request's is not. */
  readonly isBotAuthor: boolean
  /** The number GitHub answered for, which the squash subject carries. */
  readonly number: number
}

export type BotKind = 'release-please' | 'dependabot'

export interface MergeMessage {
  readonly title: string
  readonly description: string
}

export interface MergeRequest extends MergeMessage {
  readonly sha: string
}

/** What GitHub answered a refused call, either part absent when it gave none. */
export interface GhAnswer {
  readonly status?: number
  readonly message?: string
}

/** The GitHub call a refusal came from. */
export type MergeStep = 'pull' | 'checks' | 'full-run' | 'merge'

/** Which call failed and what GitHub answered it, on a refusal a GitHub call made. */
export interface MergeFailure extends GhAnswer {
  readonly step: MergeStep
}

/** A read or write that failed, with GitHub's answer where one came. */
export interface GhFailed {
  readonly kind: 'failed'
  readonly answer?: GhAnswer
}

/** What the merge endpoint answered, with 409 and 405 told apart from a merge. */
export type MergeOutcome =
  | { readonly kind: 'merged'; readonly sha: string }
  | { readonly kind: 'head-moved'; readonly answer?: GhAnswer }
  | { readonly kind: 'not-mergeable'; readonly answer?: GhAnswer }
  | GhFailed

/**
 * Everything the verb reads or writes, injected so every refusal runs without
 * a network. A read that failed refuses `gh-failed` rather than reading
 * absence as a pass, naming the step in `failure`.
 */
export interface MergeApi {
  /** `absent` when GitHub answered 404, which no retry changes. */
  readPull(): Promise<MergePull | 'absent' | GhFailed>
  readChecks(head: string): Promise<ChecksGate | undefined>
  /** The lift's own standing read, so the two verbs never disagree about one head. */
  readStanding(head: string, base: string): Promise<BaseReading>
  /** The lift's own full-run read, taken after `readStanding` has fetched the base. */
  readFullRun(
    pull: Pick<MergePull, 'base' | 'branch' | 'head'>,
  ): Promise<FullRunReading | undefined>
  /** The branch's commit messages, undefined when unread, which costs the credit and never the merge. */
  readCommitMessages(): Promise<readonly string[] | undefined>
  /** Read again just before the write, never from memory, since the reads between take seconds. */
  readHold(): Promise<boolean | GhFailed>
  /** Hands the message over just before the write, so it is on screen before it is history. */
  showMessage(message: MergeMessage): void
  putMerge(request: MergeRequest): Promise<MergeOutcome>
  /** Runs only after a merge landed, so its outcome never decides the merge's. */
  pullMain(): Promise<MainPull>
  /** Runs after the pull, whose hook archives, and answers `unread` rather than throwing. */
  readBoard(): Promise<TaskSettlement>
}

export interface MergeOptions {
  readonly number: number
  readonly isDryRun: boolean
  /** Defaults to true, so a merge leaves the main worktree current. */
  readonly isPull?: boolean
  /** Merges past checks GitHub never started, and past nothing else. */
  readonly allowsNotStarted?: boolean
}

/** What happened to the local main worktree after a merge. */
export type MergePullRecord =
  | MainPull
  | { readonly outcome: 'skipped'; readonly reason: 'no-pull' }

export interface MergeRecord {
  readonly reason: 'merged' | 'dry-run' | MergeRefusal
  readonly isOk: boolean
  readonly number: number
  readonly title?: string
  readonly description?: string
  /** The page markup the description still holds, present only on `page-markup`. */
  readonly markup?: readonly string[]
  /** The squash commit, present only on a merge. */
  readonly sha?: string
  /** Failing checks the base does not require, which the merge went past. */
  readonly advisory?: readonly string[]
  /** The checks GitHub never started that the caller's flag went past. */
  readonly notStarted?: readonly FailedCheck[]
  /** The full run that holds the merge, absent when none was started. */
  readonly run?: string
  /** The command that starts a full run, present on a missing or failed one. */
  readonly next?: string
  /** What is wrong with the `[full-run]` table, present only on `full-run-misconfigured`. */
  readonly message?: string
  /** The link of a full run that passed only after a rerun. */
  readonly rerun?: string
  /** The gating checks that failed, with conclusion and link, present only on `ci-failing` or `ci-not-started`. */
  readonly failed?: readonly FailedCheck[]
  /** The written or stamped paths the base changed since the fork point, present only on `standing-stale`. */
  readonly moved?: readonly string[]
  /** The bot a stale pull request comes from, so the refusal can name who refreshes the branch. Present only on `standing-stale`. */
  readonly bot?: BotKind
  /** The results rows still pending, present only on `measurement-pending`. */
  readonly pending?: readonly PendingMeasurement[]
  /** The fast-forward of the main worktree, present only on a merge. */
  readonly pull?: MergePullRecord
  /** The task this pull request leaves on the board, present only on a merge. */
  readonly board?: TaskSettlement
  /** The GitHub call that failed and what it answered, present only on a refusal a call made. */
  readonly failure?: MergeFailure
}

export type Composed =
  | { readonly kind: 'composed'; readonly description: string }
  | {
      readonly kind: 'refused'
      readonly reason: 'missing-summary' | 'missing-key-changes'
    }

/** A line holding nothing but the tags that fold a list on the page, one or several. */
const FOLD_LINE =
  /^\s*(?:(?:<details(?:\s[^>]*)?>|<\/details>|<summary(?:\s[^>]*)?>.*?<\/summary>)\s*)+$/

/** The lines a tool signs the description with, which land in whichever section ends it. */
const ATTRIBUTION_TAIL = /(?:^|\n)(?:🤖[^\n]*\s*)+$/u

/**
 * A section without the tags that fold it, since a log renders none. A fenced
 * example keeps every line, tags included, and `rewrite` reaches only the lines
 * outside one.
 */
function withoutFolds(
  text: string,
  rewrite: (line: string) => string = (line) => line,
): string {
  const kept: string[] = []
  let isAfterBlank = false
  for (const line of bodyLines(text)) {
    if (line.fenced) {
      kept.push(line.text)
      isAfterBlank = false
      continue
    }
    if (FOLD_LINE.test(line.text)) continue
    const isBlank = line.text.trim() === ''
    if (isBlank && isAfterBlank) continue
    kept.push(rewrite(line.text))
    isAfterBlank = isBlank
  }
  return kept.join('\n')
}

/** A section's text with the UI pass line dropped, or undefined when nothing is left. */
function keptSection(
  body: string,
  title: string,
  rewrite: (text: string) => string = (text) => text,
): string | undefined {
  const section = readSection(body, title)
  const text =
    section === undefined
      ? undefined
      : rewrite(
          section
            .split('\n')
            .filter((line) => !line.includes(UI_PASS_MARKER))
            .join('\n'),
        )
          .replace(ATTRIBUTION_TAIL, '')
          .trim()
  return text === undefined || text === ''
    ? undefined
    : `## ${title}\n\n${text}`
}

/**
 * The squash description: Summary, then Key changes without its diff links and any
 * Technical context, both without folds, whatever order the page takes. Every other
 * section and the UI pass line describe the review, so none reaches the trunk.
 */
export function composeDescription(body: string): Composed {
  const summary = keptSection(body, 'Summary')
  if (summary === undefined)
    return { kind: 'refused', reason: 'missing-summary' }
  const keyChanges = keptSection(body, KEY_CHANGES, (text) =>
    withoutFolds(text, unlinkPaths),
  )
  if (keyChanges === undefined) {
    return { kind: 'refused', reason: 'missing-key-changes' }
  }
  const context = keptSection(body, 'Technical context', withoutFolds)
  return {
    kind: 'composed',
    description: [summary, keyChanges, context]
      .filter((block) => block !== undefined)
      .join('\n\n'),
  }
}

/** Markup a pull request page renders and `git log` prints raw. */
const PAGE_MARKUP =
  /<\/?(?:details|summary|img|picture|source)\b[^>\n]*>?|!\[[^\]\n]*\]\(|<!--|[^\s()]*#diff-[0-9a-f]{64}/gi

/** Where a paragraph, heading, or list item starts, which no code span reaches across. */
const BLOCK_START = /\n(?=\s*(?:\n|#{1,6}\s|[-*+]\s|\d+[.)]\s))/

/**
 * The page markup a commit message still holds outside code, in the order written.
 * Spans pair within one block, so a stray backtick never hides a tag further down.
 */
export function pageMarkup(message: string): string[] {
  const prose = bodyLines(message)
    .map((line) => (line.fenced ? '' : line.text))
    .join('\n')
  return prose.split(BLOCK_START).flatMap((block) => {
    let bare = block
    for (const { start, end } of findBacktickSpans(block)) {
      bare = bare.slice(0, start) + ' '.repeat(end - start) + bare.slice(end)
    }
    return bare.match(PAGE_MARKUP) ?? []
  })
}

const CO_AUTHOR = /^co-authored-by:\s*(.*?)\s*<([^<>\s]+)>\s*$/i

/**
 * Each co-author the commits credit, once per address and in commit order. Only
 * a message's last paragraph is read, where git reads a trailer, so a line quoted
 * in prose credits nobody.
 */
export function coAuthorLines(messages: readonly string[]): string[] {
  const byAddress = new Map<string, string>()
  for (const message of messages) {
    const paragraphs = message
      .replaceAll('\r\n', '\n')
      .trim()
      .split(/\n\s*\n/)
    for (const line of paragraphs.at(-1)?.split('\n') ?? []) {
      const [, name, address] = CO_AUTHOR.exec(line) ?? []
      if (address === undefined || byAddress.has(address.toLowerCase()))
        continue
      byAddress.set(
        address.toLowerCase(),
        `Co-Authored-By: ${name} <${address}>`,
      )
    }
  }
  return [...byAddress.values()]
}

const RELEASE_BRANCH = 'release-please--branches--'
const RELEASE_OPENING = ':robot: I have created a release'
const RELEASE_FOOTER = 'This PR was generated with'
const DEPENDABOT_BRANCH = 'dependabot/'
const DEPENDABOT_LOGIN = 'dependabot[bot]'
/** The account GitHub commits as when it writes a commit for someone, Dependabot included. */
const GITHUB_COMMITTER = 'web-flow'

/**
 * The bot a pull request comes from. The release pull request's author is the
 * operator's own account, so the head branch carries it, and a second condition
 * keeps a human pull request borrowing the branch prefix on the human path.
 */
export function botKind(
  pull: Pick<MergePull, 'branch' | 'body' | 'isBotAuthor'>,
): BotKind | undefined {
  if (
    pull.branch.startsWith(RELEASE_BRANCH) &&
    pull.body.trimStart().startsWith(RELEASE_OPENING)
  ) {
    return 'release-please'
  }
  if (pull.branch.startsWith(DEPENDABOT_BRANCH) && pull.isBotAuthor) {
    return 'dependabot'
  }
  return undefined
}

/**
 * Whether anyone but Dependabot wrote a commit on its branch or amended one,
 * which only the committer shows. A merge is left out, since updating a branch
 * from its base adds one.
 */
export function hasOutsideCommit(commits: readonly RestCommit[]): boolean {
  return commits.some(
    (commit) =>
      (commit.parents?.length ?? 0) < 2 &&
      (commit.author?.login !== DEPENDABOT_LOGIN ||
        (commit.committer?.login !== GITHUB_COMMITTER &&
          commit.committer?.login !== DEPENDABOT_LOGIN)),
  )
}

/**
 * Where a Dependabot body stops: a group body runs a table and then one
 * `Updates ` line per package, and a single-package body goes from `Bumps` to a
 * `<details>` block, so either line ends the kept text, not the commands footer.
 */
function dependabotCut(lines: readonly string[]): number {
  const cut = lines.findIndex(
    (line) =>
      line.startsWith('Updates ') || line.trim().startsWith('<details>'),
  )
  return cut >= 0 ? cut : lines.length
}

/**
 * The squash description of a bot pull request, from the bot's own body. A
 * release keeps its changelog without the robot line, dividers, and footer, and
 * Dependabot its lead and package table. A body left empty refuses `missing-summary`.
 */
export function composeBotDescription(kind: BotKind, body: string): Composed {
  const lines = body.replaceAll('\r\n', '\n').split('\n')
  const kept =
    kind === 'release-please'
      ? lines.filter((line) => {
          const text = line.trim()
          return (
            text !== '---' &&
            !text.startsWith(RELEASE_OPENING) &&
            !text.startsWith(RELEASE_FOOTER)
          )
        })
      : lines.slice(0, dependabotCut(lines))
  const description = kept.join('\n').trim()
  return description === ''
    ? { kind: 'refused', reason: 'missing-summary' }
    : { kind: 'composed', description }
}

/** The suffix the web merge adds and the trunk log carries. */
export function mergeTitle(title: string, number: number): string {
  return `${title} (#${number})`
}

/** Why a reading that is neither passing nor failing holds the merge. */
function pendingReason(checks: ChecksGate): MergeRefusal {
  if (checks.isConflicted) return 'ci-conflicted'
  if (checks.stalled !== undefined && checks.stalled.length > 0) {
    return 'ci-stalled'
  }
  return 'ci-pending'
}

function refused(
  reason: MergeRefusal,
  number: number,
  message: {
    title?: string
    description?: string
    markup?: readonly string[]
    moved?: readonly string[]
    bot?: BotKind
    pending?: readonly PendingMeasurement[]
    failed?: readonly FailedCheck[]
    failure?: MergeFailure
    run?: string
    next?: string
    message?: string
  } = {},
): MergeRecord {
  return { reason, isOk: false, number, ...message }
}

/**
 * Squash-merges one ready pull request with a message carrying only the change.
 * Every refusal is read before the one write, which pins `sha` to the head it read. It re-reads the lift's standing
 * after the checks, since a sibling merged after the lift can leave the head stale, and failing CI makes no fetch.
 */
export async function merge(
  api: MergeApi,
  opts: MergeOptions,
): Promise<MergeRecord> {
  const { number } = opts

  const pull = await api.readPull()
  // A read answering for another number would put that number in the subject.
  if (pull === 'absent') return refused('no-pull', number)
  if ('kind' in pull) {
    return refused('gh-failed', number, {
      failure: { step: 'pull', ...pull.answer },
    })
  }
  if (pull.number !== number) {
    return refused('gh-failed', number, { failure: { step: 'pull' } })
  }
  if (!pull.isOpen) return refused('pull-closed', number)

  const title = mergeTitle(pull.title, pull.number)
  const bot = botKind(pull)
  const composed =
    bot === undefined
      ? composeDescription(pull.body)
      : composeBotDescription(bot, pull.body)
  const credit = async (description: string): Promise<MergeMessage> => ({
    title,
    description: [
      description,
      coAuthorLines((await api.readCommitMessages()) ?? []).join('\n'),
    ]
      .filter((part) => part !== '')
      .join('\n\n'),
  })
  // A dry run credits before any refusal, since what it shows is the whole message.
  const message =
    composed.kind === 'refused'
      ? { title }
      : opts.isDryRun
        ? await credit(composed.description)
        : { title, description: composed.description }

  const shown = opts.isDryRun ? message : {}
  if (pull.isDraft) return refused('pull-draft', number, shown)
  if (pull.isHeld) return refused('held', number, shown)
  if (composed.kind === 'refused') {
    return refused(composed.reason, number, message)
  }

  const markup = pageMarkup(composed.description)
  if (markup.length > 0) {
    return refused('page-markup', number, { ...message, markup })
  }

  // A bot body quotes whatever its tool wrote, so it never holds a measurement.
  const pending = bot === undefined ? pendingMeasurements(pull.body) : []
  if (pending.length > 0) {
    return refused('measurement-pending', number, { ...message, pending })
  }

  const checks = await api.readChecks(pull.head)
  if (checks === undefined) {
    return refused('gh-failed', number, {
      ...message,
      failure: { step: 'checks' },
    })
  }
  if (!clearsChecks(checks, opts.allowsNotStarted)) {
    if (checks.state !== 'failing') {
      return refused(pendingReason(checks), number, message)
    }
    const failed = checks.failed ?? []
    return refused(failingReason(checks), number, {
      ...message,
      ...(failed.length > 0 && { failed }),
    })
  }

  const base = await api.readStanding(pull.head, pull.base)
  if (base.standing !== 'fresh') {
    return refused(`standing-${base.standing}`, number, {
      ...message,
      ...(base.moved === undefined ? {} : { moved: base.moved }),
      ...(base.standing === 'stale' && bot !== undefined ? { bot } : {}),
    })
  }

  // Last, since a failing check or a rebase makes a run at this head worthless.
  const fullRun: FullRunReading | undefined =
    bot === 'release-please'
      ? { state: 'not-owed' }
      : await api.readFullRun(pull)
  if (fullRun === undefined) {
    return refused('gh-failed', number, {
      ...message,
      failure: { step: 'full-run' },
    })
  }
  const fullRunReason = fullRunRefusal(fullRun)
  const { isRerun, ...runDetail } = fullRunDetail(fullRun)
  if (fullRunReason !== undefined) {
    return refused(fullRunReason, number, { ...message, ...runDetail })
  }
  const rerun = isRerun === true ? { rerun: runDetail.run } : {}

  if (opts.isDryRun) {
    return {
      reason: 'dry-run',
      isOk: true,
      number,
      ...message,
      ...advisoryOf(checks),
      ...notStartedOf(checks),
      ...rerun,
    }
  }

  const credited = await credit(composed.description)
  const isHeldNow = await api.readHold()
  if (isHeldNow === true) return refused('held', number, credited)
  if (isHeldNow !== false) {
    return refused('gh-failed', number, {
      ...credited,
      failure: { step: 'pull', ...isHeldNow.answer },
    })
  }

  api.showMessage(credited)
  const outcome = await api.putMerge({ ...credited, sha: pull.head })
  if (outcome.kind === 'merged') {
    const pull: MergePullRecord =
      opts.isPull === false
        ? { outcome: 'skipped', reason: 'no-pull' }
        : await api.pullMain()
    return {
      reason: 'merged',
      isOk: true,
      number,
      ...credited,
      sha: outcome.sha,
      ...advisoryOf(checks),
      ...notStartedOf(checks),
      ...rerun,
      pull,
      board: await api.readBoard(),
    }
  }
  return refused(
    outcome.kind === 'failed' ? 'gh-failed' : outcome.kind,
    number,
    { ...credited, failure: { step: 'merge', ...outcome.answer } },
  )
}
