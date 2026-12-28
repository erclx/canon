import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Command } from 'commander'
import { execa } from 'execa'
import { listPluginInstalls } from '@/claude/plugin-installed'
import {
  matchInstall,
  type PluginInstall,
  readPluginName,
  siblingInstalls,
  updatedMessage,
} from '@/claude/plugin-update'
import { singleLine } from '@/commands/upgrade'
import { gitEnv } from '@/git/env'
import { checkoutMismatchWarning, PROJECT_ROOT } from '@/roots/project'
import { frameError, intro, logInfo, logStep, logWarn, outro } from '@/cli/ui'

const PLUGIN_MANIFEST = join('claude', '.claude-plugin', 'plugin.json')

/**
 * `claude plugin update` fetches a marketplace archive over the network, so a
 * stalled fetch should not hang the caller, which is a git hook on the
 * ordinary path.
 */
const PLUGIN_UPDATE_TIMEOUT_MS = 60_000

interface PluginUpdateOptions {
  readonly json?: boolean
}

/**
 * `no-claude` and `no-plugin` are permanent on a machine without the plugin,
 * so the post-merge hook stays quiet on them as on `gh-missing` and
 * `no-repository`. Every other reason is a real defect and prints.
 */
type PluginUpdateReason =
  | 'no-claude'
  | 'no-manifest'
  | 'no-name'
  | 'list-failed'
  | 'no-plugin'
  | 'ambiguous'
  | 'update-failed'
  | 'after-list-failed'

interface PluginUpdateRecord {
  readonly root: string
  readonly id?: string
  readonly before?: string
  readonly after?: string
  readonly state: 'updated' | 'current' | 'refused'
  readonly reason?: PluginUpdateReason
  /** The other installed plugins of the same marketplace, present once an update ran. */
  readonly siblings?: readonly SiblingUpdate[]
  readonly message: string
}

/** What the update did to a plugin released beside this one, which never decides the exit. */
interface SiblingUpdate {
  readonly id: string
  readonly before: string
  /** Absent when the update failed or the version could not be read back. */
  readonly after?: string
  readonly state: 'updated' | 'current' | 'failed'
  readonly message: string
}

/** Registers `canon claude plugin-update` on the `claude` command. */
export function registerPluginUpdate(claude: Command): void {
  claude
    .command('plugin-update')
    .description(
      'Update the installed marketplace plugin cache to match this CLI',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Mechanics:',
        '  Reads the plugin name out of claude/.claude-plugin/plugin.json,',
        '  matches it against an installed row from `claude plugin list',
        '  --json` by id prefix (<name>@), then runs `claude plugin update',
        '  <id> -y`. There is no --json on the update call itself, so the',
        '  version is read back off `claude plugin list --json` again and',
        '  compared to what it was before.',
        '',
        '  Every other plugin installed from the same marketplace is then',
        '  updated the same way and listed as `siblings`, each',
        '  `{ id, before, after, state, message }`. One that fails warns and',
        '  reads `failed`, and the others still update.',
        '',
        'Exit codes:',
        '  0  current already, or the update ran, whatever a sibling did',
        '  1  refused, with the reason on stderr',
        '',
        'Examples:',
        '  canon claude plugin-update',
        '  canon claude plugin-update --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: PluginUpdateOptions) => {
      process.exitCode = await runPluginUpdate(opts)
    })
}

/**
 * Reads the version back off the installed list rather than trusting the
 * update's own report, since `claude plugin update` carries no `--json`.
 */
async function runPluginUpdate(opts: PluginUpdateOptions): Promise<number> {
  const mismatch = checkoutMismatchWarning(process.cwd())
  intro('canon claude plugin-update')
  if (mismatch !== undefined) logWarn(mismatch)

  const manifestPath = join(PROJECT_ROOT, PLUGIN_MANIFEST)
  let manifestText: string
  try {
    manifestText = await readFile(manifestPath, 'utf8')
  } catch {
    return refusePluginUpdate(
      opts,
      'no-manifest',
      `No manifest at ${manifestPath}, so there is no plugin name to update.`,
    )
  }

  const name = readPluginName(manifestText)
  if (name === undefined) {
    return refusePluginUpdate(
      opts,
      'no-name',
      `No name field in ${manifestPath}, so there is nothing to match against an installed plugin.`,
    )
  }

  logStep('Manifest')
  logInfo(`${name}, from ${manifestPath}`)

  const before = await listPluginInstalls()
  if (before.kind === 'missing') {
    return refusePluginUpdate(
      opts,
      'no-claude',
      'claude is not on PATH, so no installed plugin could be read.',
    )
  }
  if (before.kind === 'failed') {
    return refusePluginUpdate(
      opts,
      'list-failed',
      `\`claude plugin list --json\` failed. ${before.detail}`,
    )
  }

  const match = matchInstall(name, before.installs)
  if (match.kind === 'none') {
    return refusePluginUpdate(
      opts,
      'no-plugin',
      `No installed plugin carries the id prefix "${name}@". Install it with \`claude plugin install\` first.`,
    )
  }
  if (match.kind === 'many') {
    return refusePluginUpdate(
      opts,
      'ambiguous',
      `Multiple installed plugins share the name "${name}": ${match.installs
        .map((install) => install.id)
        .join(', ')}. Refusing rather than picking one.`,
    )
  }

  const { install } = match
  logStep('Installed')
  logInfo(`${install.id} ${install.version}`)

  logStep('Updating')
  const targets = [install, ...siblingInstalls(install, before.installs)]
  const failures = new Map<string, string>()
  // In turn, since each update rewrites the one installed list.
  for (const target of targets) {
    const failure = await updateInstall(target.id)
    if (failure !== undefined) failures.set(target.id, failure)
  }

  const after = await listPluginInstalls()
  const siblings = targets
    .slice(1)
    .map((sibling) => siblingUpdate(sibling, failures.get(sibling.id), after))

  const failure = failures.get(install.id)
  if (failure !== undefined) {
    return refusePluginUpdate(
      opts,
      'update-failed',
      failure,
      install.id,
      install.version,
      siblings,
    )
  }
  if (after.kind !== 'ok') {
    return refusePluginUpdate(
      opts,
      'after-list-failed',
      '`claude plugin update` ran, but `claude plugin list --json` failed to read the version back.',
      install.id,
      install.version,
      siblings,
    )
  }

  const afterVersion = versionOf(install, after.installs)

  logStep('Installed')
  logInfo(
    afterVersion === install.version
      ? `${afterVersion}, unchanged`
      : `${install.version} to ${afterVersion}`,
  )
  reportSiblings(siblings)
  outro()

  const failed = siblings.filter((sibling) => sibling.state === 'failed')
  emitPluginUpdate(opts, {
    root: PROJECT_ROOT,
    id: install.id,
    before: install.version,
    after: afterVersion,
    state: afterVersion === install.version ? 'current' : 'updated',
    siblings,
    message: [
      updatedMessage(install.version, afterVersion),
      ...failed.map((sibling) => `${sibling.id} did not update.`),
    ].join(' '),
  })
  return 0
}

/** Runs one plugin's update, answering why it failed or undefined when it ran. */
async function updateInstall(id: string): Promise<string | undefined> {
  const result = await execa('claude', ['plugin', 'update', id, '-y'], {
    reject: false,
    timeout: PLUGIN_UPDATE_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
  })
  return result.exitCode === 0
    ? undefined
    : `\`claude plugin update ${id} -y\` exited ${result.exitCode}. ${(result.stderr || result.stdout || '').trim()}`
}

/** The version a later list reads for an install, or the old one where the list lost it. */
function versionOf(
  install: PluginInstall,
  installs: readonly PluginInstall[],
): string {
  return (
    installs.find((row) => row.id === install.id)?.version ?? install.version
  )
}

function siblingUpdate(
  sibling: PluginInstall,
  failure: string | undefined,
  after: Awaited<ReturnType<typeof listPluginInstalls>>,
): SiblingUpdate {
  const base = { id: sibling.id, before: sibling.version }
  if (failure !== undefined) {
    return { ...base, state: 'failed', message: singleLine(failure) }
  }
  if (after.kind !== 'ok') {
    return {
      ...base,
      state: 'failed',
      message: 'The update ran, but its version could not be read back.',
    }
  }
  const version = versionOf(sibling, after.installs)
  return {
    ...base,
    after: version,
    state: version === sibling.version ? 'current' : 'updated',
    message: updatedMessage(sibling.version, version),
  }
}

function reportSiblings(siblings: readonly SiblingUpdate[]): void {
  if (siblings.length === 0) return
  logStep('Same marketplace')
  for (const { id, state, message } of siblings) {
    if (state === 'failed') logWarn(`${id}: ${message}`)
    else logInfo(`${id}: ${message}`)
  }
}

function refusePluginUpdate(
  opts: PluginUpdateOptions,
  reason: PluginUpdateReason,
  message: string,
  id?: string,
  before?: string,
  siblings: readonly SiblingUpdate[] = [],
): number {
  reportSiblings(siblings)
  outro()
  frameError(message)
  emitPluginUpdate(opts, {
    root: PROJECT_ROOT,
    ...(id === undefined ? {} : { id }),
    ...(before === undefined ? {} : { before }),
    state: 'refused',
    reason,
    ...(siblings.length === 0 ? {} : { siblings }),
    message,
  })
  return 1
}

function emitPluginUpdate(
  opts: PluginUpdateOptions,
  record: PluginUpdateRecord,
): void {
  if (opts.json !== true) return
  process.stdout.write(
    `${JSON.stringify({ ...record, message: singleLine(record.message) })}\n`,
  )
}
