import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EXCLUDED_ENTRIES } from '@/records/backup'
import { isKnownFolder } from '@/records/size'

const REPO_ROOT = join(import.meta.dirname, '../..')

// What a target project runs. `docs/` stays out, since its pages describe
// folders and its migration guide names retired ones
const SHIPPED_ROOTS = [
  'claude',
  'governance',
  'plugins',
  'scripts',
  'src',
  'tooling',
]

// Names a file shows as someone's stray folder, exempt in that file alone
const STRAY_EXAMPLES: Readonly<Record<string, readonly string[]>> = {
  'claude/skills/records-tidy/SKILL.md': ['landing-v2'],
}

// Imported folder constants a reader has checked by hand. `SCRATCH` is on the
// known list itself
const CHECKED_CONSTANTS: readonly string[] = ['SCRATCH']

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
 * A name held in a variable is not read.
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

/** The constants passed as a folder whose value sits in another file. */
function unresolvedConstantsIn(source: string): string[] {
  return [...source.matchAll(CALL_FORM)]
    .map(([, , constant]) => constant)
    .filter((constant) => constant !== undefined)
    .filter((constant) => constantIn(source, constant) === undefined)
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

const sources = shippedFiles.map((file) => ({
  file,
  source: readFileSync(join(REPO_ROOT, file), 'utf8'),
}))

const named = sources.flatMap(({ file, source }) =>
  foldersNamedIn(source)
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

describe('unresolvedConstantsIn', () => {
  it('should report a constant declared in another file', () => {
    const source = "import { LEDGER } from '@/x'\nrecordDir(root, LEDGER)"

    expect(unresolvedConstantsIn(source)).toEqual(['LEDGER'])
  })

  it('should leave out a constant the same file declares', () => {
    const source = "const LEDGER = 'ledger'\nrecordDir(root, LEDGER)"

    expect(unresolvedConstantsIn(source)).toEqual([])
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

  it('should read every constant passed as a folder', () => {
    const unread = sources.flatMap(({ file, source }) =>
      unresolvedConstantsIn(source)
        .filter((constant) => !CHECKED_CONSTANTS.includes(constant))
        .map((constant) => ({ file, constant })),
    )

    expect(
      unread,
      'declare each constant in the file that passes it, or check its folder is known and add it to CHECKED_CONSTANTS',
    ).toEqual([])
  })

  // A moved folder would pass the comparison above on nothing. `plugins/` names no record folder
  it.each([
    ['claude/skills/', 'dispatch'],
    ['governance/', 'tasks'],
    ['scripts/', 'memory'],
    ['src/', 'transcripts'],
    ['tooling/', 'proposals'],
  ])('should find the folders named under %s', (root, folder) => {
    const found = named
      .filter(({ file }) => file.startsWith(root))
      .map((entry) => entry.folder)

    expect(found).toContain(folder)
  })
})
