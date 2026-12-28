import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, sep } from 'node:path'
import type { Command } from 'commander'
import { retiredStackMessage } from '@/cli/retired'
import { cliPath, cliRun } from '@/cli/run'
import { PROJECT_ROOT } from '@/roots/project'
import {
  buildCheckReport,
  type CheckReport,
  hasDrift,
  type ToolingReport,
  uncoveredDomains,
} from '@/sync/check'
import { createGitRunner, createPullRequestOpener, hasGh } from '@/sync/git'
import type { PluginGap } from '@/claude/plugin-installed'
import { type HeldHook, type HookWrite, pluginGapNote } from '@/sync/hook-sync'
import {
  detectDomains,
  installedDomains,
  isTreeClean,
  shouldSync,
  SYNC_DOMAINS,
  type SyncDomain,
} from '@/sync/target'
import type { UnclaimedFolder } from '@/sync/reverse'
import type { UserSettingsReport } from '@/sync/user-settings'
import { runGitWorkflow } from '@/sync/workflow'
import { resolveTarget } from '@/targets/validate'
import {
  intro,
  isNonInteractive,
  logError,
  logInfo,
  logStep,
  logWarn,
  outro,
  palette,
} from '@/cli/ui'
import { describeSkew } from '@/version/skew'

const SYNC_ARGS: Record<SyncDomain, readonly string[]> = {
  governance: ['gov', 'sync'],
  claude: ['claude', 'sync'],
}

interface SyncOptions {
  readonly check?: boolean
  readonly json?: boolean
  readonly exitCode?: boolean
}

export function register(program: Command): void {
  program
    .command('sync')
    .description('Sync all installed domains in a project')
    .argument('[target]', 'Target directory', '.')
    .option('--check', 'Report drift without writing anything')
    .option('--json', 'Emit the drift report as JSON on stdout')
    .option('--exit-code', 'Exit 1 when drift is found, for CI')
    .helpOption('-h, --help', 'Show this help message')
    .addHelpText(
      'after',
      [
        '',
        'Runs `canon gov sync` and `canon claude sync` on each domain',
        'installed, so each carries its own replace behavior: governance',
        'replaces an edited rule and deletes a retired one, and claude writes',
        '.gitignore and deletes each hook script the canon plugin took over,',
        'holding one the project edited, or all while the plugin cannot run',
        'them, and cutting only their groups from .claude/settings.json.',
        'Tooling is not synced. Refuses a dirty working tree.',
        '',
        '--check also names each .claude/settings.json permission entry the',
        'toolkit once wrote and has since dropped, under `permissions`. No',
        'sync removes one, and none counts toward --exit-code.',
        '',
        'It names an empty attribution setting an older canon left in your',
        'own user settings too, under `userSettings`, with the command that',
        'clears it. That is about the machine, so it never counts either.',
        '',
        'Exit codes:',
        '  0  synced, no domain installed, or --check without --exit-code',
        '  1  the target or a dirty tree was refused, opening the pull request',
        '     failed, or --check --exit-code found drift',
        '',
        'Examples:',
        '  canon sync',
        '  canon sync ../my-app',
        '  canon sync --check',
        '  canon sync --check --json',
        '  canon sync --check --exit-code',
        '',
      ].join('\n'),
    )
    .action(async (target: string, options: SyncOptions) => {
      process.exitCode =
        options.check === true
          ? await runCheck(target, options)
          : await runSync(target)
    })
}

/**
 * Reads the same plan a sync would apply and writes nothing. Drift between
 * syncs is normal, so the default exit stays 0 and CI opts into failing.
 */
async function runCheck(target: string, options: SyncOptions): Promise<number> {
  const resolved = resolveTarget(target, PROJECT_ROOT)
  if (typeof resolved === 'number') return resolved

  const report = await buildCheckReport(PROJECT_ROOT, resolved)

  if (options.json === true) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } else {
    renderCheck(report)
  }

  return options.exitCode === true && hasDrift(report) ? 1 : 0
}

function renderCheck(report: CheckReport): void {
  intro('canon sync --check')

  renderSkew(report)
  renderUserSettings(report)

  if (report.stampAtLegacyPath) {
    logWarn(
      'Stamp found at a retired path. Move it to canon/config/config.json.',
    )
  }

  if (!report.managed) {
    logStep('Not a toolkit project')
    logWarn('No .claude/ directory and no CLAUDE.md at the target.')
    logInfo(
      'Run `canon init` to install, or /canon:target-setup to resolve a stack.',
    )
    outro()
    return
  }

  for (const domain of report.domains) {
    logStep(domain.domain)

    if (domain.commit === undefined) {
      logWarn(
        domain.historyUnavailable
          ? 'Not stamped, and this toolkit has no git history. Drift below is reported unattributed.'
          : 'Not stamped. Drift below is attributed from toolkit history.',
      )
    } else {
      logInfo(`Synced from ${domain.commit} on ${domain.syncedAt}`)
    }

    for (const name of domain.retired ?? []) {
      logWarn(retiredStackMessage(name, 'governance'))
    }

    for (const entry of domain.entries) {
      if (entry.state === 'matching' || entry.state === 'orphaned') continue
      logWarn(entry.notice ?? `${entry.rel} (${entry.state})`)
    }

    const {
      stale,
      customized,
      drifted,
      stranded,
      retired,
      renamed,
      orphaned,
      missing,
    } = domain.counts
    if (stale + customized + drifted + stranded + retired + renamed === 0) {
      logInfo(orphaned === 0 ? 'up to date' : `up to date (${orphaned} local)`)
    }
    // A missing rule is a deficiency and a local file is not, so it prints on its own line.
    if (missing > 0) {
      logWarn(`${missing} listed by the stack, not installed`)
    }

    for (const commit of domain.upstream) {
      logInfo(`${commit.sha} ${commit.subject}`)
    }
  }

  renderTooling(report)

  for (const entry of report.unmigrated) {
    logStep(`${entry.domain} (not migrated)`)
    logWarn(
      `${entry.files} files at ${entry.rootPath}/, nothing at ${entry.installPath}/`,
    )
    logInfo('Move the content yourself. No sync command touches these.')
  }

  if (report.unmovedSurfaces.length > 0) {
    logStep('Surfaces at the old .claude/ root')
    for (const entry of report.unmovedSurfaces) {
      logWarn(`${entry.rel} (moves to ${entry.movesTo})`)
    }
    logInfo(
      'Rules glob the canon/ spelling only. Run `canon migrate surface-roots` to move these.',
    )
  }

  renderSeeds(report)
  renderHooks(report)
  renderPermissions(report)

  if (report.superseded.length > 0) {
    logStep('Superseded by a newer layout')
    for (const entry of report.superseded) {
      logWarn(`${entry.rel} (replaced by ${entry.replacedBy}/)`)
    }
    logInfo('Move the content yourself. No sync command touches these.')
  }

  if (report.newSkills.length > 0) {
    logStep('New skills, no sync needed')
    for (const name of report.newSkills) logInfo(name)
  }

  // Warned, since a rule reaches the target only on install, which no sync does.
  if (report.newRules.length > 0) {
    logStep('New rules, never installed')
    for (const name of report.newRules) logWarn(name)
    // `install` re-resolves the whole stack, so the remedy names both routes.
    logInfo(
      'Run `canon gov install <stack>` to take the whole stack again, or `--add <rule>` to take one.',
    )
  }

  renderUnclaimed(report)

  outro()
  // Scanned domains only, since tooling renders a section on every managed target.
  const uncovered = uncoveredDomains(report)
  if (uncovered.length === 0) return

  const { GREY, NC } = palette(process.stderr)
  process.stderr.write(
    `${GREY}Unstamped: ${uncovered.join(', ')}. Run the matching sync to record one.${NC}\n`,
  )
}

/**
 * The binary reports before any domain does, since a stale binary makes every
 * section below it a reading from the wrong toolkit. It prints on all three
 * states, since a check quiet when the registry is unreachable reads as clean.
 */
function renderSkew(report: CheckReport): void {
  const { skew } = report
  logStep('toolkit version')

  if (skew.state === 'behind') {
    logWarn(describeSkew(skew))
    return
  }

  logInfo(describeSkew(skew))
}

function renderUserSettings(report: CheckReport): void {
  const { warning, next } = userSettingsNotes(report.userSettings, homedir())
  if (warning === undefined) return

  logStep('user settings')
  logWarn(warning)
  for (const note of next) logInfo(note)
}

/**
 * What the user settings section says, with no `warning` when there is nothing to report. It says how
 * to keep the setting too, since a person who hides credit on purpose wrote the same value.
 */
export function userSettingsNotes(
  report: UserSettingsReport,
  home: string,
): { readonly warning?: string; readonly next: readonly string[] } {
  if (report.state === 'unreadable') {
    return {
      warning: `Not read, so leftovers are unknown: ${report.reason}`,
      next: [],
    }
  }
  const [leftover] = report.leftovers
  if (leftover === undefined) return { next: [] }

  const path = report.path.startsWith(`${home}${sep}`)
    ? `~${report.path.slice(home.length)}`
    : report.path
  return {
    warning: `${path} hides Claude's credit on commits and pull requests. An older canon wrote this value, so it may not be your choice.`,
    next: [
      `Run \`${leftover.command}\` to clear it. It also refreshes your statusline, permissions, and skill budget.`,
      'To hide credit on purpose, add `"sessionUrl": false` beside the two empty strings, and this stops.',
      'From Claude Code 2.1.281, `"attribution": false` does the same. An older version rejects it and skips your whole settings file, deny rules included.',
    ],
  }
}

/**
 * Tooling prints whether it was measured before it prints any count, because a
 * target with no chain recorded produces the same zero a current target does.
 * Naming the state is the whole reason the section exists.
 */
function renderTooling(report: CheckReport): void {
  const { tooling } = report
  logStep('tooling')

  for (const name of tooling.retired) {
    logWarn(retiredStackMessage(name, 'tooling', tooling.chain))
  }

  if (!tooling.measured) {
    if (tooling.retired.length > 0) return
    const [state, next] = unmeasuredToolingNotes(tooling.chain)
    logWarn(state)
    logInfo(next)
    return
  }

  logInfo(`Chain: ${tooling.chain.join(' < ')}`)
  if (tooling.commit !== undefined) {
    logInfo(`Synced from ${tooling.commit} on ${tooling.syncedAt}`)
  }

  if (tooling.changes === 0) {
    logInfo('up to date')
    return
  }

  for (const [category, count] of Object.entries(tooling.counts)) {
    if (count > 0) logWarn(`${count} ${category}`)
  }
  const next = toolingNextStep(tooling)
  if (next !== undefined) logInfo(next)
}

/**
 * What an unmeasured tooling section says, and its next step. A first sync holds no file, so neither
 * line names `--write`, which would replace a project's own hooks and scripts with no preview.
 */
export function unmeasuredToolingNotes(
  chain: readonly string[],
): readonly [state: string, next: string] {
  return chain.length === 0
    ? [
        'No tooling recorded, so drift is unmeasured. `canon init` leaves base tooling out of a project that already has code.',
        'Run `canon tooling sync base` to see which of your files it would replace, then choose.',
      ]
    : [
        `Recorded chain names no stack this toolkit ships: ${chain.join(' < ')}.`,
        'Run `canon tooling sync <stack>` to see which of your files it would replace, then choose.',
      ]
}

/**
 * The step a drifted tooling section ends on. A chain holding a retired stack
 * gets none, since a base write over its verify list drops its checks and the
 * retired line above already carries the safe way forward.
 */
export function toolingNextStep(tooling: ToolingReport): string | undefined {
  if (tooling.retired.length > 0) return undefined
  return tooling.changes === tooling.counts.customized
    ? 'A customized config moved upstream, and no write touches it. Run `canon tooling diff` to see which, and `canon tooling lift <path>` to take it.'
    : 'Run `canon tooling sync --check` to see which files, `--write` to apply.'
}

/**
 * Seeds print their own section because no sync command applies them. A `stale`
 * seed is safe to take whole and a `drifted` one holds edits, which is the split
 * that decides what needs a hand merge.
 */
function renderSeeds(report: CheckReport): void {
  // A hook prints under `hooks`, since the sync writes it rather than leaving it to a hand merge.
  const notable = report.seeds.entries.filter(
    (entry) =>
      entry.state !== 'matching' &&
      !entry.rel.split(sep).join('/').startsWith('.claude/hooks/'),
  )

  if (notable.length === 0) return

  logStep('seeds')
  if (report.seeds.historyUnavailable) {
    logWarn('This toolkit has no git history. Drift below is unattributed.')
  }

  for (const entry of notable) {
    logWarn(`${entry.rel} (${entry.state})`)
  }

  logInfo(
    'A stale seed is safe to take whole. Merge a drifted one by hand against the toolkit copy.',
  )
}

/**
 * Hooks print only when a script would be written or held, or something is unwired, retired, or
 * unreadable, naming what closes each. A write, unwired, and unreadable count toward `--exit-code`,
 * and a retired entry names its hand removal unless the sync deletes its script.
 */
function renderHooks(report: CheckReport): void {
  const { hooks } = report
  const writes = hooks.writes ?? []
  const held = hooks.held ?? []
  const retired = hooks.retired ?? []
  if (
    hooks.state !== 'unreadable' &&
    writes.length + held.length + hooks.unwired.length + retired.length === 0
  ) {
    return
  }

  logStep('hooks')
  for (const write of writes) {
    logWarn(`${write.rel} (${HOOK_WRITE_STATE[write.action]})`)
  }
  for (const entry of held) {
    logWarn(`${entry.rel} (${entry.state}, held)`)
  }
  if (writes.length > 0) {
    logInfo('Run `canon sync` to write these.')
  }
  for (const note of heldHookNotes(
    held,
    report.seeds.historyUnavailable,
    hooks.pluginGap,
  )) {
    logInfo(note)
  }
  if (hooks.state === 'unreadable') {
    logWarn(`settings.json could not be read: ${hooks.reason}`)
    logInfo('Fix the file, then run `canon sync`.')
    return
  }

  const deleted = new Set(
    writes
      .filter((write) => write.action === 'delete')
      .map((write) => basename(write.rel)),
  )
  for (const entry of retired) {
    logWarn(
      deleted.has(entry.script)
        ? `${entry.script} (${entry.event}, retired). \`canon sync\` removes this entry with the script.`
        : `${entry.script} (${entry.event}, retired). ${entry.removal}`,
    )
  }
  if (hooks.unwired.length === 0) return
  for (const entry of hooks.unwired) {
    const tools = entry.tools.length > 0 ? ` for ${entry.tools.join('|')}` : ''
    logWarn(`${entry.script} (${entry.event}${tools}, unwired)`)
  }
  logInfo(
    hooks.state === 'absent'
      ? 'No settings.json runs these. Run `canon claude init` to seed it.'
      : 'Run `canon sync` to wire them, or `canon claude decline <path>` to opt out of one.',
  )
}

/**
 * Prints each leftover with what removing it changes, or that the lists went unread. Nothing prints
 * for a file read clean, since the section names a hand edit and no command.
 */
function renderPermissions(report: CheckReport): void {
  const { permissions } = report
  if (permissions.state === 'unreadable') {
    logStep('permissions')
    logWarn(`Not read, so leftovers are unknown: ${permissions.reason}`)
    return
  }
  if (permissions.leftovers.length === 0) return

  logStep('permissions the toolkit no longer writes')
  for (const leftover of permissions.leftovers) {
    logWarn(`${leftover.entry} (${leftover.list})`)
    logInfo(leftover.removal)
  }
}

/**
 * What settles a held hook, opening on the missing history when that is why every differing hook
 * was held, since an untouched stale hook then reads as held too.
 */
export function heldHookNotes(
  held: readonly HeldHook[],
  historyUnavailable: boolean,
  pluginGap?: PluginGap,
): string[] {
  const waiting = pluginGap === undefined ? [] : [pluginGapNote(pluginGap)]
  if (held.every((hook) => hook.state === 'waiting')) return waiting
  return [
    ...waiting,
    ...(historyUnavailable
      ? [
          'This toolkit has no git history, so every hook that differs is held, edited or not.',
        ]
      : []),
    'A held hook matches no shipped version the toolkit could read. Merge a drifted one by hand against the toolkit copy and delete a retired one by hand, or run `canon claude customize <path>` to keep either.',
  ]
}

const HOOK_WRITE_STATE: Record<HookWrite['action'], string> = {
  add: 'missing, sync adds it',
  update: 'stale, sync replaces it',
  delete: 'retired, sync deletes it',
}

/**
 * Names the attribution before the count, since a dropped folder and a
 * project-authored one are the same bytes at the same path. A folder history
 * proved the project owns is dropped from the render and kept in the JSON.
 */
function renderUnclaimed(report: CheckReport): void {
  const { unclaimed, historyUnavailable } = report.reverse
  const notable = unclaimed.filter((entry) => entry.attribution !== 'project')

  if (notable.length === 0 && !historyUnavailable) return

  logStep('No longer shipped by the toolkit')

  if (historyUnavailable) {
    logWarn('This toolkit has no git history, so nothing could be walked.')
    return
  }

  for (const entry of notable) {
    logWarn(`${entry.rel}/ (${describeUnclaimed(entry)})`)
  }

  logInfo(
    'Decide what happens to these yourself. No sync command touches them.',
  )
}

/**
 * State first, then the count, then where the content came from. The revision
 * is the commit that published the content the target still holds, never the
 * one that dropped it, so `git show` on it lands on the commit that added it.
 */
function describeUnclaimed(entry: UnclaimedFolder): string {
  const state =
    entry.attribution === 'dropped' ? 'dropped upstream' : 'unattributed'
  const counted = `${state}, ${entry.files} files`

  if (entry.since === undefined) return counted

  return `${counted}, content published at ${entry.since.slice(0, 7)}`
}

async function runSync(target: string): Promise<number> {
  intro('canon sync')

  const resolved = resolveTarget(target, PROJECT_ROOT)
  if (typeof resolved === 'number') return resolved

  const git = createGitRunner(resolved)
  const { GREY, NC, YELLOW } = palette(process.stderr)

  logStep('Checking working tree')
  if (!isTreeClean(await git.status([]))) {
    logError(
      'Working tree has uncommitted changes. Commit or stash before syncing.',
    )
    outro()
    return 1
  }
  logInfo('Working tree clean')

  logStep('Detecting domains')
  const states = detectDomains(resolved)
  for (const state of states) {
    if (state.installed) logInfo(state.domain)
    else logWarn(`${state.domain} (not installed, skipping)`)
  }

  if (installedDomains(states).length === 0) {
    outro()
    process.stderr.write(
      `\n${YELLOW}! No domains installed in target. Run domain install commands first.${NC}\n`,
    )
    return 0
  }

  outro()
  process.stderr.write('\n')

  await runDomainSyncs(resolved)

  const code = await runGitWorkflow(resolved, {
    git,
    pullRequests: (await hasGh())
      ? createPullRequestOpener(resolved)
      : undefined,
    now: new Date(),
    nonInteractive: isNonInteractive(),
  })

  if (existsSync(join(resolved, '.claude'))) {
    process.stderr.write(
      `${GREY}Tip: merge a drifted seed by hand against the toolkit copy, and take a stale one whole.${NC}\n`,
    )
  }

  return code
}

/**
 * Each domain sync runs as its own process, opening its own frames and
 * prompting for its own changes, so stdin stays inherited. Claude's stdin is
 * closed, since the combined pull request preview is the one confirmation gate.
 */
async function runDomainSyncs(target: string): Promise<void> {
  const path = cliPath(PROJECT_ROOT)

  for (const domain of SYNC_DOMAINS) {
    if (!shouldSync(target, domain)) continue

    await cliRun(path, [...SYNC_ARGS[domain], target], {
      nonInteractive: domain === 'claude',
    })()
  }
}
