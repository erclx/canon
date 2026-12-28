import { chmodSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  matchInstall,
  readPluginName,
  siblingInstalls,
  updatedMessage,
} from '@/claude/plugin-update'

describe('readPluginName', () => {
  it('should read the name field out of a valid manifest', () => {
    expect(readPluginName('{"name":"canon","version":"4.68.0"}')).toBe('canon')
  })

  it('should return undefined when the manifest carries no name', () => {
    expect(readPluginName('{"version":"4.68.0"}')).toBeUndefined()
  })

  it('should return undefined when name is not a string', () => {
    expect(readPluginName('{"name":42}')).toBeUndefined()
  })

  it('should return undefined when the manifest does not parse', () => {
    expect(readPluginName('not json')).toBeUndefined()
  })
})

describe('matchInstall', () => {
  const canon = { id: 'canon@canon', version: '4.68.0' }
  const vercel = { id: 'vercel@claude-plugins-official', version: '0.48.0' }

  it('should match the one row whose id carries the name prefix', () => {
    const result = matchInstall('canon', [canon, vercel])
    expect(result).toEqual({ kind: 'matched', install: canon })
  })

  it('should report none when no row carries the prefix', () => {
    const result = matchInstall('missing', [canon, vercel])
    expect(result).toEqual({ kind: 'none' })
  })

  it('should report many when more than one row carries the prefix', () => {
    const fork = { id: 'canon@fork', version: '4.60.0' }
    const result = matchInstall('canon', [canon, fork])
    expect(result).toEqual({ kind: 'many', installs: [canon, fork] })
  })

  it('should not match a name that is only a prefix of another name', () => {
    const canonSandbox = { id: 'canon-sandbox@canon', version: '1.0.0' }
    const result = matchInstall('canon', [canonSandbox])
    expect(result).toEqual({ kind: 'none' })
  })
})

describe('siblingInstalls', () => {
  const canon = { id: 'canon@canon', version: '5.0.0' }
  const media = { id: 'canon-media@canon', version: '4.9.0' }

  it('should match the other plugins of the same marketplace, sorted', () => {
    const extra = { id: 'canon-a@canon', version: '1.0.0' }
    expect(siblingInstalls(canon, [media, canon, extra])).toEqual([
      extra,
      media,
    ])
  })

  it('should leave out plugins from another marketplace', () => {
    const others = [
      { id: 'canon-media@fork', version: '4.9.0' },
      { id: 'frameboard@frameboard', version: '0.78.0' },
    ]
    expect(siblingInstalls(canon, [canon, ...others])).toEqual([])
  })

  it('should list a plugin installed at two scopes once', () => {
    expect(siblingInstalls(canon, [media, media])).toEqual([media])
  })

  it('should match nothing when the id names no marketplace', () => {
    expect(
      siblingInstalls({ id: 'canon', version: '5.0.0' }, [
        { id: 'other', version: '1.0.0' },
      ]),
    ).toEqual([])
  })
})

describe('updatedMessage', () => {
  it('should report the version move when the update changed it', () => {
    expect(updatedMessage('4.67.0', '4.68.0')).toBe(
      'Plugin updated 4.67.0 to 4.68.0.',
    )
  })

  it('should report no change when the update left the version the same', () => {
    expect(updatedMessage('4.68.0', '4.68.0')).toBe(
      'Plugin reinstalled 4.68.0, unchanged.',
    )
  })
})

/** Serves two canon plugins, moving each to 5.1.0 on update unless the id is in `refuses`. */
const FAKE_CLAUDE = `#!/usr/bin/env bash
cd "$(dirname "$0")"
case "$2" in
list) printf '[{"id":"canon@canon","version":"%s"},{"id":"canon-media@canon","version":"%s"}]' "$(cat canon@canon)" "$(cat canon-media@canon)" ;;
update)
  grep -qx "$3" refuses && { echo "no such version" >&2; exit 1; }
  printf 5.1.0 >"$3"
  ;;
esac
`

describe('canon claude plugin-update', () => {
  let bin: string

  beforeEach(async () => {
    bin = await mkdtemp(join(tmpdir(), 'canon-plugin-update-'))
    writeFileSync(join(bin, 'claude'), FAKE_CLAUDE)
    chmodSync(join(bin, 'claude'), 0o755)
    writeFileSync(join(bin, 'canon@canon'), '5.0.0')
    writeFileSync(join(bin, 'canon-media@canon'), '5.0.0')
    writeFileSync(join(bin, 'refuses'), '')
  })

  afterEach(() => rm(bin, { recursive: true, force: true }))

  const run = async () => {
    const result = await execa(
      process.execPath,
      [
        join(import.meta.dirname, '..', 'cli.ts'),
        'claude',
        'plugin-update',
        '--json',
      ],
      {
        reject: false,
        timeout: 30_000,
        env: { PATH: `${bin}:${process.env.PATH}` },
      },
    )
    return { record: JSON.parse(result.stdout), exit: result.exitCode }
  }

  it('should update the plugins of the same marketplace too', async () => {
    const { record, exit } = await run()

    expect(record).toMatchObject({
      id: 'canon@canon',
      after: '5.1.0',
      state: 'updated',
      siblings: [
        {
          id: 'canon-media@canon',
          before: '5.0.0',
          after: '5.1.0',
          state: 'updated',
        },
      ],
    })
    expect(exit).toBe(0)
  })

  it('should keep its own update and name a sibling that failed', async () => {
    writeFileSync(join(bin, 'refuses'), 'canon-media@canon\n')

    const { record, exit } = await run()

    expect(record).toMatchObject({
      state: 'updated',
      siblings: [{ id: 'canon-media@canon', state: 'failed' }],
      message: expect.stringContaining('canon-media@canon did not update'),
    })
    expect(exit).toBe(0)
  })

  it('should still update a sibling when its own update fails', async () => {
    writeFileSync(join(bin, 'refuses'), 'canon@canon\n')

    const { record, exit } = await run()

    expect(record).toMatchObject({
      state: 'refused',
      reason: 'update-failed',
      siblings: [{ id: 'canon-media@canon', after: '5.1.0', state: 'updated' }],
    })
    expect(exit).toBe(1)
  })
})
