import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { copyPreservingMode } from '@/sync/copy'
import { appRootPath, readAppRoot, renderGolden } from '@/tooling/app-root'
import { heldScriptKeys, readDispositions } from '@/tooling/disposition'
import { type InstallResult, installDevDependencies } from '@/tooling/install'
import { rewritesOnInstall, stripSeedMarker } from '@/tooling/seed-marker'
import { resolveSurfacePath } from '@/roots/surface'
import {
  type MergeOptions,
  mergeSections,
  pruneSections,
} from '@/tooling/gitignore'
import {
  ancestorsFirst,
  configFiles,
  configPaths,
  type Manifest,
  seedFiles,
} from '@/tooling/manifest'
import {
  applyScripts,
  collectDeps,
  declaresInstalls,
  minimalPackage,
  readPackage,
  serializePackage,
} from '@/tooling/package'
import { isSubfolderTarget, isWithheldInSubfolder } from '@/tooling/subfolder'
import { logAdd, logRemove, logStep, logWarn } from '@/cli/ui'

/**
 * Skips every path the project declined or customized, so the record holds for `sync --write` and `inject`.
 * `hold` names further paths a caller decided this write must leave, which `inject` never passes.
 */
export async function injectConfigs(
  chain: readonly Manifest[],
  target: string,
  hold: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  const applied: string[] = []
  const isSubfolder = isSubfolderTarget(target)
  const held = readDispositions(target)
  const appRoot = readAppRoot(target)

  for (const manifest of ancestorsFirst(chain)) {
    const files = configFiles(manifest).filter(
      (rel) =>
        held[rel] === undefined &&
        !hold.has(rel) &&
        !(isSubfolder && isWithheldInSubfolder(rel)),
    )
    if (files.length === 0) continue

    logStep(`Applying ${manifest.name} configs`)
    for (const rel of files) {
      const source = join(manifest.configsDir, rel)
      const dest = appRootPath(rel, appRoot)
      // The copy settles the mode, and writing the rendered text over it in place keeps that mode.
      await copyPreservingMode(source, join(target, dest))
      await writeFile(join(target, dest), renderGolden(source, appRoot))
      logAdd(dest)
      applied.push(rel)
    }
  }

  return applied
}

/**
 * Writes a seed to a target that does not have it, dropping the stub marker, which is toolkit bookkeeping
 * read by the seed gate. Only markdown carries frontmatter, and every other seed copies byte for byte.
 */
async function writeSeed(src: string, dest: string): Promise<void> {
  if (!rewritesOnInstall(src)) {
    await copyFile(src, dest)
    return
  }

  await writeFile(dest, stripSeedMarker(await readFile(src, 'utf8')))
}

/**
 * Copies a seed when the target lacks it and leaves an existing file untouched.
 */
async function copySeedIfMissing(src: string, dest: string): Promise<void> {
  await mkdir(dirname(dest), { recursive: true })
  if (existsSync(dest)) return

  await writeSeed(src, dest)
}

export async function injectSeeds(
  chain: readonly Manifest[],
  target: string,
): Promise<string[]> {
  const applied: string[] = []
  const isSubfolder = isSubfolderTarget(target)
  const shadowed = configPaths(chain)
  const held = readDispositions(target)
  const appRoot = readAppRoot(target)

  for (const manifest of ancestorsFirst(chain)) {
    const files = seedFiles(manifest).filter(
      (rel) =>
        !shadowed.has(rel) &&
        held[rel] === undefined &&
        !(isSubfolder && isWithheldInSubfolder(rel)),
    )
    if (files.length === 0) continue

    logStep(`Applying ${manifest.name} seeds`)
    for (const rel of files) {
      const dest = resolveSurfacePath(target, appRootPath(rel, appRoot))
      await copySeedIfMissing(join(manifest.seedsDir, rel), dest)
      logAdd(relative(target, dest))
      applied.push(rel)
    }
  }

  return applied
}

/**
 * A tooling stack passes `narrower`, and the claude chain leaves it off so its bare `.canon/` always lands.
 */
export async function injectGitignore(
  chain: readonly Manifest[],
  target: string,
  options: MergeOptions = {},
): Promise<string[]> {
  const path = join(target, '.gitignore')
  const added: string[] = []

  for (const manifest of ancestorsFirst(chain)) {
    if (manifest.gitignore.length === 0) continue

    const content = existsSync(path) ? await readFile(path, 'utf8') : ''
    const result = mergeSections(content, manifest.gitignore, options)
    if (result.added.length === 0) continue

    logStep(`Applying ${manifest.name} gitignore`)
    await writeFile(path, result.content)
    for (const entry of result.added) {
      logAdd(entry)
      added.push(entry)
    }
  }

  if (added.length === 0 && !existsSync(path)) await writeFile(path, '')

  return added
}

export async function injectGitattributes(
  chain: readonly Manifest[],
  target: string,
): Promise<string[]> {
  const path = join(target, '.gitattributes')
  const added: string[] = []

  for (const manifest of ancestorsFirst(chain)) {
    const sections = manifest.gitattributes ?? []
    if (sections.length === 0) continue

    const content = existsSync(path) ? await readFile(path, 'utf8') : ''
    const result = mergeSections(content, sections)
    if (result.added.length === 0) continue

    logStep(`Applying ${manifest.name} gitattributes`)
    await writeFile(path, result.content)
    for (const entry of result.added) {
      logAdd(entry)
      added.push(entry)
    }
  }

  return added
}

export async function pruneGitignore(
  chain: readonly Manifest[],
  target: string,
): Promise<string[]> {
  const path = join(target, '.gitignore')
  if (!existsSync(path)) return []

  const removed: string[] = []

  for (const manifest of ancestorsFirst(chain)) {
    if (manifest.gitignore.length === 0) continue

    const content = await readFile(path, 'utf8')
    const result = pruneSections(content, manifest.gitignore)
    if (result.removed.length === 0) continue

    await writeFile(path, result.content)
    for (const entry of result.removed) {
      logRemove(entry)
      removed.push(entry)
    }
  }

  return removed
}

/**
 * Installs missing dev dependencies, fills package scripts the project has not declined or customized, and
 * merges gitignore entries. A `package.json` that cannot be parsed is never rewritten, and the install is skipped.
 */
export async function injectManifest(
  chain: readonly Manifest[],
  target: string,
): Promise<InstallResult> {
  const packagePath = join(target, 'package.json')
  const heldScripts = heldScriptKeys(readDispositions(target))

  if (!existsSync(packagePath) && declaresInstalls(chain)) {
    logStep('Writing package.json')
    await writeFile(packagePath, serializePackage(minimalPackage(target)))
    logAdd('package.json')
  }

  const pkg = readPackage(packagePath)

  if (pkg) {
    const missing = collectDeps(chain, pkg)
      .filter((dep) => dep.state === 'missing')
      .map((dep) => dep.spec)

    if (missing.length > 0) {
      logStep('Installing missing dependencies')
      const installed = await installDevDependencies(missing, target)
      if (!installed.ok) return installed
      for (const spec of missing) logAdd(spec)
    }

    const fresh = readPackage(packagePath)
    if (fresh) {
      const result = applyScripts(fresh, chain, heldScripts)
      if (result.added.length > 0 || result.overridden.length > 0) {
        logStep('Applying scripts')
        for (const key of result.added) logAdd(key)
        for (const key of result.overridden) logAdd(key)
        await writeFile(packagePath, serializePackage(result.pkg))
      }
    }
  }

  await injectGitignore(chain, target, { narrower: true })
  await injectGitattributes(chain, target)

  if (!pkg) warnUnreadablePackage(chain, target, heldScripts)

  return { ok: true }
}

/**
 * Only an existing package.json that fails to parse reaches here with installs
 * pending, since an absent one was written above. It is left untouched.
 */
function warnUnreadablePackage(
  chain: readonly Manifest[],
  target: string,
  heldScripts: ReadonlySet<string>,
): void {
  if (!declaresInstalls(chain)) return

  const deps = collectDeps(chain, {}).map((dep) => dep.spec)
  const skipped = applyScripts({}, chain, heldScripts)
  const scripts = [...new Set([...skipped.added, ...skipped.overridden])]

  logStep('Skipped installs')
  if (deps.length > 0) {
    logWarn(`Dev dependencies not installed: ${deps.join(', ')}`)
  }
  if (scripts.length > 0) {
    logWarn(`Scripts not added: ${scripts.join(', ')}`)
  }
  logWarn(
    `package.json is not valid JSON: fix it in ${target}, then sync again`,
  )
}
