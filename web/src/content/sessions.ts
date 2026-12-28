/**
 * The agent list's sessions, page fiction with no real path or account detail.
 * `completed` is a tally inside the fiction, never a count of the repository.
 */

export type Role = 'planner' | 'worker' | 'reviewer' | 'ui-reviewer'

export interface Change {
  readonly slug: string
  /** Whether a UI reviewer drives it after the code reviewer starts. */
  readonly ui: boolean
  /** The line its planner shows while it waits on an answer, present only on a change whose plan opens on questions. */
  readonly asks?: string
}

export const changes: readonly Change[] = [
  { slug: 'dark-mode', ui: true },
  { slug: 'export-csv', ui: true },
  {
    slug: 'search-filter',
    ui: false,
    asks: 'One question about the empty state',
  },
  { slug: 'password-reset', ui: true, asks: 'Two questions for you' },
  { slug: 'email-digest', ui: false },
  { slug: 'undo-delete', ui: false, asks: 'Should an undo expire?' },
  { slug: 'rate-limit', ui: false },
  { slug: 'mobile-menu', ui: true },
  { slug: 'date-format', ui: false },
  { slug: 'image-upload', ui: true, asks: 'Which file types should it take?' },
  { slug: 'audit-log', ui: false },
  { slug: 'price-table', ui: true },
]

/** The status lines a working session steps through in place, and the line it finishes on. */
export const roleLines: Readonly<
  Record<Role, { readonly wk: readonly string[]; readonly dn: string }>
> = {
  planner: {
    wk: [
      'Reading the code before planning',
      'Writing the plan from your answers',
    ],
    dn: 'Plan written, ready to build',
  },
  worker: {
    wk: [
      'Loading the testing guidance',
      'Writing the tests first',
      'Writing the code',
      'Running lint, types and tests',
    ],
    dn: 'Pull request opened',
  },
  reviewer: {
    wk: ['Reading the whole change', 'Checking the fixes'],
    dn: 'Review done, nothing left to fix',
  },
  'ui-reviewer': {
    wk: ['Starting the app', 'Trying the new screen', 'Checking it on a phone'],
    dn: 'The new screen works',
  },
}

/** The two header lines Claude Code draws over its list, part of the fiction and read off no install. */
export const header = {
  version: 'v2.1.358',
  setup: 'New sessions: Sonnet 5.6 · medium effort · ~/code/shop',
}

export const pinned = {
  name: 'orchestrator',
  line: 'Three changes queued',
  age: '3d',
}

export const completed = 41

/** The number the first change's pull request takes, each later change one more, inside the fiction. */
export const firstPullRequest = 212

/** One session the list opens on: its role and change, the status line it has reached, and its age in minutes. */
export interface Seat {
  readonly role: Role
  readonly slug: string
  readonly line: number
  readonly age: number
}

/**
 * The sessions the list opens on, a worker and both reviewers of one change
 * already in flight so the first ticks show a handoff, and the change the
 * next dispatch takes.
 */
export const opening: {
  readonly review: readonly Seat[]
  readonly awaiting: readonly Seat[]
  readonly working: readonly Seat[]
  readonly done: readonly Seat[]
  readonly next: string
} = {
  review: [{ role: 'worker', slug: 'export-csv', line: 0, age: 5 }],
  awaiting: [{ role: 'planner', slug: 'password-reset', line: 0, age: 2 }],
  working: [
    { role: 'worker', slug: 'dark-mode', line: 0, age: 9 },
    { role: 'reviewer', slug: 'export-csv', line: 0, age: 4 },
    { role: 'ui-reviewer', slug: 'export-csv', line: 1, age: 4 },
    { role: 'planner', slug: 'search-filter', line: 0, age: 1 },
  ],
  done: [
    { role: 'planner', slug: 'dark-mode', line: 0, age: 25 },
    { role: 'planner', slug: 'export-csv', line: 0, age: 45 },
    { role: 'reviewer', slug: 'email-digest', line: 0, age: 70 },
    { role: 'worker', slug: 'email-digest', line: 0, age: 95 },
  ],
  next: 'undo-delete',
}

/** The order an empty `/` lists the workflow skills in, ahead of the rest of the catalog. */
export const menuFlow = [
  'plan-change',
  'role-worker',
  'review-pr',
  'review-ui',
  'git-ship',
  'test-craft',
  'code-craft',
  'systematic-debugging',
  'app-drive',
  'design-pick',
]
