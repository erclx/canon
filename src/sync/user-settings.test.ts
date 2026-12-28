import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claudeConfigDir } from '@/sessions/registry'
import { buildUserSettingsReport } from '@/sync/user-settings'

const EMPTY_PAIR = '{ "attribution": { "commit": "", "pr": "" } }'

let HOME: string
let DIR: string

beforeEach(() => {
  HOME = mkdtempSync(join(tmpdir(), 'canon-user-settings-'))
  DIR = join(HOME, '.claude')
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(HOME, { recursive: true, force: true })
})

/** Writes a settings file into a config folder it creates, and returns its path. */
function writeSettings(dir: string, source: string): string {
  const path = join(dir, 'settings.json')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path, source)
  return path
}

describe('buildUserSettingsReport', () => {
  it('should name the empty pair with what it hides and the command that clears it', async () => {
    const path = writeSettings(DIR, EMPTY_PAIR)

    expect(await buildUserSettingsReport(DIR, HOME)).toEqual({
      state: 'read',
      path,
      leftovers: [
        {
          key: 'attribution',
          effect: 'Commits and pull requests carry no Claude credit.',
          command: 'canon claude setup',
        },
      ],
    })
  })

  it.each([
    ['a custom value', '{ "attribution": { "commit": "by me", "pr": "" } }'],
    ['false', '{ "attribution": false }'],
    [
      'the pair with a third key',
      '{ "attribution": { "commit": "", "pr": "", "sessionUrl": false } }',
    ],
    ['no attribution', '{ "model": "opus" }'],
    ['an empty file', ''],
  ])('should name nothing for %s', async (_name, source) => {
    writeSettings(DIR, source)

    const report = await buildUserSettingsReport(DIR, HOME)

    expect(report).toMatchObject({ state: 'read', leftovers: [] })
  })

  it('should read as absent when there is no settings file', async () => {
    const report = await buildUserSettingsReport(DIR, HOME)

    expect(report).toMatchObject({ state: 'absent', leftovers: [] })
  })

  it('should read as unreadable with a reason when the file is broken', async () => {
    const path = writeSettings(DIR, '{ "attribution": ')

    const report = await buildUserSettingsReport(DIR, HOME)

    expect(report).toMatchObject({ state: 'unreadable', leftovers: [] })
    expect(report.reason).toContain(path)
  })

  it('should name the folder in the command when it is not the default one', async () => {
    const dir = join(HOME, 'my config')
    writeSettings(dir, EMPTY_PAIR)

    const report = await buildUserSettingsReport(dir, HOME)

    expect(report.leftovers[0]?.command).toBe(`canon claude setup '${dir}'`)
  })
})

describe('claudeConfigDir', () => {
  it('should fall back to the home folder when CLAUDE_CONFIG_DIR is empty', () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', '')

    expect(claudeConfigDir()).toBe(join(homedir(), '.claude'))
  })
})
