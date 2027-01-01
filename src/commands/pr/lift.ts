import type { Command } from 'commander'
import { resolve } from 'node:path'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { resolveTip } from '@/pr/head'
import {
  DEFAULT_WAIT_SECONDS,
  lift,
  type LiftApi,
  type LiftRecord,
  type PullState,
  readBaseStanding,
  readChangedPaths,
  readRebasedPaths,
  readUnmergedCommits,
  SETTLING_REEL_SKIPS,
  UNWAIVABLE_REEL_SKIPS,
} from '@/pr/lift'
import { botKind } from '@/pr/merge'
import { loadPaintedPatterns } from '@/pr/painted'
import { type RestPull, reviewRowOf } from '@/pr/rest'
import { intro, logInfo, logStep, logWarn, outro } from '@/cli/ui'
import {
  GH_TIMEOUT_MS,
  ReadOptions,
  gh,
  gitRunner,
  listReviews,
  readPull,
  readQuotaShare,
  refReader,
  noteRateLimit,
  waitSleep,
  rateLimitMessage,
  refuseWith,
  withRateLimit,
  refusePull,
  resolvePullNumber,
} from '@/commands/pr/pull'
import {
  LIFT_REFUSALS,
  readChecksGate,
  readFullRun,
  warnFailed,
  warnNotStarted,
  readEvidenceGate,
  warnAdvisory,
  warnRerun,
  warnRunning,
} from '@/commands/pr/gates'

interface LiftCommandOptions extends ReadOptions {
  readonly check?: boolean
  readonly wait?: string
  readonly allowCiNotStarted?: boolean
}

export function registerLift(pr: Command): void {
  pr.command('lift')
    .description(
      "Lift a pull request's draft mark once its reviews, evidence, standing, CI, and any full run the project names all read clear at the head",
    )
    .argument('[number]', 'Pull request to lift, defaulting to this branch')
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--check', 'Report every gate and write nothing')
    .option(
      '--wait <seconds>',
      `Hold for a pending CI run, and then a full run that is going, up to this long in all, default ${DEFAULT_WAIT_SECONDS}`,
    )
    .option(
      '--allow-ci-not-started',
      "Go past checks GitHub never started, on the operator's word alone",
    )
    .addHelpText(
      'after',
      [
        '',
        'The verb reads the gate itself, so any session that closes a review can',
        'run it and nobody has to vouch for who is asking. Gates, in the order',
        'they are read:',
        '  review    the newest `## Review` is closed at the head, off its marker',
        '  ui        the newest `## UI review` is closed at the head, bound only',
        '            where `canon pr evidence --check` carries a checklist whose',
        '            `drivable` count is not zero, a missing count binding. An',
        '            open UI review refuses `ui-open` whatever the count. A close',
        '            on an earlier commit still holds when it is an ancestor of the',
        '            head and every path changed since is one no box can observe,',
        '            being tests, stories, snapshots, markdown in the root and in',
        '            `canon/`, `.claude/`, `.github/`, and `docs/`, evidence captures,',
        '            and `canon/design/`, and the record names it as `carriedFrom`.',
        '            Across merges of the base, or a rebase, only the paths of',
        "            the branch's own diff count, and a path both sides changed",
        '            under a merge counts however cleanly it merged.',
        '            Any other change refuses `ui-behind`, listing the paths as',
        '            `drivenPaths` and the painted subset as `paintedPaths`, since',
        '            a box drives behavior a `.ts` file holds too. A close whose',
        '            count line shows any box not driven refuses `ui-undriven`,',
        '            carried or not, unless its own body holds a',
        '            `- **Waived undriven:** <count>: <reason>` line outside a code',
        '            fence whose count is the not driven count, which the passing',
        '            gate entry names as `undrivenWaived`. A carried close keeps',
        '            its waiver, since both sit in the one body. One showing none',
        '            passed, failed, or needing eyes refuses whatever it waives',
        '  evidence  the evidence check reads settled, and every painted path',
        '            it lists as `uncaptured` is covered. A reel the marked',
        '            comment embeds covers every path when it was filmed at the',
        '            head or carries to it, which the gate entry names as',
        '            `reelCarriedFrom`. A reel carries across pushes changing no',
        '            painted path and no `reel-inputs` glob under [painted] in',
        '            `canon/config/app.toml`, or, with no such key, across',
        '            pushes changing only inert paths, capture scripts under',
        '            `e2e/capture/` and `e2e/screenshot.ts` among them. It also',
        '            carries across a clean merge of the base that moved no path',
        '            the branch wrote. A push changing only evidence images',
        '            carries it too, whatever [painted] declares, since a capture',
        '            is output of a run. A rewritten reel commit never carries. A',
        '            `- **Waived capture:** `<path>`: <reason>` line outside a code',
        '            fence covers the path it names as the list spells it. Only',
        '            the newest `## Review` and the newest `## UI review` count,',
        '            each closed by its own marker and not dismissed, so a pass',
        '            must restate a waiver for it to hold on a later head. A',
        '            review with no pass heading waives nothing. Any other path',
        '            refuses `painted-uncaptured`,',
        '            the gate entry naming what is left as `uncaptured` and what',
        '            a review waived as `waived`, each sorted. An absent list,',
        '            in a project whose base keeps no captures, passes. Last, a',
        '            checklist holding a drivable box owes a reel at each width',
        '            its drivable boxes name in their `<route>, <width>:` opening,',
        '            and at 1280 for a box naming none or a malformed one. Each',
        '            width settles on its own, on a reel at that width filmed at',
        '            the head or one that carries to it by the same rule. A reel',
        '            posted as a bare reel.webp reads as one at 1280. Otherwise',
        "            the width's skip, its `**No reel at <width>:**` line from",
        '            `reelSkips` or else the `reelSkip` line naming every width,',
        '            whose code, the text before its first colon, is one of',
        `            ${SETTLING_REEL_SKIPS.join(', ')}`,
        '            settles it, since no builder can change those. So does a',
        '            `- **Waived reel:** <reason>` line in a',
        '            standing pass, read the way a capture waiver is, unless the',
        '            skip code is one of',
        `            ${UNWAIVABLE_REEL_SKIPS.join(', ')}`,
        '            which a builder clears by fixing the take plan or the seed,',
        '            or by starting the server. A `deferred` skip clears when the',
        '            controller asks for the reel once the merge order reaches it.',
        '            A width left unsettled refuses `reel-unsettled`, the gate',
        '            entry naming every such width as `reelWidths`, the first',
        "            one's skip as `reelSkip`, the head its trailing reel was",
        '            filmed at as `reelHead`, a waiver that settled a width as',
        '            `reelWaived`, and a waiver it ignored as `reelWaiverRefused`',
        '  measurement  no row of the `## Outcome` table reads `pending` in its',
        '            Result column, whatever the title. A pending row holds the',
        '            merge until it is filled or written `not measured` with a',
        '            reason, and refuses `measurement-pending` on a draft and a',
        '            ready pull request alike, never sending a ready one back to',
        '            draft, and never reads a release-please or Dependabot pull',
        '            request. The record lists each as `pending` with its run link',
        "            and that run's state, left off when the read fails",
        '            A project declaring `no-address` binds no box, and the',
        '            evidence gate carries its reason as `undrivable`',
        '  standing  the head is fresh against the base, not stale or conflicted',
        '  ci        every required check run on the tip passed, waited on up to --wait',
        '  full-run  a run of the workflow the base branch names under [full-run] in',
        '            `canon/config/app.toml`, started by hand, passed at the tip. A',
        '            project naming none, a change outside its `paths`, and a',
        '            release carry no such gate. None at the tip, a canceled one',
        '            included, refuses `full-run-missing`, one still going is',
        '            waited on and then refuses `full-run-pending`, and one that',
        '            ended any way but success refuses `full-run-failing`. The gate',
        '            entry links it as `run`, and canon starts none itself. A table',
        '            that is malformed, or names a workflow GitHub does not find,',
        '            refuses `full-run-misconfigured` with the cause as `message`',
        '',
        'A `full-run-missing` or `full-run-failing` refusal carries the command',
        'that starts a run as `next`. It is read after every other gate, so an',
        'open review or a failing check is named first and carries no `next`. A',
        'run that passed on a later attempt, or after another failed at the same',
        'commit, lifts and is linked in the record as `rerun`. `canon docs',
        'app-config` lists the keys.',
        '',
        "The required checks are the ones the base branch's rules list. A",
        'check outside them is waited on by nobody, and one that failed is',
        'named in the record as `advisory` without blocking. One still going',
        'is named as `running`, which never gates either, so a reader waiting',
        'on every check at the head reads it there. Rules that do not read, or',
        'that list no check, gate by every check run and commit status on the tip.',
        'A `ci-failing` refusal names each gating check that failed on its `ci`',
        'gate as `failed`, each `{ name, conclusion, url }` and sorted by name,',
        'so a `cancelled` conclusion tells a cancelled run from a real failure.',
        '',
        'GitHub fails a job without running it when it cannot start one, as when',
        'a private repository runs out of included minutes. The gate reads that',
        'as `ci-not-started` when it started none of the failing checks, on this',
        'attempt or an earlier one, and every other gating check passed. Each',
        'entry of `failed` then carries what GitHub said as `message`. Anything',
        'else, a read that failed included, stays `ci-failing`.',
        '--allow-ci-not-started goes past that one reason and keeps every other',
        'gate. The operator decides it, since nothing in CI vouches for the head,',
        'and the record names the checks it went past as `notStarted`.',
        '',
        'Review state, UI state, evidence, and standing are read before the CI',
        'wait, so a reviewer whose partner is still driving refuses at once. The',
        'head and the reviews are read again before the mutation.',
        '',
        'Painted paths are what a browser renders (`.tsx`, `.jsx`, `.vue`,',
        '`.svelte`, `.astro`, `.html`, `.css`, `.scss`, `.svg`, images, fonts)',
        'minus test, spec, and story files and anything under a `fixtures`,',
        '`__fixtures__`, or `testdata` folder. A project adds to or trims the',
        'list under [painted] in `canon/config/app.toml` as `paths = [glob]`',
        'and `exclude = [glob]`, and its own `paths` glob paints a fixture',
        'folder the default leaves out. A project that has not run canon',
        'migrate app-config is read from `canon/config/painted.json`, where',
        'the keys are `painted`, `unpainted`, and `reelInputs`.',
        '',
        'A pull request that is already ready has every gate read too, CI',
        'included. A review, ui, or evidence gate that reads not clear returns',
        'it to draft with reason `redrafted` and the failing reason as',
        '`failed`, exit 1. A stale standing refuses before the CI wait, and CI',
        'is waited on up to --wait as on a draft, with the head, the reviews,',
        'the standing, and the draft state read again after it. Either refuses',
        'with its own reason, exit 1, and never causes a re-draft. One drafted',
        'during the wait refuses `ready-withdrawn` and stays a draft. Every',
        'record whose pull request is still ready carries `isReady: true`.',
        'Only a ready pull request whose gates all clear, CI included,',
        'reports `already-ready`, exit 0. Under --check nothing is written, CI',
        'is read once, and the first failing reason is reported.',
        '',
        'Reasons:',
        '  lifted, already-ready, redrafted, clear (--check)',
        '  pull-closed, review-missing, review-open, review-unmarked,',
        '  review-behind, ui-missing, ui-open, ui-unmarked, ui-behind,',
        '  ui-undriven, evidence-owed, painted-uncaptured, reel-unsettled,',
        '  measurement-pending,',
        '  standing-stale, standing-conflict, standing-unknown,',
        '  ci-pending (--check), ci-failing, ci-not-started, ci-conflicted,',
        '  ci-stalled, ci-timeout, full-run-missing, full-run-pending,',
        '  full-run-failing, full-run-misconfigured, head-moved,',
        '  ready-withdrawn, gh-failed,',
        '  rate-limited',
        '',
        'A read GitHub refused for a spent quota reports `rate-limited` with',
        '`bucket` and `resetAt` rather than `gh-failed`. Wait for the reset.',
        '',
        'Every read is REST. The mutation is the one GraphQL call.',
        '',
        'Exit codes:',
        '  0  lifted, already-ready with CI passing, or every gate clear under',
        '     --check',
        '  1  refused, with the reason in the JSON record',
        '',
        'Examples:',
        '  canon pr lift 1341 --json',
        '  canon pr lift 1341 --check --json',
        '  canon pr lift --wait 600',
        '  canon pr lift 1341 --allow-ci-not-started --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string | undefined, opts: LiftCommandOptions) => {
      process.exitCode = await runLift(number, opts)
    })
}

const READY_MUTATION =
  'mutation($id: ID!) { markPullRequestReadyForReview(input: {pullRequestId: $id}) { pullRequest { isDraft } } }'

const CONVERT_DRAFT_MUTATION =
  'mutation($id: ID!) { convertPullRequestToDraft(input: {pullRequestId: $id}) { pullRequest { isDraft } } }'

/**
 * Runs one pull request mutation and answers whether the draft flag now reads
 * `isDraft`. The flag is read back rather than the exit trusted, since the
 * mutation can answer 200 with an errors array and no change.
 */
async function flipDraft(
  root: string,
  mutation: string,
  field: 'markPullRequestReadyForReview' | 'convertPullRequestToDraft',
  nodeId: string,
  isDraft: boolean,
): Promise<boolean> {
  const result = await execa(
    'gh',
    ['api', 'graphql', '-f', `query=${mutation}`, '-f', `id=${nodeId}`],
    {
      cwd: root,
      reject: false,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
    },
  )
  if (result.exitCode !== 0) {
    await noteRateLimit(root, String(result.stderr))
    return false
  }
  try {
    const body = JSON.parse(String(result.stdout)) as {
      data?: Record<string, { pullRequest?: { isDraft?: boolean } } | undefined>
    }
    return body.data?.[field]?.pullRequest?.isDraft === isDraft
  } catch {
    return false
  }
}

function liftApi(root: string, number: string, base: string): LiftApi {
  const baseRef = `origin/${base}`
  const git = gitRunner(root)

  return {
    readPull: async (): Promise<PullState | undefined> => {
      const stdout = await gh(root, [
        'api',
        `repos/{owner}/{repo}/pulls/${number}`,
      ])
      if (stdout === null) return undefined
      try {
        const row = JSON.parse(stdout) as RestPull
        if (row.node_id === undefined || row.head?.ref === undefined) {
          return undefined
        }
        const bot = botKind({
          branch: row.head.ref,
          body: row.body ?? '',
          isBotAuthor: row.user?.type === 'Bot',
        })
        return {
          isDraft: row.draft === true,
          isOpen: row.state === 'open',
          nodeId: row.node_id,
          branch: row.head.ref,
          head: row.head.sha ?? '',
          body: row.body ?? '',
          isBot: bot !== undefined,
          isRelease: bot === 'release-please',
        }
      } catch {
        return undefined
      }
    },
    readTip: async (branch) => {
      const resolved = await resolveTip(branch, refReader(root))
      return resolved.kind === 'read' ? resolved.tip : undefined
    },
    readReviews: async () => {
      const reviews = await listReviews(root, number)
      return reviews.kind === 'read' ? reviews.rows.map(reviewRowOf) : undefined
    },
    readEvidence: () => readEvidenceGate(root, number),
    readStanding: (head) =>
      readBaseStanding(git, Number(number), head, baseRef),
    readChecks: (tip) => readChecksGate(root, number, tip),
    readFullRun: (branch, head) => readFullRun(root, { base, branch, head }),
    markReady: (nodeId) =>
      flipDraft(
        root,
        READY_MUTATION,
        'markPullRequestReadyForReview',
        nodeId,
        false,
      ),
    markDraft: (nodeId) =>
      flipDraft(
        root,
        CONVERT_DRAFT_MUTATION,
        'convertPullRequestToDraft',
        nodeId,
        true,
      ),
    readChanged: (from, to) => readChangedPaths(git, from, to),
    readRebased: (from, to) => readRebasedPaths(git, baseRef, from, to),
    readUnmerged: (from, to) => readUnmergedCommits(git, baseRef, from, to),
    sleep: waitSleep,
    now: () => Date.now(),
    readQuotaShare: () => readQuotaShare(root),
  }
}

const RUN_PATH = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)$/

/** The run's conclusion, or its status while it goes, undefined when the read fails. */
async function readRunState(
  root: string,
  run: string,
): Promise<string | undefined> {
  const match = RUN_PATH.exec(run)
  if (match === null) return undefined

  const stdout = await gh(root, [
    'api',
    `repos/${match[1]}/actions/runs/${match[2]}`,
  ])
  if (stdout === null) return undefined
  try {
    const row = JSON.parse(stdout) as {
      status?: string
      conclusion?: string | null
    }
    return row.conclusion ?? row.status ?? undefined
  } catch {
    return undefined
  }
}

/** Adds each pending row's run state, leaving a row whose read fails listed without one. */
async function withRunStates(
  root: string,
  record: LiftRecord,
): Promise<LiftRecord> {
  if (record.pending === undefined) return record

  const pending = await Promise.all(
    record.pending.map(async (row) => {
      const state =
        row.run === undefined ? undefined : await readRunState(root, row.run)
      return state === undefined ? row : { ...row, state }
    }),
  )
  return { ...record, pending }
}

/**
 * The `canon pr lift <number> --check` reading, taken in-process for a caller
 * reading many pull requests. It never marks or redrafts, and answers
 * undefined where the verb would refuse before reading a gate.
 */
export async function checkLift(
  root: string,
  number: number,
): Promise<LiftRecord | undefined> {
  const initial = await readPull(root, String(number))
  if (initial.kind === 'refused') return undefined
  const base = initial.row.base?.ref
  if (base === undefined || base === '') return undefined

  return lift(liftApi(root, String(number), base), {
    isCheck: true,
    waitSeconds: 0,
    painted: loadPaintedPatterns(root),
  })
}

async function runLift(
  number: string | undefined,
  opts: LiftCommandOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr lift')

  let waitSeconds = DEFAULT_WAIT_SECONDS
  if (opts.wait !== undefined) {
    if (!/^\d+$/.test(opts.wait)) {
      return refuseWith('bad-wait', LIFT_REFUSALS['bad-wait'], emitJson, root)
    }
    waitSeconds = Number(opts.wait)
  }

  if (Bun.which('gh') === null) {
    return refuseWith('gh-missing', LIFT_REFUSALS['gh-missing'], emitJson, root)
  }

  const resolved = await resolvePullNumber(root, number)
  if (resolved.kind === 'refused') {
    return refusePull(resolved, emitJson, root)
  }

  // Read once for the base, while the injected `readPull` rereads it per gate.
  const initial = await readPull(root, resolved.number)
  if (initial.kind === 'refused') {
    return refusePull(initial, emitJson, root)
  }
  const base = initial.row.base?.ref
  if (base === undefined || base === '') {
    return refuseWith('gh-failed', LIFT_REFUSALS['gh-failed'], emitJson, root)
  }

  const lifted = await lift(liftApi(root, resolved.number, base), {
    isCheck: opts.check ?? false,
    waitSeconds,
    painted: loadPaintedPatterns(root),
    allowsNotStarted: opts.allowCiNotStarted ?? false,
  })
  const record = withRateLimit(await withRunStates(root, lifted))

  logStep(record.reason)
  logInfo(
    record.reason === 'lifted'
      ? `#${resolved.number} is ready for review at ${record.head?.slice(0, 8)}`
      : record.reason === 'already-ready'
        ? `#${resolved.number} is ready and every gate reads clear, ${record.notStarted === undefined ? 'CI included' : 'with CI never started'}`
        : record.reason === 'redrafted'
          ? `#${resolved.number} is back to draft, since ${record.failed === undefined ? 'a gate' : LIFT_REFUSALS[record.failed]}`
          : record.reason === 'clear'
            ? `every gate reads clear for #${resolved.number}`
            : record.reason === 'rate-limited'
              ? rateLimitMessage(record)
              : LIFT_REFUSALS[record.reason],
  )
  for (const gate of record.gates) {
    if (!gate.isOk) logWarn(`${gate.gate}: ${gate.reason ?? 'not clear'}`)
    warnFailed(gate.failed)
    if (!gate.isOk && gate.run !== undefined) logWarn(`run: ${gate.run}`)
  }
  for (const row of record.pending ?? []) {
    logWarn(
      `pending: ${row.row}, ${row.run ?? 'no run linked'}${row.state === undefined ? '' : `, run ${row.state}`}`,
    )
  }
  warnAdvisory(record.advisory)
  warnRunning(record.running)
  warnNotStarted(record.notStarted)
  warnRerun(record.rerun)
  if (record.message !== undefined) logWarn(record.message)
  if (record.next !== undefined) logInfo(record.next)
  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ root, number: Number(resolved.number), ...record })}\n`,
    )
  }

  return record.isOk ? 0 : 1
}
