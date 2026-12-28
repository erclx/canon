import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clusterText, seedFiles } from '@/intake/fixture'
import { writeOverview } from '@/intake/overview'

const SLUG = '07-tide-notes'
const FOLDER = `.canon/intake/${SLUG}`
const TODAY = '2026-12-28'

let root: string

function seed(files: Readonly<Record<string, string>>): void {
  seedFiles(
    root,
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [`${FOLDER}/${name}`, text]),
    ),
  )
}

function overview(): string {
  return readFileSync(join(root, FOLDER, '00-overview.md'), 'utf8')
}

function section(name: string): string {
  const after = overview().split(`## ${name}\n`)[1] ?? ''
  return after.split(/\n## /)[0].trim()
}

const EXPORTS = clusterText('How a chart leaves the app', {
  '1': { title: 'Export drops a row', answer: 'ok' },
  '2': { title: 'Export has no name', open: 'Which name does it take?' },
  '3': { title: 'Export is slow', worth: 'no, nobody waits' },
})

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canon-intake-overview-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('writeOverview on a folder with no overview', () => {
  it('should build every section from the items', async () => {
    seed({ '01-exports.md': EXPORTS })

    const outcome = await writeOverview(root, 'tide-notes', TODAY)

    expect(outcome).toMatchObject({
      ok: true,
      created: true,
      written: true,
      items: 3,
      open: 1,
      unread: 2,
    })
    expect(overview()).toContain(`title: Tide notes`)
    expect(overview()).toContain(`date: ${TODAY}`)
    expect(section('Clusters')).toContain(
      '| `01-exports.md` | How a chart leaves the app | 3     | 1    |',
    )
    expect(section('Verdicts')).toBe(
      '- Suggested: 2 plan, 1 decline\n- Answered: 1 of 3, as 1 plan',
    )
    expect(section('Ready')).toBe(
      '- `01-exports.md` item 1, Export drops a row\n- `01-exports.md` item 2, Export has no name',
    )
    expect(section('Open questions')).toBe(
      '1. [Which name does it take?](01-exports.md#2-export-has-no-name)',
    )
  })

  it('should record no reach', async () => {
    seed({ '01-exports.md': EXPORTS })

    await writeOverview(root, SLUG, TODAY)

    expect(overview()).not.toMatch(/reach/i)
  })

  it('should link an item by its title when the question is only the token', async () => {
    seed({
      '01-exports.md': clusterText('Exports', {
        '1': {
          title: "Export can't [save] (#12)",
          open: 'plan, ask, or decline?',
        },
      }),
    })

    await writeOverview(root, SLUG, TODAY)

    expect(section('Open questions')).toBe(
      "1. [Export can't \\[save\\] (#12)](01-exports.md#1-export-cant-save-12)",
    )
  })

  it('should refuse a folder holding no item', async () => {
    seed({ '01-exports.md': '# Nothing yet\n' })

    expect(await writeOverview(root, SLUG, TODAY)).toMatchObject({
      ok: false,
      reason: 'no-item',
    })
  })
})

const WRITTEN = `---
title: Tide notes
description: What the harbor crew wrote down
date: 2026-12-01
---

# Tide notes

Measured against abc1234, with the crew in the room.

## Clusters

| File            | Holds             | Items | Open |
| --------------- | ----------------- | ----- | ---- |
| \`01-exports.md\` | Charts \\| tables | 9     | 9    |

Item 2 waits on the crew.

## Verdicts

- Suggested: 9 plan
- Answered: 0 of 9

One of these surprised us.

## Ready

The crew agreed on 2026-12-02.

- Bundle rows: \`01-exports.md\` items 1 and 4, agreed by the operator on 2026-12-02, standing in for those items' own rows
- Reach: plans, covering 4 items, agreed by the operator on 2026-12-02

### Cheap ones

- \`01-exports.md\` item 2, the name the crew keeps asking for
- \`01-exports.md\` item 3, slow exports

## In flight

Nothing holds these files.

## Open questions

These two came from the crew:

1. [Is slow fine?](01-exports.md#3-export-is-slow)
2. [What should the crew call it?](01-exports.md#2-export-has-no-name)
`

const FOUR = EXPORTS.concat(
  '\n### 4. Export repeats a row\n\n- **Worth it:** yes\n- **You:** plan\n',
)

describe('writeOverview on a written overview', () => {
  it('should refresh the counts and keep every sentence a person wrote', async () => {
    seed({ '01-exports.md': FOUR, '00-overview.md': WRITTEN })

    await writeOverview(root, SLUG, TODAY)

    expect(section('Clusters')).toMatch(
      /`01-exports.md` \| Charts \\\| tables \| 4 {5}\| 1 {4}\|\n\nItem 2 waits on the crew\.$/,
    )
    expect(section('Verdicts')).toBe(
      '- Suggested: 3 plan, 1 decline\n- Answered: 2 of 4, as 2 plan\n\nOne of these surprised us.',
    )
    expect(section('In flight')).toBe('Nothing holds these files.')
    expect(overview()).toContain('with the crew in the room.')
  })

  it('should keep agreed rows and drop the row of an item no longer to plan', async () => {
    seed({ '01-exports.md': FOUR, '00-overview.md': WRITTEN })

    const outcome = await writeOverview(root, SLUG, TODAY)

    expect(section('Ready')).toBe(
      WRITTEN.split('## Ready\n')[1]
        .split('\n## ')[0]
        .replace('- `01-exports.md` item 3, slow exports\n', '')
        .trim(),
    )
    expect(outcome).toMatchObject({
      dropped: [
        '- `01-exports.md` item 3, slow exports',
        '1. [Is slow fine?](01-exports.md#3-export-is-slow)',
      ],
    })
  })

  it('should renumber the questions still waiting in the words they carry', async () => {
    seed({ '01-exports.md': FOUR, '00-overview.md': WRITTEN })

    await writeOverview(root, SLUG, TODAY)

    expect(section('Open questions')).toBe(
      'These two came from the crew:\n\n1. [What should the crew call it?](01-exports.md#2-export-has-no-name)',
    )
  })

  it('should list a new item above the headings a person sorted rows under', async () => {
    seed({
      '01-exports.md': FOUR.concat(
        '\n### 5. Export forgets the date\n\n- **Worth it:** yes\n- **You:**\n',
      ),
      '00-overview.md': WRITTEN,
    })

    await writeOverview(root, SLUG, TODAY)

    expect(section('Ready')).toMatch(
      /item 5, Export forgets the date\n- Bundle rows:/,
    )
  })

  it('should change nothing on a second run', async () => {
    seed({ '01-exports.md': FOUR, '00-overview.md': WRITTEN })
    await writeOverview(root, SLUG, TODAY)
    const first = overview()

    const second = await writeOverview(root, SLUG, '2027-01-05')

    expect(second).toMatchObject({ ok: true, written: false, dropped: [] })
    expect(overview()).toBe(first)
  })

  it('should leave a fenced sample of a section alone', async () => {
    const sample =
      '\n## Format\n\n```markdown\n## Ready\n\n- Bundle x: y\n```\n'
    seed({ '01-exports.md': FOUR, '00-overview.md': WRITTEN + sample })

    await writeOverview(root, SLUG, TODAY)

    expect(overview()).toContain(sample)
  })
})

describe('writeOverview on what a rebuild must not lose', () => {
  it('should keep the row of an item accepted in other words', async () => {
    const row = '- `01-exports.md` item 1, named by the crew'
    seed({
      '01-exports.md': clusterText('Exports', {
        '1': { answer: 'Build the small one' },
        '2': { answer: 'Build the big one' },
      }),
      '00-overview.md': `## Ready\n\n${row}\n`,
    })

    const outcome = await writeOverview(root, SLUG, TODAY)

    expect(section('Ready')).toBe(row)
    expect(outcome).toMatchObject({
      dropped: [],
      unplaced: ['01-exports.md item 2'],
    })
  })

  it('should leave a file holding no item out, on a second run too', async () => {
    seed({
      '01-exports.md': EXPORTS,
      'notes.md': '# Notes\n',
      '99-next-session.md': '# Next\n',
    })
    await writeOverview(root, SLUG, TODAY)

    const second = await writeOverview(root, SLUG, TODAY)

    expect(section('Clusters')).not.toMatch(/notes|next-session/)
    expect(second).toMatchObject({ ok: true, written: false })
  })

  it('should read back the row of a file whose name carries no number', async () => {
    seed({ 'tide notes.md': EXPORTS })
    await writeOverview(root, SLUG, TODAY)

    expect(await writeOverview(root, SLUG, TODAY)).toMatchObject({
      ok: true,
      written: false,
      dropped: [],
    })
  })

  it('should name the table row of a file that is gone', async () => {
    seed({ '02-exports.md': FOUR, '00-overview.md': WRITTEN })
    seed({
      '00-overview.md': WRITTEN.replace(/- Bundle rows.*\n/, ''),
    })

    const outcome = await writeOverview(root, SLUG, TODAY)

    expect(outcome).toMatchObject({
      dropped: expect.arrayContaining([
        expect.stringContaining('Charts \\| tables'),
      ]),
    })
  })

  it('should name a count line that carries words a person added', async () => {
    const line = '- Answered: 0 of 9, and the crew is slow to reply'
    seed({
      '01-exports.md': FOUR,
      '00-overview.md': WRITTEN.replace('- Answered: 0 of 9', line),
    })

    const outcome = await writeOverview(root, SLUG, TODAY)

    expect(outcome.ok && outcome.dropped).toContain(line)
    expect(outcome.ok && outcome.dropped).not.toContain('- Suggested: 9 plan')
  })

  it('should keep the mode of the file and leave nothing beside it', async () => {
    seed({ '01-exports.md': FOUR, '00-overview.md': WRITTEN })
    const path = join(root, FOLDER, '00-overview.md')
    chmodSync(path, 0o600)

    await writeOverview(root, SLUG, TODAY)

    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(readdirSync(join(root, FOLDER)).sort()).toEqual([
      '00-overview.md',
      '01-exports.md',
    ])
  })
})

describe('writeOverview on questions sorted under headings', () => {
  const ASKED = clusterText('Exports', {
    '1': { title: 'One', open: 'First?' },
    '2': { title: 'Two', open: 'Second?' },
    '3': { title: 'Three', open: 'Third?' },
  })
  const link = (label: string, title: string) =>
    `[${title}](01-exports.md#${label}-${title.toLowerCase()})`

  function asked(...lines: readonly string[]): string {
    return `## Open questions\n\n${lines.join('\n')}\n`
  }

  it('should leave each question under its own heading', async () => {
    const text = asked(
      '### Now',
      '',
      `1. ${link('1', 'One')}`,
      '',
      '### Later',
      '',
      `1. ${link('2', 'Two')}`,
      `2. ${link('3', 'Three')}`,
    )
    seed({ '01-exports.md': ASKED, '00-overview.md': text })

    await writeOverview(root, SLUG, TODAY)

    expect(section('Open questions')).toBe(
      text.replace('## Open questions\n', '').trim(),
    )
  })

  it('should renumber across headings a list that runs through them', async () => {
    seed({
      '01-exports.md': ASKED.replace(
        /(First\?\n)- \*\*You:\*\*/,
        '$1- **You:** plan',
      ),
      '00-overview.md': asked(
        `1. ${link('1', 'One')}`,
        `2. ${link('2', 'Two')}`,
        '',
        '### Later',
        '',
        `3. ${link('3', 'Three')}`,
      ),
    })

    await writeOverview(root, SLUG, TODAY)

    expect(section('Open questions')).toBe(
      `1. ${link('2', 'Two')}\n\n### Later\n\n2. ${link('3', 'Three')}`,
    )
  })

  it('should list a new question above the headings', async () => {
    seed({
      '01-exports.md': ASKED,
      '00-overview.md': asked(
        `1. ${link('1', 'One')}`,
        '',
        '### Later',
        '',
        `2. ${link('3', 'Three')}`,
      ),
    })

    await writeOverview(root, SLUG, TODAY)

    expect(section('Open questions')).toBe(
      `1. ${link('1', 'One')}\n2. [Second?](01-exports.md#2-two)\n\n### Later\n\n3. ${link('3', 'Three')}`,
    )
  })
})

describe('writeOverview on a section it cannot read', () => {
  it.each([
    [
      'a table with other columns',
      WRITTEN.replace('| Open |', '| Unread |'),
      '## Clusters',
    ],
    [
      'a bundle naming no readable item',
      WRITTEN.replace('items 1 and 4,', 'the slow ones,'),
      'Bundle rows',
    ],
    [
      'a bundle naming an item the folder lacks',
      WRITTEN.replace('items 1 and 4,', 'items 1 and 8,'),
      '01-exports.md item 8',
    ],
    [
      'a section that appears twice',
      `${WRITTEN}\n## Ready\n\nMore.\n`,
      'more than one',
    ],
    [
      'a fence that never closes',
      WRITTEN.replace('Measured', '```\nMeasured'),
      'never closes',
    ],
  ])('should write nothing for %s', async (_, text, named) => {
    seed({ '01-exports.md': FOUR, '00-overview.md': text })

    const outcome = await writeOverview(root, SLUG, TODAY)

    expect(outcome).toMatchObject({ ok: false, reason: 'unreadable' })
    expect(outcome.ok ? '' : outcome.message).toContain(named)
    expect(overview()).toBe(text)
  })
})
