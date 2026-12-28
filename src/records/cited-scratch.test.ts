import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citedScratch } from '@/records/cited-scratch'

let ROOT: string

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-cited-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

function record(path: string, body: string): void {
  const file = join(ROOT, path)
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, body)
}

async function cited(): Promise<Record<string, readonly string[]>> {
  return Object.fromEntries(await citedScratch(ROOT))
}

/** The paths one line of a record names, for a case about how the line is read. */
async function read(line: string): Promise<string[]> {
  record('.canon/groundwork/01-a/README.md', `${line}\n`)
  return [...(await citedScratch(ROOT)).keys()]
}

describe('citedScratch records', () => {
  it('should list each record naming a path once, sorted', async () => {
    record(
      '.canon/tasks/v2.md',
      'See `.canon/tmp/spike/a.md` and `.canon/tmp/spike/a.md`.',
    )
    record('.canon/plans/archive/feature-x.md', 'Ran .canon/tmp/spike/a.md')

    expect(await cited()).toEqual({
      'spike/a.md': ['.canon/plans/archive/feature-x.md', '.canon/tasks/v2.md'],
    })
  })

  it('should never read a file inside scratch as a record', async () => {
    record('.canon/tmp/notes/a.md', 'See `.canon/tmp/spike/a.md`.')

    expect(await cited()).toEqual({})
  })

  it('should read only markdown', async () => {
    record('.canon/groundwork/01-a/data.json', '".canon/tmp/spike/a.md"')

    expect(await cited()).toEqual({})
  })

  it('should answer empty on a project holding no record folder', async () => {
    expect(await cited()).toEqual({})
  })
})

describe('citedScratch paths', () => {
  it.each([
    ['a code span', 'See `.canon/tmp/spike/`.', 'spike'],
    ['a sentence end', 'It sits at .canon/tmp/spike/a.md.', 'spike/a.md'],
    ['a line number', 'At .canon/tmp/spike/a.ts:12', 'spike/a.ts'],
    ['a link target', '[shot](.canon/tmp/spike/a.png)', 'spike/a.png'],
    ['an absolute path', '`/home/x/repo/.canon/tmp/spike/a.md`', 'spike/a.md'],
    ['bold text', '**.canon/tmp/spike/a.md**', 'spike/a.md'],
    ['a dot segment', '`.canon/tmp/other/../spike/a.md`', 'spike/a.md'],
    ['a retired spelling', '`.claude/.tmp/spike/a.md`', 'spike/a.md'],
  ])('should read a path written as %s', async (_, line, path) => {
    expect(await read(line)).toEqual([path])
  })

  it('should read a name holding a space whole inside a code span', async () => {
    expect(await read('`.canon/tmp/shots/full screen.png`')).toContain(
      'shots/full screen.png',
    )
  })

  it('should read a line reference inside a code span as its file', async () => {
    expect(await read('`.canon/tmp/lift-head.ts:12`')).toContain('lift-head.ts')
  })

  it('should read every path one line names', async () => {
    expect(await read('.canon/tmp/a/x.md and .canon/tmp/b/y.md')).toEqual([
      'a/x.md',
      'b/y.md',
    ])
  })

  it.each([
    ['an angle placeholder', '`.canon/tmp/app-drive/<slug>/`'],
    ['a placeholder inside a name', '`.canon/tmp/pr/body-<number>.md`'],
    ['a wildcard', '`.canon/tmp/app-drive/**`'],
    ['a shell variable', '`.canon/tmp/app-drive/$slug/a.md`'],
    ['a brace list', '`.canon/tmp/runs/{a,b}.json`'],
    ['the scratch folder alone', '`.canon/tmp/`'],
    ['a path climbing out', '`.canon/tmp/../tasks/v1.md`'],
  ])('should read no path from %s', async (_, line) => {
    expect(await read(line)).toEqual([])
  })
})
