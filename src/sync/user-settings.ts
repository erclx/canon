import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { isEmptyAttribution, readSettings } from '@/claude/settings'
import { shellQuote } from '@/cli/shell-quote'
import { claudeConfigDir } from '@/sessions/registry'

export interface UserSettingsLeftover {
  readonly key: 'attribution'
  /** What the setting does while it stays, as a sentence. */
  readonly effect: string
  readonly command: string
}

/**
 * Values an older `canon claude setup` left in the user's own `settings.json`. `unreadable` carries a
 * `reason` and no leftovers, which says nothing was looked at rather than clean.
 */
export interface UserSettingsReport {
  readonly state: 'read' | 'absent' | 'unreadable'
  readonly path: string
  readonly leftovers: readonly UserSettingsLeftover[]
  readonly reason?: string
}

/** Setup writes to `~/.claude` whatever `CLAUDE_CONFIG_DIR` says, so another folder has to be named. */
function setupCommand(configDir: string, home: string): string {
  return configDir === join(home, '.claude')
    ? 'canon claude setup'
    : `canon claude setup ${shellQuote(configDir)}`
}

/** Reads the machine's settings rather than the target's, and writes nothing. */
export async function buildUserSettingsReport(
  configDir: string = claudeConfigDir(),
  home: string = homedir(),
): Promise<UserSettingsReport> {
  const dir = resolve(configDir)
  const path = join(dir, 'settings.json')
  if (!existsSync(path)) return { state: 'absent', path, leftovers: [] }

  try {
    const { value } = await readSettings(path)
    const leftovers: UserSettingsLeftover[] = isEmptyAttribution(
      value.attribution,
    )
      ? [
          {
            key: 'attribution',
            effect: 'Commits and pull requests carry no Claude credit.',
            command: setupCommand(dir, home),
          },
        ]
      : []
    return { state: 'read', path, leftovers }
  } catch (error) {
    return {
      state: 'unreadable',
      path,
      leftovers: [],
      reason: error instanceof Error ? error.message : String(error),
    }
  }
}
