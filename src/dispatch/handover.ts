import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  isReviewer,
  linkedPlans,
  namePrefix,
  type ReviewerRole,
  type TaskFile,
} from '@/dispatch/prompts'
import type { RosterReader, RosterSession } from '@/dispatch/roster'
import {
  cellHolder,
  listTaskStems,
  readPullRequest,
  readSessions,
  tasksDir,
} from '@/tasks/archive'
import { slugOf } from '@/tasks/branch'

export interface HandoverInput {
  readonly number: string
  readonly role: string
}

/** The part of `canon pr evidence --check` a handover turns on. */
export interface HandoverEvidence {
  readonly owed: readonly string[]
  readonly hasDrivableBox: boolean
  readonly uncaptured?: readonly string[]
}

export type HandoverPull =
  | {
      readonly kind: 'read'
      readonly branch: string
      readonly state: 'open' | 'closed'
    }
  | {
      readonly kind: 'refused'
      readonly reason: string
      readonly message: string
    }

export interface HandoverDeps {
  readonly pull: (number: number) => Promise<HandoverPull>
  /** Undefined when the check gave no reading, which never means settled. */
  readonly evidence: (number: number) => Promise<HandoverEvidence | undefined>
  readonly openPulls: () => Promise<
    readonly { readonly number: number; readonly branch: string }[] | undefined
  >
  readonly files: (number: number) => Promise<readonly string[] | undefined>
  readonly roster: RosterReader
}

export interface HandoverSession {
  readonly name: string
  readonly sessionId: string
}

/** Another open pull request changing some of the same files. */
export interface SharedFiles {
  readonly pullRequest: number
  readonly files: readonly string[]
}

export interface HandoverReady {
  readonly ok: true
  readonly pullRequest: number
  readonly role: ReviewerRole
  readonly task: string
  /** The plan the branch builds, null when the task links none for it. */
  readonly plan: string | null
  readonly branch: string
  /** Null when no one live session can be told to hold the branch. */
  readonly worker: HandoverSession | null
  /** The last reviewer the row names that is still alive, null for none. */
  readonly reviewer: HandoverSession | null
  readonly isEvidenceRead: boolean
  readonly uncaptured: readonly string[]
  readonly shared: readonly SharedFiles[]
  /** False when some open pull request was not compared, so `shared` may be short. */
  readonly isSharedRead: boolean
  /** What to send the reviewer, one fact per line. */
  readonly message: string
}

export interface HandoverRefused {
  readonly ok: false
  /** A reason of this command's own, or the one the pull request read gave. */
  readonly reason: string
  readonly message: string
  /** Who owes the evidence, on `evidence-owed` alone. */
  readonly worker?: HandoverSession | null
}

export type HandoverOutcome = HandoverReady | HandoverRefused

const POSITIVE_INTEGER = /^[1-9]\d*$/
const HIGH_RISK = /^- \*\*Risk:\*\* high\b[,.:]?[ \t]*(.*)$/m

function refuse(reason: string, message: string): HandoverRefused {
  return { ok: false, reason, message }
}

/**
 * Gathers what a wave's reviewer needs to take one pull request and writes the
 * message, which the calling session sends. It writes nothing itself.
 */
export async function prepareHandover(
  root: string,
  input: HandoverInput,
  deps: HandoverDeps,
): Promise<HandoverOutcome> {
  const { role } = input
  if (!isReviewer(role) || !POSITIVE_INTEGER.test(input.number)) {
    return refuse(
      'bad-input',
      'Name one pull request by number, with --role reviewer or --role ui-reviewer.',
    )
  }
  const number = Number(input.number)

  const pull = await deps.pull(number)
  if (pull.kind === 'refused') return refuse(pull.reason, pull.message)
  const { branch, state } = pull
  if (state === 'closed') {
    return refuse('closed', `#${number} is no longer open.`)
  }

  const task = await taskOf(root, number, branch)
  if (task === null) {
    return refuse(
      'no-task',
      `No one task names #${number} or a plan ${branch} builds. Record it with canon tasks pull-request ${number} <task>.`,
    )
  }

  const [live, evidence] = await Promise.all([
    deps.roster(),
    deps.evidence(number),
  ])
  if (live === null) {
    return refuse(
      'no-roster',
      'The live sessions could not be read, so neither the worker nor the reviewer can be named.',
    )
  }
  const worker = workerOn(branch, live, task)
  if (evidence?.owed.includes('evidence')) {
    const holder =
      worker === null
        ? `whoever holds ${branch}`
        : `${worker.name} (${worker.sessionId})`
    return {
      ...refuse(
        'evidence-owed',
        `#${number} owes its evidence comment. Send it back to ${holder} to run pr-evidence.`,
      ),
      worker,
    }
  }
  if (role === 'ui-reviewer' && evidence?.hasDrivableBox === false) {
    return refuse(
      'nothing-to-drive',
      `#${number} has no box a driver can run, so a UI pass would stop on arrival.`,
    )
  }

  const plan = planOn(root, branch, task)
  const facts = {
    pullRequest: number,
    role,
    task: task.stem,
    plan,
    branch,
    worker,
    reviewer: reviewerOf(root, role, live, task),
    isEvidenceRead: evidence !== undefined,
    uncaptured: evidence?.uncaptured ?? [],
    ...(await sharedWith(number, deps)),
  }

  return {
    ok: true,
    ...facts,
    message: messageFor(facts, await highRisk(root, plan)),
  }
}

/**
 * The one task recording the number, or else linking the plan the branch
 * builds, since a worker records the number only after the page opens.
 */
async function taskOf(
  root: string,
  number: number,
  branch: string,
): Promise<TaskFile | null> {
  const dir = tasksDir(root)
  if (!existsSync(dir)) return null
  const tasks = await Promise.all(
    (await listTaskStems(dir)).map(async (stem) => {
      const path = join(dir, `${stem}.md`)
      return { stem, path, text: await readFile(path, 'utf8') }
    }),
  )

  const recorded = tasks.filter(({ text }) =>
    readPullRequest(text).includes(number),
  )
  const matches =
    recorded.length > 0
      ? recorded
      : tasks.filter((task) =>
          linkedPlans(root, task).some((plan) => builds(branch, plan)),
        )

  return matches.length === 1 ? matches[0] : null
}

/** Compares past the type segment, which a worker may correct on its branch. */
function builds(branch: string, plan: string): boolean {
  return branch.slice(branch.indexOf('/') + 1) === slugOf(plan)
}

function planOn(root: string, branch: string, task: TaskFile): string | null {
  const linked = linkedPlans(root, task)
  const own = linked.find((plan) => builds(branch, plan))

  return own ?? (linked.length === 1 ? linked[0] : null)
}

function identityOf({ name, sessionId }: RosterSession): HandoverSession {
  return { name, sessionId }
}

function workerOn(
  branch: string,
  live: readonly RosterSession[],
  task: TaskFile,
): HandoverSession | null {
  const holders = live.filter((session) => session.branch === branch)
  const builder = cellHolder(readSessions(task.text))?.sessionId
  const worker =
    holders.length === 1
      ? holders[0]
      : holders.find((session) => session.sessionId === builder)

  return worker === undefined ? null : identityOf(worker)
}

function reviewerOf(
  root: string,
  role: ReviewerRole,
  live: readonly RosterSession[],
  task: TaskFile,
): HandoverSession | null {
  const prefix = namePrefix(root, role)
  const alive = readSessions(task.text)
    .filter((entry) => entry.name.startsWith(prefix))
    .flatMap((entry) =>
      live.filter((session) => session.sessionId === entry.sessionId),
    )
  const last = alive.at(-1)

  return last === undefined ? null : identityOf(last)
}

async function sharedWith(
  number: number,
  deps: HandoverDeps,
): Promise<Pick<HandoverReady, 'shared' | 'isSharedRead'>> {
  const [own, open] = await Promise.all([deps.files(number), deps.openPulls()])
  if (own === undefined || open === undefined) {
    return { shared: [], isSharedRead: false }
  }

  const others = await Promise.all(
    open
      .filter((pull) => pull.number !== number)
      .map(async (pull) => ({
        pullRequest: pull.number,
        changed: await deps.files(pull.number),
      })),
  )

  return {
    shared: others
      .map(({ pullRequest, changed = [] }) => ({
        pullRequest,
        files: own.filter((path) => changed.includes(path)),
      }))
      .filter(({ files }) => files.length > 0)
      .toSorted((a, b) => a.pullRequest - b.pullRequest),
    isSharedRead: others.every(({ changed }) => changed !== undefined),
  }
}

/** The reason a plan gives for a high risk, null for any other plan. */
async function highRisk(
  root: string,
  plan: string | null,
): Promise<string | null> {
  if (plan === null || !existsSync(join(root, plan))) return null
  const risk = HIGH_RISK.exec(await readFile(join(root, plan), 'utf8'))

  return risk === null ? null : risk[1].trim().replace(/\.$/, '')
}

function inCode(paths: readonly string[]): string {
  return paths.map((path) => `\`${path}\``).join(', ')
}

function messageFor(
  facts: Omit<HandoverReady, 'ok' | 'message'>,
  risk: string | null,
): string {
  const { pullRequest, task, worker, plan, uncaptured, shared } = facts
  const who =
    worker === null
      ? 'No one live session can be told to hold its branch, so send its findings to the controller.'
      : `The worker holding its branch is the session whose sessionId is ${worker.sessionId}.`
  const unread = facts.isEvidenceRead
    ? []
    : [
        `The evidence check could not be read, so run canon pr evidence ${pullRequest} --check before you start.`,
      ]
  // A UI pass that knows the code verdict or the diff drives towards it.
  if (facts.role === 'ui-reviewer') {
    return [`Drive #${pullRequest}, row ${task}. ${who}`, ...unread].join('\n')
  }

  const lines = [
    `Review #${pullRequest}, row ${task}, as a fresh change. ${who}`,
  ]
  if (plan !== null) lines.push(`Its plan is ${plan}.`)
  if (risk !== null) {
    lines.push(
      `That plan is risk: high${risk === '' ? '' : `, ${risk}`}. Look harder at what its Review focus names.`,
    )
  }
  lines.push(...unread)
  if (uncaptured.length > 0) {
    lines.push(
      `The evidence check lists these painted paths as uncaptured: ${inCode(uncaptured)}. For each, either write a - **Waived capture:** \`<path>\`: <reason> line in your pass or file a capture finding naming it, since canon pr lift refuses painted-uncaptured on any path left with neither.`,
    )
  }
  if (shared.length > 0) {
    const pulls = shared
      .map(({ pullRequest: other, files }) => `#${other} (${inCode(files)})`)
      .join(', ')
    lines.push(`Other open pull requests change some of its files: ${pulls}.`)
  }
  if (!facts.isSharedRead) {
    lines.push(
      'Some open pull requests could not be compared, so others may change its files too.',
    )
  }

  return lines.join('\n')
}
