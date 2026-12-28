/** One row of `claude plugin list --json`, the fields this module reads. */
export interface PluginInstall {
  readonly id: string
  readonly version: string
  /** Whether the plugin runs in the folder the list was read from. */
  readonly enabled?: boolean
}

/**
 * The plugin's own name, out of a `plugin.json` buffer. `undefined` on
 * anything that fails to parse or carries no string `name`, so a caller
 * refuses rather than matching against `undefined@`.
 */
export function readPluginName(manifest: string): string | undefined {
  try {
    const parsed = JSON.parse(manifest) as { name?: unknown }
    return typeof parsed.name === 'string' ? parsed.name : undefined
  } catch {
    return undefined
  }
}

export type MatchResult =
  | { readonly kind: 'matched'; readonly install: PluginInstall }
  | { readonly kind: 'none' }
  | { readonly kind: 'many'; readonly installs: readonly PluginInstall[] }

/**
 * `id` is `<name>@<marketplace>`, so a name alone can match more than one row.
 * Refusing that case rather than picking a row matches `readPluginName`: nothing
 * here guesses at an ambiguity the caller can see.
 */
export function matchInstall(
  name: string,
  installs: readonly PluginInstall[],
): MatchResult {
  const prefix = `${name}@`
  const matches = installs.filter((install) => install.id.startsWith(prefix))

  if (matches.length === 0) return { kind: 'none' }
  if (matches.length > 1) return { kind: 'many', installs: matches }
  return { kind: 'matched', install: matches[0] as PluginInstall }
}

/**
 * The other plugins installed from the same marketplace, once per id and sorted
 * by it, since one repository releases them together. A plugin of the same name
 * from another marketplace is somebody else's.
 */
export function siblingInstalls(
  install: PluginInstall,
  installs: readonly PluginInstall[],
): PluginInstall[] {
  const marketplace = marketplaceOf(install.id)
  if (marketplace === undefined) return []
  const byId = new Map(
    installs
      .filter(
        (row) => row.id !== install.id && marketplaceOf(row.id) === marketplace,
      )
      .map((row) => [row.id, row]),
  )
  return [...byId.values()].toSorted((a, b) => (a.id < b.id ? -1 : 1))
}

/** The part of an id past its last `@`, undefined on an id that names no marketplace. */
function marketplaceOf(id: string): string | undefined {
  const at = id.lastIndexOf('@')
  return at === -1 ? undefined : id.slice(at + 1)
}

export function updatedMessage(before: string, after: string): string {
  return after === before
    ? `Plugin reinstalled ${after}, unchanged.`
    : `Plugin updated ${before} to ${after}.`
}
