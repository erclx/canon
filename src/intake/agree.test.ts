import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordAgreement } from '@/intake/agree'
import { checkBundles } from '@/intake/bundles'
import { clusterText, seedFiles } from '@/intake/fixture'
import { writeOverview } from '@/intake/overview'
import { readReach } from '@/tasks/approval'

const SLUG = '07-tide-notes'
const FOLDER = `.canon/intake/${SLUG}`
const TODAY = '2026-12-28'

const EXPORTS = clusterText('Exports', {
  '1': { answer: 'ok' },
  '2': { answer: 'plan' },
  '3a': { answer: 'plan' },
  '4': { answer: 'decline, nobody asked' },
})
const FORMS = clusterText('Forms', {
  '1': { answer: 'ok' },
  '2': { answer: 'sketch' },
})

let root: string

function overview(): string {
  return readFileSync(join(root, FOLDER, '00-overview.md'), 'utf8')
}

function ready(): string {
  return overview().split('## Ready\n')[1].split('\n## ')[0].trim()
}

function seedOverview(...rows: readonly string[]): void {
  seedFiles(root, {
    [`${FOLDER}/00-overview.md`]: `# Tide notes\n\n## Ready\n\n${rows.join('\n')}\n`,
  })
}

function group(
  name: string | undefined,
  items: Readonly<Record<string, readonly string[]>>,
) {
  return {
    group: {
      name,
      items: Object.entries(items).map(([file, labels]) => ({ file, labels })),
    },
  }
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'canon-intake-agree-'))
  seedFiles(root, {
    [`${FOLDER}/01-exports.md`]: EXPORTS,
    [`${FOLDER}/02-forms.md`]: FORMS,
  })
  await writeOverview(root, SLUG, TODAY)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('recordAgreement on a group', () => {
  it('should stand one row in for its items across two files', async () => {
    const outcome = await recordAgreement(
      root,
      'tide-notes',
      group('saving', { '02-forms': ['1'], '01-exports.md': ['3A', '1', '1'] }),
      TODAY,
    )

    expect(ready()).toBe(
      [
        '- `01-exports.md` item 2, Item 2',
        "- Bundle saving: `01-exports.md` items 1 and 3a, `02-forms.md` item 1, agreed by the operator on 2026-12-28, standing in for those items' own rows",
      ].join('\n'),
    )
    expect(outcome).toMatchObject({
      ok: true,
      written: true,
      removed: [
        '- `01-exports.md` item 1, Item 1',
        '- `01-exports.md` item 3a, Item 3a',
        '- `02-forms.md` item 1, Item 1',
      ],
    })
  })

  it('should write a row the record check reads back', async () => {
    await recordAgreement(
      root,
      SLUG,
      group('saving', { '01-exports.md': ['1', '2', '3a'] }),
      TODAY,
    )

    expect(
      checkBundles(
        overview(),
        new Map([
          ['01-exports.md', EXPORTS],
          ['02-forms.md', FORMS],
        ]),
      ),
    ).toEqual({ unshared: [], unresolved: [] })
  })

  it('should survive a rebuild of the overview', async () => {
    await recordAgreement(
      root,
      SLUG,
      group('saving', { '01-exports.md': ['1', '2'] }),
      TODAY,
    )

    expect(await writeOverview(root, SLUG, TODAY)).toMatchObject({
      written: false,
    })
  })

  it('should replace a bundle nobody agreed to and give a left out item its own row', async () => {
    seedOverview(
      '- Bundle proposed: `01-exports.md` items 1, 2, and 3a, sharing `src/a.ts`',
    )

    await recordAgreement(
      root,
      SLUG,
      group('saving', { '01-exports.md': ['1', '2'] }),
      TODAY,
    )

    expect(ready()).toBe(
      [
        '- `01-exports.md` item 3a, Item 3a',
        "- Bundle saving: `01-exports.md` items 1 and 2, agreed by the operator on 2026-12-28, standing in for those items' own rows",
      ].join('\n'),
    )
  })

  it('should keep the own rows of items kept apart', async () => {
    await recordAgreement(
      root,
      SLUG,
      group(undefined, { '01-exports.md': ['1', '2'] }),
      TODAY,
    )

    expect(ready()).toContain('- `01-exports.md` item 1, Item 1')
    expect(ready()).toMatch(
      /\n- Kept apart: `01-exports.md` items 1 and 2, agreed by the operator on 2026-12-28$/,
    )
  })

  it('should split a proposed bundle whose items are kept apart', async () => {
    seedOverview(
      '- Bundle proposed: `01-exports.md` items 1, 2, and 3a, sharing `src/a.ts`',
    )

    await recordAgreement(
      root,
      SLUG,
      group(undefined, { '01-exports.md': ['1', '2'] }),
      TODAY,
    )

    expect(ready()).toBe(
      [
        '- `01-exports.md` item 1, Item 1',
        '- `01-exports.md` item 2, Item 2',
        '- `01-exports.md` item 3a, Item 3a',
        '- Kept apart: `01-exports.md` items 1 and 2, agreed by the operator on 2026-12-28',
      ].join('\n'),
    )
  })

  it('should split a written row the group takes only part of', async () => {
    seedOverview('- `01-exports.md` items 1 and 2, the cheap ones')

    const outcome = await recordAgreement(
      root,
      SLUG,
      group('saving', { '01-exports.md': ['1', '3a'] }),
      TODAY,
    )

    expect(ready()).toMatch(
      /^- `01-exports.md` item 2, Item 2\n- Bundle saving: `01-exports.md` items 1 and 3a,/,
    )
    expect(outcome).toMatchObject({
      removed: ['- `01-exports.md` items 1 and 2, the cheap ones'],
    })
  })

  it.each([
    ['missing', { '01-exports.md': ['1', '9'] }, 'no-item', '9'],
    ['declined', { '01-exports.md': ['1', '4'] }, 'declined', '4'],
    [
      'waiting on a pick',
      { '01-exports.md': ['1'], '02-forms.md': ['2'] },
      'undecided',
      '2',
    ],
  ])(
    'should refuse an item that is %s by name',
    async (_, items, reason, label) => {
      const before = overview()

      const outcome = await recordAgreement(
        root,
        SLUG,
        group('saving', items),
        TODAY,
      )

      expect(outcome).toMatchObject({
        ok: false,
        reason,
        detail: [expect.stringMatching(new RegExp(`item ${label}$`))],
      })
      expect(overview()).toBe(before)
    },
  )

  it('should refuse an item nobody answered', async () => {
    seedFiles(root, {
      [`${FOLDER}/03-late.md`]: clusterText('Late', { '1': {} }),
    })

    expect(
      await recordAgreement(
        root,
        SLUG,
        group('saving', { '01-exports.md': ['1'], '03-late.md': ['1'] }),
        TODAY,
      ),
    ).toMatchObject({
      ok: false,
      reason: 'unread',
      detail: ['03-late.md item 1'],
    })
  })

  it('should refuse an item another agreed group holds', async () => {
    await recordAgreement(
      root,
      SLUG,
      group('saving', { '01-exports.md': ['1', '2'] }),
      TODAY,
    )

    expect(
      await recordAgreement(
        root,
        SLUG,
        group('naming', { '01-exports.md': ['2', '3a'] }),
        TODAY,
      ),
    ).toMatchObject({
      ok: false,
      reason: 'grouped',
      detail: ['01-exports.md item 2'],
    })
  })

  it('should refuse a group of one item', async () => {
    expect(
      await recordAgreement(
        root,
        SLUG,
        group('saving', { '01-exports.md': ['1'] }),
        TODAY,
      ),
    ).toMatchObject({ ok: false, reason: 'bad-input' })
  })

  it('should refuse a folder with no overview', async () => {
    rmSync(join(root, FOLDER, '00-overview.md'))

    expect(
      await recordAgreement(root, SLUG, { reach: 'rows' }, TODAY),
    ).toMatchObject({ ok: false, reason: 'no-overview' })
  })

  it('should keep both groups when two calls run at once', async () => {
    const outcomes = await Promise.all([
      recordAgreement(
        root,
        SLUG,
        group('saving', { '01-exports.md': ['1', '2'] }),
        TODAY,
      ),
      recordAgreement(
        root,
        SLUG,
        group('naming', { '01-exports.md': ['3a'], '02-forms.md': ['1'] }),
        TODAY,
      ),
    ])

    expect(outcomes.map((outcome) => outcome.ok)).toEqual([true, true])
    expect(ready()).toContain('- Bundle saving:')
    expect(ready()).toContain('- Bundle naming:')
  })
})

describe('recordAgreement on a reach', () => {
  it('should replace an older reach by a newer line below it', async () => {
    await recordAgreement(root, SLUG, { reach: 'builds' }, '2026-12-27')

    await recordAgreement(root, SLUG, { reach: 'plans' }, TODAY)

    expect(ready()).toMatch(
      /- Reach: builds, covering 6 items, agreed by the operator on 2026-12-27\n- Reach: plans, covering 6 items, agreed by the operator on 2026-12-28$/,
    )
    expect(readReach(overview())).toEqual({
      reach: 'plans',
      covers: 6,
      date: TODAY,
    })
  })

  it('should win over a reach of the same day under a later heading', async () => {
    seedOverview(
      '### Settled',
      '',
      '- Reach: builds, covering 6 items, agreed by the operator on 2026-12-28',
    )

    await recordAgreement(root, SLUG, { reach: 'rows' }, TODAY)

    expect(readReach(overview())).toMatchObject({ reach: 'rows' })
  })

  it('should write nothing when the newest line already says it', async () => {
    await recordAgreement(root, SLUG, { reach: 'plans' }, TODAY)

    expect(
      await recordAgreement(root, SLUG, { reach: 'plans' }, TODAY),
    ).toMatchObject({ ok: true, written: false, added: [] })
  })

  it('should refuse a folder with an item nobody answered', async () => {
    seedFiles(root, {
      [`${FOLDER}/03-late.md`]: clusterText('Late', { '1': {} }),
    })

    expect(
      await recordAgreement(root, SLUG, { reach: 'plans' }, TODAY),
    ).toMatchObject({ ok: false, reason: 'unread' })
  })

  it('should refuse a folder with an item carrying no slot to answer', async () => {
    seedFiles(root, {
      [`${FOLDER}/03-late.md`]: '### 1. No slot\n\n- **Worth it:** yes\n',
    })

    expect(
      await recordAgreement(root, SLUG, { reach: 'builds' }, TODAY),
    ).toMatchObject({
      ok: false,
      reason: 'unread',
      detail: ['03-late.md item 1'],
    })
  })

  it('should refuse beside a reach line no reader can parse', async () => {
    seedOverview('- Reach: everything, says the operator')
    const before = overview()

    expect(
      await recordAgreement(root, SLUG, { reach: 'plans' }, TODAY),
    ).toMatchObject({ ok: false, reason: 'unreadable' })
    expect(overview()).toBe(before)
  })
})
