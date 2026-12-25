import { execaSync } from 'execa'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'
import {
  buildPermissionsReport,
  findRetiredPermissions,
  RETIRED_PERMISSIONS,
} from '@/sync/retired-permissions'

const TOOLKIT = join(import.meta.dirname, '../..')
const SEED = 'tooling/claude/seeds/.claude/settings.json'

function git(...args: string[]): string {
  return execaSync('git', ['-C', TOOLKIT, ...args], {
    env: gitEnv(),
    extendEnv: false,
  }).stdout
}

/** Each permission entry a settings source holds, as `<list> <entry>`. */
function entriesOf(source: string): string[] {
  const permissions: Record<string, unknown> =
    JSON.parse(source).permissions ?? {}
  return Object.entries(permissions).flatMap(([list, entries]) =>
    Array.isArray(entries) ? entries.map((entry) => `${list} ${entry}`) : [],
  )
}

const isShallow = git('rev-parse', '--is-shallow-repository') === 'true'

describe('RETIRED_PERMISSIONS', () => {
  it.skipIf(isShallow)(
    'should list exactly the entries the settings seed once carried and dropped',
    () => {
      const current = new Set(
        entriesOf(readFileSync(join(TOOLKIT, SEED), 'utf8')),
      )
      const shipped = git('log', '--diff-filter=AM', '--format=%H', '--', SEED)
        .split('\n')
        .flatMap((commit) => entriesOf(git('show', `${commit}:${SEED}`)))
      const dropped = new Set(shipped.filter((entry) => !current.has(entry)))

      expect(
        RETIRED_PERMISSIONS.map(({ list, entry }) => `${list} ${entry}`).sort(),
      ).toEqual([...dropped].sort())
    },
  )
})

describe('findRetiredPermissions', () => {
  it('should leave out an entry the toolkit never wrote', () => {
    const found = findRetiredPermissions({
      deny: ['Bash(rm:*)', 'Bash(canon pr merge:*)'],
    })

    expect(found.map(({ list, entry }) => [list, entry])).toEqual([
      ['deny', 'Bash(canon pr merge:*)'],
    ])
  })

  it('should leave out a retired entry held in a list the toolkit never wrote it to', () => {
    expect(
      findRetiredPermissions({ allow: ['Bash(canon pr merge:*)'] }),
    ).toEqual([])
  })

  it.each([
    ['Read(.env.local)', '`.env.local`'],
    ['Read(./.env.local)', '`.env.local`'],
    ['Read(.env.*)', '`.env.*`'],
    ['Read(./.env.*)', '`.env.*`'],
  ])('should say what removing %s lets Claude read', (entry, files) => {
    const [found] = findRetiredPermissions({ deny: [entry] })

    expect(found?.removal).toContain('lets Claude read')
    expect(found?.removal).toContain(files)
  })
})

describe('buildPermissionsReport', () => {
  let target: string

  beforeEach(() => {
    target = mkdtempSync(join(tmpdir(), 'canon-permissions-'))
    mkdirSync(join(target, '.claude'))
  })

  afterEach(() => {
    rmSync(target, { recursive: true, force: true })
  })

  function writeSettings(source: string): void {
    writeFileSync(join(target, '.claude', 'settings.json'), source)
  }

  it('should name the old merge deny with its removal', async () => {
    writeSettings('{"permissions":{"deny":["Bash(canon pr merge:*)"]}}')

    const report = await buildPermissionsReport(TOOLKIT, target)

    expect(report).toEqual({
      state: 'read',
      leftovers: [
        {
          list: 'deny',
          entry: 'Bash(canon pr merge:*)',
          removal: expect.stringContaining('permissions.deny'),
        },
      ],
    })
  })

  it('should read clean on the current seed', async () => {
    writeSettings(readFileSync(join(TOOLKIT, SEED), 'utf8'))

    expect(await buildPermissionsReport(TOOLKIT, target)).toEqual({
      state: 'read',
      leftovers: [],
    })
  })

  it.each([
    ['a file that does not parse', '{"permissions":'],
    ['a permissions value that is not an object', '{"permissions":[]}'],
    ['a list that is not one', '{"permissions":{"deny":"Agent"}}'],
  ])('should read %s as unread rather than clean', async (_shape, source) => {
    writeSettings(source)

    const report = await buildPermissionsReport(TOOLKIT, target)

    expect(report.state).toBe('unreadable')
    expect(report.reason).toContain('settings.json')
  })

  it('should tell an absent file from a clean one', async () => {
    expect((await buildPermissionsReport(TOOLKIT, target)).state).toBe('absent')
  })
})
