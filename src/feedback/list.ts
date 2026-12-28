import {
  issueListFailureMessage,
  type IssueFailure,
  type IssueFailureReason,
  type IssueList,
} from '@/feedback/github-format'
import { isWithinOwnCheckout } from '@/roots/project'

/**
 * Where a caller's feedback goes. `board` is a session inside the toolkit's own
 * checkout, `issues` the public queue any other project files on, and `checkout`
 * a project whose caller asked for the board of the checkout on this machine.
 */
export type FeedbackRoute = 'board' | 'checkout' | 'issues'

export function feedbackRoute(
  root: string,
  checkout: string | undefined,
  own: boolean = isWithinOwnCheckout(root),
): FeedbackRoute {
  if (own) return 'board'
  return checkout === undefined ? 'issues' : 'checkout'
}

export interface ListRefusal {
  readonly ok: false
  readonly route: FeedbackRoute
  /** The checkout whose board takes the report, set on the `checkout` route alone. */
  readonly board?: string
  readonly reason: IssueFailureReason
  readonly message: string
}

export interface ListRead extends IssueList {
  readonly route: FeedbackRoute
  /** The checkout whose board takes the report, set on the `checkout` route alone. */
  readonly board?: string
}

export type ListRecord = ListRead | ListRefusal

/**
 * The record `session-retro` branches on. A refusal carries its reason, so the
 * caller says the match did not run rather than reading an empty queue.
 */
export function listRecord(
  result: IssueList | IssueFailure,
  route: FeedbackRoute,
  checkout?: string,
): ListRecord {
  const place = route === 'checkout' ? { route, board: checkout } : { route }
  if (result.ok) return { ok: true, ...place, issues: result.issues }
  return {
    ok: false,
    ...place,
    reason: result.reason,
    message: issueListFailureMessage(result),
  }
}

export interface ListFlags {
  readonly on?: string
  readonly list?: boolean
  readonly json?: boolean
  readonly board?: boolean
  readonly github?: boolean
}

export function listFlagProblem(flags: ListFlags): string | undefined {
  if (flags.list && flags.on !== undefined) {
    return '--list reads the queue and --on posts to it. Pass one.'
  }
  if (flags.board && flags.on !== undefined) {
    return '--on comments on a public issue and --board writes nothing public. Pass one.'
  }
  if (flags.board && flags.github) {
    return '--board files a task and --github opens an issue. Pass one.'
  }
  if (flags.json && !flags.list) {
    return '--json shapes the --list read only. Add --list.'
  }
  return undefined
}
