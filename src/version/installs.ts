import { accessSync, constants, realpathSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { compareVersions, parseVersion } from '@/version/compare'
import { RETRY_WINDOW_MS } from '@/version/install-retry'
import { detectManager, type ManagerId } from '@/version/manager'

/** One reinstall can take a minute, on top of the waits the upgrade spends on a slow registry. */
const UPGRADE_TIMEOUT_MS = 180_000 + RETRY_WINDOW_MS

export interface CanonInstall {
  /** The `canon` a shell finds, as `PATH` spells it. */
  readonly path: string
  /** Absent on a source checkout, which no package manager owns. */
  readonly manager?: ManagerId
}

export interface InstallUpgrade extends CanonInstall {
  /** The version the install reads after the run, absent when it could not say. */
  readonly after?: string
  /** Whether the install now holds the release, a source checkout counting as pulled. */
  readonly isCurrent: boolean
  readonly message: string
}

/** Each different `canon` on `pathVar` in its order, two links to one file counting once. */
export function listInstalls(pathVar: string): CanonInstall[] {
  const found = new Map<string, CanonInstall>()
  for (const folder of pathVar.split(delimiter)) {
    if (folder === '') continue
    const path = join(folder, 'canon')
    const target = executableTarget(path)
    if (target === undefined || found.has(target)) continue
    const manager = detectManager(target)?.id
    found.set(target, { path, ...(manager !== undefined && { manager }) })
  }
  return [...found.values()]
}

/** The file behind an executable, undefined when there is none to run. */
function executableTarget(path: string): string | undefined {
  try {
    accessSync(path, constants.X_OK)
    return realpathSync(path)
  } catch {
    return undefined
  }
}

/**
 * Runs each install's own `upgrade`, since each knows the manager that owns it.
 * One at a time, as two managers can share a cache, and past any that fails.
 */
export async function upgradeInstalls(
  installs: readonly CanonInstall[],
  version: string,
): Promise<InstallUpgrade[]> {
  const rows: InstallUpgrade[] = []
  for (const install of installs) rows.push(await upgradeOne(install, version))
  return rows
}

async function upgradeOne(
  install: CanonInstall,
  version: string,
): Promise<InstallUpgrade> {
  if (install.manager === undefined) {
    return {
      ...install,
      isCurrent: true,
      message: 'A source checkout, which a pull upgrades.',
    }
  }

  const result = await execa(install.path, ['upgrade', '--json'], {
    reject: false,
    stdin: 'ignore',
    timeout: UPGRADE_TIMEOUT_MS,
    env: gitEnv(),
    extendEnv: false,
  })
  const record = readUpgrade(String(result.stdout ?? ''))
  if (record === undefined) {
    return {
      ...install,
      isCurrent: false,
      message: `\`${install.path} upgrade\` gave no record, exiting ${result.exitCode ?? 'on a signal'}. Run it yourself to read what it reported.`,
    }
  }
  return {
    ...install,
    ...(record.after !== undefined && { after: record.after }),
    isCurrent: record.after !== undefined && holds(record.after, version),
    message: record.message,
  }
}

/** The fields of an `upgrade --json` record this reads, undefined on any other output. */
function readUpgrade(
  stdout: string,
): { readonly after?: string; readonly message: string } | undefined {
  try {
    const parsed = JSON.parse(stdout) as { after?: unknown; message?: unknown }
    return typeof parsed.message === 'string'
      ? {
          message: parsed.message,
          ...(typeof parsed.after === 'string' && { after: parsed.after }),
        }
      : undefined
  } catch {
    return undefined
  }
}

/** Whether `installed` is `version` or newer, false on either that does not parse. */
export function holds(installed: string, version: string): boolean {
  const have = parseVersion(installed)
  const want = parseVersion(version)
  return (
    have !== undefined && want !== undefined && compareVersions(have, want) >= 0
  )
}
