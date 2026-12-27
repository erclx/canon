import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Command } from 'commander'
import { listWorktrees, readWorktreeHead } from '@/git/worktree'
import {
  addPinnedCheckout,
  branchSlug,
  buildDriveCopy,
  checkPassPage,
  INSTALL_TIMEOUT_MS,
  loadPreviewConfig,
  type EndedPass,
  MAIN_TARGET,
  type PreviewConfig,
  type PreviewTarget,
  previewHome,
  readWorktreeOffset,
  removePinnedCheckout,
  runSeed,
  SEED_TIMEOUT_MS,
  startPassPreview,
  stopEveryPass,
  stopPassPreview,
} from '@/pr/drive-copy'
import { readHealthPaths } from '@/pr/health'
import {
  choosePreview,
  type PreviewChoice,
  readBranchPaths,
} from '@/pr/preview-target'
import {
  changedSince,
  readWorktreeStatus,
  type StatusEntry,
} from '@/git/status'
import { intro, logInfo, logStep, logWarn, outro, plural } from '@/cli/ui'
import {
  everyChangedPath,
  listPullFiles,
  PullRefusal,
  ReadOptions,
  readPull,
  refusePull,
  refuseWith,
  resolvePullNumber,
  resolveWorktreeRoot,
} from '@/commands/pr/pull'

interface DriveCopyOptions extends ReadOptions {
  readonly baseline?: boolean
  readonly check?: boolean
  readonly serve?: boolean
  readonly stop?: boolean
  readonly target?: string
}

type DriveCopyRefusal =
  | 'no-worktree'
  | 'no-branch'
  | 'no-baseline'
  | 'unreadable-tree'
  | 'bad-flags'
  | 'unknown-target'
  | 'seed-failed'
  | 'seed-wrote-worktree'
  | 'serve-failed'
  | 'preview-stale'
  | 'stop-failed'
  | 'checkout-failed'
  | 'install-failed'

const DRIVE_COPY_REFUSALS: Record<DriveCopyRefusal, string> = {
  'no-worktree':
    'No local worktree holds the pull request branch, so there is no tree to copy from or check.',
  'no-branch':
    'The checkout holds no branch, so no copy root could be named. Pass the pull request number.',
  'no-baseline':
    'No baseline was recorded for this pull request. Run --baseline before --check.',
  'unreadable-tree': 'git could not read the worktree status.',
  'bad-flags':
    '--check combines with no other mode, and --stop combines with nothing. Neither takes --target, since a check reads the whole worktree and a stop ends every server.',
  'unknown-target':
    'The project declares no preview by that name, so nothing was copied.',
  'serve-failed':
    "The pass's server did not come up on the copy, so the pass has no fresh preview to drive.",
  'preview-stale':
    "The pass's server answered, but its page failed, so it serves a stale copy. It was stopped, so re-run --serve to restart it.",
  'stop-failed':
    "The pass's server survived the stop, so it may still answer on its port.",
  'seed-failed':
    'The seed exited non-zero, so the copy holds no seeded state to drive against.',
  'seed-wrote-worktree':
    "The seed changed the worktree's git status, so it wrote outside the copy. Point it at the copy root variable.",
  'checkout-failed':
    "No checkout of the pull request's head could be added, so the pass has no pinned tree to serve.",
  'install-failed': `The install in the pinned checkout failed or ran past ${INSTALL_TIMEOUT_MS / 1000} seconds, so the pass has no installed tree to serve.`,
}

/**
 * Removes a pinned checkout a pass recorded, warning on a failure rather than
 * hiding it, and returns what the record says about it.
 */
async function dropCheckout(
  repo: string,
  path: string,
): Promise<Record<string, unknown>> {
  const removal = await removePinnedCheckout(repo, path)
  if (!removal.removed) logWarn(removal.detail)
  return removal.removed
    ? { path, removed: true }
    : { path, removed: false, detail: removal.detail }
}

/** One row per app whose server ended or was already gone, its recorded checkout removed. */
async function dropEndedCheckouts(
  repo: string,
  ended: readonly EndedPass[],
): Promise<readonly Record<string, unknown>[]> {
  const named = ended.length > 1
  const rows: Record<string, unknown>[] = []
  for (const { target, stop } of ended) {
    if (stop.kind === 'failed') continue
    rows.push({
      ...(named ? { target: target ?? MAIN_TARGET } : {}),
      ...(stop.kind === 'stopped' ? { pid: stop.pid, port: stop.port } : {}),
      ...(stop.checkout === undefined
        ? {}
        : { checkout: await dropCheckout(repo, stop.checkout) }),
    })
  }
  return rows
}

/**
 * Cleans up after a throw, warning on its own failure so the thrown error surfaces. `ownRoot` is absent when the
 * worker owns the server. A surviving server keeps its checkout, which its record names for the next --stop.
 */
async function cleanUpThrow(
  repo: string,
  ownRoot: string | undefined,
  checkout: string | undefined,
): Promise<void> {
  try {
    if (ownRoot !== undefined) {
      const ended = await stopPassPreview(ownRoot)
      if (ended.kind === 'failed') {
        logWarn(ended.detail)
        return
      }
    }
    if (checkout !== undefined) await dropCheckout(repo, checkout)
  } catch (error) {
    logWarn(
      `The cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

export function registerDriveCopy(pr: Command): void {
  pr.command('drive-copy')
    .description(
      "Copy the folders a running preview saves into, so a UI pass drives a throwaway copy, and check the worker's worktree gained no change",
    )
    .argument(
      '[number]',
      'Pull request whose worktree to read, defaulting to the checkout at --root',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--baseline',
      "Rebuild the copy, then record the worktree's git status and commit",
    )
    .option(
      '--check',
      'Report each path changed since the baseline, copying nothing',
    )
    .option(
      '--serve',
      "After the rebuild, start the project's serve command on the copy for this pass",
    )
    .option('--stop', 'End every server that --serve started')
    .option(
      '--target <name>',
      'App to copy and serve, defaulting to the first the change touches',
    )
    .addHelpText(
      'after',
      [
        '',
        'A project names what its preview writes under [preview] in',
        '`canon/config/app.toml`:',
        '',
        '  [preview]',
        '  writes = ["<path>"]',
        '  keep = ["<path>"]',
        '  env = "<NAME>"',
        '  seed = ["<argv>"]',
        '  install = ["<argv>"]',
        '  serve = ["<argv>"]',
        '  port = <number>',
        '',
        'A second app takes a table of its own under [preview.targets.<name>],',
        'holding `root`, its folder, and the keys above, of which only `root` is',
        'required. `paths` adds folders outside `root` that count as its own,',
        'and `health` lists the paths it must answer, checking the page alone',
        'when left out. No key falls back to the flat table. `seed`, `install`,',
        'and `serve` run from its `root`, and `writes` and `keep` stay relative',
        'to the worktree.',
        '',
        "The target is picked from the pull request's changed paths, or from the",
        "branch's own with no number. The longest folder holding a path wins,",
        'a path under no target belongs to the flat table, and --target <name>',
        'overrides the pick, with `main` naming the flat table. The first app',
        'is copied, the main one ahead of the rest, and `targets` names every',
        'app the change touches, so run the verb again with --target for each',
        'of the others. --serve ends the last server first, so one runs at a',
        'time.',
        '',
        'A project that has not run canon migrate app-config is read from',
        '`canon/config/preview.json`, holding the same keys as one JSON object.',
        'Each `writes` path is relative to the worktree, and `env`, defaulting',
        'to `CANON_PREVIEW_ROOT`, is the variable the server reads for the copy',
        'root. The server resolves each declared path under that root.',
        '',
        'Each `keep` path sits below a `writes` path, never equal to one, and',
        'names state the running server owns there, such as a run file. A',
        "rebuild leaves it in the copy and never copies the worktree's own, so",
        'list it for a server that writes under a declared path. The key is',
        'optional. It preserves a path and never an index file above it, so',
        'state a project lays into the copy belongs in `seed`.',
        '',
        '`seed` is an optional argv list, spawned with no shell from the',
        'worktree with `env` set to the copy root, after each rebuild and',
        'before --baseline records a status. It runs under a 120 second limit,',
        "and its stdout and stderr go to this verb's stderr. A seed that exits",
        'non-zero or runs past the limit refuses, and so does one that changes',
        "the worktree's git status, since it wrote outside the copy.",
        '',
        '`serve` and `port` are optional. `port` is the port the project serves',
        'on before the worktree offset, and `canon pr local` reads it plus the',
        'offset scripts/worktree-port.sh prints, or 0 with no helper. `serve`',
        'is an argv list spawned with no shell, detached, from the worktree or',
        'the pinned checkout below, and it needs `port`. With --serve, after',
        'the rebuild, the seed, and',
        'any baseline, it runs with `env` set to the copy root and',
        '`WORKTREE_PORT_OFFSET` set to the worktree offset plus 25, so it binds',
        "the declared port plus that offset, never the worker's own. The verb",
        'waits 60 seconds for HTTP there, then requests / and each health path',
        'the [health] table declares: / must answer inside 10 seconds with',
        'no 5xx and each health path with a 2xx. The server writes its output',
        'to `server.log` and its pid to `server.json` beside the copy root, and',
        'a later --serve ends a server still recorded there before the rebuild.',
        "--stop ends each recorded server's whole process group, every target's",
        'included, and needs no worktree, so a server outlives no removed',
        'worktree. A project with',
        'no `serve` key drives as before under --serve, with no `url` on the',
        "record. The worker's own server is never started, stopped, or read.",
        '',
        '`install` is an optional argv list, spawned with no shell, that pins',
        "a --serve pass with a `serve` key to the pull request's head, or to",
        "the worktree's commit with no number. The verb prunes stale checkouts,",
        'adds a detached checkout of that commit in a fresh temp folder outside',
        'the repository, fetching the branch from origin when the commit is not',
        'local, and runs `install` there under a 300 second limit. The copy is',
        'rebuilt and seeded from the checkout, and the server runs from it, so',
        'a commit the worker lands mid-pass changes nothing the pass drives.',
        'The port offset is still read from the worktree. `server.json` records',
        'the checkout, and --stop or the next --serve removes it once the',
        'server ends, a dead server included. A refusal after the checkout is',
        'added removes it too, and so does a crash, after ending the server.',
        'Without `install` the pass serves the worktree.',
        '',
        'The copy lives at `.canon/tmp/pr/review-ui/<slug>/board/` at the main',
        'worktree root, or under `pass/` beside it for a --serve run with a',
        "`serve` key, so the worker's copy is never rebuilt under its server.",
        'A target takes both folders under `targets/<name>/` there.',
        '`<slug>` is the branch with a leading type',
        'segment dropped and each `/` made `-`. With a number the branch is the',
        "pull request's head, and without one it is the checkout's, so the",
        'worker starting its server before a pull request exists and the',
        'reviewer naming the number land on one copy. Every run but --check',
        "resets each declared path from the worktree, dropping the last pass's",
        'drives, leaves the rest of the copy root and each `keep` path as they',
        'are, and then runs the seed. A page added only to the copy, inside a',
        'declared path, is wiped unless the seed lays it again.',
        '',
        '--baseline records `git status` and the commit for the worktree under',
        '`.canon/tmp/pr/review-ui/<number>/`, and --check reports each path',
        'whose status or content changed since, an untracked file included.',
        'Both run with no config, since a project that saves drives and never',
        'declared it is the case the check exists for. An edit the worker makes',
        'during the pass reads as changed too, and a commit or an amend reads',
        'as head-moved even when the status is clean. A baseline an older',
        'binary wrote holds no commit, so --check compares its status alone.',
        '',
        'Read `reason` on the JSON record:',
        '  copied     the copy was rebuilt, with `copyRoot`, `env`, `copied`, and',
        '             `missing` for a declared path the worktree does not hold,',
        '             and `seed` as `{ ran, exit }` when the project declares one.',
        '             Under --serve with a `serve` key, it adds `url`, `port`,',
        '             `pid`, and `log` for the started server, and `checkout`',
        '             naming the pinned checkout when `install` is declared.',
        '             Under --baseline',
        '             it adds `worktreeHead`, the commit recorded, and with a',
        '             number named, `pullHead` and `atHead`, reading whether',
        "             the worktree holds the pull request's head",
        '             Where the project declares a target, it adds `target`, the',
        '             app copied, and `targets`, every app the change touches',
        '  no-config  the project declares no preview, or none covering the',
        '             change, so nothing was copied. The second reads `target`',
        '             null',
        '  clean      --check found no change since the baseline',
        '  changed    --check found changes, listed in `paths`, exit 1',
        '  head-moved --check found the worktree commit moved since the',
        '             baseline, from `from` to `to`, with any status change in',
        '             `paths`, exit 1',
        '  stopped    --stop ended the server, with its `pid` and `port`',
        '  not-running',
        '             --stop found no live server recorded for this copy',
        '             Both carry `checkout` as `{ path, removed }` when a',
        '             pinned checkout was recorded, with `detail` naming why',
        '             one was not removed. Where a target was ever served, both',
        '             add `servers`, one row per server ended with its `target`',
        '',
        'Refusals, read off `reason`:',
        '  no-worktree      no local worktree holds the branch, so there is no',
        '                   tree to check',
        '  no-branch        the checkout holds no branch',
        '  no-baseline      --check ran before any --baseline for this number',
        '  bad-config       [preview] does not parse, lacks a writes list, or',
        '                   names a seed, install, or serve that is not a list',
        '                   opening on a command, a port outside 1 to 65535, or',
        '                   a serve with no port',
        '  unsafe-path      a writes path is absolute or climbs with `..`',
        '  seed-failed      the seed exited non-zero, ran past its limit, or never',
        '                   started, with `seed` carrying `ran`, `exit`,',
        '                   `timedOut`, the last 20 lines of `stderr`, and',
        '                   `error` naming why a seed that never started failed',
        '  seed-wrote-worktree',
        "                   the seed changed the worktree's git status, with the",
        '                   paths in `paths`',
        '  serve-failed     the pass port already answered, the helper refused',
        '                   the offset, or the server never started, exited',
        '                   early, or gave no answer in 60 seconds, with `serve`',
        '                   carrying `cause`, `exit`, and the last 20 lines of',
        '                   `output`. Nothing it started is left running',
        '  preview-stale    the server answered, but / or a health path failed,',
        '                   with `path`, `status` (null on no answer), and',
        '                   `stopped` reading whether the server was ended',
        '  checkout-failed  the head commit is not local and fetching the branch',
        '                   did not bring it, or git could not add the checkout,',
        '                   with `commit` and the last 20 lines of `output`',
        '  install-failed   the install exited non-zero, ran past 300 seconds, or',
        '                   never started, with `install` carrying `exit`,',
        '                   `timedOut`, the last 20 lines of `output`, and `error`',
        '                   naming why an install that never started failed. No',
        '                   checkout is left behind',
        '  stop-failed      --stop signalled the group and it survived, with',
        '                   `pid` and `port`',
        '  unreadable-tree  git could not read the worktree status',
        '  bad-flags        --check was combined with another mode, or --stop',
        '                   with any, or either with --target',
        '  unknown-target   --target names no declared preview, with every name',
        '                   there is in `declared`',
        '  gh-failed, ambiguous-pull, gh-missing, bad-input (a number that is',
        '  not a positive whole number), no-pull (a number naming no pull request)',
        '',
        'Exit codes:',
        '  0  copied, no-config, clean, stopped, or not-running',
        '  1  changed, head-moved, or refused, with the reason in the JSON record',
        '',
        'Examples:',
        '  canon pr drive-copy --json',
        '  canon pr drive-copy 1341 --baseline --json',
        '  canon pr drive-copy 1341 --check --json',
        '  canon pr drive-copy 1341 --baseline --serve --json',
        '  canon pr drive-copy 1341 --serve --target web --json',
        '  canon pr drive-copy 1341 --stop --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string | undefined, opts: DriveCopyOptions) => {
      process.exitCode = await runDriveCopy(number, opts)
    })
}

/** What --baseline records and --check compares against. */
interface Baseline {
  /** Absent on a baseline an older binary wrote as a bare status array. */
  readonly head: string | undefined
  readonly status: readonly StatusEntry[]
}

/** Reads either baseline shape, throwing on anything else so --check refuses. */
function parseBaseline(raw: unknown): Baseline {
  if (Array.isArray(raw)) return { head: undefined, status: raw }
  if (
    typeof raw === 'object' &&
    raw !== null &&
    'status' in raw &&
    Array.isArray(raw.status)
  ) {
    const head =
      'head' in raw && typeof raw.head === 'string' ? raw.head : undefined
    return { head, status: raw.status }
  }
  throw new Error('unrecognized baseline')
}

/** The scratch folder `review-ui` writes under, at the main worktree root. */
const REVIEW_UI_SCRATCH = join('.canon', 'tmp', 'pr', 'review-ui')

type DriveTarget =
  | {
      readonly kind: 'found'
      readonly main: string
      /** Absent only when the caller needs no worktree and none holds the branch. */
      readonly worktree: string | undefined
      readonly branch: string
      readonly number: string | undefined
      /** The head commit the pull request object reports, read only for a named number. */
      readonly pullHead: string | undefined
    }
  | {
      readonly kind: 'refused'
      readonly reason: DriveCopyRefusal | PullRefusal
      readonly number?: string
    }

/**
 * The worker's worktree and its branch. A named pull request resolves through
 * its head ref, since a reviewer runs at the main root on the trunk. With no
 * number the checkout at `root` answers, so the copy builds before a PR exists.
 */
async function resolveDriveTarget(
  root: string,
  number: string | undefined,
  needsNumber: boolean,
  needsWorktree: boolean,
): Promise<DriveTarget> {
  const worktrees = await listWorktrees(root)
  const main = worktrees[0]?.path ?? root

  if (number === undefined) {
    const toplevel = await resolveWorktreeRoot(root)
    const realPaths = await Promise.all(
      worktrees.map((candidate) =>
        realpath(candidate.path).catch(() => candidate.path),
      ),
    )
    const entry = worktrees[realPaths.indexOf(toplevel)]
    const branch = entry?.branch ?? null
    if (branch === null) return { kind: 'refused', reason: 'no-branch' }
    if (!needsNumber) {
      return {
        kind: 'found',
        main,
        worktree: toplevel,
        branch,
        number,
        pullHead: undefined,
      }
    }
    if (Bun.which('gh') === null) {
      return { kind: 'refused', reason: 'gh-missing' }
    }
    const resolved = await resolvePullNumber(root, undefined)
    if (resolved.kind === 'refused') return resolved
    return {
      kind: 'found',
      main,
      worktree: toplevel,
      branch,
      number: resolved.number,
      pullHead: undefined,
    }
  }

  if (Bun.which('gh') === null) return { kind: 'refused', reason: 'gh-missing' }
  const read = await readPull(root, number)
  if (read.kind === 'refused') return read
  const headRef = read.row.head?.ref
  if (headRef === undefined || headRef === '') {
    return { kind: 'refused', reason: 'no-worktree' }
  }
  const entry = worktrees.find((candidate) => candidate.branch === headRef)
  if (entry === undefined && needsWorktree) {
    return { kind: 'refused', reason: 'no-worktree' }
  }
  return {
    kind: 'found',
    main,
    worktree: entry?.path,
    branch: headRef,
    number,
    pullHead: read.row.head?.sha,
  }
}

async function runDriveCopy(
  number: string | undefined,
  opts: DriveCopyOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false
  const baseline = opts.baseline ?? false
  const check = opts.check ?? false
  const serve = opts.serve ?? false
  const stop = opts.stop ?? false

  intro('canon pr drive-copy')

  const refuse = (
    reason: DriveCopyRefusal | PullRefusal | string,
    message: string,
  ) => refuseWith(reason, message, emitJson, root)

  if (
    (check && (baseline || serve)) ||
    (stop && (baseline || check || serve)) ||
    (opts.target !== undefined && (check || stop))
  ) {
    return refuse('bad-flags', DRIVE_COPY_REFUSALS['bad-flags'])
  }

  // A stop reads only the record beside the copy root, so a removed worktree never strands a server.
  const target = await resolveDriveTarget(
    root,
    number,
    baseline || check,
    !stop,
  )
  if (target.kind === 'refused') {
    const reason = target.reason
    return reason in DRIVE_COPY_REFUSALS
      ? refuse(reason, DRIVE_COPY_REFUSALS[reason as DriveCopyRefusal])
      : refusePull(
          { reason: reason as PullRefusal, number: target.number },
          emitJson,
          root,
        )
  }

  const scratch = join(target.main, REVIEW_UI_SCRATCH)
  const slugRoot = join(scratch, branchSlug(target.branch))
  const baselinePath =
    target.number === undefined
      ? undefined
      : join(scratch, target.number, 'drive-baseline.json')
  const emit = (record: Record<string, unknown>) => {
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ root, worktree: target.worktree, branch: target.branch, ...record })}\n`,
      )
    }
  }

  // A server left by an earlier pass would keep serving files the rebuild replaces.
  if (stop || serve) {
    const ended = await stopEveryPass(slugRoot)
    // A dead server's checkout goes too, since its next --serve makes a fresh one.
    const rows = await dropEndedCheckouts(target.main, ended)
    const survivor = ended.find((each) => each.stop.kind === 'failed')
    if (survivor?.stop.kind === 'failed') {
      logWarn(survivor.stop.detail)
      return refuseWith(
        'stop-failed',
        DRIVE_COPY_REFUSALS['stop-failed'],
        emitJson,
        root,
        {
          pid: survivor.stop.pid,
          port: survivor.stop.port,
          ...(survivor.target === undefined ? {} : { target: survivor.target }),
        },
      )
    }
    if (stop) {
      const first = rows.find((row) => 'pid' in row) ?? rows[0]
      const isStopped = first !== undefined && 'pid' in first
      logStep(isStopped ? 'Stopped' : 'Not running')
      outro()
      emit({
        reason: isStopped ? 'stopped' : 'not-running',
        ...first,
        ...(ended.length > 1 ? { servers: rows } : {}),
      })
      return 0
    }
  }

  const worktree = target.worktree
  if (worktree === undefined) {
    return refuse('no-worktree', DRIVE_COPY_REFUSALS['no-worktree'])
  }

  if (check && baselinePath !== undefined) {
    let prior: Baseline
    try {
      prior = parseBaseline(JSON.parse(await readFile(baselinePath, 'utf8')))
    } catch {
      return refuse('no-baseline', DRIVE_COPY_REFUSALS['no-baseline'])
    }
    const [current, head] = await Promise.all([
      readWorktreeStatus(worktree),
      readWorktreeHead(worktree),
    ])
    if (current === undefined || head === undefined) {
      return refuse('unreadable-tree', DRIVE_COPY_REFUSALS['unreadable-tree'])
    }
    const paths = changedSince(prior.status, current)
    // A commit or an amend leaves the status clean, so the commit is compared on its own.
    if (prior.head !== undefined && prior.head !== head) {
      logStep('Head moved')
      logWarn(
        `The worktree moved from ${prior.head} to ${head} since the baseline.`,
      )
      for (const path of paths) logWarn(path)
      outro()
      emit({ reason: 'head-moved', from: prior.head, to: head, paths })
      return 1
    }
    if (paths.length === 0) {
      logStep('Clean')
      logInfo(`No change in ${worktree} since the baseline.`)
      outro()
      emit({ reason: 'clean', paths })
      return 0
    }
    logStep('Changed')
    for (const path of paths) logWarn(path)
    outro()
    emit({ reason: 'changed', paths })
    return 1
  }

  const read = loadPreviewConfig(worktree)
  if (read.kind === 'refused') return refuse(read.reason, read.detail)

  const choice: PreviewChoice =
    read.kind === 'absent'
      ? opts.target === undefined
        ? { kind: 'none', fields: {}, uncovered: [] }
        : { kind: 'unknown-target', declared: [] }
      : await choosePreview(read, opts.target, () =>
          readChangedPaths(root, worktree, target.number),
        )
  if (choice.kind === 'unread') {
    return refusePull({ reason: 'gh-failed' }, emitJson, root)
  }
  if (choice.kind === 'unknown-target') {
    logWarn(
      `Declared: ${choice.declared.length === 0 ? 'none' : choice.declared.join(', ')}.`,
    )
    return refuseWith(
      'unknown-target',
      DRIVE_COPY_REFUSALS['unknown-target'],
      emitJson,
      root,
      { declared: choice.declared },
    )
  }
  for (const path of choice.uncovered) {
    logWarn(`No declared preview covers ${path}`)
  }
  const { fields } = choice
  const config = choice.kind === 'chosen' ? choice.config : undefined
  const app = choice.kind === 'chosen' ? choice.app : undefined
  const folder = app?.root ?? ''
  const fail = (
    reason: DriveCopyRefusal | PullRefusal,
    message: string,
    extra: Record<string, unknown> = {},
  ) => refuseWith(reason, message, emitJson, root, { ...fields, ...extra })

  // Only a pass that starts its own server leaves the worker's copy alone.
  const ownsServer = serve && config?.serve !== undefined
  const copyRoot = join(
    previewHome(slugRoot, app?.name),
    ownsServer ? 'pass' : 'board',
  )

  // A declared install pins the pass to the head, so a worker commit mid-pass changes nothing it drives.
  const install = ownsServer ? config?.install : undefined
  let pinned: string | undefined
  if (install !== undefined) {
    const commit = target.pullHead ?? (await readWorktreeHead(worktree))
    if (commit === undefined) {
      return fail('unreadable-tree', DRIVE_COPY_REFUSALS['unreadable-tree'])
    }
    logStep('Checkout')
    const added = await addPinnedCheckout({
      worktree,
      branch: target.branch,
      commit,
      install,
      folder,
    })
    if (added.kind === 'failed' && added.cause === 'checkout') {
      logWarn(added.detail)
      for (const line of added.output) logWarn(line)
      return fail('checkout-failed', DRIVE_COPY_REFUSALS['checkout-failed'], {
        commit,
        output: added.output,
      })
    }
    if (added.kind === 'failed') {
      logWarn(added.detail)
      for (const line of added.run.stderr) logWarn(line)
      return fail('install-failed', DRIVE_COPY_REFUSALS['install-failed'], {
        install: {
          exit: added.run.exit,
          timedOut: added.run.timedOut,
          output: added.run.stderr,
          ...(added.run.error === undefined ? {} : { error: added.run.error }),
        },
      })
    }
    pinned = added.path
    logInfo(`Pinned ${commit} at ${pinned}.`)
  }
  // The tree the copy is built and seeded from, and the server runs in.
  const source = pinned ?? worktree
  /** Removes the checkout on a refusal, since no server holds it. */
  const release = async (exit: number): Promise<number> => {
    if (pinned !== undefined) await dropCheckout(target.main, pinned)
    return exit
  }

  try {
    let copy: Record<string, unknown>
    if (config === undefined) {
      logStep('No config')
      logInfo(
        read.kind === 'absent'
          ? 'The project declares no preview writes, so nothing was copied.'
          : 'No declared preview covers what changed, so nothing was copied.',
      )
      copy = { reason: 'no-config', ...fields }
    } else {
      const { copied, missing } = buildDriveCopy(
        source,
        copyRoot,
        config.writes,
        config.keep,
      )
      logStep('Copied')
      logInfo(`${config.env}=${copyRoot}`)
      for (const path of missing) logWarn(`${path} is not in ${source}`)
      copy = {
        reason: 'copied',
        ...fields,
        copyRoot,
        env: config.env,
        copied,
        missing,
      }

      const seed = config.seed
      if (seed !== undefined) {
        const before = await readWorktreeStatus(source)
        if (before === undefined) {
          return release(
            fail('unreadable-tree', DRIVE_COPY_REFUSALS['unreadable-tree']),
          )
        }
        logStep('Seed')
        const run = await runSeed(
          join(source, folder),
          copyRoot,
          seed,
          config.env,
        )
        const after = await readWorktreeStatus(source)
        if (after === undefined) {
          return release(
            fail('unreadable-tree', DRIVE_COPY_REFUSALS['unreadable-tree']),
          )
        }
        const wrote = changedSince(before, after)
        if (wrote.length > 0) {
          for (const path of wrote) logWarn(path)
          return release(
            fail(
              'seed-wrote-worktree',
              DRIVE_COPY_REFUSALS['seed-wrote-worktree'],
              { paths: wrote },
            ),
          )
        }
        if (run.kind === 'failed') {
          for (const line of run.stderr) logWarn(line)
          const message =
            run.error !== undefined
              ? `The seed command could not start: ${run.error}`
              : run.timedOut
                ? `The seed ran past ${SEED_TIMEOUT_MS / 1000} seconds and was stopped, so the copy holds no seeded state.`
                : DRIVE_COPY_REFUSALS['seed-failed']
          return release(
            fail('seed-failed', message, {
              seed: {
                ran: run.error === undefined,
                exit: run.exit,
                timedOut: run.timedOut,
                stderr: run.stderr,
                ...(run.error === undefined ? {} : { error: run.error }),
              },
            }),
          )
        }
        logInfo(`Seeded with ${seed.join(' ')}.`)
        copy = { ...copy, seed: { ran: true, exit: run.exit } }
      }
    }

    if (baseline && baselinePath !== undefined) {
      const [status, head] = await Promise.all([
        readWorktreeStatus(worktree),
        readWorktreeHead(worktree),
      ])
      if (status === undefined || head === undefined) {
        return release(
          fail('unreadable-tree', DRIVE_COPY_REFUSALS['unreadable-tree']),
        )
      }
      const record: Baseline = { head, status }
      await mkdir(join(baselinePath, '..'), { recursive: true })
      await writeFile(baselinePath, `${JSON.stringify(record)}\n`)
      logStep('Baseline')
      logInfo(`Recorded ${plural(status.length, 'status line')} at ${head}.`)
      copy = { ...copy, baseline: baselinePath, worktreeHead: head }
      const pullHead = target.pullHead
      if (pullHead !== undefined) {
        const atHead = pullHead === head
        if (!atHead) {
          logWarn(
            `The worktree holds ${head}, but the pull request head is ${pullHead}.`,
          )
        }
        copy = { ...copy, pullHead, atHead }
      }
    }

    if (ownsServer && config !== undefined) {
      const served = await servePass(
        worktree,
        copyRoot,
        config,
        app,
        fail,
        pinned,
      )
      if (served.kind === 'refused') return release(served.exit)
      copy = {
        ...copy,
        ...served.server,
        ...(pinned === undefined ? {} : { checkout: pinned }),
      }
    }

    outro()
    emit(copy)
    return 0
  } catch (error) {
    await cleanUpThrow(target.main, ownsServer ? copyRoot : undefined, pinned)
    throw error
  }
}

/** What the change touched, off the pull request where one is named and off the branch otherwise. */
async function readChangedPaths(
  root: string,
  worktree: string,
  number: string | undefined,
): Promise<readonly string[] | undefined> {
  if (number !== undefined) {
    const files = await listPullFiles(root, Number(number))
    return files === undefined
      ? undefined
      : [...everyChangedPath(files), ...files.renamedFrom.values()]
  }
  return readBranchPaths(worktree, logWarn)
}

function flatHealthPaths(worktree: string): readonly string[] {
  const health = readHealthPaths(worktree)
  return health.kind === 'paths' ? health.paths : []
}

type ServeOutcome =
  | {
      readonly kind: 'served'
      readonly server: Record<string, unknown>
    }
  | { readonly kind: 'refused'; readonly exit: number }

/**
 * Starts the pass's server on the copy and checks one page loads, so no refusal leaves a server running. The offset
 * is read from the worktree even when a pinned checkout runs the server, since the checkout's path derives another.
 */
async function servePass(
  worktree: string,
  copyRoot: string,
  config: PreviewConfig,
  app: PreviewTarget | undefined,
  fail: (
    reason: DriveCopyRefusal,
    message: string,
    extra: Record<string, unknown>,
  ) => number,
  checkout: string | undefined,
): Promise<ServeOutcome> {
  const refused = (
    reason: DriveCopyRefusal,
    message: string,
    extra: Record<string, unknown>,
  ): ServeOutcome => ({
    kind: 'refused',
    exit: fail(reason, message, extra),
  })

  const offset = await readWorktreeOffset(worktree)
  if (offset.kind === 'refused') {
    logWarn(offset.detail)
    return refused('serve-failed', DRIVE_COPY_REFUSALS['serve-failed'], {
      serve: { cause: 'offset', exit: null, output: [offset.detail] },
    })
  }
  logStep('Serve')
  const started = await startPassPreview({
    worktree,
    copyRoot,
    serve: config.serve ?? [],
    env: config.env,
    basePort: config.port ?? 0,
    worktreeOffset: offset.value,
    ...(app === undefined ? {} : { folder: app.root }),
    ...(checkout === undefined ? {} : { checkout }),
  })
  if (started.kind === 'failed') {
    logWarn(started.detail)
    for (const line of started.output) logWarn(line)
    return refused('serve-failed', DRIVE_COPY_REFUSALS['serve-failed'], {
      serve: {
        cause: started.cause,
        exit: started.exit,
        output: started.output,
      },
    })
  }

  const { url, port, pid, log } = started.server
  const stale = await checkPassPage(
    url,
    app === undefined ? flatHealthPaths(worktree) : app.health,
  )
  if (stale !== undefined) {
    const ended = await stopPassPreview(copyRoot)
    logWarn(
      `${stale.path} on ${url} ${stale.status === null ? 'gave no answer' : `answered ${stale.status}`}.`,
    )
    return refused('preview-stale', DRIVE_COPY_REFUSALS['preview-stale'], {
      ...stale,
      url,
      stopped: ended.kind !== 'failed',
    })
  }
  logInfo(`Serving the copy on ${url}, pid ${pid}.`)
  return { kind: 'served', server: { url, port, pid, log } }
}
