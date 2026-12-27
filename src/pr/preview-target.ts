import { listChangedFiles, listRenames, resolveBaseRef } from '@/git/files'
import {
  isWithin,
  MAIN_TARGET,
  type PreviewConfig,
  type PreviewConfigRead,
  type PreviewTarget,
} from '@/pr/drive-copy'

export interface TargetPick {
  /** Every app the change touches, the main one first and the rest in config order. */
  readonly names: readonly string[]
  /** The changed paths no target holds, which belong to the flat table. */
  readonly uncovered: readonly string[]
}

/**
 * The apps `changed` touches. The longest folder holding a path wins it, and
 * two targets sharing that folder both take it. An empty change, or one under
 * no target, falls to the flat table where `hasMain`, and to nothing otherwise.
 */
export function pickTargets(
  targets: readonly PreviewTarget[],
  hasMain: boolean,
  changed: readonly string[],
): TargetPick {
  const touched = new Set<string>()
  const uncovered: string[] = []
  for (const path of changed) {
    const claims = targets.flatMap(({ name, root, paths }) =>
      [root, ...paths]
        .filter((folder) => isWithin(path, folder))
        .map((folder) => ({ name, length: folder.length })),
    )
    if (claims.length === 0) uncovered.push(path)
    const longest = Math.max(...claims.map((claim) => claim.length))
    for (const claim of claims) {
      if (claim.length === longest) touched.add(claim.name)
    }
  }
  const picked = targets
    .map((target) => target.name)
    .filter((name) => touched.has(name))
  const takesMain = hasMain && (uncovered.length > 0 || picked.length === 0)
  return { names: takesMain ? [MAIN_TARGET, ...picked] : picked, uncovered }
}

/** What a record says about the choice, empty for a project that declares no target. */
export type TargetFields =
  | Readonly<Record<string, never>>
  | { readonly target: string | null; readonly targets: readonly string[] }

export type PreviewChoice =
  | {
      readonly kind: 'chosen'
      readonly config: PreviewConfig
      /** The target `config` came from, absent when the flat table was chosen. */
      readonly app?: PreviewTarget
      /** Whether the flat table stands in for a branch that changed nothing, so nothing says which app is meant. */
      readonly isStandIn: boolean
      readonly fields: TargetFields
      /** Changed paths no declared preview shows, empty wherever a flat table takes them. */
      readonly uncovered: readonly string[]
    }
  /** Targets are declared, and neither one of them nor a flat table covers the change. */
  | {
      readonly kind: 'none'
      readonly fields: TargetFields
      readonly uncovered: readonly string[]
    }
  | { readonly kind: 'unknown-target'; readonly declared: readonly string[] }
  /** The changed paths could not be read, so no target can be picked. */
  | { readonly kind: 'unread' }

/**
 * The preview a run uses. `named` overrides the pick, and `readChanged` runs
 * only when a pick is needed, so a project with no target pays for no read.
 */
export async function choosePreview(
  read: Extract<PreviewConfigRead, { kind: 'read' | 'targets' }>,
  named: string | undefined,
  readChanged: () => Promise<readonly string[] | undefined>,
): Promise<PreviewChoice> {
  const main = read.kind === 'read' ? read.config : undefined
  const targets = read.targets ?? []
  const find = (
    name: string,
  ):
    | { readonly config: PreviewConfig; readonly app?: PreviewTarget }
    | undefined => {
    if (name === MAIN_TARGET) return main && { config: main }
    const app = targets.find((each) => each.name === name)
    return app && { config: app, app }
  }

  if (named !== undefined) {
    const found = find(named)
    if (found === undefined) {
      const declared = targets.map((target) => target.name)
      return {
        kind: 'unknown-target',
        declared: main === undefined ? declared : [MAIN_TARGET, ...declared],
      }
    }
    return {
      kind: 'chosen',
      ...found,
      isStandIn: false,
      fields: targets.length === 0 ? {} : { target: named, targets: [named] },
      uncovered: [],
    }
  }
  if (main !== undefined && targets.length === 0) {
    return {
      kind: 'chosen',
      config: main,
      isStandIn: false,
      fields: {},
      uncovered: [],
    }
  }

  const changed = await readChanged()
  if (changed === undefined) return { kind: 'unread' }
  const { names, uncovered } = pickTargets(targets, main !== undefined, changed)
  const first = names[0]
  const found = first === undefined ? undefined : find(first)
  return first === undefined || found === undefined
    ? { kind: 'none', fields: { target: null, targets: [] }, uncovered }
    : {
        kind: 'chosen',
        ...found,
        isStandIn: changed.length === 0,
        fields: { target: first, targets: names },
        uncovered: main === undefined ? uncovered : [],
      }
}

/**
 * Every path the branch changed since the trunk, the working tree included, with a rename under both names, since a
 * move between two apps changed both. A branch git cannot read warns and reads as unchanged.
 */
export async function readBranchPaths(
  worktree: string,
  warn: (message: string) => void,
): Promise<readonly string[]> {
  const base = await resolveBaseRef(worktree)
  const [changed, renames] =
    base === undefined
      ? []
      : await Promise.all([
          listChangedFiles(worktree, base),
          listRenames(worktree, base),
        ])
  if (changed === undefined || renames === undefined) {
    warn(
      'git could not read what this branch changed, so no target was picked from it. Pass --target to name the app.',
    )
    return []
  }
  return [...changed, ...renames.map((rename) => rename.from)]
}
