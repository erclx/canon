import { execa } from 'execa'
import type { PluginInstall } from '@/claude/plugin-update'
import { gitEnv } from '@/git/env'
import { compareVersions, parseVersion } from '@/version/compare'

const PLUGIN_NAME = 'canon'

/** The first canon plugin release that runs the session checks a project once held as scripts. */
export const CHECKS_SINCE = '5.163.0'

/** A local cache read, not a network round trip, matching reclaim.ts's own bound for `claude agents --json`. */
const PLUGIN_LIST_TIMEOUT_MS = 10_000

export type ListInstallsResult =
  | { readonly kind: 'ok'; readonly installs: readonly PluginInstall[] }
  | { readonly kind: 'missing' }
  | { readonly kind: 'failed'; readonly detail: string }

/**
 * Reads the installed plugins from `cwd`, since a project's own settings turn a plugin on or off and
 * `enabled` answers for that folder alone. `missing` is a `claude` absent from PATH, which execa
 * reports as `ENOENT` on the result under `reject: false`.
 */
export async function listPluginInstalls(
  cwd: string = process.cwd(),
): Promise<ListInstallsResult> {
  const result = await execa('claude', ['plugin', 'list', '--json'], {
    cwd,
    reject: false,
    timeout: PLUGIN_LIST_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
  })

  if (result.code === 'ENOENT') return { kind: 'missing' }
  if (result.exitCode !== 0) {
    return { kind: 'failed', detail: (result.stderr || result.stdout).trim() }
  }

  const installs = parseInstalls(result.stdout)
  return installs === undefined
    ? {
        kind: 'failed',
        detail: '`claude plugin list --json` did not print a list of plugins.',
      }
    : { kind: 'ok', installs }
}

/** The rows of the printed list, or undefined where any is not a plugin row. */
function parseInstalls(text: string): readonly PluginInstall[] | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return Array.isArray(parsed) && parsed.every(isInstall) ? parsed : undefined
  } catch {
    return undefined
  }
}

function isInstall(row: unknown): row is PluginInstall {
  return (
    typeof row === 'object' &&
    row !== null &&
    'id' in row &&
    typeof row.id === 'string' &&
    'version' in row &&
    typeof row.version === 'string'
  )
}

/** Why the canon plugin does not run the session checks in one project, with the command that fixes it. */
export interface PluginGap {
  readonly reason:
    | 'no-claude'
    | 'list-failed'
    | 'not-installed'
    | 'disabled'
    | 'outdated'
    | 'unstamped'
  readonly message: string
}

/**
 * Reads whether the installed plugin runs the session checks, `undefined` when it does. Anything it
 * cannot read is a gap, since a check that stops running says nothing. Every enabled copy has to be new
 * enough, as the list does not say which of two a session loads.
 */
export function findPluginGap(list: ListInstallsResult): PluginGap | undefined {
  if (list.kind === 'missing') {
    return {
      reason: 'no-claude',
      message:
        'claude is not on PATH, so the canon plugin could not be read. Install Claude Code, then run `claude plugin install canon@canon`.',
    }
  }
  if (list.kind === 'failed') {
    return {
      reason: 'list-failed',
      message: `\`claude plugin list --json\` failed, so the canon plugin could not be read. ${list.detail || 'It gave no reason.'}`,
    }
  }

  const copies = list.installs.filter((row) =>
    row.id.startsWith(`${PLUGIN_NAME}@`),
  )
  if (copies.length === 0) {
    return {
      reason: 'not-installed',
      message:
        'The canon plugin is not installed. Run `claude plugin install canon@canon`.',
    }
  }
  const enabled = copies.filter((row) => row.enabled === true)
  if (enabled.length === 0) {
    return {
      reason: 'disabled',
      message: `The canon plugin is off in this project. Run \`claude plugin enable ${copies[0]?.id}\`.`,
    }
  }
  const old = enabled.find((row) => !runsChecks(row.version))
  if (old !== undefined) {
    return {
      reason: 'outdated',
      message: `The canon plugin here is ${old.version}, and ${CHECKS_SINCE} is the first to run these checks. Run \`canon claude plugin-update\`.`,
    }
  }
  return undefined
}

function runsChecks(raw: string): boolean {
  const version = parseVersion(raw)
  const since = parseVersion(CHECKS_SINCE)
  return (
    version !== undefined &&
    since !== undefined &&
    compareVersions(version, since) >= 0
  )
}
