import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  claudeCanonStampPath,
  hashContent,
  hashFile,
  isLegacyStamped,
  legacyStampPath,
  readStamp,
  retiredNameStampPath,
  type StampSource,
  stampedChain,
  stampedCommit,
  stampedDispositions,
  stampedHashes,
  stampedVersion,
  stampPath,
  toStampKey,
  writeChainStamp,
  writeDispositions,
  writeStamp,
} from '@/sync/stamp'
import { readTargetRegistry } from '@/targets/registry'
import { readInstalled } from '@/version/installed'

let TARGET: string

const NOW = new Date('2026-07-30T12:00:00.000Z')

/** The toolkit root only dates the stamp, so a non-repo path exercises the fallback. */
const GOVERNANCE: StampSource = {
  domain: 'governance',
  toolkitRoot: '/nowhere',
}
const TOOLING: StampSource = { domain: 'tooling', toolkitRoot: '/nowhere' }
const CLAUDE: StampSource = { domain: 'claude', toolkitRoot: '/nowhere' }

function writeFixture(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

function readRaw(target: string): Record<string, unknown> {
  return JSON.parse(readFileSync(stampPath(target), 'utf8'))
}

beforeEach(() => {
  TARGET = mkdtempSync(join(tmpdir(), 'canon-stamp-'))
})

afterEach(() => {
  rmSync(TARGET, { recursive: true, force: true })
})

describe('hashFile', () => {
  it('should hash file bytes to the same digest as their content', () => {
    const path = join(TARGET, 'a.md')
    writeFixture(path, 'body\n')

    expect(hashFile(path)).toBe(hashContent('body\n'))
  })

  it('should produce a different digest for different content', () => {
    expect(hashContent('a')).not.toBe(hashContent('b'))
  })
})

describe('toStampKey', () => {
  it('should leave a posix path unchanged', () => {
    expect(toStampKey('.claude/standards/prose.md')).toBe(
      '.claude/standards/prose.md',
    )
  })
})

describe('readStamp', () => {
  it('should return undefined when no stamp exists', () => {
    expect(readStamp(TARGET)).toBeUndefined()
  })

  it('should return undefined for a corrupt stamp rather than throwing', () => {
    writeFixture(stampPath(TARGET), '{ not json')

    expect(readStamp(TARGET)).toBeUndefined()
  })

  it('should return undefined when required fields are missing', () => {
    writeFixture(stampPath(TARGET), JSON.stringify({ commit: 'abc' }))

    expect(readStamp(TARGET)).toBeUndefined()
  })

  it('should return undefined when a domain record is the wrong shape', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({ covers: [], domains: { governance: 'not-a-record' } }),
    )

    expect(readStamp(TARGET)).toBeUndefined()
  })

  it('should return undefined when a file hash is not a string', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: [],
        domains: {
          governance: { syncedAt: 'now', files: { 'a.md': 42 } },
        },
      }),
    )

    expect(readStamp(TARGET)).toBeUndefined()
  })

  it('should ignore an unknown domain key rather than discarding the stamp', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: {
          standards: { syncedAt: 'then', files: {} },
          governance: { syncedAt: 'now', files: {} },
        },
      }),
    )

    const stamp = readStamp(TARGET)

    expect(stamp?.domains.governance?.syncedAt).toBe('now')
  })

  it('should drop a retired domain key on the next write', async () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: {
          standards: { syncedAt: 'then', files: {} },
          governance: { syncedAt: 'then', files: {} },
        },
      }),
    )

    await writeStamp(TARGET, TOOLING, {}, NOW)

    expect(Object.keys(readRaw(TARGET).domains as object)).toEqual([
      'governance',
      'tooling',
    ])
  })

  it('should drop the retired design domain on the next write', async () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance', 'design'],
        domains: {
          governance: { syncedAt: 'then', files: {} },
          design: {
            syncedAt: 'then',
            files: { '.claude/design/base.css': 'a' },
          },
        },
      }),
    )

    await writeStamp(TARGET, TOOLING, {}, NOW)

    const raw = readRaw(TARGET)

    expect(raw.covers).toEqual(['governance', 'tooling'])
    expect(Object.keys(raw.domains as object)).toEqual([
      'governance',
      'tooling',
    ])
  })

  it('should read a stamp naming retired domains without them', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance', 'design', 'standards'],
        domains: {
          governance: { syncedAt: 'now', files: {} },
          design: { syncedAt: 'then', files: {} },
          standards: { syncedAt: 'then', files: {} },
        },
      }),
    )

    const stamp = readStamp(TARGET)

    expect(stamp?.covers).toEqual(['governance'])
    expect(Object.keys(stamp?.domains ?? {})).toEqual(['governance'])
  })

  it('should read a stamp naming only a retired domain as empty rather than absent', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['design'],
        domains: { design: { syncedAt: 'then', files: {} } },
      }),
    )

    expect(readStamp(TARGET)).toEqual({ covers: [], domains: {} })
  })

  it('should read a stamp with no covers as an empty list', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        domains: { governance: { syncedAt: 'now', files: {} } },
      }),
    )

    expect(readStamp(TARGET)?.covers).toEqual([])
  })

  it('should ignore a malformed record under a retired domain', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: {
          governance: { syncedAt: 'now', files: {} },
          design: 'not-a-record',
        },
      }),
    )

    expect(readStamp(TARGET)?.covers).toEqual(['governance'])
  })

  it('should return undefined when a chain entry is not a string', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['tooling'],
        domains: {
          tooling: { syncedAt: 'now', files: {}, chain: ['base', 7] },
        },
      }),
    )

    expect(readStamp(TARGET)).toBeUndefined()
  })

  it('should read a stamp written before tooling joined the domains', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'then', files: {} } },
      }),
    )

    expect(readStamp(TARGET)?.domains.governance?.syncedAt).toBe('then')
  })

  it('should read back a stamp that was written', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    expect(readStamp(TARGET)?.domains.governance?.syncedAt).toBe(
      NOW.toISOString(),
    )
  })

  it('should read as absent rather than falling back when the current path exists but is corrupt', () => {
    writeFixture(
      legacyStampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'stale', files: {} } },
      }),
    )
    writeFixture(stampPath(TARGET), '{ not json')

    expect(readStamp(TARGET)).toBeUndefined()
  })

  it('should fall back to the retired .claude/aitk.json when the current path is absent', () => {
    writeFixture(
      legacyStampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'then', files: {} } },
      }),
    )

    expect(readStamp(TARGET)?.domains.governance?.syncedAt).toBe('then')
  })

  it('should fall back to the stamp folder under the retired tool name', () => {
    writeFixture(
      retiredNameStampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'renamed', files: {} } },
      }),
    )

    expect(readStamp(TARGET)?.domains.governance?.syncedAt).toBe('renamed')
  })

  it('should prefer the retired tool name over the flat path when both exist', () => {
    writeFixture(
      legacyStampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'oldest', files: {} } },
      }),
    )
    writeFixture(
      retiredNameStampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'newer', files: {} } },
      }),
    )

    expect(readStamp(TARGET)?.domains.governance?.syncedAt).toBe('newer')
  })

  it('should report a stamp at the retired tool name as legacy', () => {
    writeFixture(
      retiredNameStampPath(TARGET),
      JSON.stringify({ covers: [], domains: {} }),
    )

    expect(isLegacyStamped(TARGET)).toBe(true)
  })

  it('should prefer the current path over the retired one when both exist', () => {
    writeFixture(
      legacyStampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'old', files: {} } },
      }),
    )
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'new', files: {} } },
      }),
    )

    expect(readStamp(TARGET)?.domains.governance?.syncedAt).toBe('new')
  })

  it('should resolve at canon/config/config.json for a fresh stamp', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'moved', files: {} } },
      }),
    )

    expect(readStamp(TARGET)?.domains.governance?.syncedAt).toBe('moved')
  })

  it('should still resolve the .claude/canon/config.json spelling when the project has not moved', () => {
    writeFixture(
      claudeCanonStampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'unmoved', files: {} } },
      }),
    )

    expect(readStamp(TARGET)?.domains.governance?.syncedAt).toBe('unmoved')
  })

  it('should prefer canon/config/config.json over the .claude/canon/ spelling', () => {
    writeFixture(
      claudeCanonStampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'old-root', files: {} } },
      }),
    )
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'new-root', files: {} } },
      }),
    )

    expect(readStamp(TARGET)?.domains.governance?.syncedAt).toBe('new-root')
  })
})

describe('isLegacyStamped', () => {
  it('should return false when neither path exists', () => {
    expect(isLegacyStamped(TARGET)).toBe(false)
  })

  it('should return false when only the current path exists', async () => {
    await writeStamp(TARGET, GOVERNANCE, {}, NOW)

    expect(isLegacyStamped(TARGET)).toBe(false)
  })

  it('should return true when only the retired path exists', () => {
    writeFixture(
      legacyStampPath(TARGET),
      JSON.stringify({ covers: [], domains: {} }),
    )

    expect(isLegacyStamped(TARGET)).toBe(true)
  })

  it('should return false when both paths exist', async () => {
    await writeStamp(TARGET, GOVERNANCE, {}, NOW)
    writeFixture(
      legacyStampPath(TARGET),
      JSON.stringify({ covers: [], domains: {} }),
    )

    expect(isLegacyStamped(TARGET)).toBe(false)
  })

  it('should return false when only the surface-root path exists', () => {
    writeFixture(
      join(TARGET, 'canon', 'config', 'config.json'),
      JSON.stringify({ covers: [], domains: {} }),
    )

    expect(isLegacyStamped(TARGET)).toBe(false)
  })

  it('should return false when the surface-root path exists alongside a retired one', () => {
    writeFixture(
      join(TARGET, 'canon', 'config', 'config.json'),
      JSON.stringify({ covers: [], domains: {} }),
    )
    writeFixture(
      legacyStampPath(TARGET),
      JSON.stringify({ covers: [], domains: {} }),
    )

    expect(isLegacyStamped(TARGET)).toBe(false)
  })
})

// The machine-level index lists the projects the toolkit installed into, and every fixture stamps a
// folder under the OS temp folder, so a stamp into scratch must leave the index without a row.
// `src/targets/registry.test.ts` proves a real folder still records.
describe('the machine-level target index', () => {
  const SETUP_TMPDIR = process.env.TMPDIR
  const SETUP_STATE_DIR = process.env.CANON_STATE_DIR
  let STATE: string

  // A per-test state folder keeps the recorded row out of the operator's real index.
  beforeEach(() => {
    STATE = mkdtempSync(join(tmpdir(), 'canon-stamp-state-'))
    process.env.CANON_STATE_DIR = STATE
  })

  afterEach(() => {
    if (SETUP_TMPDIR === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = SETUP_TMPDIR
    if (SETUP_STATE_DIR === undefined) delete process.env.CANON_STATE_DIR
    else process.env.CANON_STATE_DIR = SETUP_STATE_DIR
    rmSync(STATE, { recursive: true, force: true })
  })

  // The fixture is under the OS temp folder, so pointing that elsewhere lets the stamp reach a recordable target.
  it('should gain a target outside every scratch root on a stamp write', async () => {
    process.env.TMPDIR = join(TARGET, 'elsewhere')

    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    const registry = readTargetRegistry()

    expect(
      registry.kind === 'read' ? registry.targets.map((row) => row.path) : [],
    ).toContain(TARGET)
  })

  it('should gain a target outside every scratch root on a chain stamp', async () => {
    process.env.TMPDIR = join(TARGET, 'elsewhere')

    await writeChainStamp(TARGET, TOOLING, ['next'], NOW)

    const registry = readTargetRegistry()

    expect(
      registry.kind === 'read' ? registry.targets.map((row) => row.path) : [],
    ).toContain(TARGET)
  })

  it('should leave out a scratch target on a stamp write', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    const registry = readTargetRegistry()

    expect(
      registry.kind === 'read' ? registry.targets.map((row) => row.path) : [],
    ).not.toContain(TARGET)
  })

  it('should leave out a scratch target on a chain stamp', async () => {
    await writeChainStamp(TARGET, TOOLING, ['next'], NOW)

    const registry = readTargetRegistry()

    expect(
      registry.kind === 'read' ? registry.targets.map((row) => row.path) : [],
    ).not.toContain(TARGET)
  })
})

describe('writeStamp', () => {
  it('should hand the stamp file to the target formatter', async () => {
    const log = join(TARGET, 'formatter.log')
    const bin = join(TARGET, 'node_modules', '.bin', 'oxfmt')
    writeFixture(bin, `#!/bin/sh\nprintf '%s\\n' "$@" > "${log}"\n`)
    chmodSync(bin, 0o755)

    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    expect(readFileSync(log, 'utf8').trim()).toBe(stampPath(TARGET))
  })

  it('should record the hashes under the domain key', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    expect(readStamp(TARGET)?.domains.governance?.files).toEqual({
      'a.md': 'sha256:aa',
    })
  })

  it('should preserve other domains when one domain is rewritten', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)
    await writeStamp(TARGET, TOOLING, { 'b.md': 'sha256:bb' }, NOW)

    const stamp = readStamp(TARGET)

    expect(stamp?.domains.governance?.files).toEqual({ 'a.md': 'sha256:aa' })
    expect(stamp?.domains.tooling?.files).toEqual({ 'b.md': 'sha256:bb' })
  })

  it('should replace a domain rather than merge into it', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'old.md': 'sha256:aa' }, NOW)
    await writeStamp(TARGET, GOVERNANCE, { 'new.md': 'sha256:bb' }, NOW)

    expect(readStamp(TARGET)?.domains.governance?.files).toEqual({
      'new.md': 'sha256:bb',
    })
  })

  it('should sort file keys so a re-sync produces no diff', async () => {
    await writeStamp(
      TARGET,
      GOVERNANCE,
      { 'z.md': 'sha256:zz', 'a.md': 'sha256:aa' },
      NOW,
    )

    const domains = readRaw(TARGET).domains as Record<
      string,
      { files: Record<string, string> }
    >

    expect(Object.keys(domains.governance.files)).toEqual(['a.md', 'z.md'])
  })

  it('should name only the domains actually stamped', async () => {
    await writeStamp(TARGET, GOVERNANCE, {}, NOW)

    expect(readStamp(TARGET)?.covers).toEqual(['governance'])
  })

  it('should grow covers as each domain is stamped', async () => {
    await writeStamp(TARGET, TOOLING, {}, NOW)
    await writeStamp(TARGET, GOVERNANCE, {}, NOW)

    expect(readStamp(TARGET)?.covers).toEqual(['governance', 'tooling'])
  })

  it('should end the file with a newline', async () => {
    await writeStamp(TARGET, GOVERNANCE, {}, NOW)

    expect(readFileSync(stampPath(TARGET), 'utf8').endsWith('}\n')).toBe(true)
  })
})

describe('writeStamp shape without a formatter', () => {
  const REPO_BIN = join(process.cwd(), 'node_modules', '.bin')

  function check(tool: string): number | null {
    return spawnSync(join(REPO_BIN, tool), ['--check', stampPath(TARGET)], {
      cwd: TARGET,
    }).status
  }

  it('should inline the covers array', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    expect(readFileSync(stampPath(TARGET), 'utf8')).toContain(
      '"covers": ["governance"],',
    )
  })

  it('should pass oxfmt --check as written', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)
    await writeStamp(TARGET, TOOLING, { 'b.md': 'sha256:bb' }, NOW)

    expect(check('oxfmt')).toBe(0)
  })

  it('should pass prettier --check as written', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)
    await writeStamp(TARGET, TOOLING, { 'b.md': 'sha256:bb' }, NOW)

    expect(check('prettier')).toBe(0)
  })

  it('should pass both formatters with an empty files map', async () => {
    await writeStamp(TARGET, GOVERNANCE, {}, NOW)

    expect([check('oxfmt'), check('prettier')]).toEqual([0, 0])
  })

  it('should wrap a chain that passes 80 columns one element per line', async () => {
    const chain = Array.from({ length: 12 }, (_, i) => `step-number-${i}`)
    await writeChainStamp(TARGET, GOVERNANCE, chain, NOW)

    expect(readFileSync(stampPath(TARGET), 'utf8')).toContain(
      '"chain": [\n        "step-number-0",\n',
    )
    expect([check('oxfmt'), check('prettier')]).toEqual([0, 0])
  })

  it('should keep a chain that ends exactly at 80 columns inline', async () => {
    const chain = Array.from({ length: 5 }, (_, i) => `step-nm-${i}`)
    await writeChainStamp(TARGET, GOVERNANCE, chain, NOW)

    const line = readFileSync(stampPath(TARGET), 'utf8')
      .split('\n')
      .find((text) => text.includes('"chain"'))

    expect(line?.length).toBe(80)
    expect([check('oxfmt'), check('prettier')]).toEqual([0, 0])
  })

  it('should round trip three domains through readStamp unchanged', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)
    await writeStamp(TARGET, TOOLING, { 'b.md': 'sha256:bb' }, NOW)
    await writeChainStamp(TARGET, GOVERNANCE, ['x', 'y'], NOW)

    const stamp = readStamp(TARGET)

    expect(stamp?.covers).toEqual(['governance', 'tooling'])
    expect(stamp?.domains.governance?.chain).toEqual(['x', 'y'])
    expect(stamp?.domains.tooling?.files).toEqual({ 'b.md': 'sha256:bb' })
  })

  it('should write identical bytes on a second sync with no drift', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)
    const first = readFileSync(stampPath(TARGET), 'utf8')
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    expect(readFileSync(stampPath(TARGET), 'utf8')).toBe(first)
  })
})

describe('writeChainStamp', () => {
  it('should record the chain in the order it was given', async () => {
    await writeChainStamp(TARGET, TOOLING, ['vite-react', 'base'], NOW)

    expect(readStamp(TARGET)?.domains.tooling?.chain).toEqual([
      'vite-react',
      'base',
    ])
  })

  it('should record no file hashes, since tooling attributes none', async () => {
    await writeChainStamp(TARGET, TOOLING, ['base'], NOW)

    expect(readStamp(TARGET)?.domains.tooling?.files).toEqual({})
  })

  it('should add tooling to covers', async () => {
    await writeChainStamp(TARGET, TOOLING, ['base'], NOW)

    expect(readStamp(TARGET)?.covers).toEqual(['tooling'])
  })

  it('should leave the other domain records untouched', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)
    await writeChainStamp(TARGET, TOOLING, ['base'], NOW)

    const stamp = readStamp(TARGET)

    expect(stamp?.domains.governance?.files).toEqual({ 'a.md': 'sha256:aa' })
    expect(stamp?.covers).toEqual(['governance', 'tooling'])
  })

  it('should replace an earlier chain rather than merge into it', async () => {
    await writeChainStamp(TARGET, TOOLING, ['vite-react', 'base'], NOW)
    await writeChainStamp(TARGET, TOOLING, ['base'], NOW)

    expect(readStamp(TARGET)?.domains.tooling?.chain).toEqual(['base'])
  })

  it('should record a single-stack chain for a domain other than tooling', async () => {
    await writeChainStamp(TARGET, GOVERNANCE, ['astro'], NOW)

    expect(readStamp(TARGET)?.domains.governance?.chain).toEqual(['astro'])
  })

  it('should preserve a file-only domain when the chain is written after', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)
    await writeChainStamp(TARGET, GOVERNANCE, ['astro'], NOW)

    expect(readStamp(TARGET)?.domains.governance?.files).toEqual({
      'a.md': 'sha256:aa',
    })
  })

  it('should preserve a chain when a later file-only write does not name one', async () => {
    await writeChainStamp(TARGET, GOVERNANCE, ['astro'], NOW)
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    expect(readStamp(TARGET)?.domains.governance?.chain).toEqual(['astro'])
  })
})

describe('stampedChain', () => {
  it('should return an empty chain when the stamp is absent', () => {
    expect(stampedChain(undefined, 'tooling')).toEqual([])
  })

  it('should return an empty chain when only other domains are stamped', async () => {
    await writeStamp(TARGET, GOVERNANCE, {}, NOW)

    expect(stampedChain(readStamp(TARGET), 'tooling')).toEqual([])
  })

  it('should return the recorded chain', async () => {
    await writeChainStamp(TARGET, TOOLING, ['vite-react', 'base'], NOW)

    expect(stampedChain(readStamp(TARGET), 'tooling')).toEqual([
      'vite-react',
      'base',
    ])
  })
})

describe('stampedCommit', () => {
  it('should keep each domain anchor independent of the others', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance', 'tooling'],
        domains: {
          tooling: { commit: 'old1111', syncedAt: 'then', files: {} },
          governance: { commit: 'new2222', syncedAt: 'now', files: {} },
        },
      }),
    )

    const stamp = readStamp(TARGET)

    expect(stampedCommit(stamp, 'tooling')).toBe('old1111')
    expect(stampedCommit(stamp, 'governance')).toBe('new2222')
  })

  it('should not advance one domain anchor when another is rewritten', async () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: {
          governance: { commit: 'old1111', syncedAt: 'then', files: {} },
        },
      }),
    )

    await writeStamp(TARGET, TOOLING, {}, NOW)

    expect(stampedCommit(readStamp(TARGET), 'governance')).toBe('old1111')
  })

  it('should return undefined for an unstamped domain', () => {
    expect(stampedCommit(undefined, 'governance')).toBeUndefined()
  })
})

describe('stampedHashes', () => {
  it('should return an empty map when the stamp is absent', () => {
    expect(stampedHashes(undefined, 'governance')).toEqual({})
  })

  it('should return an empty map when the domain is unstamped', async () => {
    await writeStamp(TARGET, TOOLING, { 'a.md': 'sha256:aa' }, NOW)

    expect(stampedHashes(readStamp(TARGET), 'governance')).toEqual({})
  })

  it('should return an empty map for an adapter with no stamp domain', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    expect(stampedHashes(readStamp(TARGET), undefined)).toEqual({})
  })
})

describe('stampedVersion', () => {
  const RUNNING = readInstalled().version

  it('should record the running version on a file write', async () => {
    await writeStamp(TARGET, GOVERNANCE, {}, NOW)

    expect(stampedVersion(readStamp(TARGET), 'governance')).toBe(RUNNING)
  })

  it('should record the running version on a chain-only write', async () => {
    await writeChainStamp(TARGET, GOVERNANCE, ['astro'], NOW)

    expect(stampedVersion(readStamp(TARGET), 'governance')).toBe(RUNNING)
  })

  it('should keep a newer recorded version when an older binary rewrites the domain', async () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: {
          governance: { version: '999.0.0', syncedAt: 'then', files: {} },
        },
      }),
    )

    await writeStamp(TARGET, GOVERNANCE, {}, NOW)

    expect(stampedVersion(readStamp(TARGET), 'governance')).toBe('999.0.0')
  })

  it('should read a stamp written without a version as unversioned', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { syncedAt: 'then', files: {} } },
      }),
    )

    const stamp = readStamp(TARGET)

    expect(stamp).toBeDefined()
    expect(stampedVersion(stamp, 'governance')).toBeUndefined()
  })

  it('should read a stamp whose version is not a string as absent', () => {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance'],
        domains: { governance: { version: 4, syncedAt: 'then', files: {} } },
      }),
    )

    expect(readStamp(TARGET)).toBeUndefined()
  })
})

describe('dispositions', () => {
  function writeTooling(dispositions: unknown): void {
    writeFixture(
      stampPath(TARGET),
      JSON.stringify({
        covers: ['governance', 'tooling'],
        domains: {
          governance: { syncedAt: 'gov', files: { 'a.md': 'sha256:aa' } },
          tooling: {
            syncedAt: 'tool',
            files: {},
            chain: ['web'],
            dispositions,
          },
        },
      }),
    )
  }

  it.each([
    ['a string', 'declined'],
    ['an array', ['ci.yml']],
    ['an unknown disposition', { 'ci.yml': { disposition: 'ignored' } }],
    [
      'a non-string reason',
      { 'ci.yml': { disposition: 'declined', reason: 7 } },
    ],
  ])(
    'should keep governance readable and the map empty when dispositions is %s',
    (_label, dispositions) => {
      writeTooling(dispositions)

      const stamp = readStamp(TARGET)

      expect(stamp?.domains.governance?.syncedAt).toBe('gov')
      expect(stampedDispositions(stamp, 'tooling')).toEqual({})
    },
  )

  it('should drop only the malformed entry and keep a valid one beside it', () => {
    writeTooling({
      'ci.yml': { disposition: 'declined' },
      'bad.yml': { disposition: 'ignored' },
    })

    expect(stampedDispositions(readStamp(TARGET), 'tooling')).toEqual({
      'ci.yml': { disposition: 'declined' },
    })
  })

  it('should read back what writeDispositions recorded', async () => {
    await writeChainStamp(TARGET, TOOLING, ['web'], NOW)
    await writeDispositions(
      TARGET,
      TOOLING,
      { 'ci.yml': { disposition: 'declined', reason: 'no CI here' } },
      NOW,
    )

    expect(stampedDispositions(readStamp(TARGET), 'tooling')).toEqual({
      'ci.yml': { disposition: 'declined', reason: 'no CI here' },
    })
  })

  it('should leave the sync anchor alone, since a disposition is not a sync', async () => {
    await writeChainStamp(TARGET, TOOLING, ['web'], NOW)
    await writeDispositions(
      TARGET,
      TOOLING,
      { 'ci.yml': { disposition: 'declined' } },
      new Date('2027-01-01T00:00:00.000Z'),
    )

    expect(readStamp(TARGET)?.domains.tooling?.syncedAt).toBe(NOW.toISOString())
  })

  it('should keep a valid map through a later chain write', async () => {
    await writeChainStamp(TARGET, TOOLING, ['web'], NOW)
    await writeDispositions(
      TARGET,
      TOOLING,
      { 'ci.yml': { disposition: 'customized', base: 'sha256:bb' } },
      NOW,
    )
    await writeChainStamp(TARGET, TOOLING, ['web', 'base'], NOW)

    expect(stampedDispositions(readStamp(TARGET), 'tooling')).toEqual({
      'ci.yml': { disposition: 'customized', base: 'sha256:bb' },
    })
  })

  it('should keep the tooling map through a governance write', async () => {
    await writeChainStamp(TARGET, TOOLING, ['web'], NOW)
    await writeDispositions(
      TARGET,
      TOOLING,
      { 'ci.yml': { disposition: 'declined' } },
      NOW,
    )
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)
    await writeChainStamp(TARGET, GOVERNANCE, ['astro'], NOW)

    expect(stampedDispositions(readStamp(TARGET), 'tooling')).toEqual({
      'ci.yml': { disposition: 'declined' },
    })
  })

  it('should drop the key from the file when the map empties', async () => {
    await writeChainStamp(TARGET, TOOLING, ['web'], NOW)
    await writeDispositions(
      TARGET,
      TOOLING,
      { 'ci.yml': { disposition: 'declined' } },
      NOW,
    )
    await writeDispositions(TARGET, TOOLING, {}, NOW)

    const raw = readRaw(TARGET) as {
      domains: { tooling: Record<string, unknown> }
    }

    expect(raw.domains.tooling).not.toHaveProperty('dispositions')
  })
})

describe('the claude domain', () => {
  it('should record hook dispositions on a target with no claude record yet', async () => {
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)
    await writeDispositions(
      TARGET,
      CLAUDE,
      { '.claude/hooks/plan-guard.sh': { disposition: 'declined' } },
      NOW,
    )

    const stamp = readStamp(TARGET)

    expect(stampedDispositions(stamp, 'claude')).toEqual({
      '.claude/hooks/plan-guard.sh': { disposition: 'declined' },
    })
    expect(stamp?.domains.governance?.files).toEqual({ 'a.md': 'sha256:aa' })
  })

  it('should keep the claude map through a governance write', async () => {
    await writeDispositions(
      TARGET,
      CLAUDE,
      { '.claude/hooks/plan-guard.sh': { disposition: 'declined' } },
      NOW,
    )
    await writeStamp(TARGET, GOVERNANCE, { 'a.md': 'sha256:aa' }, NOW)

    expect(stampedDispositions(readStamp(TARGET), 'claude')).toEqual({
      '.claude/hooks/plan-guard.sh': { disposition: 'declined' },
    })
  })
})
