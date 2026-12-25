import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findPluginGap, listPluginInstalls } from '@/claude/plugin-installed'

const canon = (version: string, enabled = true, id = 'canon@canon') => ({
  id,
  version,
  enabled,
})

describe('findPluginGap', () => {
  it.each(['5.163.0', '5.163.1', '6.0.0'])(
    'should find no gap at version %s',
    (version) => {
      const installs = [canon(version)]

      expect(findPluginGap({ kind: 'ok', installs })).toBeUndefined()
    },
  )

  it.each([
    ['no claude binary', { kind: 'missing' }, 'no-claude'],
    ['a list that failed', { kind: 'failed', detail: 'x' }, 'list-failed'],
    ['no plugin', { kind: 'ok', installs: [] }, 'not-installed'],
    [
      'a plugin whose name only starts the same',
      { kind: 'ok', installs: [canon('5.163.0', true, 'canon-media@canon')] },
      'not-installed',
    ],
    [
      'a plugin turned off',
      { kind: 'ok', installs: [canon('5.163.0', false)] },
      'disabled',
    ],
    [
      'a row that does not say whether it is on',
      { kind: 'ok', installs: [{ id: 'canon@canon', version: '5.163.0' }] },
      'disabled',
    ],
    [
      'a plugin older than the checks',
      { kind: 'ok', installs: [canon('5.162.0')] },
      'outdated',
    ],
    [
      'a version it cannot parse',
      { kind: 'ok', installs: [canon('unknown')] },
      'outdated',
    ],
    [
      'an older copy enabled beside a new one',
      {
        kind: 'ok',
        installs: [canon('5.163.0'), canon('5.100.0', true, 'canon@fork')],
      },
      'outdated',
    ],
  ] as const)('should report %s', (_label, list, reason) => {
    expect(findPluginGap(list)?.reason).toBe(reason)
  })

  it('should ignore an older copy that is off', () => {
    const installs = [canon('5.163.0'), canon('5.100.0', false, 'canon@fork')]

    expect(findPluginGap({ kind: 'ok', installs })).toBeUndefined()
  })
})

describe('listPluginInstalls', () => {
  let fixture: string

  /** Puts a `claude` first on PATH that runs `body`. */
  function stubClaude(body: string): void {
    const stub = join(fixture, 'bin', 'claude')
    writeFileSync(stub, `#!/usr/bin/env bash\n${body}\n`)
    chmodSync(stub, 0o755)
    vi.stubEnv(
      'PATH',
      [join(fixture, 'bin'), process.env.PATH ?? ''].join(delimiter),
    )
  }

  beforeEach(() => {
    fixture = mkdtempSync(join(tmpdir(), 'plugin-installed-'))
    mkdirSync(join(fixture, 'bin'))
    mkdirSync(join(fixture, 'project'))
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(fixture, { recursive: true, force: true })
  })

  it('should read the list from the folder it is given', async () => {
    stubClaude(`printf '[{"id":"canon@canon","version":"%s"}]' "\${PWD##*/}"`)

    expect(await listPluginInstalls(join(fixture, 'project'))).toEqual({
      kind: 'ok',
      installs: [{ id: 'canon@canon', version: 'project' }],
    })
  })

  it.each(['not json', '{}', '[{"id":"canon@canon"}]'])(
    'should fail on a list printed as %s',
    async (printed) => {
      stubClaude(`printf '%s' '${printed}'`)

      expect(await listPluginInstalls(fixture)).toMatchObject({
        kind: 'failed',
      })
    },
  )
})
