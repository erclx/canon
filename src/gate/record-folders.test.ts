import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EXCLUDED_ENTRIES } from '@/records/backup'
import { isKnownFolder } from '@/records/size'

const REPO_ROOT = join(import.meta.dirname, '../..')

// What a target project runs. `docs/` stays out, since its pages describe
// folders and its migration guide names retired ones
const SHIPPED_ROOTS = ['claude', 'plugins', 'scripts', 'src', 'tooling']

// Names a file shows as someone's stray folder, exempt in that file alone
const STRAY_EXAMPLES: Readonly<Record<string, readonly string[]>> = {
  'claude/skills/records-tidy/SKILL.md': ['landing-v2'],
}

// A name with an extension is a file at the record root, so it is left out
const PATH_FORM = /\.canon\/([a-z\d][\w-]*)(?![\w-]|\.\w)/gi
const JOIN_FORM = /'\.canon',\s*'([a-z\d][\w-]*)'/gi
const CALL_FORM =
  /\b(?:recordDirs?|creationRel)\(\s*(?:[^,()]|\([^()]*\))+,\s*(?:'([^']+)'|([A-Z][A-Z_]*)\b)/g

/** The value of a string constant declared in the same source. */
function constantIn(source: string, name: string): string | undefined {
  return source.match(new RegExp(`const ${name}\\b[^=]*=\\s*'([^']+)'`))?.[1]
}

/**
 * The record folders one source names, by path or as a `recordDir` argument.
 * A name held in a variable or an imported constant is not resolved.
 */
function foldersNamedIn(source: string): string[] {
  const called = [...source.matchAll(CALL_FORM)].map(
    ([, literal, constant]) => literal ?? constantIn(source, constant),
  )
  const written = [PATH_FORM, JOIN_FORM].flatMap((form) =>
    [...source.matchAll(form)].map(([, name]) => name),
  )
  return [
    ...new Set([...written, ...called].filter((name) => name !== undefined)),
  ]
}

/** Whether the tidy skill leaves the folder alone, being known or never listed. */
function isCovered(folder: string): boolean {
  return (
    isKnownFolder(folder) || EXCLUDED_ENTRIES.some((entry) => entry === folder)
  )
}

const shippedFiles = execFileSync('git', ['ls-files', '-z', ...SHIPPED_ROOTS], {
  cwd: REPO_ROOT,
  encoding: 'utf8',
})
  .split('\0')
  .filter((path) => path !== '')
  .filter((path) => !path.endsWith('.test.ts') && !path.includes('fixture'))

const named = shippedFiles.flatMap((file) =>
  foldersNamedIn(readFileSync(join(REPO_ROOT, file), 'utf8'))
    .filter((folder) => !STRAY_EXAMPLES[file]?.includes(folder))
    .map((folder) => ({ file, folder })),
)

describe('foldersNamedIn', () => {
  it.each([
    ['a path in prose', 'Write it to `.canon/ledger/<slug>.md`.', ['ledger']],
    ['a path ending a sentence', 'It lives in .canon/ledger.', ['ledger']],
    ['a joined path', "join(root, '.canon', 'ledger', 'a.md')", ['ledger']],
    ['a call argument', "recordDir(root, 'ledger', 'a.md')", ['ledger']],
    ['a nested call', "creationRel(await root(), 'ledger')", ['ledger']],
    [
      'a constant in the same file',
      "const LEDGER = 'ledger'\nrecordDirs(root, LEDGER)",
      ['ledger'],
    ],
    ['a placeholder', 'Look in `.canon/<name>/`.', []],
    ['a file at the record root', 'See `.canon/serve.log`.', []],
  ])('should read %s', (_, source, expected) => {
    expect(foldersNamedIn(source)).toEqual(expected)
  })
})

describe('the known record folders', () => {
  it('should cover every folder a shipped file names', () => {
    const uncovered = named.filter(({ folder }) => !isCovered(folder))

    expect(
      uncovered,
      'add each folder to CANON_ONLY_FOLDERS in src/records/size.ts, or records-tidy offers it for removal',
    ).toEqual([])
  })

  // A moved folder would leave the comparison above passing on nothing
  it.each([
    ['claude/skills/', 'dispatch'],
    ['src/', 'transcripts'],
  ])('should find the folders named under %s', (root, folder) => {
    const found = named
      .filter(({ file }) => file.startsWith(root))
      .map((entry) => entry.folder)

    expect(found).toContain(folder)
  })
})
