import { basename } from 'node:path'
import { EXIT_FINDINGS } from '@/commands/tasks/validate'
import { type Command } from 'commander'
import {
  type AnswersOutcome,
  type OpenQuestion,
  planAnswers,
} from '@/tasks/answers'
import {
  DEFAULT_LAUNCH_WAIT_SECONDS,
  type LaunchOutcome,
  type LaunchWait,
  readLaunchable,
  waitForLaunchable,
} from '@/tasks/launch-wait'
import {
  approvePlan,
  type ApproveRefusal,
  type PlanApproved,
} from '@/tasks/approve'
import { day } from '@/records/size'
import { validateRecords } from '@/records/validate'
import { callerIdentity, resolveSessions, selfOf } from '@/sessions/resolve'
import { type BranchOutcome, planBranch } from '@/tasks/branch'
import { type FromPlanOutcome, taskFromPlan } from '@/tasks/from-plan'
import { lineWarning } from '@/tasks/list-line'
import {
  type CitationOutcome,
  type PlanCitations,
  planCitations,
} from '@/tasks/archive'
import {
  type Claim,
  type Holder,
  planReach,
  type ReachOutcome,
} from '@/tasks/reach'
import { type EvenSplit, listSizes, type SplitStop } from '@/tasks/even-waves'
import type { BoardRefused } from '@/tasks/board'
import { groupTokens } from '@/tasks/validate'
import {
  type AppliedWaves,
  applyWaves,
  planShares,
  planWaves,
  type SharesReport,
  type SplitLimit,
  type WavesOutcome,
  type WavesRefused,
} from '@/tasks/waves'
import {
  intro,
  logAdd,
  logError,
  logInfo,
  logStep,
  logWarn,
  outro,
} from '@/cli/ui'
import { mainWorktreeRoot } from '@/git/worktree'

interface CitationsCommandOptions {
  readonly json?: boolean
  readonly root?: string
}

interface AnswersCommandOptions {
  readonly json?: boolean
  readonly root?: string
}

interface ApproveCommandOptions {
  readonly json?: boolean
  readonly root?: string
}

interface LaunchableCommandOptions {
  readonly json?: boolean
  readonly root?: string
  readonly wait?: string | true
}

interface WavesCommandOptions {
  readonly apply?: boolean
  readonly first?: string
  readonly most?: string
  readonly plan?: string
  readonly waves?: string
  readonly json?: boolean
  readonly root?: string
}

interface BranchCommandOptions {
  readonly json?: boolean
  readonly root?: string
}

interface FromPlanCommandOptions {
  readonly title?: string
  readonly issue?: string
  readonly intake?: string
  readonly groundwork?: string
  readonly json?: boolean
  readonly root?: string
}

interface ReachCommandOptions {
  readonly base?: string
  readonly json?: boolean
  readonly root?: string
}

async function runCitations(
  task: string,
  opts: CitationsCommandOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await planCitations(root, task)

  return reportCitations(outcome, opts.json ?? false, root)
}

function reportCitations(
  outcome: CitationOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, reason: outcome.reason, message: outcome.message })}\n`,
      )
      return 1
    }

    intro('canon tasks plan-citations')
    logStep('Refused')
    logError(outcome.message)
    outro()
    return 1
  }

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root })}\n`)
    return 0
  }

  intro('canon tasks plan-citations')
  logStep(outcome.stem)
  logInfo(describeCitations(outcome))
  outro()

  return 0
}

function describeCitations(outcome: PlanCitations): string {
  if (outcome.location === 'unstated') return 'carries no Plan: line.'

  if (outcome.location === 'several') {
    return `links ${outcome.targets.length} plans (${outcome.targets.join(', ')}), so no single plan is the sweep's to settle.`
  }

  if (outcome.location === 'archived') {
    return `points at ${outcome.target}, which an earlier sweep already archived.`
  }

  if (outcome.location === 'outside') {
    return `points at ${outcome.target}, which resolves outside both plans folders.`
  }

  if (outcome.citedBy.length === 0) {
    return `is the last live task citing ${outcome.target}, so the sweep may archive it.`
  }

  return `shares ${outcome.target} with ${outcome.citedBy.join(', ')}, so the sweep leaves it.`
}

async function runAnswers(
  plan: string,
  opts: AnswersCommandOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = await planAnswers(root, plan)

  return reportAnswers(outcome, opts.json ?? false, root)
}

function reportAnswers(
  outcome: AnswersOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, reason: outcome.reason, message: outcome.message })}\n`,
      )
      return 1
    }

    intro('canon tasks plan-answers')
    logStep('Refused')
    logError(outcome.message)
    outro()
    return 1
  }

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root })}\n`)
    return outcome.launchable ? 0 : EXIT_FINDINGS
  }

  intro('canon tasks plan-answers')
  logStep(outcome.plan)

  if (outcome.launchable) {
    logInfo('waits on nobody, so the dispatch may launch it.')
    logDeferred(outcome.deferred)
    outro()
    return 0
  }

  for (const question of outcome.open) {
    logWarn(`${question.label} ${question.why}`)
  }

  const one = outcome.open.length === 1

  logError(
    `${outcome.open.length} question${one ? '' : 's'} ${one ? 'waits' : 'wait'} on you, so the dispatch holds this row.`,
  )
  outro()

  return EXIT_FINDINGS
}

/** An approved plan's deferred calls are values the build asks for, not a hold. */
function logDeferred(deferred: readonly OpenQuestion[]): void {
  for (const question of deferred) {
    logInfo(`deferred to build: ${question.label} ${question.why}`)
  }
}

interface CallerRefused {
  readonly ok: false
  readonly reason: 'no-self-identity' | 'no-self-row'
  readonly message: string
}

/** This session's current name and id, or why the roster could not give both. */
async function readCaller(): Promise<
  | { readonly ok: true; readonly name: string; readonly sessionId: string }
  | CallerRefused
> {
  const roster = await resolveSessions()
  const own = selfOf(
    roster.kind === 'absent' ? [] : roster.sessions,
    callerIdentity(),
  )

  if (own.kind === 'self' && own.session.sessionId !== null) {
    const { name, sessionId } = own.session
    return { ok: true, name, sessionId }
  }

  return own.kind === 'unresolved' && own.reason === 'no-identity'
    ? {
        ok: false,
        reason: 'no-self-identity',
        message:
          'Nothing in the environment identifies this session, so the approval has no session to name. Run this inside the session the operator approved the plan in.',
      }
    : {
        ok: false,
        reason: 'no-self-row',
        message:
          'No live session on the roster carries this one, so its name and id cannot be read. canon sessions list --self says what was looked for.',
      }
}

async function runApprove(
  plan: string,
  opts: ApproveCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const root = opts.root ?? (await mainWorktreeRoot())

  const caller = await readCaller()
  if (!caller.ok) return refuseApprove(caller, emitJson)

  const outcome = await approvePlan(root, plan, {
    name: caller.name,
    sessionId: caller.sessionId,
    date: day(Date.now()),
  })
  if (!outcome.ok) return refuseApprove(outcome, emitJson)

  return reportApproved(outcome, emitJson, root)
}

function refuseApprove(
  refused: {
    readonly reason: ApproveRefusal | CallerRefused['reason']
    readonly message: string
  },
  emitJson: boolean,
): number {
  intro('canon tasks plan-approve')
  logStep('Refused')
  logError(refused.message)
  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: false, reason: refused.reason, message: refused.message })}\n`,
    )
  }
  return 1
}

/** Reads the written plan back through the plan check and the launch gate. */
async function reportApproved(
  outcome: PlanApproved,
  emitJson: boolean,
  root: string,
): Promise<number> {
  const [check, answers] = await Promise.all([
    validateRecords(root, 'plans', basename(outcome.plan, '.md')),
    planAnswers(root, outcome.plan),
  ])
  const findings = check.ok ? check.findings : null
  const launchable = answers.ok && answers.launchable
  const open = answers.ok ? answers.open : []
  const deferred = answers.ok ? answers.deferred : []

  intro('canon tasks plan-approve')
  logStep(outcome.plan)
  if (outcome.action === 'unchanged') logInfo('already carries this approval')
  else logAdd(`Approved: ${outcome.approved}`)
  if (outcome.replaced !== undefined) logInfo(`was ${outcome.replaced}`)

  if (!check.ok) logError(`The plan check did not run. ${check.message}`)
  for (const finding of findings ?? []) {
    logWarn(`${finding.kind} ${finding.subject} ${finding.message}`)
  }
  if (findings?.length === 0) logInfo('the plan check reports nothing')

  for (const question of open) logWarn(`${question.label} ${question.why}`)
  if (launchable) {
    logInfo('waits on nobody, so the dispatch may launch it.')
    logDeferred(deferred)
  } else {
    logError('The plan cannot launch yet.')
  }
  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ ...outcome, findings, launchable, open, deferred, root })}\n`,
    )
  }
  return launchable && findings?.length === 0 ? 0 : EXIT_FINDINGS
}

const BAD_WAIT = '--wait takes a whole number of seconds above zero.'

interface BadWait {
  readonly ok: false
  readonly reason: 'bad-wait'
  readonly message: string
}

async function runLaunchable(
  task: string,
  opts: LaunchableCommandOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const root = opts.root ?? (await mainWorktreeRoot())

  let waitSeconds: number | undefined
  if (opts.wait === true) {
    waitSeconds = DEFAULT_LAUNCH_WAIT_SECONDS
  } else if (opts.wait !== undefined) {
    if (!/^\d+$/.test(opts.wait) || Number(opts.wait) === 0) {
      const refused: BadWait = {
        ok: false,
        reason: 'bad-wait',
        message: BAD_WAIT,
      }
      return reportLaunchable(refused, emitJson, root)
    }
    waitSeconds = Number(opts.wait)
  }

  const outcome =
    waitSeconds === undefined
      ? await readLaunchable(root, task)
      : await waitForLaunchable(root, task, {
          waitSeconds,
          clock: {
            now: () => Date.now(),
            sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
          },
        })

  return reportLaunchable(outcome, emitJson, root)
}

function reportLaunchable(
  outcome: LaunchOutcome | LaunchWait | BadWait,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    intro('canon tasks launchable')
    logStep('Refused')
    logError(outcome.message)
    outro()

    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({
          ok: false,
          reason: outcome.reason,
          message: outcome.message,
          ...('waitedSeconds' in outcome && {
            waitedSeconds: outcome.waitedSeconds,
          }),
          root,
        })}\n`,
      )
    }
    return 1
  }

  const code = outcome.launchable ? 0 : EXIT_FINDINGS

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root })}\n`)
    return code
  }

  intro('canon tasks launchable')
  logStep(outcome.task)

  if (outcome.plan === undefined) {
    logWarn('carries no Plan: line yet, so no plan has landed.')
  } else if (outcome.launchable) {
    logInfo(`${outcome.plan} waits on nobody, so the dispatch may launch it.`)
    logDeferred(outcome.deferred)
  } else {
    for (const question of outcome.open) {
      logWarn(`${question.label} ${question.why}`)
    }
    logError(`${outcome.plan} still waits on the operator.`)
  }

  if ('waitedSeconds' in outcome) {
    logInfo(
      outcome.reason === 'timeout'
        ? `not launchable within ${outcome.waitedSeconds}s`
        : `launchable after ${outcome.waitedSeconds}s`,
    )
  }

  outro()
  return code
}

async function runBranch(
  plan: string,
  opts: BranchCommandOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  const outcome = planBranch(root, plan)

  return reportBranch(outcome, opts.json ?? false, root)
}

function reportBranch(
  outcome: BranchOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, reason: outcome.reason, message: outcome.message })}\n`,
      )
      return 1
    }

    intro('canon tasks plan-branch')
    logStep('Refused')
    logError(outcome.message)
    outro()
    return 1
  }

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root })}\n`)
    return outcome.conforms ? 0 : EXIT_FINDINGS
  }

  intro('canon tasks plan-branch')
  logStep(outcome.branch)

  if (outcome.conforms) {
    logInfo(`derived from ${outcome.plan}, ${outcome.words} words.`)
    outro()
    return 0
  }

  logWarn(
    `derived from ${outcome.plan}, ${outcome.words} words and ${outcome.branch.length} characters.`,
  )
  logError(
    'The slug breaks a cap in claude/skills/git-branch/references/branch.md, so hand the row to a person rather than renaming it.',
  )
  outro()

  return EXIT_FINDINGS
}

async function runFromPlan(
  plan: string,
  opts: FromPlanCommandOptions,
): Promise<number> {
  const { json, root: given, ...options } = opts
  const root = given ?? (await mainWorktreeRoot())
  const outcome = await taskFromPlan(root, plan, options)

  return reportFromPlan(outcome, options, json ?? false, root)
}

function reportFromPlan(
  outcome: FromPlanOutcome,
  options: object,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    if (emitJson) process.stdout.write(`${JSON.stringify(outcome)}\n`)
    intro('canon tasks from-plan')
    logStep('Refused')
    logError(outcome.message)
    outro()
    return 1
  }

  intro('canon tasks from-plan')
  logStep(outcome.stem)
  logInfo(
    outcome.action === 'unchanged'
      ? 'already carries every outcome this plan states.'
      : `${outcome.action} ${outcome.path} from ${outcome.plan}.`,
  )
  if (outcome.line) logInfo(`task list line: ${outcome.line}`)
  for (const body of outcome.outcomes) logInfo(body)
  if (outcome.lineFaults) {
    logWarn(lineWarning(root, outcome.path, outcome.lineFaults))
  }
  if (outcome.action !== 'filed' && Object.keys(options).length > 0) {
    logWarn(
      'The task was already there, so its title and origin lines were left as they are.',
    )
  }
  outro()

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root })}\n`)
  }
  return 0
}

async function runReach(
  plan: string,
  opts: ReachCommandOptions,
): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  // The range belongs to the caller's checkout, since the main worktree measures trunk against itself.
  const outcome = await planReach(root, plan, {
    repo: process.cwd(),
    ref: opts.base,
  })

  return reportReach(outcome, opts.json ?? false, root)
}

/** Where a holding plan stands when nobody is building it, empty for one in flight. */
function describePlace(holder: Holder): string {
  if (holder.source === 'row' || holder.rowed) return ''
  if (holder.group === undefined) return ', no row'

  const wave = holder.wave === undefined ? '' : `, wave ${holder.wave}`
  return `, ${holder.group}${wave}`
}

/**
 * Names a holder, the declaration it matched on when wider than the path, and
 * where a holding plan's row waits. A plan with no row is the shape a plan
 * nobody archived takes, so the reader checks the holder first.
 */
function describeHolder(claim: Claim, holder: Holder): string {
  const under =
    holder.declaration === claim.path ? '' : `, under ${holder.declaration}`

  return `${holder.name} (${holder.source}${under}${describePlace(holder)})`
}

function describeReachClaim(claim: Claim): string {
  const holders = claim.holders
    .map((holder) => describeHolder(claim, holder))
    .join(' and ')

  return `${claim.path} is held by ${holders}`
}

/**
 * Leads with the claimed list because it is the short one. Undeclared paths ran
 * 22 of 26 and 18 of 25 on two branches, so a report opening on that list is
 * noise a reader skips past, and the crossing underneath goes with it.
 */
function reportReach(
  outcome: ReachOutcome,
  emitJson: boolean,
  root: string,
): number {
  if (!outcome.ok) {
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, reason: outcome.reason, message: outcome.message })}\n`,
      )
      return 1
    }

    intro('canon tasks plan-reach')
    logStep('Refused')
    logError(outcome.message)
    outro()
    return 1
  }

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ ...outcome, root })}\n`)
    return outcome.claimed.length === 0 ? 0 : EXIT_FINDINGS
  }

  intro('canon tasks plan-reach')

  logStep(outcome.claimed.length === 0 ? 'Uncontested' : 'Claimed')
  if (outcome.claimed.length === 0) {
    logInfo(
      'no other live plan or In flight row holds a path this branch wrote',
    )
  } else {
    for (const claim of outcome.claimed) logWarn(describeReachClaim(claim))
  }

  logStep('Undeclared')
  if (outcome.undeclared.length === 0) {
    logInfo(
      `${outcome.plan} declared every one of the ${outcome.changed} paths`,
    )
  } else {
    for (const path of outcome.undeclared) logInfo(path)
    logInfo(
      `${outcome.undeclared.length} of ${outcome.changed} path(s) this plan did not name, which the ship chain's own steps account for on most branches`,
    )
  }

  // The counts bound the report, since a clear reading over unseen tracks would read as proof.
  logStep('Compared against')
  logInfo(
    `${outcome.plans} other live plan(s) and ${outcome.rows} In flight row(s)${outcome.board ? '' : ', with no board on disk to read'}`,
  )

  outro()

  return outcome.claimed.length === 0 ? 0 : EXIT_FINDINGS
}

async function runWaves(opts: WavesCommandOptions): Promise<number> {
  const root = opts.root ?? (await mainWorktreeRoot())
  if (opts.plan !== undefined) {
    const splits = [opts.waves, opts.most, opts.first, opts.apply]
    if (splits.some((option) => option !== undefined)) {
      return refuseWaves(
        {
          reason: 'bad-input',
          message:
            '--plan reads one plan and splits nothing. Drop --waves, --most, --first, and --apply.',
        },
        opts.json ?? false,
      )
    }
    return reportShares(await planShares(root, opts.plan), opts.json ?? false)
  }

  const waves = readCount(opts.waves)
  const most = readCount(opts.most)
  const first = readCount(opts.first)
  if (opts.apply) {
    return reportApplied(
      await applyWaves(root, { waves, most, first }),
      opts.json ?? false,
    )
  }
  if (first !== undefined) {
    return refuseWaves(
      {
        reason: 'bad-input',
        message:
          '--first numbers the waves a split writes, and nothing is written without --apply. Add --apply or drop --first.',
      },
      opts.json ?? false,
    )
  }
  return reportWaves(await planWaves(root, { waves, most }), opts.json ?? false)
}

/** A typed count as a number, left for the library to refuse when it is none. */
function readCount(typed: string | undefined): number | undefined {
  return typed === undefined ? undefined : Number(typed)
}

function describeStop(stop: SplitStop): string {
  return stop.source === 'waiting'
    ? `${stop.stem} waits on ${stop.to}`
    : `${stop.stems.join(' and ')} both name ${stop.paths.join(', ')}`
}

function reportSplit(split: EvenSplit, limit: SplitLimit | null): void {
  const count = split.waves.length
  logStep('Suggested split')
  if (count === 0) {
    logInfo('no planned row to split')
  } else {
    logInfo(
      `${listSizes(split.waves.map((wave) => wave.rows.length))} row(s), held rows counted`,
    )
  }
  if (limit !== null) {
    const source =
      limit.source === 'saved' ? 'saved in launch.md' : 'from --most'
    logInfo(`at most ${limit.most} row(s) per wave, ${source}`)
  }
  if (split.asked !== null && split.asked < count) {
    const causes =
      limit === null
        ? 'the waits and shared files need'
        : 'the waits, shared files, and limit need'
    logWarn(`${causes} ${count} waves, not ${split.asked}`)
  }
  for (const { wave, rows } of split.waves) {
    logInfo(`wave ${wave}: ${rows.map((row) => row.stem).join(', ')}`)
  }
  if (split.stops.length > 0) {
    logWarn('no even split unless all of these go:')
    for (const stop of split.stops) logWarn(`  ${describeStop(stop)}`)
  }
  if (split.stopped) {
    logWarn(
      'the search stopped at its limit, so a better split or a cause may be missing',
    )
  }
  for (const { path, stems } of split.folders) {
    logInfo(`${path} is a folder over ${stems.join(', ')}, and splits nothing`)
  }
  for (const { stem, reason } of split.left) {
    logInfo(
      `${stem} left out, ${reason === 'unplanned' ? 'with no live plan' : 'in a wait cycle'}`,
    )
  }
}

function refuseWaves(
  {
    reason,
    message,
    detail,
  }: Pick<WavesRefused | BoardRefused, 'reason' | 'message'> & {
    readonly detail?: readonly string[]
  },
  emitJson: boolean,
): number {
  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: false, reason, message, detail })}\n`,
    )
    return 1
  }

  intro('canon tasks waves')
  logStep('Refused')
  logError(message)
  outro()
  return 1
}

const LEFT_REASONS = {
  unplanned: 'links no live plan',
  cyclic: 'waits in a cycle',
  'search-stopped': 'the search stopped at its limit',
} as const

function reportApplied(
  outcome: AppliedWaves | WavesRefused | BoardRefused,
  emitJson: boolean,
): number {
  if (!outcome.ok) return refuseWaves(outcome, emitJson)
  if (emitJson) {
    process.stdout.write(`${JSON.stringify(outcome)}\n`)
    return 0
  }

  intro('canon tasks waves')
  logStep(outcome.written ? 'Notes written' : 'Nothing to write')
  for (const change of outcome.changed) {
    logInfo(change.stem)
    logInfo(`  was "${change.old}"`)
    logInfo(`  now "${change.new}"`)
  }
  if (outcome.left.length > 0) {
    logStep('Notes left alone')
    for (const { stem, reason } of outcome.left) {
      logWarn(`${stem}, since ${LEFT_REASONS[reason]}`)
    }
  }
  if (outcome.kept.length > 0) {
    logStep('Waits kept')
    for (const { stem, task, reason } of outcome.kept) {
      logWarn(
        reason === 'unconfirmed'
          ? `${stem} on ${task}, which nothing confirms merged`
          : `${stem} on ${task}, which merged, though its wording has no safe cut. Reword it with canon tasks block`,
      )
    }
  }
  reportSplit(outcome.suggested, outcome.limit)
  outro()
  return 0
}

function reportShares(
  outcome: SharesReport | WavesRefused,
  emitJson: boolean,
): number {
  if (!outcome.ok) return refuseWaves(outcome, emitJson)
  if (emitJson) {
    process.stdout.write(`${JSON.stringify(outcome, groupTokens)}\n`)
    return 0
  }

  intro('canon tasks waves')
  logStep(outcome.plan)
  if (outcome.declared === 0) {
    logWarn('names no file, so nothing was compared')
  } else if (outcome.shares.length === 0) {
    logInfo('no other live plan names its files')
  }
  for (const share of outcome.shares) {
    const place = [
      share.group ?? 'no row',
      ...(share.wave === null ? [] : [`wave ${share.wave}`]),
      ...(share.held ? ['held'] : []),
    ].join(', ')
    logInfo(`${share.stem ?? share.plan} (${place})`)
    for (const path of share.paths) logInfo(`  ${path}`)
  }
  outro()
  return 0
}

function reportWaves(outcome: WavesOutcome, emitJson: boolean): number {
  if (!outcome.ok) return refuseWaves(outcome, emitJson)

  if (emitJson) {
    process.stdout.write(`${JSON.stringify(outcome)}\n`)
    return 0
  }

  intro('canon tasks waves')

  if (outcome.waves.length === 0) logInfo('no planned row in Up next')
  for (const wave of outcome.waves) {
    logStep(`Wave ${wave.wave}`)
    for (const row of wave.rows) {
      const after =
        row.after.length > 0 ? `, after ${row.after.join(', ')}` : ''
      logInfo(`${row.stem} (${row.plan}${after})`)
      if (row.parse.length < 2) continue
      for (const read of row.parse) {
        logInfo(`  ${read.blocks ? 'blocks' : 'beside'}: "${read.clause}"`)
      }
    }
  }

  reportSplit(outcome.suggested, outcome.limit)

  if (outcome.shared.length > 0) {
    logStep('Shared')
    for (const entry of outcome.shared) {
      logWarn(
        `${entry.path} is declared by ${entry.stems.join(' and ')}, and ${entry.rebases} rebases`,
      )
    }
  }

  if (outcome.unplanned.length > 0) {
    logStep('Unplanned')
    for (const stem of outcome.unplanned) logInfo(stem)
  }

  if (outcome.held.length > 0) {
    logStep('Held')
    for (const stem of outcome.held) logInfo(stem)
  }

  if (outcome.behind.length > 0) {
    logStep('Behind a held row')
    for (const row of outcome.behind) {
      logInfo(`${row.stem}, behind ${row.held.join(', ')}`)
    }
  }

  if (outcome.cyclic.length > 0) {
    logStep('Cyclic')
    for (const stem of outcome.cyclic) {
      logWarn(`${stem} waits in a cycle`)
      const cycle = outcome.cycles.find((entry) => entry.stem === stem)
      for (const edge of cycle?.edges ?? []) {
        logInfo(
          edge.source === 'shared'
            ? `  on ${edge.to}, shared path ${edge.path}`
            : `  on ${edge.to}, Waiting on cell`,
        )
      }
      for (const read of cycle?.parse ?? []) {
        logInfo(`  ${read.blocks ? 'blocks' : 'beside'}: "${read.clause}"`)
      }
    }
  }

  outro()
  return 0
}

export function registerPlans(tasks: Command): void {
  tasks
    .command('plan-citations')
    .description('Report where a task plan sits and which live tasks hold it')
    .argument('<task>', 'Task filename stem, as in v28.1-trigger-escalation')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Locations:',
        '  unstated  the task carries no Plan: line',
        '  several   the Plan: line links more than one plan, named in targets',
        '  live      the target resolves inside .canon/plans/',
        '  archived  the target resolves inside .canon/plans/archive/',
        '  outside   the target resolves somewhere else',
        '',
        'Exit codes:',
        '  0  the citations were read',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'It reports and never writes. A live plan whose citedBy list is empty',
        'is the sweep to run, and one a sibling still holds is left alone.',
        'The archive gate reads the same answer, so neither can drift.',
        '',
        'Examples:',
        '  canon tasks plan-citations v28.1-trigger-escalation',
        '  canon tasks plan-citations v28.1-trigger-escalation --json',
        '',
      ].join('\n'),
    )
    .action(async (task: string, opts: CitationsCommandOptions) => {
      process.exitCode = await runCitations(task, opts)
    })

  tasks
    .command('plan-answers')
    .description('Report whether a plan still waits on the operator to answer')
    .argument('<plan>', 'Plan path or its slug, as in dispatch-answer-gate')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  the plan is launchable',
        '  1  refused as no-plan, archived, or bad-input',
        '  2  the plan waits on the operator, and open names every slot',
        '',
        'A blank Answer accepts the Suggested line above it, so only',
        '`- Suggested: needs your call, <why>` and its two demonstrated',
        "paraphrases, needs operator's call and needs the operator's call,",
        'over an empty slot are a stop. It reports and never writes.',
        'Branch on launchable rather than on the exit code, which a shell',
        'function wrapping canon can flatten to zero.',
        '',
        'An `Approved: operator, <YYYY-MM-DD>, in <name> (<sessionId>)` line',
        'under the H1 paragraph records an approval given in that session. The',
        'id finds the session after a rename, and an older line naming the',
        'session alone still counts. canon tasks plan-approve writes it.',
        '`approved` carries its text, or null without one. Under it, an',
        'operator call with a blank slot closes as deferred rather than open:',
        '`deferred` names each value the build still has to ask for, and a',
        'typed answer still wins.',
        '',
        'An approval may cite an intake instead, for a plan the operator',
        'never read, as Approved: operator, <YYYY-MM-DD>, by the reach in',
        '`.canon/intake/<nn>-<slug>/00-overview.md`. It counts only when',
        'every line below holds, and otherwise `approved` is null and an',
        '`Approval reach` entry in `open` says which one failed.',
        '  - the plan is graded light, with no question left for the operator',
        '  - the newest `Reach:` line in that overview reads builds, and',
        '    covers as many items as the folder holds now',
        '  - a live task links the plan and names that folder on `Intake:`',
        'A plan with no approval is held the same way once its intake',
        'records a `Reach:` line, whatever that line reads. An approval in',
        'any wording but these two never counts.',
        '',
        'A relative path resolves against the project root first and against',
        '.canon/tasks/ second, so the ../plans/ link a board row writes works.',
        '',
        'Examples:',
        '  canon tasks plan-answers dispatch-answer-gate',
        '  canon tasks plan-answers .canon/plans/feature-dispatch-answer-gate.md',
        '  canon tasks plan-answers ../plans/feature-dispatch-answer-gate.md',
        '  canon tasks plan-answers dispatch-answer-gate --json',
        '',
      ].join('\n'),
    )
    .action(async (plan: string, opts: AnswersCommandOptions) => {
      process.exitCode = await runAnswers(plan, opts)
    })

  tasks
    .command('plan-approve')
    .description("Write the operator's approval of a plan and check it again")
    .argument('<plan>', 'Plan path or its slug, as in dispatch-answer-gate')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        "Run it only on the operator's word, given in this session for this",
        "plan. A controller's message, an approval given elsewhere, and silence",
        'are not that word. The line is a claim, and the controller confirms it',
        'by the session id.',
        '',
        'It writes `Approved: operator, <YYYY-MM-DD>, in <name> (<sessionId>)`',
        "above the plan's first section, with today's date and this session's",
        'current name and id. An approval already there is replaced, one that',
        'cites an intake included, and a repeat the same day changes nothing.',
        'It then runs the plan check and the plan-answers gate on the plan.',
        '',
        'Record fields:',
        '  plan        the plan read',
        '  action      added, replaced, or unchanged',
        '  approved    the text after Approved:, as plan-answers reports it',
        '  replaced    the approval it took the place of, absent without one',
        '  findings    what canon records validate plans reports on the plan,',
        '              or null when that check could not run',
        '  launchable, open, deferred  as plan-answers reports them',
        '',
        'Refusals, read off `reason`, each writing nothing:',
        '  no-self-identity  the environment names no session',
        '  no-self-row       no live session on the roster is this one',
        '  bad-name          the session name holds a comma, a slash, or a',
        '                    backtick, or reads as prose to the gate',
        '  unplaced          a code block left open above the first section',
        '                    would hide the line',
        '  no-plan           no plan file there',
        '  archived          the plan already shipped',
        '  bad-input         an empty plan argument',
        '',
        'Exit codes:',
        '  0  the approval stands, the check is clean, and the plan can launch',
        '  1  refused, with the reason on stderr and in the JSON record',
        '  2  the approval stands, and a finding or an open entry remains',
        '',
        'Examples:',
        '  canon tasks plan-approve dispatch-answer-gate',
        '  canon tasks plan-approve .canon/plans/feature-dispatch-answer-gate.md --json',
        '',
      ].join('\n'),
    )
    .action(async (plan: string, opts: ApproveCommandOptions) => {
      process.exitCode = await runApprove(plan, opts)
    })

  tasks
    .command('launchable')
    .description(
      'Report whether a row has a linked plan the dispatch may launch',
    )
    .argument('<task>', 'Task filename stem, as in v28.1-trigger-escalation')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .option(
      '--wait [seconds]',
      `Hold until the row is launchable, default ${DEFAULT_LAUNCH_WAIT_SECONDS}`,
    )
    .addHelpText(
      'after',
      [
        '',
        "Resolves the task's Plan: line and runs the plan-answers gate on the",
        'plan it names, in one read. It keys on the line rather than on the',
        'plan file, since a planner links a plan only after it validates, so a',
        'plan still being written never reads as landed. It answers planning',
        'alone: the branch and claim checks stay in the dispatch runbook.',
        '',
        'The record carries task, plan, launchable, open, approved, and',
        'deferred, all but task named as plan-answers names them, with',
        'approved absent while plan is. Read `reason`:',
        '  unlinked    the task carries no Plan: line yet',
        '  open        the plan still holds a question for the operator',
        '  launchable  the plan waits on nobody',
        '',
        '`--wait [seconds]` re-reads every 30 seconds until the row is',
        'launchable or the deadline passes. `reason` then reads `launchable`',
        'or `timeout`, the record carries the last reading, and',
        '`waitedSeconds` is added. A refusal ends the wait at once. A wait',
        'past 600 seconds outlasts a foreground shell call, so run it in the',
        'background and act on the wake.',
        '',
        'Refusals, read off `reason`:',
        '  no-board       the project carries no .canon/tasks/',
        '  no-match       no task carries that stem exactly',
        '  ambiguous      several tasks start with the name, so pass one in full',
        '  several-plans  the Plan: line links more than one plan',
        '  no-plan        the Plan: line names no file',
        '  archived       the Plan: line points into the plans archive',
        '  bad-input      the Plan: line carries an empty target',
        '  bad-wait       --wait takes a whole number of seconds above zero',
        '',
        'Exit codes:',
        '  0  the row is launchable',
        '  1  refused, with the reason on stderr or in the JSON record',
        '  2  the row is unlinked or open, or the wait reached its deadline',
        '',
        'It reports and never writes. Branch on `reason` rather than on the',
        'exit code, which a shell function wrapping canon can flatten to zero.',
        '',
        'Examples:',
        '  canon tasks launchable v28.1-trigger-escalation',
        '  canon tasks launchable v28.1-trigger-escalation --json',
        '  canon tasks launchable v28.1-trigger-escalation --wait --json',
        '  canon tasks launchable v28.1-trigger-escalation --wait 900 --json',
        '',
      ].join('\n'),
    )
    .action(async (task: string, opts: LaunchableCommandOptions) => {
      process.exitCode = await runLaunchable(task, opts)
    })

  tasks
    .command('plan-branch')
    .description('Derive the branch name a dispatch and a worker both take')
    .argument('<plan>', 'Plan path or its slug, as in dispatch-answer-gate')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  the branch is derived and conforms to claude/skills/git-branch/references/branch.md',
        '  1  refused as no-plan, archived, or bad-input',
        '  2  derived, and conforms is false because the slug breaks a cap',
        '',
        'It reports type, slug, branch, words, and conforms. The type is fixed',
        'at feat, since a derivation two sides grade differently is the defect',
        'this closes, and git-branch renames a wrong type later in the chain.',
        'Branch on conforms rather than on the exit code, which a shell',
        'function wrapping canon can flatten to zero.',
        '',
        'The dispatch collision check and the worker worktree entry both call',
        'it, so the branch a gate clears is the branch a session takes.',
        '',
        'Examples:',
        '  canon tasks plan-branch dispatch-answer-gate',
        '  canon tasks plan-branch .canon/plans/feature-dispatch-answer-gate.md',
        '  canon tasks plan-branch dispatch-answer-gate --json',
        '',
      ].join('\n'),
    )
    .action(async (plan: string, opts: BranchCommandOptions) => {
      process.exitCode = await runBranch(plan, opts)
    })

  tasks
    .command('from-plan')
    .description('File the task a plan describes, its outcomes included')
    .argument('<plan>', 'Plan path or its slug, as in dispatch-answer-gate')
    .helpOption('-h, --help', 'Show this help message')
    .option('--title <text>', "Task title, defaulting to the plan's H1")
    .option('--issue <numbers>', 'Issue numbers it closes, comma-separated')
    .option('--intake <folder>', 'Intake folder name it comes from')
    .option('--groundwork <folder>', 'Groundwork folder name it comes from')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Reads the bullets under the plan `## Outcomes`, an `Operator check:`',
        'one included, claims a label, writes the task file linked to the plan,',
        'and regenerates the board index. It places no row, so run canon tasks',
        'place next. An issue several plans share is written only when passed.',
        '',
        'The first sentence of the paragraph under the plan title becomes the',
        'line the task list shows, so it has to say what is wrong on its own.',
        'One over 200 characters or naming two or more files is filed with a',
        'warning that says how to change it.',
        '',
        'A task already linking the plan is filled rather than filed again. One',
        'open outcome repeating the task title, beside any operator checks, is the',
        'stand-in a row is filed with, so the outcomes of the plan replace it, and',
        'a task holding none gains them. Any other is refused as already-filed. The',
        'title and origin lines stay, and a second run changes nothing.',
        '',
        'Record fields: action (filed, filled, or unchanged), stem, path, plan,',
        'and outcomes, each as the task carries it. A task it filed adds line',
        '(what the task list shows) and lineFaults (long or file-names, absent',
        'when there is none).',
        '',
        'Refusals, read off `reason`:',
        '  no-outcomes      the plan states no outcome under ## Outcomes',
        '  already-filed    the linked task holds outcomes of its own',
        '  no-origin        --intake or --groundwork names no folder',
        '  bad-input        an --issue or a title that does not read',
        '  no-plan          no plan file there',
        '  archived         the plan already shipped',
        '  no-board         the project carries no .canon/tasks/',
        '  ambiguous        several tasks link the plan',
        '  label-contended  five label claims lost, so run it again',
        '',
        'Exit codes:',
        '  0  the task carries the outcomes',
        '  1  refused, with the reason on stderr and in the JSON record',
        '',
        'Examples:',
        '  canon tasks from-plan plan-paperwork',
        '  canon tasks from-plan plan-paperwork --intake 310-feedback-triage',
        '  canon tasks from-plan plan-paperwork --issue 412 --json',
        '',
      ].join('\n'),
    )
    .action(async (plan: string, opts: FromPlanCommandOptions) => {
      process.exitCode = await runFromPlan(plan, opts)
    })

  tasks
    .command('plan-reach')
    .description('Read a branch back against what was declared about it')
    .argument('<plan>', 'Plan path or its slug, as in dispatch-answer-gate')
    .helpOption('-h, --help', 'Show this help message')
    .option('--base <ref>', 'Far side of the range, defaulting to the trunk')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  the reach was read and no other track claims a changed path',
        '  1  refused as no-plan, archived, bad-input, no-base, or no-diff',
        '  2  read, and another live plan or In flight row claims a path',
        '',
        'It reports claimed first and undeclared second. A claimed path is one',
        'another track holds and is the half worth acting on; an undeclared one',
        'is a path this plan never named, which the ship chain writes on nearly',
        'every branch. It reports and never gates, so branch on the record',
        'rather than on the exit code, which a shell function wrapping canon',
        'can flatten to zero.',
        '',
        'The range is read at the current directory and the plans and board at',
        'the board root, so a linked worktree reads its own branch against the',
        'shared records. It reads only what is written down, so the plan and',
        'row counts say how much was there to compare against.',
        '',
        'A holding plan prints where its row waits, as `Up next, wave 7`, and',
        '`no row` only when the board lists it in neither group. The record',
        'carries `group` and `wave` for a waiting row beside `rowed`, which',
        'stays true for an In flight row alone.',
        '',
        'Examples:',
        '  canon tasks plan-reach dispatch-answer-gate',
        '  canon tasks plan-reach dispatch-answer-gate --base origin/main --json',
        '',
      ].join('\n'),
    )
    .action(async (plan: string, opts: ReachCommandOptions) => {
      process.exitCode = await runReach(plan, opts)
    })

  tasks
    .command('waves')
    .description('Group the Up next rows into waves that can build together')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Emit a machine-readable record on stdout')
    .option('--root <path>', 'Board root, defaulting to the main worktree')
    .option(
      '--waves <n>',
      'Waves in the suggested split, defaulting to as many as the board numbers',
    )
    .option(
      '--most <n>',
      'Most rows a suggested wave may hold, over the limit saved in launch.md',
    )
    .option(
      '--apply',
      'Write the suggested split onto the board and clear the waits that merged',
    )
    .option(
      '--first <n>',
      'Number the first wave takes under --apply, defaulting to the lowest on the board',
    )
    .option(
      '--plan <plan>',
      'List every other live plan naming the same files as this one instead',
    )
    .addHelpText(
      'after',
      [
        '',
        'Record fields:',
        '  waves      each a number and its rows, a row carrying its task stem,',
        '             its plan, the live tasks its Waiting on cell cites, and a',
        '             parse of that cell, each clause with whether it blocks',
        '  shared     each a path two plans declare, the stems holding it, and',
        '             the Up next stem that rebases',
        '  unplanned  Up next rows linking no live plan',
        '  held       rows whose Waiting on cell says to launch on the',
        "             operator's word, in no wave and no other list",
        '  behind     rows in no wave because a wait leads to a held row, each',
        '             with the `held` rows it leads to',
        '  cyclic     rows in a wait cycle, or waiting on one',
        '  cycles     each cyclic row with its edges, a stem it waits on and the',
        '             source, waiting for its cell or shared with the path, and',
        '             the parse of its cell',
        '  suggested  the evenest split of every planned row, held ones',
        '             included, as `waves`, the count `asked` for, whether it is',
        '             `even`, the `stops` that keep it uneven, `folders` over',
        '             another row, rows `left` out, and whether it `stopped`',
        '  limit      the `most` rows a suggested wave may hold and its `source`,',
        '             typed for --most or saved for launch.md, null with neither',
        '',
        'With --apply, the record holds in their place:',
        '  written    whether the board changed, false where every note already fits',
        '  path       the board file',
        '  start      the number the first wave took, --first or the lowest the',
        '             board uses',
        '  changed    each row rewritten, with its `old` and `new` note',
        '  left       each row whose note stayed whole, with a reason of unplanned,',
        '             cyclic, or search-stopped, the last of which leaves every row',
        '  kept       each wait that stayed though its task is not open, with the',
        '             `task` and a reason, unconfirmed where nothing shows a merge',
        '             or wording where it merged and no safe cut exists',
        '  suggested  the split it wrote, its waves counted from 1',
        '  limit      as without --apply',
        '',
        'What --apply writes:',
        '  the wave number of each planned Up next row, held ones included, drawn',
        '  as a heading and a table per wave, and nothing else but the cut of a',
        '  wait such as `, after v1.2` once that task is archived or its pull',
        '  request reached the trunk',
        '  every note in one write, or none when one would pass the cell limit',
        '  no row order, no other group, and no launch',
        '',
        'With --plan, a plan path or its slug, the record holds in their place:',
        '  plan       the plan read',
        '  declared   how many paths it names, where 0 means nothing was compared',
        '  shares     each other live plan naming one of them, sorted by plan, with',
        '             the `stem` and `group` of its row, the `wave` it sits in,',
        '             whether it is `held`, and the shared `paths`, a folder',
        '             standing for the files under it. A plan no row links reads',
        '             null for the stem, the group, and the wave.',
        '',
        'The suggested split:',
        '  uses as many waves as the board numbers, read only from a `### Wave <n>`',
        '  heading or a Waiting on cell opening `Wave <n>.` where no heading says,',
        '  or the fewest the next two rules allow. More open when those rules need',
        '  them, and never more than there are rows',
        '  holds at most --most rows a wave, or the limit saved as `At most <n>',
        '  rows per wave.` under `## Waves` in .canon/dispatch/launch.md. --most',
        '  wins over the saved one. Under either, the count the board numbers is',
        '  dropped for the fewest waves that fit, and --waves can only add more',
        '  puts a row in a later wave than any row in the split its cell waits on',
        '  keeps two rows apart when both plans name one file, and lists a folder',
        "  over another row's file without keeping it apart",
        '  takes the least difference between the largest and smallest wave, then',
        '  the fewest rows moved out of board order',
        '  names in `stops` waits and shared files that, all gone, would let the',
        '  sizes come within one of each other',
        '  stops at a fixed number of tries and says so in `stopped`',
        '  launches nothing, so a held row still waits for the word',
        '',
        'Exit codes:',
        '  0  the board was read, with an empty Up next included',
        '  1  refused as no-board, as bad-input on a malformed count, on --first',
        '     without --apply, or on --plan beside another mode, as no-plan or',
        '     archived on the plan --plan names, or as malformed-launch on a saved',
        '     limit it cannot read, with the reason on stderr or in the JSON record',
        '     --apply also refuses as cell-long with the row in `detail`, and as',
        '     board-busy, board-changed, unreadable-row, or group-doubled like',
        '     canon tasks block, writing nothing',
        '',
        'Rows in one of `waves` declare no common path. A row waiting on another, or',
        'sharing a path with an earlier row, lands in a later wave. A shared path',
        'is a rebase and never a hold, so the orchestrator still decides what',
        'dispatches. A declared set predicts what a branch writes and does not',
        'bound it, so plan-reach at ship stays the read of what was written. A',
        'cell naming its blocker in a sentence reads as an empty after. Only',
        '--apply writes.',
        '',
        'Examples:',
        '  canon tasks waves',
        '  canon tasks waves --json',
        '  canon tasks waves --waves 3',
        '  canon tasks waves --most 5',
        '  canon tasks waves --apply --json',
        '  canon tasks waves --apply --first 11',
        '  canon tasks waves --plan feature-merge-wave --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: WavesCommandOptions) => {
      process.exitCode = await runWaves(opts)
    })
}
