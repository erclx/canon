import { setTimeout as sleep } from 'node:timers/promises'
import type { Command } from 'commander'
import { execa } from 'execa'
import { findCheckoutMismatch, PROJECT_ROOT } from '@/roots/project'
import {
  frameError,
  intro,
  logInfo,
  logStep,
  logWarn,
  outro,
  select,
} from '@/cli/ui'
import { compareVersions, parseVersion } from '@/version/compare'
import { readInstalled, UNKNOWN_LABEL } from '@/version/installed'
import { detectManager, installCommand, type Manager } from '@/version/manager'
import {
  describeSkew,
  latestOf,
  readSkew,
  type SkewReport,
} from '@/version/skew'

/** The waits between tries, since npm can list a release about a minute before its tarball answers. */
const RETRY_WAITS_MS = [15_000, 30_000, 45_000]

interface UpgradeOptions {
  readonly json?: boolean
}

interface UpgradeRecord {
  readonly root: string
  readonly manager?: string
  readonly command?: string
  readonly before: string
  readonly after?: string
  readonly latest?: string
  /** The version of the checkout at cwd, present only on `pending`. */
  readonly checkout?: string
  readonly state: 'upgraded' | 'current' | 'pending' | 'cancelled' | 'refused'
  readonly reason?: string
  /**
   * One rendered line for a caller that reports the outcome without parsing the
   * record, such as the base stack's post-merge hook. `current` reuses
   * `describeSkew` verbatim so its wording never drifts from `canon sync --check`.
   */
  readonly message: string
}

export function register(program: Command): void {
  program
    .command('upgrade')
    .description(
      'Reinstall the CLI globally with whichever package manager installed it',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  the binary is current, the reinstall completed, or it was cancelled',
        '  1  refused or the reinstall failed, with the reason on stderr',
        '',
        'A failed reinstall of a version the registry lists is tried up to 4 times',
        'over about 90 seconds, since npm can list a release before it serves it.',
        'Each retry is reported on stderr.',
        '',
        'The package manager is read off the install path rather than guessed',
        'from PATH, and named before anything runs. A source checkout matches no',
        'install tree and is refused rather than reinstalled over.',
        '',
        'Examples:',
        '  canon upgrade',
        '  canon upgrade --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: UpgradeOptions) => {
      process.exitCode = await runUpgrade(opts)
    })
}

/**
 * Detection runs before the registry lookup so the one case that cannot upgrade
 * at all, a source checkout, refuses without waiting on a network call whose
 * answer it would then discard.
 */
async function runUpgrade(opts: UpgradeOptions): Promise<number> {
  const installed = readInstalled()
  const before = installed.version ?? UNKNOWN_LABEL

  intro('canon upgrade')
  logStep('Installed')
  logInfo(`${installed.name ?? UNKNOWN_LABEL} ${before}`)
  logInfo(PROJECT_ROOT)

  const manager = detectManager(PROJECT_ROOT)
  if (manager === undefined) {
    return refuse(
      opts,
      before,
      `No package manager owns ${PROJECT_ROOT}. A source checkout is upgraded by pulling, not by reinstalling over it.`,
    )
  }

  // A manifest with no `name` would install whatever the placeholder names.
  if (installed.name === undefined) {
    return refuse(
      opts,
      before,
      `No package name in ${PROJECT_ROOT}/package.json, so there is nothing safe to reinstall. Repair the manifest, or reinstall by name yourself.`,
      manager,
    )
  }

  logStep('Detected')
  logInfo(`${manager.id}, from the \`${manager.evidence}\` path segment`)

  const skew = await readSkew({ installed })
  logStep('Published')
  logInfo(describeSkew(skew))

  const checkout = readCheckoutVersion()
  const latest = latestOf(skew)
  // Pinned to what the lookup read, since `@latest` resolves through the manager's own manifest cache.
  const command = installCommand(manager.id, installed.name, latest)
  logInfo(command.join(' '))

  if (skew.state === 'current') {
    const note = pendingNote(latest, checkout)
    if (note !== undefined && checkout !== undefined) {
      logWarn(note)
      outro()
      emit(opts, {
        ...base(before, manager, command, skew),
        after: before,
        checkout,
        state: 'pending',
        message: `CLI stays at ${before}. ${note}`,
      })
      return 0
    }

    outro()
    emit(opts, {
      ...base(before, manager, command, skew),
      after: before,
      state: 'current',
      message: describeSkew(skew),
    })
    return 0
  }

  return await applyUpgrade(opts, before, skew, manager, command, checkout)
}

/**
 * Runs the reinstall and reads the version back off disk rather than trusting
 * the manager's report, since one exits zero on a no-op. An `unknown` skew
 * reaches here, since the operator asked for the reinstall regardless.
 */
async function applyUpgrade(
  opts: UpgradeOptions,
  before: string,
  skew: SkewReport,
  manager: Manager,
  command: readonly string[],
  checkout: string | undefined,
): Promise<number> {
  const proceed = await select({
    message: `Run \`${command.join(' ')}\`?`,
    options: [
      { value: true, label: 'Upgrade' },
      { value: false, label: 'Cancel' },
    ],
    nonInteractiveDefault: true,
  })

  if (!proceed) {
    logWarn('Cancelled')
    outro()
    emit(opts, {
      ...base(before, manager, command, skew),
      state: 'cancelled',
      message: `Cancelled. ${describeSkew(skew)}`,
    })
    return 0
  }

  logStep('Upgrading')
  const [bin, ...args] = command
  // The manager's progress goes to stderr, since stdout would precede and break the JSON record.
  const result = await installWithRetry({
    isListed: latestOf(skew) !== undefined,
    run: async () => {
      const { exitCode } = await execa(bin, args, {
        reject: false,
        stdin: 'inherit',
        stdout: process.stderr,
        stderr: 'inherit',
      })
      return exitCode
    },
    wait: (ms) => sleep(ms),
  })

  if (result.exitCode !== 0) {
    return refuse(
      opts,
      before,
      installFailure({
        ...result,
        command: command.join(' '),
        before,
        target: latestOf(skew) ?? UNKNOWN_LABEL,
      }),
      manager,
    )
  }

  const after = readInstalled().version ?? UNKNOWN_LABEL
  const shortfall = readbackShortfall(before, latestOf(skew), after)
  if (shortfall !== undefined) {
    return refuse(
      opts,
      before,
      `${shortfall} Run \`${command.join(' ')}\` yourself to read what it reported.`,
      manager,
    )
  }

  logStep('Installed')
  logInfo(after === before ? `${after}, unchanged` : `${before} to ${after}`)
  outro()

  emit(opts, {
    ...base(before, manager, command, skew),
    after,
    state: 'upgraded',
    message: [upgradedMessage(before, after), pendingNote(after, checkout)]
      .filter((part) => part !== undefined)
      .join(' '),
  })
  return 0
}

interface InstallResult {
  /** Undefined when the manager never ran or a signal ended it. */
  readonly exitCode: number | undefined
  readonly tries: number
}

/**
 * Runs the install until it exits zero or the waits run out. The manager's output goes to the
 * terminal unread, so any failed exit retries, and only a version the registry listed can be
 * one it has yet to serve.
 */
export async function installWithRetry(install: {
  readonly isListed: boolean
  readonly run: () => Promise<number | undefined>
  readonly wait: (ms: number) => Promise<void>
}): Promise<InstallResult> {
  const waits = install.isListed ? RETRY_WAITS_MS : []
  let exitCode = await install.run()
  let tries = 1

  for (const ms of waits) {
    if (exitCode === 0) break
    logWarn(
      `Try ${tries} of ${waits.length + 1} exited ${exitCode}. npm may not serve the release yet, so trying again in ${ms / 1000} seconds.`,
    )
    await install.wait(ms)
    exitCode = await install.run()
    tries += 1
  }

  return { exitCode, tries }
}

/** A hook reads this line by pattern, so the try count follows the versions rather than leading. */
export function installFailure(
  failure: InstallResult & {
    readonly command: string
    readonly before: string
    readonly target: string
  },
): string {
  const { command, exitCode, before, target, tries } = failure
  const count = tries === 1 ? '' : ` after ${tries} tries`
  return `\`${command}\` exited ${exitCode} moving from ${before} to ${target}${count}. Run it yourself to read what it reported.`
}

/**
 * The version of the checkout the caller stands in, read off cwd rather than
 * `PROJECT_ROOT`, the installed package a bare `canon` resolves to. A target
 * sits in no canon checkout, so this reads nothing there.
 */
function readCheckoutVersion(): string | undefined {
  const dir = findCheckoutMismatch(process.cwd())
  return dir === undefined ? undefined : readInstalled(dir).version
}

/**
 * The clause a caller appends when the checkout carries a release npm does not
 * serve yet, since a pull lands the release commit before the publish finishes.
 * The wording names the served version rather than promising a publish.
 */
export function pendingNote(
  served: string | undefined,
  checkout: string | undefined,
): string | undefined {
  if (served === undefined || checkout === undefined) return undefined

  const local = parseVersion(checkout)
  const published = parseVersion(served)
  if (local === undefined || published === undefined) return undefined
  if (compareVersions(local, published) <= 0) return undefined

  return `The checkout is at ${checkout} and npm serves ${served}.`
}

/**
 * Why a reinstall that exited zero still failed, since a manager reading a stale manifest cache
 * exits zero on the old version. No target, or a readback that does not parse, reports nothing.
 */
export function readbackShortfall(
  before: string,
  target: string | undefined,
  after: string,
): string | undefined {
  if (target === undefined) return undefined

  const installed = parseVersion(after)
  const served = parseVersion(target)
  if (installed === undefined || served === undefined) return undefined
  if (compareVersions(installed, served) >= 0) return undefined

  return `The reinstall exited 0 but left ${after} installed, below the ${target} npm serves, moving from ${before}.`
}

export function upgradedMessage(before: string, after: string): string {
  return after === before
    ? `CLI reinstalled ${after}, unchanged.`
    : `CLI upgraded ${before} to ${after}.`
}

function base(
  before: string,
  manager: Manager,
  command: readonly string[],
  skew: SkewReport,
): Omit<UpgradeRecord, 'state' | 'message'> {
  const latest = latestOf(skew)

  return {
    root: PROJECT_ROOT,
    manager: manager.id,
    command: command.join(' '),
    before,
    ...(latest === undefined ? {} : { latest }),
  }
}

function refuse(
  opts: UpgradeOptions,
  before: string,
  reason: string,
  manager?: Manager,
): number {
  outro()
  frameError(reason)
  emit(opts, {
    root: PROJECT_ROOT,
    ...(manager === undefined ? {} : { manager: manager.id }),
    before,
    state: 'refused',
    reason,
    message: reason,
  })
  return 1
}

function emit(opts: UpgradeOptions, record: UpgradeRecord): void {
  if (opts.json !== true) return
  process.stdout.write(
    `${JSON.stringify({ ...record, message: singleLine(record.message) })}\n`,
  )
}

/**
 * `message` is the one field carrying arbitrary text, and a hook reads it with
 * a pattern rather than a parser, so an escaped `\"` truncates the line it
 * prints. Swapping the quote for an apostrophe here spares every emitter.
 */
export function singleLine(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/"/g, "'")
}
