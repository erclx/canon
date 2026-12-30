import type { PromptRefused } from '@/dispatch/prompts'

/** What the command line says about a fixer, on any row it could belong to. */
export interface FixerInput {
  readonly role?: string
  readonly prs?: readonly string[]
}

const LABEL_PREFIX = 'fix-'
const PULL_NUMBER = /^[1-9]\d*$/

function refuse(message: string): PromptRefused {
  return { ok: false, reason: 'bad-input', message }
}

/** A fixer belongs to the pull requests it names, and no other row does. */
export function checkFixerPulls(input: FixerInput): PromptRefused | null {
  const { role, prs } = input
  if (prs === undefined) {
    return role === 'fixer'
      ? refuse(
          'A fixer row takes --pr <number> in place of a task, once per pull request whose review it answers.',
        )
      : null
  }
  if (role !== undefined && role !== 'fixer') {
    return refuse('Several --pr, or --pr with no task, belong to a fixer row.')
  }
  const isValid =
    prs.length > 0 &&
    prs.every((pr) => PULL_NUMBER.test(pr)) &&
    new Set(prs).size === prs.length

  return isValid
    ? null
    : refuse(
        `--pr takes a pull request number, each one once, not ${prs.join(', ') || 'nothing'}.`,
      )
}

export function fixerLabel(prs: readonly string[]): string {
  return `${LABEL_PREFIX}${prs.join('-')}`
}

/** The pull requests a fixer row's label carries, in the order it takes them. */
export function fixerPulls(label: string): number[] {
  return label.slice(LABEL_PREFIX.length).split('-').map(Number)
}

export function fixerTitle(prs: readonly string[]): string {
  return `Review fixes for ${prs.map((pr) => `#${pr}`).join(', ')}`
}

/** How two fixer rows meet, since two sessions on one branch would collide. */
export function compareFixers(
  left: string,
  right: string,
): 'same' | 'overlapping' | 'apart' {
  const [a, b] = [left, right].map((label) => new Set(fixerPulls(label)))
  const shared = a.intersection(b).size
  if (shared === 0) return 'apart'

  return shared === a.size && shared === b.size ? 'same' : 'overlapping'
}

/**
 * What a fixer is told first, in the words of the background launch in
 * `orchestrator-fix-launch.md`. A test compares the two.
 */
export function fixerBrief(prs: readonly string[]): string {
  const enter =
    "Otherwise enter that branch's own worktree through EnterWorktree with its path, adding the worktree from the branch when the folder is gone. If EnterWorktree refuses over a leftover lock, work in the folder directly with Bash, Read, and Edit."
  if (prs.length === 1) {
    return [
      `Run /canon:role-worker. You fix the review findings on pull request #${prs[0]}.`,
      'Read its head branch off the pull request. If canon sessions list --branch <branch> --json shows another live session on it, leave it alone and tell the controller.',
      enter,
      'Then run /canon:review-address on that pull request alone. If its review is not posted yet, wait for the controller to say it is.',
    ].join(' ')
  }

  return [
    `Run /canon:role-worker. You fix the review findings on these pull requests, one after another in this order: ${prs.map((pr) => `#${pr}`).join(', ')}. Taking several is the exception to the role's one branch.`,
    'For each one, read its head branch off the pull request. If canon sessions list --branch <branch> --json shows another live session on it, leave it alone, tell the controller, and take the next.',
    enter,
    'Then run /canon:review-address on that pull request alone, and take the next once it has asked for the re-review. If a review is not posted yet, do the others first and wait for the controller to say it is.',
    'Carry no assumption from one branch into the next.',
  ].join(' ')
}
