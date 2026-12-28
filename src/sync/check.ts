import { existsSync } from 'node:fs'
import { basename, join, sep } from 'node:path'
import { execa } from 'execa'
import { findRetiredStack } from '@/cli/retired'
import { gitEnv } from '@/git/env'
import { createGovAdapter } from '@/gov/adapter'
import { successorResolver } from '@/gov/renames'
import { lookupRules } from '@/gov/install'
import { resolveMissingRules, resolveRules } from '@/gov/stacks'
import { scriptOf, type UnwiredHook } from '@/migrate/hook-wiring'
import { readSessionDefaults } from '@/migrate/session-defaults'
import { planSync, type ScanEntry, type SyncAdapter } from '@/sync/engine'
import {
  collectSuperseded,
  detectUnmigrated,
  detectUnmovedSurfaces,
  type SupersededEntry,
  type UnmigratedDomain,
  type UnmovedSurface,
} from '@/sync/layout'
import {
  buildReverseReport,
  emptyReverseReport,
  type ReverseReport,
} from '@/sync/reverse'
import type { PluginGap } from '@/claude/plugin-installed'
import {
  type HeldHook,
  type HookWrite,
  PLUGIN_RUN_HOOKS,
  type PluginGapReader,
  readHookSync,
} from '@/sync/hook-sync'
import {
  buildPermissionsReport,
  type PermissionsReport,
} from '@/sync/retired-permissions'
import { buildSeedsReport, type SeedsReport } from '@/sync/seeds-report'
import {
  isLegacyStamped,
  readStamp,
  stampedDispositions,
  type Stamp,
  stampedChain,
  stampedCommit,
  type StampDomain,
} from '@/sync/stamp'
import {
  buildUserSettingsReport,
  type UserSettingsReport,
} from '@/sync/user-settings'
import { isDirectory } from '@/targets/validate'
import {
  isWholeStack,
  loadManifest,
  type Manifest,
  resolveChain,
} from '@/tooling/manifest'
import { scan } from '@/tooling/scan'
import { isAddOn } from '@/tooling/stamp'
import { readSkew, type SkewReport } from '@/version/skew'

/**
 * Domains the sync engine walks file by file. Tooling is a stamp domain without being one, since
 * `src/tooling/` never calls `planSync`. Standards, snippets, and design left with their install
 * channels, so nothing writes them into a target.
 */
export const SCANNED_DOMAINS = [
  'governance',
] as const satisfies readonly StampDomain[]

export type ScannedDomain = (typeof SCANNED_DOMAINS)[number]

/**
 * The toolkit path whose commits change what each domain holds. `claude/skills/`
 * is deliberately absent: skills load live from the plugin directory, so they
 * never go stale and belong in the read-only section instead.
 */
const SYNCED_SOURCES: Record<ScannedDomain, string> = {
  governance: 'governance/rules/',
}

const ADAPTERS: Record<ScannedDomain, (root: string) => SyncAdapter> = {
  governance: createGovAdapter,
}

const INSTALL_MARKERS: Record<ScannedDomain, readonly string[]> = {
  governance: ['.claude', 'rules', 'canon'],
}

export interface StateCounts {
  readonly matching: number
  readonly stale: number
  readonly customized: number
  readonly drifted: number
  readonly orphaned: number
  readonly stranded: number
  readonly missing: number
  readonly retired: number
  readonly renamed: number
}

export interface DomainReport {
  readonly domain: ScannedDomain
  readonly stamped: boolean
  /** This domain's own anchor, not the target's most recent sync. */
  readonly commit?: string
  readonly syncedAt?: string
  readonly counts: StateCounts
  readonly entries: readonly ScanEntry[]
  readonly upstream: readonly UpstreamCommit[]
  /**
   * Separates a toolkit that could not attribute from one that attributed and
   * found a local edit. Only the first is a capability the install lacks.
   */
  readonly historyUnavailable: boolean
  /** Recorded governance chain names the toolkit retired, set on the governance domain alone. */
  readonly retired?: readonly string[]
}

export interface UpstreamCommit {
  readonly sha: string
  readonly subject: string
}

/** Pending changes per category, from the same scan `canon tooling sync` reads. */
/**
 * `customized` counts a customization whose golden copy moved, which no write
 * touches, so a caller points at `canon tooling lift` rather than `--write`.
 */
export interface ToolingCounts {
  readonly configs: number
  readonly customized: number
  readonly seeds: number
  readonly scripts: number
  readonly deps: number
  readonly gitignore: number
}

/**
 * Tooling's own section. `measured` is the field the report exists for: without
 * it a target that never installed tooling and a target whose tooling is current
 * both render as zero changes, which is a claim rather than an absence of one.
 */
export interface ToolingReport {
  readonly measured: boolean
  /**
   * Stack names the install resolved, nearest first. Carried even when the
   * report is unmeasured, so a chain naming stacks this toolkit no longer ships
   * stays distinguishable from a target that recorded none.
   */
  readonly chain: readonly string[]
  /** Chain names the toolkit retired, which no sync clears and the render names with the way off. */
  readonly retired: readonly string[]
  readonly commit?: string
  readonly syncedAt?: string
  readonly counts: ToolingCounts
  readonly changes: number
}

const UNMEASURED_TOOLING: ToolingReport = {
  measured: false,
  chain: [],
  retired: [],
  counts: {
    configs: 0,
    customized: 0,
    seeds: 0,
    scripts: 0,
    deps: 0,
    gitignore: 0,
  },
  changes: 0,
}

/**
 * Seeded hooks the target holds and its `settings.json` never runs, read from `settings.json` alone
 * since `settings.local.json` is gitignored. `unreadable` counts as drift, and a hook the project
 * declined never reaches `unwired`, since `canon claude decline` is the opt-out.
 */
export interface HooksReport {
  readonly state: 'read' | 'absent' | 'unreadable' | 'skipped'
  readonly unwired: readonly UnwiredHook[]
  /**
   * Retired seed scripts `settings.json` still runs, present only when it names one. Sync deletes an
   * attributed one with its entries, and an edited one stays for the hand removal named here. A `waiting`
   * or customized script is left out, since removing it by hand would lose what the hold keeps.
   */
  readonly retired?: readonly RetiredHook[]
  /**
   * Hook scripts `canon sync` would add, replace, or delete, present only when it would write one. A
   * deleted retired script takes its settings entries with it.
   */
  readonly writes?: readonly HookWrite[]
  /** Hooks the sync leaves in place, edited or waiting on the plugin, present only when one is held. */
  readonly held?: readonly HeldHook[]
  /** Why the plugin does not yet run the `waiting` hooks' checks, present only when one is held. */
  readonly pluginGap?: PluginGap
  readonly reason?: string
}

/** A settings entry running a script the seed no longer carries, with the edit that removes it. */
export interface RetiredHook {
  readonly event: string
  readonly script: string
  readonly removal: string
}

/** Each retired seed script, mapped to the clause saying why its removal loses nothing. */
export const RETIRED_HOOKS: Readonly<Record<string, string>> = {
  'index-reminder.sh':
    'it showed no firing in about 2,000 measured sessions and nothing replaces it',
  ...Object.fromEntries(
    Object.entries(PLUGIN_RUN_HOOKS).map(([script, check]) => [
      script,
      `the canon plugin runs its check as ${check}`,
    ]),
  ),
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Every entry in a settings `hooks` value that runs a retired script, once per event and script. */
export function findRetiredHooks(hooks: unknown): RetiredHook[] {
  if (!isObject(hooks)) return []
  const found = new Map<string, RetiredHook>()
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) continue
    for (const group of groups) {
      if (!isObject(group) || !Array.isArray(group.hooks)) continue
      for (const entry of group.hooks) {
        const script = isObject(entry) ? scriptOf(entry.command) : undefined
        const reason = script === undefined ? undefined : RETIRED_HOOKS[script]
        if (script === undefined || reason === undefined) continue
        found.set(`${event}\0${script}`, {
          event,
          script,
          removal: `Remove the ${event} entry running ${script} from .claude/settings.json and delete .claude/hooks/${script}, since ${reason}.`,
        })
      }
    }
  }
  return [...found.values()].sort(
    (left, right) =>
      left.event.localeCompare(right.event) ||
      left.script.localeCompare(right.script),
  )
}

const SKIPPED_HOOKS: HooksReport = { state: 'skipped', unwired: [] }

/**
 * Reads the hook wiring, and with a seeds report built with the retired hook list, the script writes
 * `canon sync` would make, through the same plan the sync applies.
 */
export async function buildHooksReport(
  toolkitRoot: string,
  target: string,
  seeds?: SeedsReport,
  readGap?: PluginGapReader,
): Promise<HooksReport> {
  if (target === toolkitRoot) return SKIPPED_HOOKS

  const scripts = await readHookScripts(toolkitRoot, target, seeds, readGap)
  const read = await readSessionDefaults(target, toolkitRoot)
  if (read.kind === 'refused') {
    return { state: 'unreadable', unwired: [], ...scripts, reason: read.reason }
  }
  if (read.kind === 'absent') {
    return { state: 'absent', unwired: read.unwired, ...scripts }
  }

  // The read already parsed this source, so an empty file is the only shape left to special-case.
  const settings: unknown =
    read.source.trim() === '' ? {} : JSON.parse(read.source)
  const dispositions = stampedDispositions(readStamp(target), 'claude')
  const kept = new Set([
    ...(scripts.held ?? [])
      .filter((hook) => hook.state === 'waiting')
      .map((hook) => hook.rel),
    ...Object.keys(dispositions).filter(
      (rel) => dispositions[rel]?.disposition === 'customized',
    ),
  ])
  const retired = findRetiredHooks(
    isObject(settings) ? settings.hooks : undefined,
  ).filter((entry) => !kept.has(`.claude/hooks/${entry.script}`))
  return {
    state: 'read',
    unwired: read.plan.unwired,
    ...(retired.length > 0 ? { retired } : {}),
    ...scripts,
  }
}

async function readHookScripts(
  toolkitRoot: string,
  target: string,
  seeds: SeedsReport | undefined,
  readGap: PluginGapReader | undefined,
): Promise<Pick<HooksReport, 'writes' | 'held' | 'pluginGap'>> {
  if (seeds === undefined) return {}
  const { writes, held, pluginGap } = await readHookSync(
    toolkitRoot,
    target,
    seeds,
    readGap,
  )
  return {
    ...(writes.length > 0 ? { writes } : {}),
    ...(held.length > 0 ? { held } : {}),
    ...(pluginGap === undefined ? {} : { pluginGap }),
  }
}

export interface CheckReport {
  readonly covers: readonly StampDomain[]
  /**
   * True when the stamp `readStamp` found sits at a retired path rather than the current one, read only.
   *
   * canon-keep-retired
   * The two are `.claude/aitk/config.json` and `.claude/aitk.json`.
   */
  readonly stampAtLegacyPath: boolean
  /** False when the target is not a toolkit project, so every section stays empty. */
  readonly managed: boolean
  readonly domains: readonly DomainReport[]
  /**
   * Reported beside the domains rather than as one of them, because tooling
   * carries no per-file entries and no upstream range, so it fills almost none
   * of `DomainReport`.
   */
  readonly tooling: ToolingReport
  /**
   * Reported beside the domains rather than as one of them, because seeds carry
   * no stamp and produce no change. See `@/sync/seeds-report`.
   */
  readonly seeds: SeedsReport
  readonly superseded: readonly SupersededEntry[]
  readonly unmigrated: readonly UnmigratedDomain[]
  /**
   * Report-only like `superseded`, since a target's CI gating on `--exit-code`
   * would otherwise start failing on a layout nobody asked it to move yet.
   */
  readonly unmovedSurfaces: readonly UnmovedSurface[]
  readonly newSkills: readonly string[]
  /**
   * Rules the toolkit authored after this target's governance anchor, filtered to what the target
   * could receive. It rides beside `newSkills`, since a reader acts on each with a different command.
   */
  readonly newRules: readonly string[]
  /**
   * The one section built by walking the target rather than the catalog. It reports beside
   * `superseded`, `unmigrated`, and `newSkills`, each of which answers a narrower question.
   */
  readonly reverse: ReverseReport
  readonly hooks: HooksReport
  /** Leftovers of an older settings seed, report-only since the project may want one and only a hand edit removes it. */
  readonly permissions: PermissionsReport
  /**
   * Leftovers in the user's own settings, reported on an unmanaged target too since they describe
   * the machine. `hasDrift` ignores them, since a project's CI cannot fix a person's machine.
   */
  readonly userSettings: UserSettingsReport
  /**
   * The binary running the check, not the target, reported on an unmanaged target too. `hasDrift`
   * ignores it, since a registry lookup in a gating check would fail CI offline.
   */
  readonly skew: SkewReport
}

/**
 * Scanned domains this target should have stamped and has not. An unmigrated domain is excluded,
 * since the relocation is its remedy rather than a sync.
 */
export function uncoveredDomains(report: CheckReport): ScannedDomain[] {
  const unmigrated = new Set(report.unmigrated.map((entry) => entry.domain))

  return SCANNED_DOMAINS.filter(
    (domain) => !report.covers.includes(domain) && !unmigrated.has(domain),
  )
}

export function installedStampDomains(target: string): ScannedDomain[] {
  return SCANNED_DOMAINS.filter((domain) =>
    isDirectory(join(target, ...INSTALL_MARKERS[domain])),
  )
}

/**
 * Reads the chain the install recorded and scans against those stacks rather than re-resolving
 * from the leaf, since a `--skip` run installed fewer layers. A chain where none resolve reads
 * as unmeasured.
 */
export function buildToolingReport(
  toolkitRoot: string,
  target: string,
  stamp: Stamp | undefined,
): ToolingReport {
  const chain = stampedChain(stamp, 'tooling')
  const manifests = resolveRecorded(toolkitRoot, chain)

  const retired = retiredStacksIn(stamp, 'tooling')
  if (manifests.length === 0) return { ...UNMEASURED_TOOLING, chain, retired }

  const result = scan(manifests, target)
  const record = stamp?.domains.tooling

  return {
    measured: true,
    chain,
    retired,
    commit: record?.commit,
    syncedAt: record?.syncedAt,
    counts: {
      configs: result.configs.filter((entry) => entry.state !== 'matching')
        .length,
      customized: result.dispositions.filter((entry) => entry.moved === true)
        .length,
      seeds: result.seeds.filter((entry) => entry.state === 'missing').length,
      scripts: result.scripts.filter((entry) => entry.state !== 'matching')
        .length,
      deps: result.deps.filter((entry) => entry.state === 'missing').length,
      gitignore: result.gitignore.filter((entry) => entry.state === 'missing')
        .length,
    },
    changes: result.totalChanges,
  }
}

/**
 * Loads each recorded stack whole. When the recorded chain stops short of its last stack's
 * parent, the install skipped that parent, so it is re-resolved with it as the skip, and kept
 * only when its whole stacks are exactly the recorded ones.
 */
export function resolveRecorded(
  toolkitRoot: string,
  recorded: readonly string[],
): Manifest[] {
  const addOns = recorded
    .map((name) => loadManifest(toolkitRoot, name))
    .filter((manifest) => manifest !== undefined)
    .filter(isAddOn)
  const addOnNames = new Set(addOns.map((manifest) => manifest.name))
  const core = recorded.filter((name) => !addOnNames.has(name))

  return [...resolveCore(toolkitRoot, core), ...addOns]
}

function resolveCore(
  toolkitRoot: string,
  recorded: readonly string[],
): Manifest[] {
  const loaded = recorded
    .map((name) => loadManifest(toolkitRoot, name))
    .filter((manifest) => manifest !== undefined)

  const parent = loaded.at(-1)?.parent
  if (
    loaded.length !== recorded.length ||
    parent === undefined ||
    recorded.includes(parent)
  ) {
    return loaded
  }

  const resolved = resolveChain(toolkitRoot, recorded[0], {
    skipStack: parent,
  })
  const whole = resolved.filter(isWholeStack).map((manifest) => manifest.name)
  return whole.join('\0') === recorded.join('\0') ? resolved : loaded
}

/**
 * Whether the target is a toolkit-managed project at all. Seeds are enumerated from the source,
 * so without this gate an untouched directory reports every seed as `missing`. An unmigrated
 * domain counts as a marker, since it proves an install before the layout moved.
 */
export function isManagedTarget(
  target: string,
  unmigrated: readonly UnmigratedDomain[],
): boolean {
  if (unmigrated.length > 0) return true

  return (
    isDirectory(join(target, '.claude')) ||
    existsSync(join(target, 'CLAUDE.md'))
  )
}

export function countStates(entries: readonly ScanEntry[]): StateCounts {
  return {
    matching: count(entries, 'matching'),
    stale: count(entries, 'stale'),
    customized: count(entries, 'customized'),
    drifted: count(entries, 'drifted'),
    orphaned: count(entries, 'orphaned'),
    stranded: count(entries, 'stranded'),
    missing: count(entries, 'missing'),
    retired: count(entries, 'retired'),
    renamed: count(entries, 'renamed'),
  }
}

/**
 * Whether a command could close the target's divergence. Orphaned files, superseded artifacts, seeds,
 * tooling, the reverse report, `missing`, a held hook, a retired hook's wiring, and a leftover permission
 * are excluded, since the project owns each or only a hand edit closes it. A hook write counts.
 */
export function hasDrift(report: CheckReport): boolean {
  if (report.unmigrated.length > 0) return true
  if (report.hooks.state === 'unreadable' || report.hooks.unwired.length > 0) {
    return true
  }
  if ((report.hooks.writes ?? []).length > 0) return true

  return report.domains.some(
    (domain) =>
      domain.counts.stale +
        domain.counts.customized +
        domain.counts.drifted +
        domain.counts.stranded +
        domain.counts.retired +
        domain.counts.renamed >
      0,
  )
}

/**
 * Bounds each domain's upstream read by that domain's own anchor and its own
 * source path. A shared anchor would let a gov sync advance the revision
 * snippets measures from, silently dropping a snippets change out of the read.
 */
export async function buildCheckReport(
  toolkitRoot: string,
  target: string,
  configDir?: string,
): Promise<CheckReport> {
  const stamp = readStamp(target)

  // Started before the local scan and awaited after it, so the network wait overlaps needed work.
  const skewRead = readSkew()

  const domains = await Promise.all(
    installedStampDomains(target).map((domain) =>
      buildDomainReport(toolkitRoot, target, stamp, domain),
    ),
  )

  const anchors = domains
    .map((domain) => domain.commit)
    .filter((commit): commit is string => commit !== undefined)

  const unmigrated = detectUnmigrated(toolkitRoot, target)
  const managed = isManagedTarget(target, unmigrated)
  const userSettings = await buildUserSettingsReport(configDir)

  if (!managed) {
    return {
      covers: [],
      stampAtLegacyPath: isLegacyStamped(target),
      managed,
      domains: [],
      tooling: UNMEASURED_TOOLING,
      seeds: { entries: [], historyUnavailable: false },
      superseded: [],
      unmigrated: [],
      unmovedSurfaces: [],
      newSkills: [],
      newRules: [],
      reverse: emptyReverseReport(),
      hooks: SKIPPED_HOOKS,
      permissions: { state: 'skipped', leftovers: [] },
      userSettings,
      skew: await skewRead,
    }
  }

  const seeds = buildSeedsReport(
    toolkitRoot,
    target,
    Object.keys(RETIRED_HOOKS),
  )

  return {
    covers: stamp?.covers ?? [],
    stampAtLegacyPath: isLegacyStamped(target),
    managed,
    domains,
    tooling: buildToolingReport(toolkitRoot, target, stamp),
    seeds,
    superseded: collectSuperseded(target),
    unmigrated,
    unmovedSurfaces: detectUnmovedSurfaces(target),
    newSkills: await readNewSkills(toolkitRoot, anchors),
    newRules: await readNewRules(toolkitRoot, target, stamp),
    reverse: buildReverseReport(toolkitRoot, target),
    hooks: await buildHooksReport(toolkitRoot, target, seeds),
    permissions: await buildPermissionsReport(toolkitRoot, target),
    userSettings,
    skew: await skewRead,
  }
}

async function buildDomainReport(
  toolkitRoot: string,
  target: string,
  stamp: Stamp | undefined,
  domain: ScannedDomain,
): Promise<DomainReport> {
  const plan = planSync(ADAPTERS[domain](toolkitRoot), target)
  const record = stamp?.domains[domain]
  const since = stampedCommit(stamp, domain)

  return {
    domain,
    stamped: record !== undefined,
    commit: since,
    syncedAt: record?.syncedAt,
    counts: countStates(plan.entries),
    entries: plan.entries,
    historyUnavailable: plan.historyUnavailable,
    ...(domain === 'governance'
      ? { retired: retiredStacksIn(stamp, 'governance') }
      : {}),
    upstream:
      since === undefined
        ? []
        : await readUpstream(toolkitRoot, since, SYNCED_SOURCES[domain]),
  }
}

export function retiredStacksIn(
  stamp: Stamp | undefined,
  domain: 'tooling' | 'governance',
): string[] {
  return stampedChain(stamp, domain).filter(
    (name) => findRetiredStack(name) !== undefined,
  )
}

export function parseUpstream(log: string): UpstreamCommit[] {
  const commits: UpstreamCommit[] = []

  for (const line of log.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue

    const boundary = trimmed.indexOf(' ')
    if (boundary === -1) continue

    commits.push({
      sha: trimmed.slice(0, boundary),
      subject: trimmed.slice(boundary + 1),
    })
  }

  return commits
}

/** A skill is new when its `SKILL.md` was added, not when a support file was. */
export function parseNewSkills(paths: string): string[] {
  const names = paths
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.endsWith('/SKILL.md'))
    .map((line) => line.split('/').at(-2))
    .filter((name): name is string => name !== undefined)

  return [...new Set(names)].sort()
}

/**
 * What the target's `.claude/rules/` proves about its entitlement: `held` is every rule name it
 * carries and `folders` every rule folder they sit in. `successorOf` adds a held rule's new name,
 * so the fallback does not report it as new.
 */
export function readInstalledRules(
  target: string,
  successorOf?: (name: string) => string | undefined,
): {
  held: Set<string>
  folders: Set<string>
} {
  const dir = join(target, ...INSTALL_MARKERS.governance)
  const held = new Set<string>()
  const folders = new Set<string>()
  if (!isDirectory(dir)) return { held, folders }

  for (const rel of new Bun.Glob('**/*.md').scanSync({
    cwd: dir,
    onlyFiles: true,
    dot: true,
  })) {
    const posix = rel.split(sep).join('/')
    const boundary = posix.indexOf('/')

    const name = basename(posix, '.md')
    held.add(name)
    const successor = successorOf?.(name)
    if (successor !== undefined) held.add(successor)
    if (boundary > 0) folders.add(posix.slice(0, boundary))
  }

  return { held, folders }
}

/**
 * Narrows rules added upstream to the ones this target could receive and does not already hold.
 * The folder test over-reports inside a shared folder, and the `held` test keeps a rule that
 * moved folders out, since a rename reaches this diff as an addition.
 */
export function selectNewRules(
  paths: string,
  held: ReadonlySet<string>,
  folders: ReadonlySet<string>,
): string[] {
  const prefix = 'governance/rules/'
  const names = new Set<string>()

  for (const line of paths.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith(prefix) || !trimmed.endsWith('.md')) continue

    const rel = trimmed.slice(prefix.length)
    const boundary = rel.indexOf('/')
    const folder = boundary === -1 ? '' : rel.slice(0, boundary)
    const name = basename(rel, '.md')

    if (held.has(name)) continue
    if (folder !== '' && !folders.has(folder)) continue

    names.add(name)
  }

  return [...names].sort()
}

/**
 * Rule folders holding a rule the base stack resolves to. Every stack extends base, so a new rule
 * beside one of base's reaches every target, including a folder no installed tree carries yet.
 */
export function baseFolders(root: string): Set<string> {
  const resolution = resolveRules(root, 'base')
  if (!resolution.ok) return new Set()

  return new Set(
    lookupRules(root, resolution.rules)
      .found.map((source) => source.subdir.split(sep)[0] ?? '')
      .filter((folder) => folder !== ''),
  )
}

/**
 * Rules the target is entitled to and lacks. A recorded chain answers through `resolveMissingRules`;
 * a target stamped before chains, or naming a retired stack, falls back to a diff from its own
 * governance anchor, and with neither it reports nothing.
 */
export async function readNewRules(
  root: string,
  target: string,
  stamp: Stamp | undefined,
): Promise<string[]> {
  const chain = stampedChain(stamp, 'governance')
  const stack = chain[0]

  if (stack !== undefined && resolveRules(root, stack).ok) {
    return resolveMissingRules(root, target, chain)
      .map((source) => source.rule)
      .sort()
  }

  const since = stampedCommit(stamp, 'governance')
  if (since === undefined) return []

  const paths = await read(root, [
    'diff',
    '--name-only',
    '--diff-filter=A',
    `${since}..HEAD`,
    '--',
    'governance/rules/',
  ])

  const { held, folders } = readInstalledRules(target, successorResolver(root))
  return selectNewRules(paths, held, folders.union(baseFolders(root)))
}

async function readUpstream(
  root: string,
  since: string,
  sourcePath: string,
): Promise<UpstreamCommit[]> {
  const log = await read(root, [
    'log',
    '--oneline',
    '--no-decorate',
    `${since}..HEAD`,
    '--',
    sourcePath,
  ])

  return parseUpstream(log)
}

/**
 * Skills are not domain-scoped, so the read runs from the oldest anchor across
 * domains. Over-reporting a skill costs a line, while measuring from the newest
 * would hide one that arrived before the most recent domain sync.
 */
async function readNewSkills(
  root: string,
  anchors: readonly string[],
): Promise<string[]> {
  const since = await oldestAnchor(root, anchors)
  if (since === undefined) return []

  const paths = await read(root, [
    'diff',
    '--name-only',
    '--diff-filter=A',
    `${since}..HEAD`,
    '--',
    'claude/skills/',
  ])

  return parseNewSkills(paths)
}

async function oldestAnchor(
  root: string,
  anchors: readonly string[],
): Promise<string | undefined> {
  const unique = [...new Set(anchors)]
  let oldest = unique[0]

  for (const candidate of unique.slice(1)) {
    if (await isAncestor(root, candidate, oldest)) oldest = candidate
  }

  return oldest
}

async function isAncestor(
  root: string,
  candidate: string,
  reference: string,
): Promise<boolean> {
  const result = await execa(
    'git',
    ['-C', root, 'merge-base', '--is-ancestor', candidate, reference],
    { reject: false, env: gitEnv(), extendEnv: false },
  )

  return result.exitCode === 0
}

/**
 * A toolkit outside a git clone, or a stamped revision this clone has never seen, yields no
 * range. Scrubbed through `gitEnv`, since a hook's `GIT_DIR` outranks `-C` and would report a
 * range for a tree nobody asked about.
 */
async function read(root: string, args: readonly string[]): Promise<string> {
  const result = await execa('git', ['-C', root, ...args], {
    reject: false,
    env: gitEnv(),
    extendEnv: false,
  })
  return result.exitCode === 0 ? result.stdout : ''
}

function count(
  entries: readonly ScanEntry[],
  state: ScanEntry['state'],
): number {
  return entries.filter((entry) => entry.state === state).length
}
