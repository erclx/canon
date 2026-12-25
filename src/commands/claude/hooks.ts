import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Command } from 'commander'
import { PROJECT_ROOT } from '@/roots/project'
import { RETIRED_HOOKS } from '@/sync/check'
import {
  type HookSync,
  PLUGIN_RUN_HOOKS,
  pluginGapNote,
  resolveHook,
  transitionHook,
} from '@/sync/hook-sync'
import { readStamp, stampedDispositions, writeDispositions } from '@/sync/stamp'
import { resolveTarget } from '@/targets/validate'
import {
  intro,
  logAdd,
  logRemove,
  logWarn,
  outro,
  outroSuccess,
} from '@/cli/ui'

interface HookDispositionOptions {
  readonly reason?: string
  readonly json?: boolean
}

/** Registers `canon claude decline` and `canon claude customize` on the `claude` command. */
export function registerHookDispositions(claude: Command): void {
  const hookDispositionHelp = [
    '',
    '<check> is a check the canon plugin runs, such as plan-guard, or the',
    'script it replaced, as .claude/hooks/plan-guard.sh. Both record one key',
    'under domains.claude.dispositions in canon/config/config.json, which the',
    'plugin and `canon claude sync` read. Nothing here deletes or edits a',
    'script itself.',
    '',
    'Exit codes:',
    '  0  recorded',
    '  1  the target is missing or is the toolkit root, or refused: not-hook,',
    '     already-held, or missing-file',
    '',
  ]

  claude
    .command('decline')
    .description('Turn off one canon check in a project')
    .argument('<check>', 'Check name, or its old script path')
    .argument('[target]', 'Target directory', '.')
    .helpOption('-h, --help', 'Show this help message')
    .option('--reason <text>', 'Record why the project declined it')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        ...hookDispositionHelp,
        'Examples:',
        '  canon claude decline search-reminder',
        '  canon claude decline plan-guard ../my-app --reason "no plans here"',
        '',
      ].join('\n'),
    )
    .action(
      async (path: string, target: string, opts: HookDispositionOptions) => {
        process.exitCode = await runHookDisposition(
          'decline',
          path,
          target,
          opts,
        )
      },
    )

  claude
    .command('customize')
    .description('Keep the project copy of one hook script through every sync')
    .argument('<check>', 'Check name, or its old script path')
    .argument('[target]', 'Target directory', '.')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        ...hookDispositionHelp,
        'The project copy stays wired and runs in place of the plugin check.',
        '',
        'Examples:',
        '  canon claude customize plan-guard',
        '',
      ].join('\n'),
    )
    .action(
      async (path: string, target: string, opts: HookDispositionOptions) => {
        process.exitCode = await runHookDisposition(
          'customize',
          path,
          target,
          opts,
        )
      },
    )
}

/**
 * Records one hook's disposition. A refusal names a stable reason on stdout under `--json`, the shape
 * `canon tooling decline` writes, so one parser reads both.
 */
async function runHookDisposition(
  action: 'decline' | 'customize',
  input: string,
  target: string,
  opts: HookDispositionOptions,
): Promise<number> {
  intro(`canon claude ${action}`)

  const resolved = resolveTarget(target, PROJECT_ROOT)
  if (typeof resolved === 'number') return resolved

  const hook = resolveHook(PROJECT_ROOT, input, Object.keys(RETIRED_HOOKS))
  const present = hook !== undefined && existsSync(join(resolved, hook.rel))
  const transition = transitionHook(
    action,
    stampedDispositions(readStamp(resolved), 'claude'),
    hook,
    present,
    opts.reason,
  )
  if (!transition.ok) {
    logWarn(transition.message)
    if (opts.json === true) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, reason: transition.reason, message: transition.message })}\n`,
      )
    }
    outro()
    return 1
  }

  const rel = hook?.rel ?? input
  await writeDispositions(
    resolved,
    { domain: 'claude', toolkitRoot: PROJECT_ROOT },
    transition.dispositions,
    new Date(),
  )
  const entry = transition.dispositions[rel]
  if (opts.json === true) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, action, path: rel, entry })}\n`,
    )
  }
  if (action === 'decline' && present) {
    logWarn(
      `${rel} still runs from .claude/settings.json. Delete the script and its entry by hand to stop it.`,
    )
  }
  outroSuccess(
    action === 'decline'
      ? describeDecline(rel)
      : `Recorded ${rel} as customized. \`canon claude sync\` leaves it alone.`,
  )
  return 0
}

/** What a recorded decline changes, since only a check's own name turns the plugin's check off. */
export function describeDecline(rel: string): string {
  const script = basename(rel)
  const check = PLUGIN_RUN_HOOKS[script]
  if (check === undefined) {
    return `Recorded ${rel} as declined. \`canon claude sync\` leaves it alone.`
  }
  return script === `${check}.sh`
    ? `Recorded ${rel} as declined. The canon plugin no longer runs ${check} here.`
    : `Recorded ${rel} as declined. Its check is part of ${check}, which still runs. Run \`canon claude decline ${check}\` to turn that off.`
}

export function describeUpdates(gitignore: number, hooks: number): string {
  const parts: string[] = []
  if (hooks > 0) parts.push(`${hooks} hooks`)
  if (gitignore > 0) parts.push(`${gitignore} .gitignore`)
  return parts.join(', ')
}

/**
 * Lists each hook write and held hook, returning the count of changes the apply makes, with the
 * settings merge counted as one. A held hook names both ways to settle it.
 */
export function renderHookSync(
  sync: HookSync,
  historyUnavailable: boolean,
): number {
  for (const write of sync.writes) {
    if (write.action === 'delete') logRemove(`${write.rel} (retired)`)
    else
      logAdd(`${write.rel} (${write.action === 'add' ? 'missing' : 'stale'})`)
  }
  for (const entry of sync.held) {
    if (entry.state === 'waiting') {
      logWarn(`${entry.rel} (waiting, held)`)
      continue
    }
    const settle =
      entry.state === 'retired'
        ? 'The toolkit no longer ships it and this copy matches no shipped version. Delete it by hand'
        : 'Merge it by hand against the toolkit copy'
    logWarn(
      `${entry.rel} (${entry.state}, held). ${settle}, or run \`canon claude customize ${entry.rel}\` to keep it`,
    )
  }
  if (sync.pluginGap !== undefined) logWarn(pluginGapNote(sync.pluginGap))
  if (historyUnavailable) {
    logWarn(
      'This toolkit has no git history, so every hook that differs is held.',
    )
  }

  const { settings } = sync
  if (settings.state === 'unreadable') {
    logWarn(
      `settings.json could not be read, so no hook script is deleted until it is fixed: ${settings.reason}`,
    )
    return sync.writes.length
  }
  if (settings.state === 'absent') return sync.writes.length

  for (const entry of settings.removed) {
    logRemove(`settings.json ${entry.event} entry running ${entry.script}`)
  }
  for (const entry of settings.wired) {
    logAdd(`settings.json ${entry.event} entry running ${entry.script}`)
  }
  return sync.writes.length + (settings.changed ? 1 : 0)
}
