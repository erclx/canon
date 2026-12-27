import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { resolveSurfacePath } from '@/roots/surface'
import { gitBlobHash, toRepoPath } from '@/sync/history'
import { matchesInstalledSeed, readSeedHistory } from '@/sync/seeds-report'
import {
  type Disposition,
  type DomainDispositions,
  hashContent,
  hashFile,
  readStamp,
  stampedChain,
  stampedDispositions,
  stampedHashes,
} from '@/sync/stamp'
import {
  appRootPath,
  hashGolden,
  renderGolden,
  stampedAppRoot,
} from '@/tooling/app-root'
import { heldScriptKeys, scriptAddress } from '@/tooling/disposition'
import { type MergeOptions, mergeSections } from '@/tooling/gitignore'
import {
  ancestorsFirst,
  configFiles,
  configPaths,
  type GitignoreSection,
  type Manifest,
  seedFiles,
} from '@/tooling/manifest'
import {
  collectDeps,
  collectScripts,
  declaresInstalls,
  type DepState,
  type PackageJson,
  readPackage,
  resolveScript,
  type ScriptState,
} from '@/tooling/package'
import { isSubfolderTarget, isWithheldInSubfolder } from '@/tooling/subfolder'
import {
  tailwindImportWarnings,
  type ToolingWarning,
} from '@/tooling/tailwind-import'

export type DriftCause = 'stale' | 'edited' | 'unattributed'

/**
 * On every file row, `rel` is the golden path the record is keyed by and `dest` the path the project holds
 * it at. `cause` is set on a drifted config, and on a present seed that differs from the shipped one.
 */
export interface ConfigState {
  readonly rel: string
  readonly dest: string
  readonly stack: string
  readonly state: 'new' | 'drifted' | 'matching'
  readonly cause?: DriftCause
}

export interface SeedState {
  readonly rel: string
  readonly dest: string
  readonly state: 'missing' | 'present'
  /** Report-only, since a seed belongs to the project once copied, so it never raises `totalChanges`. */
  readonly cause?: DriftCause
}

export interface EntryState {
  readonly entry: string
  readonly state: 'missing' | 'present'
}

export interface WithheldState {
  readonly rel: string
  readonly dest: string
  readonly stack: string
  readonly present: boolean
}

/**
 * A golden file or script the project declined or customized, which every write skips. `moved` is set on a customized
 * config or script alone, true once the golden copy no longer hashes to the one the project took.
 * `dest` is absent on a script, whose `rel` is an address rather than a path.
 */
export interface DispositionState {
  readonly rel: string
  readonly dest?: string
  readonly stack: string
  readonly kind: 'config' | 'seed' | 'script'
  readonly disposition: Disposition
  readonly present: boolean
  readonly moved?: boolean
}

export interface ScanResult {
  readonly configs: readonly ConfigState[]
  readonly withheld: readonly WithheldState[]
  readonly dispositions: readonly DispositionState[]
  readonly seeds: readonly SeedState[]
  readonly scripts: readonly ScriptState[]
  readonly deps: readonly DepState[]
  readonly gitignore: readonly EntryState[]
  readonly gitattributes: readonly EntryState[]
  readonly hasPackageJson: boolean
  readonly newManifest: boolean
  readonly totalChanges: number
  /** Facts beside the changes, which never raise `totalChanges`. */
  readonly warnings: readonly ToolingWarning[]
}

/**
 * Why a drifted config differs, which decides whether a write may replace it. A copy at the recorded hash is `stale`,
 * one off it is `edited`, and one with no recorded hash is `unattributed`.
 */
function driftCause(recorded: string | undefined, dest: string): DriftCause {
  if (recorded === undefined) return 'unattributed'
  return hashFile(dest) === recorded ? 'stale' : 'edited'
}

interface DifferingSeed {
  readonly index: number
  readonly manifest: Manifest
  readonly rel: string
  readonly path: string
}

/**
 * Why each present seed differs. No stamp records a seed, so a copy matching any version shipped is `stale`,
 * and one is `edited` only where that seed's history was read. The config path counts, since a seed can move from it.
 */
function seedCauses(
  differing: readonly DifferingSeed[],
): { readonly index: number; readonly cause: DriftCause }[] {
  if (differing.length === 0) return []

  const toolkitRoot = dirname(dirname(differing[0].manifest.dir))
  const files = differing.map(({ index, manifest, rel, path }) => ({
    index,
    path,
    sources: [manifest.seedsDir, manifest.configsDir].map((dir) =>
      toRepoPath(relative(toolkitRoot, join(dir, rel))),
    ),
  }))
  const history = readSeedHistory(
    toolkitRoot,
    files.flatMap((file) => file.sources),
  )

  return files.map(({ index, path, sources }) => {
    const versions = sources.flatMap((source) => [
      ...(history?.get(source)?.keys() ?? []),
    ])
    if (versions.length === 0) return { index, cause: 'unattributed' }

    const shipped = versions.includes(gitBlobHash(readFileSync(path)))
    return { index, cause: shipped ? 'stale' : 'edited' }
  })
}

function isIdentical(golden: Buffer, dest: string): boolean {
  if (!existsSync(dest)) return false
  return golden.equals(readFileSync(dest))
}

/**
 * Compares every stack in the chain against the target and reports what would change, writing nothing. A seed at a
 * path the chain ships as a config is left to the config, and a target below its git toplevel moves root-only
 * files to `withheld`. Declined or customized paths move to `dispositions` ahead of that test.
 */
export function scan(chain: readonly Manifest[], target: string): ScanResult {
  const isSubfolder = isSubfolderTarget(target)
  const stamp = readStamp(target)
  const held = stampedDispositions(stamp, 'tooling')
  const recorded = stampedHashes(stamp, 'tooling')
  const appRoot = stampedAppRoot(stamp)
  const configs: ConfigState[] = []
  const withheld: WithheldState[] = []
  const dispositions: DispositionState[] = []
  const seenConfigs = new Set<string>()

  for (const manifest of chain) {
    for (const rel of configFiles(manifest)) {
      if (seenConfigs.has(rel)) continue
      seenConfigs.add(rel)

      const source = join(manifest.configsDir, rel)
      const dest = appRootPath(rel, appRoot)
      const path = join(target, dest)

      const entry = held[rel]
      if (entry !== undefined) {
        dispositions.push({
          rel,
          dest,
          stack: manifest.name,
          kind: 'config',
          disposition: entry.disposition,
          present: existsSync(path),
          ...(entry.disposition === 'customized'
            ? { moved: hashGolden(source, appRoot) !== entry.base }
            : {}),
        })
        continue
      }

      if (isSubfolder && isWithheldInSubfolder(rel)) {
        withheld.push({
          rel,
          dest,
          stack: manifest.name,
          present: existsSync(path),
        })
        continue
      }

      if (!existsSync(path)) {
        configs.push({ rel, dest, stack: manifest.name, state: 'new' })
      } else if (isIdentical(renderGolden(source, appRoot), path)) {
        configs.push({ rel, dest, stack: manifest.name, state: 'matching' })
      } else {
        configs.push({
          rel,
          dest,
          stack: manifest.name,
          state: 'drifted',
          cause: driftCause(recorded[rel], path),
        })
      }
    }
  }

  const seeds: SeedState[] = []
  const differing: DifferingSeed[] = []
  const seenSeeds = configPaths(chain)

  for (const manifest of chain) {
    for (const rel of seedFiles(manifest)) {
      if (seenSeeds.has(rel)) continue
      seenSeeds.add(rel)
      const dest = appRootPath(rel, appRoot)

      const entry = held[rel]
      if (entry !== undefined) {
        dispositions.push({
          rel,
          dest,
          stack: manifest.name,
          kind: 'seed',
          disposition: entry.disposition,
          present: existsSync(resolveSurfacePath(target, dest)),
        })
        continue
      }

      if (isSubfolder && isWithheldInSubfolder(rel)) {
        withheld.push({
          rel,
          dest,
          stack: manifest.name,
          present: existsSync(join(target, dest)),
        })
        continue
      }

      const path = resolveSurfacePath(target, dest)
      const present = existsSync(path)
      if (
        present &&
        !matchesInstalledSeed(join(manifest.seedsDir, rel), path)
      ) {
        differing.push({ index: seeds.length, manifest, rel, path })
      }
      seeds.push({ rel, dest, state: present ? 'present' : 'missing' })
    }
  }

  for (const { index, cause } of seedCauses(differing)) {
    seeds[index] = { ...seeds[index], cause }
  }

  const packagePath = join(target, 'package.json')
  const pkg = readPackage(packagePath)
  const newManifest = !existsSync(packagePath) && declaresInstalls(chain)
  const basis = pkg ?? (newManifest ? {} : undefined)
  const heldScripts = heldScriptKeys(held)
  dispositions.push(...scriptDispositions(chain, held, heldScripts, pkg))
  const scripts = basis ? collectScripts(chain, basis, heldScripts) : []
  const deps = basis ? collectDeps(chain, basis) : []

  const gitignorePath = join(target, '.gitignore')
  const gitignoreContent = existsSync(gitignorePath)
    ? readFileSync(gitignorePath, 'utf8')
    : ''
  const gitignore = scanSections(
    ancestorsFirst(chain).flatMap((manifest) => manifest.gitignore),
    gitignoreContent,
    { narrower: true },
  )

  const gitattributesPath = join(target, '.gitattributes')
  const gitattributes = scanSections(
    ancestorsFirst(chain).flatMap((manifest) => manifest.gitattributes ?? []),
    existsSync(gitattributesPath)
      ? readFileSync(gitattributesPath, 'utf8')
      : '',
  )

  const totalChanges =
    (newManifest ? 1 : 0) +
    configs.filter((entry) => entry.state !== 'matching').length +
    dispositions.filter((entry) => entry.moved === true).length +
    seeds.filter((entry) => entry.state === 'missing').length +
    scripts.filter((entry) => entry.state !== 'matching').length +
    deps.filter((entry) => entry.state === 'missing').length +
    gitignore.filter((entry) => entry.state === 'missing').length +
    gitattributes.filter((entry) => entry.state === 'missing').length

  return {
    configs,
    withheld,
    dispositions,
    seeds,
    scripts,
    deps,
    gitignore,
    gitattributes,
    hasPackageJson: pkg !== undefined,
    newManifest,
    totalChanges,
    warnings: tailwindImportWarnings(chain, target),
  }
}

/**
 * A drifted config the project edited, or one no write recorded, is held rather
 * than replaced, since naming a stack is not consent to lose an edit. A path no
 * recorded stack ships is a first install and never held; `--replace` takes over.
 */
export function heldConfigs(
  result: ScanResult,
  replace: ReadonlySet<string>,
  chain: readonly Manifest[],
  target: string,
): ConfigState[] {
  const recorded = new Set(stampedChain(readStamp(target), 'tooling'))
  const installed = new Set(
    chain
      .filter((manifest) => recorded.has(manifest.name))
      .flatMap(configFiles),
  )

  return result.configs.filter(
    (entry) =>
      entry.state === 'drifted' &&
      entry.cause !== 'stale' &&
      installed.has(entry.rel) &&
      !replace.has(entry.rel),
  )
}

/**
 * A held script the chain still ships. A key the chain stopped shipping is
 * left to `lift`, the way a held path the chain dropped is.
 */
function scriptDispositions(
  chain: readonly Manifest[],
  held: DomainDispositions,
  keys: ReadonlySet<string>,
  pkg: PackageJson | undefined,
): DispositionState[] {
  const states: DispositionState[] = []

  for (const key of keys) {
    const script = resolveScript(chain, key)
    const entry = held[scriptAddress(key)]
    if (script === undefined || entry === undefined) continue

    states.push({
      rel: scriptAddress(key),
      stack: script.stack,
      kind: 'script',
      disposition: entry.disposition,
      present: pkg?.scripts?.[key] !== undefined,
      ...(entry.disposition === 'customized'
        ? { moved: hashContent(script.value) !== entry.base }
        : {}),
    })
  }

  return states
}

/**
 * Replays the merge against a copy of the file so an entry that an earlier
 * section or stack would add is not also reported as missing.
 */
function scanSections(
  sections: readonly GitignoreSection[],
  content: string,
  options: MergeOptions = {},
): EntryState[] {
  const states: EntryState[] = []
  const seen = new Set<string>()
  let projected = content

  for (const section of sections) {
    for (const entry of section.entries) {
      if (seen.has(entry)) continue
      seen.add(entry)

      const result = mergeSections(
        projected,
        [{ header: section.header, entries: [entry] }],
        options,
      )
      states.push({
        entry,
        state: result.added.length > 0 ? 'missing' : 'present',
      })
      projected = result.content
    }
  }

  return states
}
