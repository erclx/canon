export type ManagerId = 'bun' | 'pnpm' | 'yarn' | 'npm'

export interface Manager {
  readonly id: ManagerId
  /** The path segment the detection matched, so a wrong read is correctable. */
  readonly evidence: string
}

/**
 * Segments that only appear in one manager's global install tree, checked
 * before the `node_modules` fallback because every one of these trees contains
 * a `node_modules` too.
 */
const SIGNATURES: readonly (readonly [ManagerId, string])[] = [
  ['bun', '.bun'],
  ['pnpm', 'pnpm'],
  ['pnpm', '.pnpm'],
  ['yarn', 'yarn'],
  ['yarn', '.yarn'],
]

/**
 * Which package manager installed the package rooted at `root`, read off the install path. The
 * evidence travels with the answer, and a source checkout returns `undefined`, since reinstalling
 * would replace what the operator works in.
 */
export function detectManager(root: string): Manager | undefined {
  const segments = root.split(/[/\\]/).filter((segment) => segment !== '')

  for (const [id, signature] of SIGNATURES) {
    if (segments.includes(signature)) return { id, evidence: signature }
  }

  if (segments.includes('node_modules')) {
    return { id: 'npm', evidence: 'node_modules' }
  }

  return undefined
}

/**
 * The global reinstall each manager spells, pinned to `version` when the lookup read one. Bun and
 * npm both trust a saved version list for the registry's max-age, so `latest` is the fallback only
 * and npm takes `--prefer-online`, without which a version released minutes ago reads as missing.
 */
export function installCommand(
  manager: ManagerId,
  name: string,
  version?: string,
): readonly string[] {
  const spec = `${name}@${version ?? 'latest'}`

  switch (manager) {
    case 'bun':
      return ['bun', 'add', '--global', spec]
    case 'pnpm':
      return ['pnpm', 'add', '--global', spec]
    case 'yarn':
      return ['yarn', 'global', 'add', spec]
    case 'npm':
      return ['npm', 'install', '--global', '--prefer-online', spec]
  }
}
