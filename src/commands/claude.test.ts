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
import {
  longKeyPathsRuns,
  seededDirPath,
  seededFilePath,
  sessionDefaultsWarnings,
} from '@/commands/claude'
import { planSessionDefaults } from '@/migrate/session-defaults'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canon-claude-sync-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('seededDirPath', () => {
  it('should resolve a surface entry under canon/ for a migrated target holding only that root', () => {
    mkdirSync(join(root, 'canon', 'context'), { recursive: true })

    expect(seededDirPath(root, 'context')).toBe(join(root, 'canon', 'context'))
  })

  it('should not resolve a retired decisions folder under canon/', () => {
    mkdirSync(join(root, 'canon', 'decisions'), { recursive: true })

    expect(seededDirPath(root, 'decisions')).not.toBe(
      join(root, 'canon', 'decisions'),
    )
  })

  it('should resolve tasks under .canon/ rather than canon/', () => {
    mkdirSync(join(root, '.canon', 'tasks'), { recursive: true })

    expect(seededDirPath(root, 'tasks')).toBe(join(root, '.canon', 'tasks'))
  })
})

describe('seededFilePath', () => {
  it('should resolve a record under canon/ for a migrated target', () => {
    mkdirSync(join(root, 'canon'), { recursive: true })
    writeFileSync(join(root, 'canon', 'REQUIREMENTS.md'), '# Requirements\n')

    expect(seededFilePath(root, 'REQUIREMENTS.md')).toBe(
      join(root, 'canon', 'REQUIREMENTS.md'),
    )
  })

  it('should resolve a record under .claude/ for a target mid-migration', () => {
    mkdirSync(join(root, '.claude'), { recursive: true })
    writeFileSync(join(root, '.claude', 'DESIGN.md'), '# Design\n')

    expect(seededFilePath(root, 'DESIGN.md')).toBe(
      join(root, '.claude', 'DESIGN.md'),
    )
  })

  it('should resolve to canon/ when the record is at neither root', () => {
    expect(seededFilePath(root, 'DESIGN.md')).toBe(
      join(root, 'canon', 'DESIGN.md'),
    )
  })
})

describe('longKeyPathsRuns', () => {
  const paths = (count: number) =>
    Array.from({ length: count }, (_, n) => `- \`p${n}/\`: path`).join('\n')

  it('should report a Key paths run past five with its line', async () => {
    writeFileSync(
      join(root, 'CLAUDE.md'),
      `# Project\n\n## Key paths\n\n${paths(6)}\n`,
    )

    expect(await longKeyPathsRuns(root)).toEqual([{ line: 5, count: 6 }])
  })

  it('should report nothing for a grouped Key paths', async () => {
    writeFileSync(
      join(root, 'CLAUDE.md'),
      `## Key paths\n\n### Code\n\nThe code.\n\n${paths(4)}\n\n### Content\n\nThe content.\n\n${paths(4)}\n`,
    )

    expect(await longKeyPathsRuns(root)).toEqual([])
  })

  it('should report nothing for a long rules section', async () => {
    writeFileSync(
      join(root, 'CLAUDE.md'),
      `## Behavior\n\n${paths(8)}\n\n## Key paths\n\n${paths(2)}\n`,
    )

    expect(await longKeyPathsRuns(root)).toEqual([])
  })

  it('should report nothing when the target has no CLAUDE.md', async () => {
    expect(await longKeyPathsRuns(root)).toEqual([])
  })
})

describe('sessionDefaultsWarnings', () => {
  const seed = JSON.parse(
    readFileSync(
      join(
        import.meta.dirname,
        '../../tooling/claude/seeds/.claude/settings.json',
      ),
      'utf8',
    ),
  )

  it('should warn on nothing for a file the seed wrote', () => {
    const plan = planSessionDefaults({ ...seed, hooks: undefined })

    expect(sessionDefaultsWarnings(plan)).toEqual([])
  })

  it('should name the session defaults alone on a file predating them', () => {
    const plan = planSessionDefaults({})

    expect(sessionDefaultsWarnings(plan)).toEqual([
      'settings.json lacks the session defaults. Run `canon migrate session-defaults --write`',
    ])
  })

  it('should name the hand removal on a file still asking before a merge', () => {
    const plan = planSessionDefaults({
      ...seed,
      hooks: undefined,
      permissions: { ...seed.permissions, ask: ['Bash(canon pr merge:*)'] },
    })

    expect(sessionDefaultsWarnings(plan)).toEqual([
      'The toolkit once wrote `Bash(canon pr merge:*)` to permissions.ask and no longer does. Remove it from .claude/settings.json by hand if the project does not want it. While it stays, every `canon pr merge` prompts in every permission mode but dontAsk, which denies it. Removing it lets a merge the operator named run.',
    ])
  })

  it('should warn on nothing for an unrelated ask entry', () => {
    const plan = planSessionDefaults({
      ...seed,
      hooks: undefined,
      permissions: { ...seed.permissions, ask: ['Bash(rm:*)'] },
    })

    expect(sessionDefaultsWarnings(plan)).toEqual([])
  })

  it('should say why the orchestrator cannot merge under the old deny', () => {
    const plan = planSessionDefaults({
      ...seed,
      hooks: undefined,
      permissions: {
        ...seed.permissions,
        deny: [...seed.permissions.deny, 'Bash(canon pr merge:*)'],
      },
    })

    expect(sessionDefaultsWarnings(plan)).toEqual([
      "The toolkit once wrote `Bash(canon pr merge:*)` to permissions.deny and no longer does. Remove it from .claude/settings.json by hand if the project does not want it. While it stays, the orchestrator cannot run `canon pr merge` even on the operator's word. Removing it lets a merge the operator named run.",
    ])
  })

  it('should leave unwired hooks to the hook step, which wires them', () => {
    const plan = {
      ...planSessionDefaults({ ...seed, hooks: undefined }),
      unwired: [{ event: 'Stop', script: 'reply-check.sh', tools: [] }],
    }

    expect(sessionDefaultsWarnings(plan)).toEqual([])
  })
})
