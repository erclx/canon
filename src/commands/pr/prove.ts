import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Command } from 'commander'
import { mainWorktreeRoot } from '@/git/worktree'
import { INSTALL_TIMEOUT_MS } from '@/pr/drive-copy'
import {
  makeProofReel,
  type Proof,
  prove,
  PROVE_TIMEOUT_MS,
  type ProofFiles,
  type ProofRun,
} from '@/pr/prove'
import { intro, logInfo, logStep, logWarn, outro, plural } from '@/cli/ui'
import {
  PULL_REFUSALS,
  ReadOptions,
  readPull,
  refusePull,
  refuseWith,
} from '@/commands/pr/pull'

type ProveRefusal =
  | 'bad-head'
  | 'unread-author'
  | 'head-moved'
  | 'checkout-failed'
  | 'install-failed'
  | 'run-failed'
  | 'run-timed-out'
  | 'no-proof'
  | 'interrupted'

const PROVE_REFUSALS: Record<ProveRefusal, string> = {
  'bad-head':
    '--head takes the full commit a person read, since another commit can be made to match a short one.',
  'unread-author':
    'The author is no owner, member, or collaborator here, so nothing was run. Have a person read the change, then name the commit they read with --head.',
  'head-moved':
    'The pull request no longer sits at the commit --head names, so nothing was run. Have a person read the new head.',
  'checkout-failed':
    "No checkout of the pull request's head could be added, so nothing was run.",
  'install-failed': `The install in the clean checkout failed or ran past ${INSTALL_TIMEOUT_MS / 1000} seconds, so the command was never run.`,
  'run-failed':
    'The proof command failed, so what it left proves nothing about the head.',
  'run-timed-out': `The proof command ran past ${PROVE_TIMEOUT_MS / 1000} seconds and was stopped, which says nothing about whether it would have passed.`,
  'no-proof':
    'The proof command exited 0 and wrote no file its pictures or clips globs match, so there is nothing to judge.',
  interrupted: 'The run was interrupted, so it proves nothing.',
}

/** Where a run's proof lands under the main worktree, one fresh folder per run. */
const PROVE_SCRATCH = join('.canon', 'tmp', 'pr', 'prove')

const SHORT_HEAD_LENGTH = 7

/** A whole commit name, in SHA-1 or SHA-256. */
const FULL_HEAD = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** The authors GitHub lets push here, whose code this machine may run unread. */
const PUSHERS: ReadonlySet<string | undefined> = new Set([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
])

interface ProveOptions extends ReadOptions {
  readonly head?: string
}

export function registerProve(pr: Command): void {
  pr.command('prove')
    .description(
      "Run the project's own proof command on a clean checkout of the head, and hand back the pictures and clip it left",
    )
    .argument('<number>', 'Pull request whose head to prove')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--head <sha>',
      'Run only this commit, the one a person read, refusing when a push moved past it',
    )
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'For an app no browser opens, such as an editor extension. The project',
        'names a command that starts the real app, uses it, and leaves pictures',
        'and a clip, under [prove] in `canon/config/app.toml`:',
        '',
        '  [prove]',
        '  run = ["<argv>"]',
        '  install = ["<argv>"]',
        '  pictures = ["<glob>"]',
        '  clips = ["<glob>"]',
        '',
        '`run` is required, and so is one of `pictures` or `clips`. Each command',
        'is an argv list spawned with no shell, and each glob is relative to the',
        'repository root.',
        '',
        "The verb adds a detached checkout of the pull request's head in a fresh",
        'temp folder, reads the table there, runs `install` under a',
        `${INSTALL_TIMEOUT_MS / 1000} second limit and \`run\` under a ${PROVE_TIMEOUT_MS / 1000} second one, and removes the`,
        "checkout on every path out. No local worktree is read, so the builder's",
        'uncommitted files never reach a proof, and a push during the run changes',
        'nothing. `head` names the commit that ran.',
        '',
        "The command is the pull request's own code, run on this machine with this",
        "account's access. An author who is no owner, member, or collaborator",
        'of the repository is refused until a person reads the change and',
        '`--head` names the full commit they read. Given `--head`, the verb runs',
        'that commit or nothing, whoever wrote it.',
        '',
        'Only a file the run wrote is collected. A committed picture it left',
        'alone, a file the install wrote, an empty file, and a link are left out.',
        'Whatever the command left running in its own process group is ended',
        'before the files are read. An app that detached into another group is',
        'ended when the verb stops the command, and stays up when the command',
        'exits first, so close it from the command.',
        '',
        'The first clip, by path, becomes `reel`, an animated WebP `canon pr',
        'frames --reel` posts. That push scans the text a reel shows for this',
        "machine's home folder, user name, and jobs folder, and refuses a reel",
        'with no text recorded. canon cannot read text out of a clip it did not',
        'film, so the command writes it beside the clip as `<clip>.txt`, one',
        'string per line. `postable` reads false without that file, and the reel',
        'can then be judged and never posted.',
        '',
        'Read `reason` on the JSON record:',
        '  ok         the command passed and left a proof, with `head`, `run` as',
        '             `{ command, exit, timedOut, output }`, `folder`, and',
        '             `pictures` and `clips` as `{ name, path }` rows sorted by',
        '             name, `path` being a copy that outlives the checkout.',
        '             `output` holds the last 20 lines, and `output.log` in',
        '             `folder` holds them all',
        '             It carries `reel` as `{ path, clip, bytes, lossless,',
        '             postable }`, or `reelSkip` as `{ reason, message }`, being',
        '             no-clip, ffmpeg-missing, or reel-failed',
        '             `passedOver` lists `preview` when the head declares that',
        '             table too, since the command is used in its place',
        '  no-config  the head declares no [prove] table, so nothing was run',
        '',
        'Refusals, read off `reason`:',
        '  bad-head         --head is not a full commit',
        '  unread-author    an outside author, and no --head, with `head` naming',
        '                   the commit to read',
        '  head-moved       the pull request sits at `head` and --head named',
        '                   another, given back as `read`',
        '  bad-config       [prove] does not parse, `run` or `install` is not a',
        '                   list opening on a command, or no glob is named',
        '  unsafe-path      a glob is absolute or climbs with `..`',
        '  checkout-failed  the head is not local and fetching its branch did not',
        '                   bring it, or git could not add the checkout, with the',
        '                   last lines of `output`',
        '  install-failed   the install exited non-zero, ran past its limit, or',
        '                   never started, with `run` as above',
        '  run-failed       the command exited non-zero, ended on a signal, or',
        '                   never started, with `run`, and with `error` in it on',
        '                   a command that never started. `pictures` and `clips`',
        '                   list what it left, to debug from and never to judge',
        '  run-timed-out    the command ran past its limit and was stopped, with',
        '                   the same fields',
        '  no-proof         the command exited 0 and wrote nothing a glob matches',
        '  interrupted      a signal ended this verb, after its cleanup',
        '  no-object-head   the pull request object reported no head commit',
        '  gh-failed, gh-missing, rate-limited, bad-input (a number that is not a',
        '  positive whole number), no-pull (a number naming no pull request)',
        '',
        'A record carries `checkout` as `{ path, removed: false, detail }` only',
        'when the checkout could not be removed.',
        '',
        'Exit codes:',
        '  0  ok or no-config',
        '  1  refused, with the reason in the JSON record',
        '',
        'Examples:',
        '  canon pr prove 1341',
        '  canon pr prove 1341 --json',
        '  canon pr prove 1341 --head <sha>',
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: ProveOptions) => {
      process.exitCode = await runProve(number, opts)
    })
}

export type VettedHead =
  | { readonly kind: 'read'; readonly branch: string; readonly head: string }
  | { readonly kind: 'refused'; readonly exit: number }

/**
 * Reads the head of a pull request whose code this machine is about to run, and
 * reports a refusal itself. An outside author's head passes only when `read`,
 * the commit a person read, names it.
 */
export async function readVettedHead(
  root: string,
  number: string,
  read: string | undefined,
  emitJson: boolean,
): Promise<VettedHead> {
  const refused = (exit: number): VettedHead => ({ kind: 'refused', exit })
  if (read !== undefined && !FULL_HEAD.test(read)) {
    return refused(
      refuseWith('bad-head', PROVE_REFUSALS['bad-head'], emitJson, root),
    )
  }
  if (Bun.which('gh') === null) {
    return refused(refusePull({ reason: 'gh-missing' }, emitJson, root))
  }
  const pull = await readPull(root, number)
  if (pull.kind === 'refused') {
    return refused(refusePull(pull, emitJson, root))
  }
  const branch = pull.row.head?.ref ?? ''
  const head = pull.row.head?.sha ?? ''
  if (head === '') {
    return refused(
      refuseWith(
        'no-object-head',
        PULL_REFUSALS['no-object-head'],
        emitJson,
        root,
      ),
    )
  }
  if (read !== undefined && read !== head) {
    return refused(
      refuseWith(
        'head-moved',
        `${PROVE_REFUSALS['head-moved']} It is ${head}.`,
        emitJson,
        root,
        { number: Number(number), head, read },
      ),
    )
  }
  if (read === undefined && !PUSHERS.has(pull.row.author_association)) {
    return refused(
      refuseWith(
        'unread-author',
        `${PROVE_REFUSALS['unread-author']} The head is ${head}.`,
        emitJson,
        root,
        { number: Number(number), head },
      ),
    )
  }
  return { kind: 'read', branch, head }
}

async function runProve(number: string, opts: ProveOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr prove')

  const vetted = await readVettedHead(root, number, opts.head, emitJson)
  if (vetted.kind === 'refused') return vetted.exit
  const { branch, head } = vetted

  const scratch = join(await mainWorktreeRoot(root), PROVE_SCRATCH, number)
  mkdirSync(scratch, { recursive: true })
  const folder = mkdtempSync(
    join(scratch, `${head.slice(0, SHORT_HEAD_LENGTH)}-`),
  )
  logStep('Prove')
  logInfo(`Running on ${head}, with its output in ${folder}.`)

  const proof = await untilSignalled((signal) =>
    prove({ repo: root, branch, commit: head, out: folder, signal }),
  )
  if (!('run' in proof)) rmSync(folder, { recursive: true, force: true })
  if (proof.leftover !== undefined) logWarn(proof.leftover.detail)

  const common = {
    number: Number(number),
    head,
    ...(proof.leftover === undefined
      ? {}
      : { checkout: { ...proof.leftover, removed: false } }),
  }
  const refuse = (
    reason: ProveRefusal | 'bad-config' | 'unsafe-path',
    message: string,
    extra: Record<string, unknown> = {},
  ) => refuseWith(reason, message, emitJson, root, { ...common, ...extra })
  const emit = (record: Record<string, unknown>) => {
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ root, ...common, ...record })}\n`,
      )
    }
  }

  if (proof.kind === 'absent') {
    logInfo('The head declares no [prove] table, so nothing was run.')
    outro()
    emit({ reason: 'no-config' })
    return 0
  }
  if (proof.kind === 'refused') return refuse(proof.reason, proof.detail)
  if (proof.kind === 'interrupted') {
    return refuse('interrupted', PROVE_REFUSALS.interrupted)
  }
  if (proof.kind === 'no-checkout') {
    logWarn(proof.detail)
    return refuse('checkout-failed', PROVE_REFUSALS['checkout-failed'], {
      output: proof.output,
    })
  }

  if (proof.kind !== 'proved') {
    const reason = refusalOf(proof)
    for (const line of proof.run.output) logWarn(line)
    return refuse(reason, describeRefusal(reason, proof.run), {
      folder,
      run: runRecord(
        proof.kind === 'failed' && proof.stage === 'install'
          ? (proof.config.install ?? [])
          : proof.config.run,
        proof.run,
      ),
      ...('pictures' in proof ? filesRecord(proof) : {}),
    })
  }

  const reel = await makeProofReel(proof.clips, folder)
  logInfo(
    `${plural(proof.pictures.length, 'picture')} and ${plural(proof.clips.length, 'clip')} in ${folder}.`,
  )
  if (reel.kind === 'skipped') logWarn(`No reel: ${reel.message}`)
  if (reel.kind === 'made' && !reel.postable) {
    logWarn(
      `The reel cannot be posted, since the command left no ${proof.clips[0]?.name}.txt saying what it shows.`,
    )
  }
  if (proof.hasPreview) {
    logInfo('The head declares [preview] too, which the command stands in for.')
  }
  outro()
  emit({
    reason: 'ok',
    folder,
    run: runRecord(proof.config.run, proof.run),
    ...filesRecord(proof),
    ...(reel.kind === 'made'
      ? {
          reel: {
            path: reel.path,
            clip: proof.clips[0]?.name,
            bytes: reel.bytes,
            lossless: reel.lossless,
            postable: reel.postable,
          },
        }
      : { reelSkip: { reason: reel.reason, message: reel.message } }),
    ...(proof.hasPreview ? { passedOver: ['preview'] } : {}),
  })
  return 0
}

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const

/** Runs `work` with a signal to this process aborting it, so an interrupted run still cleans up. */
async function untilSignalled<T>(
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  const stop = () => controller.abort()
  for (const signal of SIGNALS) process.on(signal, stop)
  try {
    return await work(controller.signal)
  } finally {
    for (const signal of SIGNALS) process.off(signal, stop)
  }
}

function refusalOf(
  proof: Extract<Proof, { kind: 'failed' | 'empty' }>,
): ProveRefusal {
  if (proof.kind === 'empty') return 'no-proof'
  if (proof.stage === 'install') return 'install-failed'
  return proof.run.timedOut ? 'run-timed-out' : 'run-failed'
}

function describeRefusal(reason: ProveRefusal, run: ProofRun): string {
  return run.error === undefined
    ? PROVE_REFUSALS[reason]
    : `${PROVE_REFUSALS[reason]} It could not start: ${run.error}`
}

function runRecord(
  command: readonly string[],
  run: ProofRun,
): Record<string, unknown> {
  return { command, ...run }
}

function filesRecord(files: ProofFiles): Record<string, unknown> {
  const rows = (each: ProofFiles['pictures']) =>
    each.map(({ name, path }) => ({ name, path }))
  return { pictures: rows(files.pictures), clips: rows(files.clips) }
}
