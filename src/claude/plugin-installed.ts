import { execa } from 'execa'
import type { PluginInstall } from '@/claude/plugin-update'
import { gitEnv } from '@/git/env'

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

  try {
    return {
      kind: 'ok',
      installs: JSON.parse(result.stdout) as readonly PluginInstall[],
    }
  } catch {
    return {
      kind: 'failed',
      detail: '`claude plugin list --json` did not print valid JSON.',
    }
  }
}
