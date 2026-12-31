import { resolve } from 'node:path'
import type { Command } from 'commander'
import { intro, logInfo, logStep, logWarn, outro } from '@/cli/ui'
import { readVettedHead } from '@/commands/pr/prove'
import {
  parsePullNumber,
  type ReadOptions,
  refusePull,
  refuseWith,
} from '@/commands/pr/pull'
import { INSTALL_TIMEOUT_MS } from '@/pr/drive-copy'
import {
  makeReviewCopy,
  removeReviewCopies,
  type ReviewCopyRun,
} from '@/pr/review-copy'

const REFUSALS = {
  'checkout-failed':
    "No checkout of the pull request's head could be added, so there is no copy.",
  'install-failed': `The install in the copy failed or ran past ${INSTALL_TIMEOUT_MS / 1000} seconds, so the copy was removed.`,
  'remove-failed': 'A copy could not be removed, so its folder is still there.',
} as const

interface ReviewCopyOptions extends ReadOptions {
  readonly head?: string
  readonly remove?: boolean
}

export function registerReviewCopy(pr: Command): void {
  pr.command('review-copy')
    .description(
      "Make a throwaway checkout of the head, installed, where a call to the project's own command reaches the head's copy",
    )
    .argument('<number>', 'Pull request whose head to copy')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--head <sha>',
      'Copy only this commit, the one a person read, refusing when a push moved past it',
    )
    .option('--remove', 'Remove the copy an earlier run made, and make none')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        "For a code reviewer settling a finding by running it. The reviewer's own",
        'checkout is never read or touched, and the copy is theirs to remove.',
        '',
        'The verb makes one temp folder outside the repository, holding:',
        '',
        '  canon-pass-*/       `checkout`, a detached checkout of the head',
        '  scratch/            empty, for test repositories',
        "  node_modules/.bin/  `bin`, a link to each command the head's",
        '                      `package.json` declares under "bin"',
        '',
        'A tool such as lint-staged looks for a command in each',
        '`node_modules/.bin` from its working folder up, then beside Node, and',
        'only then on PATH. An installed copy of the project beside Node wins',
        'over any PATH entry, so work inside `scratch` or `checkout`, where that',
        'search meets `bin` first. For a plain call from a shell, put `bin` first',
        'on PATH too.',
        '',
        '`checkout` is a linked worktree of the repository, so run only the',
        "project's tests there. Another command run in it can write to the real",
        'repository, its shared git settings included. Run those in a repository',
        'made in `scratch`.',
        '',
        'It installs with the `install` the head declares under [preview] or',
        '[prove] in `canon/config/app.toml`, and otherwise with the locked install',
        'of the lockfile it holds, being bun, pnpm, yarn, npm, or uv. A head with',
        `neither is copied with nothing installed. An install has ${INSTALL_TIMEOUT_MS / 1000} seconds.`,
        '',
        'The copy stays at the head it was made from, which `head` names, when a',
        'push lands later. A second run for the same number replaces it.',
        '',
        "The install and whatever you run are the pull request's own code, run on",
        "this machine with this account's access. An author who is no owner,",
        'member, or collaborator of the repository is refused until a person reads',
        'the change and `--head` names the full commit they read. Given `--head`,',
        'the verb copies that commit or nothing, whoever wrote it.',
        '',
        'Read `reason` on the JSON record:',
        '  ok       the copy is ready, with `head`, `folder`, `checkout`,',
        '           `scratch`, `bin`, and `replaced`, the folders of earlier copies',
        '           it removed',
        '           `commands` lists the names `bin` provides, and `missing` the',
        '           names declared with no file in the checkout, such as a built',
        '           one. A call to a missing name reaches an installed copy',
        '           `install` is the argv that ran, or null when none did',
        '           `left` lists earlier copies it could not remove, as `{ path,',
        '           detail }` rows, and is absent when there are none',
        '  removed  --remove cleared the folders in `removed`',
        '  no-copy  --remove found no copy for this number',
        '',
        'Refusals, read off `reason`:',
        '  bad-head         --head is not a full commit',
        '  unread-author    an outside author, and no --head, with `head` naming',
        '                   the commit to read',
        '  head-moved       the pull request sits at `head` and --head named',
        '                   another, given back as `read`',
        '  checkout-failed  the head is not local and fetching `refs/pull/<number>/head`',
        '                   from origin did not bring it, or git could not add the checkout, with the',
        '                   last lines of `output`',
        '  install-failed   the install exited non-zero, ran past its limit, or',
        '                   never started, with `run` as `{ command, exit,',
        '                   timedOut, output }`, and `error` on one that never',
        '                   started. Nothing is left behind',
        '  remove-failed    --remove left a folder, named with its cause under',
        '                   `left`, beside what it did clear under `removed`',
        '  no-object-head   the pull request object reported no head commit',
        '  gh-failed, gh-missing, rate-limited, bad-input (a number that is not a',
        '  positive whole number), no-pull (a number naming no pull request)',
        '',
        'Exit codes:',
        '  0  ok, removed, or no-copy',
        '  1  refused, with the reason in the JSON record',
        '',
        'Examples:',
        '  canon pr review-copy 1341 --json',
        '  canon pr review-copy 1341 --head <sha> --json',
        '  canon pr review-copy 1341 --remove',
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: ReviewCopyOptions) => {
      const root = resolve(opts.root ?? process.cwd())
      intro('canon pr review-copy')
      process.exitCode = opts.remove
        ? await runRemove(root, number, opts.json ?? false)
        : await runMake(root, number, opts)
    })
}

async function runMake(
  root: string,
  number: string,
  opts: ReviewCopyOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const vetted = await readVettedHead(root, number, opts.head, emitJson)
  if (vetted.kind === 'refused') return vetted.exit
  const { head } = vetted
  const pull = Number(number)

  const earlier = await removeReviewCopies(root, pull)
  for (const { path, detail } of earlier.left) logWarn(`${path}: ${detail}`)

  logStep('Copy')
  logInfo(`Checking out and installing ${head}.`)
  const made = await makeReviewCopy({
    repo: root,
    number: pull,
    commit: head,
  })
  if (made.kind === 'failed') {
    return refuseFailed(made, { number: pull, head }, emitJson, root)
  }

  const { copy } = made
  logInfo(`Checkout: ${copy.checkout}`)
  logInfo(`Scratch: ${copy.scratch}`)
  logInfo(`First on PATH: ${copy.bin}`)
  if (copy.install === undefined) {
    logWarn(
      'Nothing was installed, since the head names no install or lockfile.',
    )
  }
  if (copy.missing.length > 0) {
    logWarn(
      `Not in the checkout, so a call reaches an installed copy: ${copy.missing.join(', ')}`,
    )
  }
  outro()
  emit(emitJson, {
    root,
    reason: 'ok',
    number: pull,
    head,
    ...copy,
    install: copy.install ?? null,
    replaced: earlier.removed,
    ...(earlier.left.length === 0 ? {} : { left: earlier.left }),
  })
  return 0
}

async function runRemove(
  root: string,
  number: string,
  emitJson: boolean,
): Promise<number> {
  const parsed = parsePullNumber(number)
  if (parsed.kind === 'refused') return refusePull(parsed, emitJson, root)
  const pull = Number(number)

  const { removed, left } = await removeReviewCopies(root, pull)
  if (left.length > 0) {
    for (const { path, detail } of left) logWarn(`${path}: ${detail}`)
    return refuseWith(
      'remove-failed',
      REFUSALS['remove-failed'],
      emitJson,
      root,
      { number: pull, removed, left },
    )
  }
  logStep('Remove')
  if (removed.length === 0) logInfo('No copy to remove.')
  for (const folder of removed) logInfo(`Removed ${folder}.`)
  outro()
  emit(emitJson, {
    root,
    reason: removed.length === 0 ? 'no-copy' : 'removed',
    number: pull,
    removed,
  })
  return 0
}

function refuseFailed(
  made: Extract<ReviewCopyRun, { kind: 'failed' }>,
  common: Record<string, unknown>,
  emitJson: boolean,
  root: string,
): number {
  logWarn(made.detail)
  if (made.cause === 'checkout') {
    return refuseWith(
      'checkout-failed',
      REFUSALS['checkout-failed'],
      emitJson,
      root,
      { ...common, output: made.output },
    )
  }
  const { exit, timedOut, stderr, error } = made.run
  for (const line of stderr) logWarn(line)
  return refuseWith(
    'install-failed',
    REFUSALS['install-failed'],
    emitJson,
    root,
    {
      ...common,
      run: {
        command: made.install ?? [],
        exit,
        timedOut,
        output: stderr,
        ...(error === undefined ? {} : { error }),
      },
    },
  )
}

function emit(emitJson: boolean, record: Record<string, unknown>): void {
  if (emitJson) process.stdout.write(`${JSON.stringify(record)}\n`)
}
