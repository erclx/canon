import { describe, expect, it } from 'vitest'
import {
  type InitFlags,
  parseSkip,
  planInit,
  planTooling,
  resolveStack,
} from '@/init/plan'

function flags(overrides: Partial<InitFlags> = {}): InitFlags {
  return {
    skip: parseSkip(undefined),
    tooling: { kind: 'install', replaces: [] },
    ...overrides,
  }
}

function texts(plan: ReturnType<typeof planInit>): string[] {
  return plan.preview.map((line) => line.text)
}

describe('planInit standards preview', () => {
  it('should offer no standards line, since no corpus installs', () => {
    expect(texts(planInit(flags())).join('\n')).not.toContain('standards')
  })
})

describe('planInit snippets preview', () => {
  it('should offer no snippets line, since no corpus installs', () => {
    expect(texts(planInit(flags())).join('\n')).not.toContain('snippets')
  })
})

describe('parseSkip', () => {
  it('should collect nothing when the flag is absent', () => {
    const plan = parseSkip(undefined)

    expect([...plan.skipped]).toEqual([])
    expect(plan.unknown).toEqual([])
  })

  it('should read a comma-separated list', () => {
    expect([...parseSkip('records,governance').skipped]).toEqual([
      'records',
      'governance',
    ])
  })

  it('should trim whitespace around each value', () => {
    expect([...parseSkip(' records , governance ').skipped]).toEqual([
      'records',
      'governance',
    ])
  })

  it('should accept records as a skippable domain', () => {
    const plan = parseSkip('records')

    expect([...plan.skipped]).toEqual(['records'])
    expect(plan.unknown).toEqual([])
  })

  it('should report standards as unrecognized, since it no longer installs', () => {
    const plan = parseSkip('standards')

    expect([...plan.skipped]).toEqual([])
    expect(plan.unknown).toEqual(['standards'])
  })

  it('should report snippets as unrecognized, since it no longer installs', () => {
    const plan = parseSkip('snippets')

    expect([...plan.skipped]).toEqual([])
    expect(plan.unknown).toEqual(['snippets'])
  })

  it('should report an unrecognized value without dropping the valid ones', () => {
    const plan = parseSkip('records,gov')

    expect([...plan.skipped]).toEqual(['records'])
    expect(plan.unknown).toEqual(['gov'])
  })

  it('should accept governance as a skippable domain', () => {
    const plan = parseSkip('governance')

    expect([...plan.skipped]).toEqual(['governance'])
    expect(plan.unknown).toEqual([])
  })

  it('should ignore empty entries from a trailing comma', () => {
    const plan = parseSkip('records,')

    expect([...plan.skipped]).toEqual(['records'])
    expect(plan.unknown).toEqual([])
  })
})

describe('planInit', () => {
  it('should count four domains when no flags are given', () => {
    expect(planInit(flags()).total).toBe(4)
  })

  it('should install the default stack when none is named', () => {
    expect(texts(planInit(flags()))).toContain('governance (stack: base)')
  })

  it('should install the named stack over the default', () => {
    expect(texts(planInit(flags({ stack: 'astro' })))).toContain(
      'governance (stack: astro)',
    )
  })

  it('should warn about governance rather than counting it when skipped', () => {
    const plan = planInit(flags({ skip: parseSkip('governance') }))

    expect(plan.total).toBe(3)
    expect(plan.preview).toContainEqual({
      level: 'warn',
      text: 'governance (skipped)',
    })
  })

  it('should report extra rules the governance skip drops', () => {
    const plan = planInit(
      flags({ add: 'shadcn', skip: parseSkip('governance') }),
    )

    expect(plan.preview).toContainEqual({
      level: 'warn',
      text: 'governance (skipped, --add shadcn not installed)',
    })
  })

  it('should name the extra rules alongside the stack', () => {
    const plan = planInit(flags({ stack: 'astro', add: 'shadcn' }))

    expect(texts(plan)).toContain('governance (stack: astro, extras: shadcn)')
  })

  it('should subtract every skip from the count', () => {
    const plan = planInit(flags({ skip: parseSkip('records,governance') }))

    expect(plan.total).toBe(2)
  })

  it('should report wiki as unrecognized and skip nothing, since it no longer installs', () => {
    const plan = planInit(flags({ skip: parseSkip('wiki') }))

    expect(plan.total).toBe(4)
    expect(parseSkip('wiki').unknown).toEqual(['wiki'])
  })

  it('should drop the records notice from the preview and the count when skipped', () => {
    const plan = planInit(flags({ skip: parseSkip('records') }))

    expect(plan.total).toBe(3)
    expect(texts(plan)).not.toContain('records (one-time backup setup notice)')
  })

  it('should keep the count equal to the domains that will run', () => {
    const plan = planInit(flags({ stack: 'base', skip: parseSkip('records') }))

    expect(plan.preview.filter((line) => line.level === 'info')).toHaveLength(
      plan.total,
    )
  })

  it('should treat an empty stack as unnamed rather than as a way to decline', () => {
    expect(texts(planInit(flags({ stack: '' })))).toContain(
      'governance (stack: base)',
    )
  })
})

describe('planTooling', () => {
  it('should install on a fresh project nobody passed the flag for', () => {
    expect(planTooling({ replaces: [] }, false)).toEqual({
      kind: 'install',
      replaces: [],
    })
  })

  it('should leave a project with code alone by default', () => {
    const project = {
      leave: 'has-code',
      replaces: ['.husky/pre-push'],
    } as const

    expect(planTooling(project, false)).toEqual({
      kind: 'leave',
      reason: 'has-code',
      replaces: ['.husky/pre-push'],
    })
  })

  it('should install on a project with code once asked, keeping what it replaces', () => {
    const project = {
      leave: 'has-code',
      replaces: ['.husky/pre-push'],
    } as const

    expect(planTooling(project, true)).toEqual({
      kind: 'install',
      replaces: ['.husky/pre-push'],
    })
  })
})

describe('planInit base tooling preview', () => {
  function toolingLines(tooling: InitFlags['tooling']) {
    return planInit(flags({ tooling })).preview.filter((line) =>
      line.text.startsWith('base tooling'),
    )
  }

  it('should show one line on a fresh project', () => {
    expect(toolingLines({ kind: 'install', replaces: [] })).toEqual([
      { level: 'info', text: 'base tooling (configs, seeds, deps, scripts)' },
    ])
  })

  it('should drop left-out tooling from the count', () => {
    const plan = planInit(
      flags({ tooling: { kind: 'leave', reason: 'has-code', replaces: [] } }),
    )

    expect(plan.total).toBe(3)
  })

  it('should name the flag that adds left-out tooling', () => {
    const [line] = toolingLines({ kind: 'leave', reason: 'has-code' })

    expect(line).toMatchObject({
      level: 'warn',
      text: expect.stringContaining('--tooling'),
    })
  })

  it('should name the tooling sync that updates recorded tooling', () => {
    const [line] = toolingLines({
      kind: 'leave',
      reason: { stack: 'vite-react' },
    })

    expect(line).toMatchObject({
      level: 'warn',
      text: expect.stringContaining('canon tooling sync vite-react'),
    })
  })

  it('should list what an asked-for install replaces without counting it', () => {
    const tooling = {
      kind: 'install',
      replaces: ['.husky/pre-push', 'package.json:check'],
    } as const

    expect(toolingLines(tooling)).toContainEqual({
      level: 'warn',
      text: 'base tooling replaces .husky/pre-push, package.json:check',
    })
    expect(planInit(flags({ tooling })).total).toBe(4)
  })

  it('should say an install may replace files it could not compare', () => {
    expect(toolingLines({ kind: 'install' })).toContainEqual({
      level: 'warn',
      text: expect.stringContaining('could not be compared'),
    })
  })
})

describe('resolveStack', () => {
  it('should fall back to the default when the flag is absent', () => {
    expect(resolveStack(undefined)).toBe('base')
  })

  it('should fall back to the default when the flag is empty', () => {
    expect(resolveStack('')).toBe('base')
  })

  it('should keep a named stack', () => {
    expect(resolveStack('astro')).toBe('astro')
  })
})
