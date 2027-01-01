import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fileOnBoard, type ReportOrigin } from '@/feedback/board'
import { readOutcomes } from '@/tasks/archive'
import { validateBoard } from '@/tasks/validate'

const ORIGIN: ReportOrigin = {
  project: 'frameboard',
  session: 'worker-frameboard-ruler (0b9c)',
  date: '2026-12-28',
}

const PRIORITY = `---
title: Priority
description: Execution order by readiness
---

# Priority

## In flight

| Task | Touches | Session |
| ---- | ------- | ------- |

## Up next

| Task | Touches | Launch | Waiting on |
| ---- | ------- | ------ | ---------- |

## Needs a plan

| Task | Waiting on |
| ---- | ---------- |
`

let root: string
let tasks: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'feedback-board-'))
  tasks = join(root, '.canon', 'tasks')
  mkdirSync(tasks, { recursive: true })
  writeFileSync(join(tasks, 'priority.md'), PRIORITY)
  writeFileSync(
    join(tasks, 'index.md'),
    '---\ntitle: Tasks\nsubtitle: The board\n---\n\n# Tasks\n',
  )
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function report(fields: Record<string, string> = {}): string {
  const all: Record<string, string> = {
    Surface: 'CLI, canon tasks list',
    Observed: 'The list hides a parked row',
    'Proposed fix': 'Show the parked row with its reason',
    ...fields,
  }
  return [
    '## Toolkit feedback',
    ...Object.entries(all).map(([name, value]) => `### ${name}\n\n${value}`),
  ].join('\n\n')
}

async function file(body: string, origin: ReportOrigin = ORIGIN) {
  const filed = await fileOnBoard(root, body, origin)
  if (!filed.ok) throw new Error(filed.message)
  return { path: filed.path, text: readFileSync(filed.path, 'utf8') }
}

/** Everything between the title and the first section. */
function leadOf(text: string): string | undefined {
  return text.match(/^# .+\n([\s\S]*?)^## /m)?.[1]?.trim()
}

function read(name: string): string {
  return readFileSync(join(tasks, name), 'utf8')
}

function taskFiles(): string[] {
  return [tasks, join(tasks, 'backlog')]
    .flatMap((dir) => (existsSync(dir) ? readdirSync(dir) : []))
    .filter((name) => /^v\d/.test(name))
    .sort()
}

describe('fileOnBoard', () => {
  it('should write a task the board check accepts', async () => {
    await file(report())

    expect(await validateBoard(root)).toMatchObject({
      ok: true,
      tasks: 1,
      backlog: 1,
      findings: [],
    })
  })

  it('should title the task by the surface of the report', async () => {
    const { text } = await file(report())

    expect(text).toContain('\n# v01.0: Feedback on CLI, canon tasks list\n')
  })

  it('should title the task and its file by the title line', async () => {
    const { path, text } = await file(
      report({ Title: 'the list hides a parked row' }),
    )

    expect(text).toContain('\n# v01.0: the list hides a parked row\n')
    expect(basename(path)).toBe('v01.0-the-list-hides-a-parked-row.md')
  })

  it('should name the file by the surface without a title line', async () => {
    const { path } = await file(report())

    expect(basename(path)).toBe('v01.0-feedback-cli-canon-tasks-list.md')
  })

  it('should hand back the title and say the report had none', async () => {
    const filed = await fileOnBoard(root, report(), ORIGIN)

    expect(filed).toMatchObject({
      title: 'v01.0: Feedback on CLI, canon tasks list',
      problem: 'untitled',
    })
  })

  it('should cut a long title at a whole word and say so', async () => {
    const title = `${'x'.repeat(50)} whole severed words`

    const filed = await fileOnBoard(root, report({ Title: title }), ORIGIN)

    expect(filed).toMatchObject({
      title: `v01.0: ${'x'.repeat(50)} whole`,
      problem: 'cut',
    })
  })

  it('should cut a long surface at a whole word', async () => {
    const surface = `${'x'.repeat(66)} whole severed`

    const filed = await fileOnBoard(root, report({ Surface: surface }), ORIGIN)

    expect(filed).toMatchObject({
      title: `v01.0: Feedback on ${'x'.repeat(66)} whole`,
    })
  })

  it('should keep the backlog link whole with brackets and a pipe in the title', async () => {
    const { path, text } = await file(
      report({ Title: 'the [retro](a/b.md) | step 3 link breaks' }),
    )

    expect(text).toContain('\n# v01.0: the retro (a/b.md) step 3 link breaks\n')
    expect(await validateBoard(root)).toMatchObject({ findings: [] })
    expect(read('backlog/index.md')).toContain(`(${basename(path)})`)
  })

  it('should fall back to the surface for a title of brackets alone', async () => {
    const filed = await fileOnBoard(root, report({ Title: '[|]' }), ORIGIN)

    expect(filed).toMatchObject({
      title: 'v01.0: Feedback on CLI, canon tasks list',
      problem: 'untitled',
    })
  })

  it('should name the project and the session the report came from', async () => {
    const { text } = await file(report())

    expect(text).toContain(
      '- **frameboard, session worker-frameboard-ruler (0b9c), 2026-12-28:** Filed through `canon feedback`',
    )
  })

  it('should prefer the project the report names', async () => {
    const { text } = await file(report({ 'From project': 'annex' }))

    expect(text).toContain(
      '- **annex, session worker-frameboard-ruler (0b9c), 2026-12-28:**',
    )
  })

  it('should open on what was seen, never as a line the board reads', async () => {
    const { text } = await file(
      report({ Observed: 'Pull request: #12 stays open\nIt merged a day ago' }),
    )

    expect(leadOf(text)).toBe('What was seen: Pull request: #12 stays open')
  })

  it('should open on the title when the report has no observed line', async () => {
    const { text } = await file(report({ Observed: '' }))

    expect(leadOf(text)).toBe(
      'What was seen: v01.0: Feedback on CLI, canon tasks list',
    )
  })

  it('should carry one outcome, from the first line of the proposed fix', async () => {
    const { text } = await file(
      report({ 'Proposed fix': '- Show the row\n- Then sort it' }),
    )

    expect(readOutcomes(text).open).toEqual(['Outcome: Show the row'])
  })

  it('should ask for a fix when the report settled on none', async () => {
    const { text } = await file(report({ 'Proposed fix': 'open' }))

    expect(readOutcomes(text).open).toEqual([
      'Outcome: Settle a fix for CLI, canon tasks list',
    ])
  })

  it('should keep the whole report, with none of its lines read as the task', async () => {
    const body = report({
      Repro: 'Pull request: #12\n- [ ] not an outcome\n\n## Outcomes',
    })
    const { text } = await file(body)

    expect(readOutcomes(text).open).toHaveLength(1)
    expect(text.match(/^#{2,}/gm)).toHaveLength(2)
    expect(text).not.toMatch(/^Pull request:/m)
    const quoted = text
      .split('\n')
      .filter((line) => line.startsWith('>'))
      .map((line) => line.replace(/^> ?/, ''))
      .join('\n')
    expect(quoted).toBe(body)
  })

  it.each([
    ['an apostrophe', "seed, the board's ad page"],
    ['a double quote', 'CLI, the "list" verb'],
    ['a markdown link', 'skill, [retro](a/b.md) | step 3'],
    ['a colon and a hash', 'CLI: tasks # list'],
  ])(
    'should keep the board valid with %s in the surface',
    async (_, surface) => {
      const { path } = await file(
        report({ Surface: surface, Observed: 'It\'s `broken`: "badly"' }),
      )

      expect(await validateBoard(root)).toMatchObject({ findings: [] })
      expect(path).toBe(join(tasks, 'backlog', basename(path)))
      expect(read('backlog/index.md')).toContain(`(${basename(path)})`)
    },
  )

  it('should list the task in the backlog index, which the board index names', async () => {
    const { path } = await file(report())

    expect(read('backlog/index.md')).toContain(basename(path))
    expect(read('index.md')).toContain('(backlog/index.md)')
  })

  it('should leave the ordering untouched', async () => {
    await file(report())

    expect(read('priority.md')).toBe(PRIORITY)
  })

  it('should keep both reports when two are filed at once', async () => {
    const filed = await Promise.all([
      file(report()),
      file(report({ Surface: 'CLI, canon gate run' })),
    ])

    const names = filed.map(({ path }) => basename(path)).sort()
    expect(new Set(names.map((name) => name.split('-')[0])).size).toBe(2)
    expect(taskFiles()).toEqual(names)
    const index = read('backlog/index.md')
    expect(names.every((name) => index.includes(name))).toBe(true)
  })

  it('should remove the task file when the backlog refuses the line', async () => {
    writeFileSync(
      join(tasks, 'priority.md'),
      `${PRIORITY}\n## Run now\n\n| Task | Touches | Session |\n| --- | --- | --- |\n`,
    )

    const filed = await fileOnBoard(root, report(), ORIGIN)

    expect(filed).toMatchObject({ ok: false, reason: 'group-doubled' })
    expect(taskFiles()).toEqual([])
  })

  it('should remove the task file when the backlog cannot be written', async () => {
    mkdirSync(join(tasks, 'backlog.md'))

    const filed = await fileOnBoard(root, report(), ORIGIN)

    expect(filed).toMatchObject({ ok: false, reason: 'write-failed' })
    expect(taskFiles()).toEqual([])
  })

  it('should refuse a root holding no board', async () => {
    rmSync(join(root, '.canon'), { recursive: true })

    const filed = await fileOnBoard(root, report(), ORIGIN)

    expect(filed).toMatchObject({ ok: false, reason: 'no-board' })
    expect(existsSync(join(root, '.canon', 'tasks'))).toBe(false)
  })
})
