import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Command } from 'commander'
import { PROJECT_ROOT } from '@/roots/project'
import { RETIRED_HOOKS } from '@/sync/check'
import {
  type HookSync,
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
    '<path> is a seeded hook relative to the target, as `canon claude sync`',
    'lists it, such as .claude/hooks/plan-guard.sh. A retired hook the target',
    'still holds is accepted too. These verbs write the record kept under',
    'domains.claude.dispositions in canon/config/config.json, which',
    '`canon claude sync` reads to leave the hook alone. Nothing here deletes',
    'or edits the hook itself.',
    '',
    'Exit codes:',
    '  0  recorded',
    '  1  the target is missing or is the toolkit root, or refused: not-hook,',
    '     already-held, or missing-file',
    '',
  ]

  claude
    .command('decline')
    .description('Keep sync from ever writing or wiring one seeded hook')
    .argument('<path>', 'Hook path relative to the target')
    .argument('[target]', 'Target directory', '.')
    .helpOption('-h, --help', 'Show this help message')
    .option('--reason <text>', 'Record why the project declined it')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        ...hookDispositionHelp,
        'Examples:',
        '  canon claude decline .claude/hooks/search-reminder.sh',
        '  canon claude decline .claude/hooks/plan-guard.sh ../my-app --reason "no plans here"',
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
    .description('Keep the project copy of one seeded hook through every sync')
    .argument('<path>', 'Hook path relative to the target')
    .argument('[target]', 'Target directory', '.')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        ...hookDispositionHelp,
        'The shipped hook is still wired, and its hash is recorded as the base',
        'the project copy was taken from.',
        '',
        'Examples:',
        '  canon claude customize .claude/hooks/plan-guard.sh',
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
  const transition = transitionHook(
    action,
    stampedDispositions(readStamp(resolved), 'claude'),
    hook,
    hook !== undefined && existsSync(join(resolved, hook.rel)),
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
  outroSuccess(
    `Recorded ${rel} as ${entry?.disposition ?? action}. \`canon claude sync\` leaves it alone.`,
  )
  return 0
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
      logWarn(`${entry.rel} (waiting on the canon plugin, held)`)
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
      `settings.json could not be read, so no hook group is merged: ${settings.reason}`,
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
