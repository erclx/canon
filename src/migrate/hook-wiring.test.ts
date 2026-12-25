import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  holdsHookScript,
  hooksShapeError,
  planHookRemoval,
  planHookWiring,
  readSeededHooks,
} from '@/migrate/hook-wiring'
import { applySettingsEdits } from '@/migrate/settings-edit'
import { writeDispositions } from '@/sync/stamp'

/** A toolkit whose settings seed wires hooks, which the real one no longer does. */
const TOOLKIT_ROOT = join(import.meta.dirname, 'fixtures/seeded-hooks')

const command = (script: string): string =>
  `"$CLAUDE_PROJECT_DIR"/.claude/hooks/${script}`
const hook = (script: string) => ({ type: 'command', command: command(script) })
const holding =
  (...scripts: string[]) =>
  (script: string): boolean =>
    scripts.includes(script)

let seeded: Record<string, unknown>

beforeAll(async () => {
  seeded = await readSeededHooks(TOOLKIT_ROOT)
})

/** Applies the plan the way the migrate write does, returning the hooks. */
function wired(hooks: unknown, holds: (script: string) => boolean): unknown {
  const plan = planHookWiring(hooks, seeded, holds)
  const edits = plan.events.flatMap((event) => event.edits)
  const source = JSON.stringify(hooks === undefined ? {} : { hooks }, null, 2)
  return JSON.parse(applySettingsEdits(source, edits, '  ')).hooks
}

describe('planHookWiring', () => {
  it('should append the seeded Stop entries after the project own hook', () => {
    const hooks = { Stop: [{ hooks: [hook('own-stop.sh')] }] }

    const next = wired(hooks, holding('own-stop.sh', 'reply-check.sh'))

    expect(next).toEqual({
      Stop: [{ hooks: [hook('own-stop.sh'), hook('reply-check.sh')] }],
    })
  })

  it('should report each lacking script sorted by event then script', () => {
    const plan = planHookWiring(
      { Stop: [{ hooks: [hook('own-stop.sh')] }] },
      seeded,
      holding('reply-check.sh', 'pr-create-log.sh'),
    )

    expect(plan.unwired).toEqual([
      { event: 'PostToolUse', script: 'pr-create-log.sh', tools: ['Bash'] },
      { event: 'Stop', script: 'reply-check.sh', tools: [] },
    ])
  })

  it('should not wire again a hook wired by hand under a covering matcher', () => {
    const byHand = {
      type: 'command',
      command: 'bash .claude/hooks/plan-guard.sh',
    }
    const hooks = { PreToolUse: [{ matcher: '.*', hooks: [byHand] }] }

    const plan = planHookWiring(hooks, seeded, holding('plan-guard.sh'))

    expect(plan.unwired).toEqual([])
    expect(plan.events.flatMap((event) => event.edits)).toEqual([])
  })

  it('should give a partly covering matcher a new group naming only the lacking tool', () => {
    const hooks = {
      PostToolUse: [
        { matcher: 'Edit|Write', hooks: [hook('standards-audit.sh')] },
      ],
    }

    const next = wired(hooks, holding('standards-audit.sh'))

    expect(next).toEqual({
      PostToolUse: [
        { matcher: 'Edit|Write', hooks: [hook('standards-audit.sh')] },
        { matcher: 'MultiEdit', hooks: [hook('standards-audit.sh')] },
      ],
    })
  })

  it('should neither wire nor report a seeded hook whose script is absent', () => {
    const plan = planHookWiring({}, seeded, holding())

    expect(plan.unwired).toEqual([])
    expect(plan.events.flatMap((event) => event.edits)).toEqual([])
  })

  it('should plan no change for a file holding every seeded entry', () => {
    const plan = planHookWiring(seeded, seeded, () => true)

    expect(plan.unwired).toEqual([])
    expect(plan.events.flatMap((event) => event.edits)).toEqual([])
  })

  it('should wire every held script into a file holding no hooks, in seed order', () => {
    expect(wired(undefined, () => true)).toEqual(seeded)
  })

  it('should not read an exact name as covering a longer tool name', () => {
    const hooks = {
      PreToolUse: [{ matcher: 'Writ', hooks: [hook('plan-guard.sh')] }],
    }

    const plan = planHookWiring(hooks, seeded, holding('plan-guard.sh'))

    expect(plan.unwired).toEqual([
      {
        event: 'PreToolUse',
        script: 'plan-guard.sh',
        tools: ['Write', 'Edit'],
      },
      { event: 'PreToolUse', script: 'plan-guard.sh', tools: ['Bash'] },
    ])
  })
})

describe('hooksShapeError', () => {
  it('should name a seeded event that is not a list', () => {
    expect(hooksShapeError({ Stop: {} }, seeded)).toBe(
      'hooks.Stop is not a list',
    )
  })

  it('should name a hooks value that is not an object', () => {
    expect(hooksShapeError([], seeded)).toBe('hooks is not an object')
  })
})

describe('holdsHookScript', () => {
  let target: string

  beforeEach(() => {
    target = mkdtempSync(join(tmpdir(), 'canon-hook-wiring-'))
    mkdirSync(join(target, '.claude', 'hooks'), { recursive: true })
    writeFileSync(join(target, '.claude', 'hooks', 'plan-guard.sh'), '')
  })

  afterEach(() => {
    rmSync(target, { recursive: true, force: true })
  })

  it('should count a script the project holds', () => {
    expect(holdsHookScript(target)('plan-guard.sh')).toBe(true)
  })

  it('should not count a script the project lacks', () => {
    expect(holdsHookScript(target)('reply-check.sh')).toBe(false)
  })

  it('should not count a held script the project declined', async () => {
    await writeDispositions(
      target,
      { domain: 'claude', toolkitRoot: '/nowhere' },
      { '.claude/hooks/plan-guard.sh': { disposition: 'declined' } },
      new Date('2026-12-12T00:00:00.000Z'),
    )

    expect(holdsHookScript(target)('plan-guard.sh')).toBe(false)
  })
})

describe('planHookRemoval', () => {
  /** Applies the removal to a settings file holding `hooks`, returning the text. */
  function removed(source: string, ...scripts: string[]): string {
    const hooks: unknown = JSON.parse(source).hooks
    const plan = planHookRemoval(hooks, new Set(scripts))
    return applySettingsEdits(source, plan.edits, '  ')
  }

  it('should remove a group running only the deleted script and keep the rest', () => {
    const source = JSON.stringify(
      {
        hooks: {
          Stop: [
            { hooks: [hook('old.sh')] },
            { hooks: [hook('reply-check.sh')] },
          ],
        },
      },
      null,
      2,
    )

    expect(JSON.parse(removed(source, 'old.sh')).hooks).toEqual({
      Stop: [{ hooks: [hook('reply-check.sh')] }],
    })
  })

  it('should remove only the entry from a group that runs another script', () => {
    const source = JSON.stringify(
      { hooks: { Stop: [{ hooks: [hook('own.sh'), hook('old.sh')] }] } },
      null,
      2,
    )

    expect(JSON.parse(removed(source, 'old.sh')).hooks).toEqual({
      Stop: [{ hooks: [hook('own.sh')] }],
    })
  })

  it('should remove an event left with no group', () => {
    const source = JSON.stringify(
      {
        hooks: {
          Stop: [{ hooks: [hook('old.sh')] }, { hooks: [hook('older.sh')] }],
          PreToolUse: [{ matcher: 'Bash', hooks: [hook('plan-guard.sh')] }],
        },
      },
      null,
      2,
    )

    expect(JSON.parse(removed(source, 'old.sh', 'older.sh')).hooks).toEqual({
      PreToolUse: [{ matcher: 'Bash', hooks: [hook('plan-guard.sh')] }],
    })
  })

  it('should remove the hooks key once no event is left, keeping the rest as written', () => {
    const source = [
      '{',
      '  "env": { "FOO": "1" },',
      '  "hooks": {',
      `    "Stop": [{ "hooks": [${JSON.stringify(hook('old.sh'))}] }]`,
      '  }',
      '}',
      '',
    ].join('\n')

    expect(removed(source, 'old.sh')).toBe('{\n  "env": { "FOO": "1" }\n}\n')
  })

  it('should keep an event the project left empty itself', () => {
    const source = JSON.stringify(
      { hooks: { Notification: [], Stop: [{ hooks: [hook('old.sh')] }] } },
      null,
      2,
    )

    expect(JSON.parse(removed(source, 'old.sh'))).toEqual({
      hooks: { Notification: [] },
    })
  })

  it('should name each removed script once per event', () => {
    const plan = planHookRemoval(
      {
        PostToolUse: [
          { matcher: 'Edit', hooks: [hook('old.sh')] },
          { matcher: 'Write', hooks: [hook('old.sh')] },
        ],
      },
      new Set(['old.sh']),
    )

    expect(plan.removed).toEqual([{ event: 'PostToolUse', script: 'old.sh' }])
  })

  it('should leave every byte outside the removed group as written', () => {
    const head = [
      '{',
      '  "env": { "FOO": "1" },',
      '  "permissions": { "allow": ["Bash(custom:*)"] },',
      '  "hooks": {',
      '    "Stop": [',
      '      { "hooks": [{ "type": "command", "command": "own.sh" }] }',
    ]
    const tail = ['    ]', '  }', '}', '']
    const source = [
      ...head.slice(0, -1),
      `${head.at(-1)},`,
      '      { "hooks": [{ "type": "command", "command": "old.sh" }] }',
      ...tail,
    ].join('\n')

    expect(removed(source, 'old.sh')).toBe([...head, ...tail].join('\n'))
  })
})
