import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  applyHookSync,
  applyHookWrites,
  planHookSync,
  readHookSync,
  resolveHook,
  transitionHook,
} from '@/sync/hook-sync'
import {
  gitBlobHash,
  serializeHistory,
  SHIPPED_HISTORY_PATH,
} from '@/sync/history'
import {
  buildSeedsReport,
  type SeedReportEntry,
  type SeedsReport,
} from '@/sync/seeds-report'
import { writeDispositions } from '@/sync/stamp'

const HOOK = '.claude/hooks/plan-guard.sh'

function report(...entries: SeedReportEntry[]): SeedsReport {
  return { entries, historyUnavailable: false }
}

describe('planHookSync', () => {
  it('should add a missing hook', () => {
    const plan = planHookSync(report({ state: 'missing', rel: HOOK }), {})

    expect(plan.writes).toEqual([{ action: 'add', rel: HOOK }])
  })

  it('should update a stale hook', () => {
    const plan = planHookSync(
      report({ state: 'stale', rel: HOOK, since: 'c0ffee' }),
      {},
    )

    expect(plan.writes).toEqual([{ action: 'update', rel: HOOK }])
  })

  it('should hold a drifted hook rather than overwrite it', () => {
    const plan = planHookSync(report({ state: 'drifted', rel: HOOK }), {})

    expect(plan).toEqual({
      writes: [],
      held: [{ rel: HOOK, state: 'drifted' }],
    })
  })

  it('should leave a matching hook alone', () => {
    const plan = planHookSync(report({ state: 'matching', rel: HOOK }), {})

    expect(plan).toEqual({ writes: [], held: [] })
  })

  it('should delete a retired hook history attributes to a shipped version', () => {
    const plan = planHookSync(
      report({ state: 'retired', rel: HOOK, since: 'c0ffee' }),
      {},
    )

    expect(plan.writes).toEqual([{ action: 'delete', rel: HOOK }])
  })

  it('should hold a retired hook history cannot attribute', () => {
    const plan = planHookSync(report({ state: 'retired', rel: HOOK }), {})

    expect(plan).toEqual({
      writes: [],
      held: [{ rel: HOOK, state: 'retired' }],
    })
  })

  it('should never write a declined hook', () => {
    const plan = planHookSync(report({ state: 'missing', rel: HOOK }), {
      [HOOK]: { disposition: 'declined' },
    })

    expect(plan).toEqual({ writes: [], held: [] })
  })

  it('should leave a customized hook as the project wrote it', () => {
    const plan = planHookSync(report({ state: 'drifted', rel: HOOK }), {
      [HOOK]: { disposition: 'customized', base: 'sha256:aa' },
    })

    expect(plan).toEqual({ writes: [], held: [] })
  })

  it('should leave a seed outside the hooks folder to the seeds report', () => {
    const plan = planHookSync(
      report({ state: 'missing', rel: 'CLAUDE.md' }),
      {},
    )

    expect(plan).toEqual({ writes: [], held: [] })
  })
})

describe('planHookSync against the plugin', () => {
  const MERGED = '.claude/hooks/silent-turn.sh'
  const gap = { reason: 'disabled', message: 'Off.' } as const

  it.each([undefined, 'c0ffee'])(
    'should hold a script the plugin cannot take over yet, attributed to %s',
    (since) => {
      const plan = planHookSync(
        report({ state: 'retired', rel: MERGED, since }),
        {},
        gap,
      )

      expect(plan).toEqual({
        writes: [],
        held: [{ rel: MERGED, state: 'waiting' }],
        pluginGap: gap,
      })
    },
  )

  it('should delete a retired script nothing took over whatever the plugin does', () => {
    const plan = planHookSync(
      report({
        state: 'retired',
        rel: '.claude/hooks/index-reminder.sh',
        since: 'c0ffee',
      }),
      {},
      gap,
    )

    expect(plan).toEqual({
      writes: [{ action: 'delete', rel: '.claude/hooks/index-reminder.sh' }],
      held: [],
    })
  })

  it('should leave a customized script out of the hold', () => {
    const plan = planHookSync(
      report({ state: 'retired', rel: MERGED }),
      { [MERGED]: { disposition: 'customized' } },
      gap,
    )

    expect(plan).toEqual({ writes: [], held: [] })
  })
})

describe('applyHookWrites', () => {
  let toolkit: string
  let target: string

  function write(root: string, rel: string, content: string): void {
    const path = join(root, rel)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }

  beforeEach(() => {
    toolkit = mkdtempSync(join(tmpdir(), 'canon-hook-sync-toolkit-'))
    target = mkdtempSync(join(tmpdir(), 'canon-hook-sync-target-'))
    write(toolkit, join('tooling', 'claude', 'seeds', HOOK), 'new body\n')
  })

  afterEach(() => {
    rmSync(toolkit, { recursive: true, force: true })
    rmSync(target, { recursive: true, force: true })
  })

  it('should write an added hook with the executable bit', async () => {
    await applyHookWrites(toolkit, target, [{ action: 'add', rel: HOOK }])

    const path = join(target, HOOK)
    expect(readFileSync(path, 'utf8')).toBe('new body\n')
    expect(statSync(path).mode & 0o111).toBe(0o111)
  })

  it('should replace an updated hook with the shipped copy', async () => {
    write(target, HOOK, 'old body\n')

    await applyHookWrites(toolkit, target, [{ action: 'update', rel: HOOK }])

    expect(readFileSync(join(target, HOOK), 'utf8')).toBe('new body\n')
  })

  it('should delete a retired hook', async () => {
    const retired = '.claude/hooks/old.sh'
    write(target, retired, 'old body\n')

    await applyHookWrites(toolkit, target, [{ action: 'delete', rel: retired }])

    expect(existsSync(join(target, retired))).toBe(false)
  })

  it('should leave no empty hooks folder behind', async () => {
    write(target, HOOK, 'old body\n')

    await applyHookWrites(toolkit, target, [{ action: 'delete', rel: HOOK }])

    expect(existsSync(join(target, '.claude/hooks'))).toBe(false)
  })

  it("should keep the project's own hook beside a deleted one", async () => {
    write(target, HOOK, 'old body\n')
    write(target, '.claude/hooks/own.sh', 'own body\n')

    await applyHookWrites(toolkit, target, [{ action: 'delete', rel: HOOK }])

    expect(readFileSync(join(target, '.claude/hooks/own.sh'), 'utf8')).toBe(
      'own body\n',
    )
  })
})

describe('readHookSync', () => {
  const SEEDS = join('tooling', 'claude', 'seeds', '.claude')
  const run = (script: string) => ({
    type: 'command',
    command: `"$CLAUDE_PROJECT_DIR"/.claude/hooks/${script}`,
  })
  let toolkit: string
  let target: string

  function write(root: string, rel: string, content: string): void {
    const path = join(root, rel)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }

  /** A toolkit shipping `new.sh` under Stop, whose history once shipped `old.sh`. */
  beforeEach(() => {
    toolkit = mkdtempSync(join(tmpdir(), 'canon-hook-read-toolkit-'))
    target = mkdtempSync(join(tmpdir(), 'canon-hook-read-target-'))
    write(toolkit, join(SEEDS, 'hooks', 'new.sh'), 'new body\n')
    write(
      toolkit,
      join(SEEDS, 'settings.json'),
      JSON.stringify({ hooks: { Stop: [{ hooks: [run('new.sh')] }] } }),
    )
    const old = `${SEEDS}/hooks/old.sh`.split('\\').join('/')
    write(
      toolkit,
      SHIPPED_HISTORY_PATH,
      serializeHistory(
        new Map([
          [old, new Map([[gitBlobHash(Buffer.from('old body\n')), 'c0ffee']])],
        ]),
      ),
    )
    write(target, '.claude/hooks/old.sh', 'old body\n')
  })

  afterEach(() => {
    rmSync(toolkit, { recursive: true, force: true })
    rmSync(target, { recursive: true, force: true })
  })

  async function read() {
    return readHookSync(
      toolkit,
      target,
      buildSeedsReport(toolkit, target, ['old.sh']),
    )
  }

  it('should swap a retired hook for its successor and leave other keys as written', async () => {
    const before = [
      '{',
      '  "env": { "FOO": "1" },',
      '  "hooks": {',
      '    "Stop": [{ "hooks": [{ "command": ".claude/hooks/old.sh" }] }]',
      '  }',
      '}',
      '',
    ].join('\n')
    write(target, '.claude/settings.json', before)

    const sync = await read()

    expect(sync.writes).toEqual([
      { action: 'add', rel: '.claude/hooks/new.sh' },
      { action: 'delete', rel: '.claude/hooks/old.sh' },
    ])
    expect(sync.settings.state).toBe('read')
    const text = sync.settings.state === 'read' ? sync.settings.text : ''
    expect(text.startsWith('{\n  "env": { "FOO": "1" },\n')).toBe(true)
    expect(JSON.parse(text)).toEqual({
      env: { FOO: '1' },
      hooks: { Stop: [{ hooks: [run('new.sh')] }] },
    })
  })

  it('should neither write nor wire a declined hook, and leave its hand wiring alone', async () => {
    const before = JSON.stringify(
      { hooks: { Stop: [{ hooks: [run('new.sh')] }] } },
      null,
      2,
    )
    write(target, '.claude/settings.json', before)
    rmSync(join(target, '.claude/hooks/old.sh'))
    await writeDispositions(
      target,
      { domain: 'claude', toolkitRoot: '/nowhere' },
      { '.claude/hooks/new.sh': { disposition: 'declined' } },
      new Date('2026-12-12T00:00:00.000Z'),
    )

    const sync = await read()

    expect(sync.writes).toEqual([])
    expect(sync.settings).toMatchObject({ state: 'read', changed: false })
  })

  it('should report a settings file it cannot read rather than write over it', async () => {
    write(target, '.claude/settings.json', '{ not json')

    const sync = await read()

    expect(sync.settings.state).toBe('unreadable')
  })
})

describe('a project holding the scripts the plugin took over', () => {
  const SCRIPTS = [
    'board-validate.sh',
    'plan-guard.sh',
    'pr-create-log.sh',
    'records-index.sh',
    'records-push.sh',
    'reply-check.sh',
    'review-post-scan.sh',
    'scratch-guard.sh',
    'search-reminder.sh',
    'standards-audit.sh',
  ]
  /** The settings file canon seeded while it still shipped the scripts. */
  const SETTINGS = readFileSync(
    join(
      import.meta.dirname,
      '../migrate/fixtures/seeded-hooks/tooling/claude/seeds/.claude/settings.json',
    ),
    'utf8',
  )
  const toolkit = join(import.meta.dirname, '../..')
  const live = () => Promise.resolve(undefined)
  let target: string

  const seedsReport = (edited: readonly string[] = []): SeedsReport =>
    report(
      ...SCRIPTS.map((script) => ({
        state: 'retired' as const,
        rel: `.claude/hooks/${script}`,
        ...(edited.includes(script) ? {} : { since: 'c0ffee' }),
      })),
    )
  const settingsPath = () => join(target, '.claude/settings.json')
  const held = () => readdirSync(join(target, '.claude/hooks')).sort()

  beforeEach(() => {
    target = mkdtempSync(join(tmpdir(), 'canon-hook-retire-'))
    mkdirSync(join(target, '.claude/hooks'), { recursive: true })
    for (const script of SCRIPTS) {
      writeFileSync(join(target, '.claude/hooks', script), 'body\n')
    }
    writeFileSync(settingsPath(), SETTINGS)
  })

  afterEach(() => {
    rmSync(target, { recursive: true, force: true })
  })

  it('should lose every script and entry and keep the rest of its settings', async () => {
    const sync = await readHookSync(toolkit, target, seedsReport(), live)
    await applyHookSync(toolkit, target, sync)

    expect(existsSync(join(target, '.claude/hooks'))).toBe(false)
    expect(readFileSync(settingsPath(), 'utf8')).toBe(
      `${SETTINGS.slice(0, SETTINGS.indexOf(',\n  "hooks"'))}\n}\n`,
    )
  })

  it('should keep an edited script with its entry and name it', async () => {
    const edited = ['reply-check.sh']

    const sync = await readHookSync(toolkit, target, seedsReport(edited), live)
    await applyHookSync(toolkit, target, sync)

    expect(sync.held).toEqual([
      { rel: '.claude/hooks/reply-check.sh', state: 'retired' },
    ])
    expect(held()).toEqual(edited)
    const { hooks } = JSON.parse(readFileSync(settingsPath(), 'utf8'))
    expect(Object.keys(hooks)).toEqual(['Stop'])
  })

  it("should keep the project's own hook in a group it shared with a removed one", async () => {
    const own = { type: 'command', command: '.claude/hooks/own.sh' }
    const settings = JSON.parse(SETTINGS)
    settings.hooks.PreToolUse[1].hooks.push(own)
    writeFileSync(settingsPath(), JSON.stringify(settings, null, 2))
    writeFileSync(join(target, '.claude/hooks/own.sh'), 'own\n')

    const sync = await readHookSync(toolkit, target, seedsReport(), live)
    await applyHookSync(toolkit, target, sync)

    expect(held()).toEqual(['own.sh'])
    expect(JSON.parse(readFileSync(settingsPath(), 'utf8')).hooks).toEqual({
      PreToolUse: [{ matcher: 'Write|Edit', hooks: [own] }],
    })
  })

  it('should change nothing while the plugin cannot run the checks', async () => {
    const gap = { reason: 'outdated', message: 'Too old.' } as const

    const sync = await readHookSync(
      toolkit,
      target,
      seedsReport(['reply-check.sh']),
      () => Promise.resolve(gap),
    )
    await applyHookSync(toolkit, target, sync)

    expect(sync.pluginGap).toEqual(gap)
    expect(sync.held.map((hook) => hook.state)).toEqual(
      SCRIPTS.map(() => 'waiting'),
    )
    expect(held()).toEqual(SCRIPTS)
    expect(readFileSync(settingsPath(), 'utf8')).toBe(SETTINGS)
  })

  it('should keep every script while the settings running them cannot be read', async () => {
    const broken = SETTINGS.replace(/"deny": \[[^\]]*\]/, '"deny": "Agent"')
    writeFileSync(settingsPath(), broken)

    const sync = await readHookSync(toolkit, target, seedsReport(), live)
    await applyHookSync(toolkit, target, sync)

    expect(sync.settings.state).toBe('unreadable')
    expect(sync.held.map((hook) => hook.state)).toEqual(
      SCRIPTS.map(() => 'waiting'),
    )
    expect(held()).toEqual(SCRIPTS)
  })

  it('should hold the scripts of a project the plugin stays quiet in', async () => {
    const sync = await readHookSync(toolkit, target, seedsReport())

    expect(sync.writes).toEqual([])
    expect(sync.pluginGap?.reason).toBe('unstamped')
  })
})

describe('resolveHook', () => {
  let toolkit: string

  beforeEach(() => {
    toolkit = mkdtempSync(join(tmpdir(), 'canon-hook-resolve-'))
    const path = join(toolkit, 'tooling', 'claude', 'seeds', HOOK)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, 'body\n')
  })

  afterEach(() => {
    rmSync(toolkit, { recursive: true, force: true })
  })

  it('should resolve a shipped hook with the hash of its seed', () => {
    expect(resolveHook(toolkit, './.claude/hooks/plan-guard.sh', [])).toEqual({
      rel: HOOK,
      hash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
    })
  })

  it('should resolve a retired hook with no hash', () => {
    expect(resolveHook(toolkit, '.claude/hooks/old.sh', ['old.sh'])).toEqual({
      rel: '.claude/hooks/old.sh',
    })
  })

  it('should resolve a check by its bare name to the key its old path records', () => {
    const retired = ['scratch-guard.sh']
    const key = { rel: '.claude/hooks/scratch-guard.sh' }

    expect(resolveHook(toolkit, 'scratch-guard', retired)).toEqual(key)
    expect(
      resolveHook(toolkit, '.claude/hooks/scratch-guard.sh', retired),
    ).toEqual(key)
  })

  it('should not resolve a bare name that is no check', () => {
    expect(resolveHook(toolkit, 'own', ['scratch-guard.sh'])).toBeUndefined()
  })

  it('should not resolve a path outside the hooks folder', () => {
    expect(resolveHook(toolkit, 'CLAUDE.md', [])).toBeUndefined()
  })

  it('should not resolve a hook the toolkit never shipped', () => {
    expect(resolveHook(toolkit, '.claude/hooks/own.sh', [])).toBeUndefined()
  })
})

describe('transitionHook', () => {
  const shipped = { rel: HOOK, hash: 'sha256:aa' }

  it('should record a decline with its reason', () => {
    expect(transitionHook('decline', {}, shipped, false, 'no plans')).toEqual({
      ok: true,
      dispositions: { [HOOK]: { disposition: 'declined', reason: 'no plans' } },
    })
  })

  it('should record a customization against the shipped hash', () => {
    expect(transitionHook('customize', {}, shipped, true)).toEqual({
      ok: true,
      dispositions: {
        [HOOK]: { disposition: 'customized', base: 'sha256:aa' },
      },
    })
  })

  it('should refuse to customize a hook the target lacks', () => {
    expect(transitionHook('customize', {}, shipped, false)).toMatchObject({
      ok: false,
      reason: 'missing-file',
    })
  })

  it('should refuse a hook already held', () => {
    const held = { [HOOK]: { disposition: 'declined' as const } }

    expect(transitionHook('customize', held, shipped, true)).toMatchObject({
      ok: false,
      reason: 'already-held',
    })
  })

  it('should refuse a path that is no seeded hook', () => {
    expect(transitionHook('decline', {}, undefined, false)).toMatchObject({
      ok: false,
      reason: 'not-hook',
    })
  })
})
