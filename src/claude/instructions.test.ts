import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditClaudeMd, type ClaudeMdReport } from '@/claude/instructions'
import { gitEnv } from '@/git/env'

let root: string

function write(rel: string, text: string): void {
  const path = join(root, rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

function writeScripts(rel: string, ...names: string[]): void {
  const scripts = Object.fromEntries(names.map((name) => [name, 'true']))
  write(rel, JSON.stringify({ scripts }))
}

async function measured(): Promise<
  Extract<ClaudeMdReport, { kind: 'measured' }>
> {
  const report = await auditClaudeMd(root)
  if (report.kind !== 'measured') throw new Error(report.reason)
  return report
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canon-claude-md-'))
  execFileSync('git', ['init', '-q', root], { env: gitEnv() })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('the word count', () => {
  it('should pass a file at 400 words', async () => {
    write('CLAUDE.md', 'word '.repeat(400))

    expect(await measured()).toMatchObject({ words: 400, overLimit: false })
  })

  it('should report a file at 401 words with its count', async () => {
    write('CLAUDE.md', 'word '.repeat(401))

    expect(await measured()).toMatchObject({ words: 401, overLimit: true })
  })
})

describe('the scripts it names', () => {
  it('should report a missing script by name and line', async () => {
    writeScripts('package.json', 'check')
    write('CLAUDE.md', '# App\n\n- Run `bun run check`, then `bun run gone`.\n')

    expect((await measured()).scripts).toEqual({
      status: 'read',
      missing: [{ name: 'gone', line: 3 }],
    })
  })

  it('should find a script in a subfolder manifest', async () => {
    writeScripts('package.json', 'check')
    writeScripts('web/package.json', 'dev')
    write('CLAUDE.md', '- Run `cd web && npm run dev`.\n')

    expect((await measured()).scripts).toEqual({ status: 'read', missing: [] })
  })

  it('should read a command inside a fenced block', async () => {
    writeScripts('package.json', 'check')
    write('CLAUDE.md', '```bash\npnpm run gone\n```\n')

    expect((await measured()).scripts).toEqual({
      status: 'read',
      missing: [{ name: 'gone', line: 2 }],
    })
  })

  it.each([
    ['a file run directly', '`bun run scripts/seed.ts`'],
    ['a file at the root', '`bun run seed.ts`'],
    ['a placeholder', '`bun run <name>`'],
    ['a wildcard', '`bun run test:*`'],
    ['a flag before the name', '`bun run --cwd web gone`'],
    ['prose outside a code span', 'npm run scripts are listed below'],
  ])('should skip %s', async (_case, text) => {
    writeScripts('package.json', 'check')
    write('CLAUDE.md', `- ${text}\n`)

    expect((await measured()).scripts).toEqual({ status: 'read', missing: [] })
  })

  it('should pass an installed binary the package manager runs by name', async () => {
    writeScripts('package.json', 'check')
    write('node_modules/.bin/vitest', '')
    write('CLAUDE.md', '- Run `bun run vitest`.\n')

    expect((await measured()).scripts).toEqual({ status: 'read', missing: [] })
  })

  it('should leave scripts unread with no package.json', async () => {
    write('CLAUDE.md', '- Run `bun run check`.\n')

    expect((await measured()).scripts).toEqual({
      status: 'unread',
      reason: 'no-package-json',
    })
  })

  it('should leave scripts unread when a package.json does not parse', async () => {
    writeScripts('package.json', 'check')
    write('web/package.json', '{')
    write('CLAUDE.md', '- Run `bun run dev`.\n')

    expect((await measured()).scripts).toEqual({
      status: 'unread',
      reason: 'bad-package-json',
      file: 'web/package.json',
    })
  })
})

describe('the Key paths entries', () => {
  function keyPaths(...entries: string[]): void {
    write('CLAUDE.md', ['## Key paths', '', ...entries, ''].join('\n'))
  }

  it('should report a missing folder by name and line', async () => {
    write('src/a.ts', '')
    keyPaths('- `src/`: the code', '- `gone/`: nothing')

    expect((await measured()).missingPaths).toEqual([
      { name: 'gone/', line: 4 },
    ])
  })

  it('should find a folder below the root', async () => {
    write('src/providers/a.ts', '')
    keyPaths('- `providers/`: bridges')

    expect((await measured()).missingPaths).toEqual([])
  })

  it('should not take a folder whose name only ends the same', async () => {
    write('old-src/a.ts', '')
    keyPaths('- `src/`: the code')

    expect((await measured()).missingPaths).toEqual([{ name: 'src/', line: 3 }])
  })

  it('should read an entry under a Key paths subheading and a nested entry', async () => {
    write('src/a.ts', '')
    keyPaths('### Code', '', '- `src/`: the code', '  - `src/gone/`: nothing')

    expect((await measured()).missingPaths).toEqual([
      { name: 'src/gone/', line: 6 },
    ])
  })

  it('should pass a gitignored path that is not on this disk', async () => {
    write('.gitignore', 'var/\n.env.local\n')
    keyPaths('- `var/`: state', '- `.env.local`: keys')

    expect((await measured()).missingPaths).toEqual([])
  })

  it.each([
    ['a placeholder', '- `gone/<name>/`: one per app'],
    ['a wildcard', '- `gone/*.ts`: scripts'],
    ['a path only the description names', '- `src/`: holds `gone/`'],
    ['a path outside the project', '- `../gone/`: the sibling'],
  ])('should skip %s', async (_case, entry) => {
    write('src/a.ts', '')
    keyPaths(entry)

    expect((await measured()).missingPaths).toEqual([])
  })

  it('should read no path outside the Key paths section', async () => {
    write('CLAUDE.md', '## Behavior\n\n- `gone/`: elsewhere\n')

    expect((await measured()).missingPaths).toEqual([])
  })
})

describe('refusals', () => {
  it('should refuse a project with no CLAUDE.md', async () => {
    expect(await auditClaudeMd(root)).toEqual({
      kind: 'refused',
      reason: 'no-claude-md',
    })
  })

  it('should refuse a tree git cannot list', async () => {
    rmSync(join(root, '.git'), { recursive: true })
    write('CLAUDE.md', '# App\n')

    expect(await auditClaudeMd(root)).toEqual({
      kind: 'refused',
      reason: 'no-git',
    })
  })
})
