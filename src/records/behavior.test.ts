import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkBehaviorRows } from '@/records/behavior'
import { recordsDir, validateRecords } from '@/records/validate'

const ROWS = [
  { surface: 'shell', behavior: 'The sidebar collapses below 768px' },
  { surface: 'shell', behavior: 'Escape closes the command menu' },
  { surface: 'board', behavior: 'A frame resizes from its corner grips' },
]

function cites(...surfaces: string[]): string[] {
  return surfaces.map(
    (surface) => `- \`.canon/board/app/page/arm-1.html\`: the ${surface}`,
  )
}

function section(...bullets: string[]): string[] {
  return ['', ...bullets, '']
}

describe('checkBehaviorRows', () => {
  it('should report the one row of a cited surface the section does not name', () => {
    const findings = checkBehaviorRows(
      cites('shell'),
      section('- The sidebar collapses below 768px: here, `bun test shell`'),
      ROWS,
    )

    expect(findings).toEqual([
      expect.objectContaining({
        kind: 'behavior-unstated',
        subject: 'shell: Escape closes the command menu',
      }),
    ])
  })

  it('should pass when every row of a cited surface is named', () => {
    const findings = checkBehaviorRows(
      cites('shell'),
      section(
        '- The sidebar collapses below 768px: here, `bun test shell`',
        '- Escape closes the command menu: out, the menu ships next row',
      ),
      ROWS,
    )

    expect(findings).toEqual([])
  })

  it('should report every row of a cited surface when the section is absent', () => {
    const findings = checkBehaviorRows(cites('shell'), undefined, ROWS)

    expect(findings.map((found) => found.subject)).toEqual([
      'shell: The sidebar collapses below 768px',
      'shell: Escape closes the command menu',
    ])
  })

  it('should ignore the rows of a surface no entry names', () => {
    const findings = checkBehaviorRows(cites('board'), undefined, ROWS)

    expect(findings.map((found) => found.subject)).toEqual([
      'board: A frame resizes from its corner grips',
    ])
  })

  it('should owe no section for a cited surface whose record has no rows', () => {
    expect(checkBehaviorRows(cites('canvas'), undefined, ROWS)).toEqual([])
  })

  it('should owe nothing when the record holds no rows', () => {
    expect(checkBehaviorRows(cites('shell'), undefined, [])).toEqual([])
  })

  it.each([
    ['bold', '- **Escape closes the command menu**: out, next row'],
    ['a trailing period', '- Escape closes the command menu.: out, next row'],
    ['a bold label', '- **Menu.** Escape closes the command menu: out, later'],
  ])('should match a row named with %s', (_form, bullet) => {
    const findings = checkBehaviorRows(
      cites('shell'),
      section(
        '- The sidebar collapses below 768px: here, `bun test shell`',
        bullet,
      ),
      ROWS,
    )

    expect(findings).toEqual([])
  })

  it.each([
    ['out', '- Escape closes the command menu: out,'],
    ['here', '- Escape closes the command menu: here'],
  ])('should report a row marked %s with nothing after it', (_mark, bullet) => {
    const findings = checkBehaviorRows(
      cites('shell'),
      section(
        '- The sidebar collapses below 768px: here, `bun test shell`',
        bullet,
      ),
      ROWS,
    )

    expect(findings).toEqual([
      expect.objectContaining({
        kind: 'behavior-unstated',
        subject: 'shell: Escape closes the command menu',
      }),
    ])
  })

  it('should read no surface off the board path every frame carries', () => {
    const findings = checkBehaviorRows(cites('toolbar'), undefined, ROWS)

    expect(findings).toEqual([])
  })

  it('should not match a surface inside a longer word', () => {
    const findings = checkBehaviorRows(cites('keyboard'), undefined, ROWS)

    expect(findings).toEqual([])
  })

  it.each([
    ['in another case', 'The Theme menu, open'],
    ['as a code span', 'the `theme-menu` group'],
    ['on a wrapped line', 'the open state of the theme\n  menu'],
  ])('should match a hyphenated surface named %s', (_form, governs) => {
    const findings = checkBehaviorRows(
      `- \`.canon/board/app/page/arm-1.html\`: ${governs}`.split('\n'),
      undefined,
      [{ surface: 'theme-menu', behavior: 'A pick closes it' }],
    )

    expect(findings.map((found) => found.subject)).toEqual([
      'theme-menu: A pick closes it',
    ])
  })
})

describe('validateRecords over a design record', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-behavior-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  async function seedDesignRecord(): Promise<void> {
    mkdirSync(join(root, 'canon'), { recursive: true })
    await writeFile(
      join(root, 'canon', 'DESIGN.md'),
      [
        '# Design',
        '',
        '## Behavior',
        '',
        '| Surface | Behavior                       |',
        '| ------- | ------------------------------ |',
        '| `shell` | Escape closes the command menu |',
        '',
      ].join('\n'),
    )
  }

  function plan(extra: string): string {
    return [
      '# Feature: The shell closes its menu',
      '',
      '## Summary',
      '',
      '- The goal',
      '',
      '## Files to touch',
      '',
      '- `src/shell.ts`: the menu',
      '',
      extra,
      '## Verification',
      '',
      '- The menu closes: `bun test src/shell`',
      '',
      '## Risks',
      '',
      'None identified.',
      '',
      '## Review focus',
      '',
      'None identified.',
      '',
      '## Questions',
      '',
      'None identified.',
      '',
    ].join('\n')
  }

  const CITING =
    '## Design references\n\n- `.canon/board/app/page/arm-1.html`: the shell\n\n'

  async function seedPlan(body: string): Promise<void> {
    const page = join(root, '.canon', 'board', 'app', 'page')
    mkdirSync(page, { recursive: true })
    await writeFile(join(page, 'arm-1.html'), '<p>Shell</p>\n')
    const dir = recordsDir(root, 'plans')
    mkdirSync(dir, { recursive: true })
    await writeFile(join(dir, 'feature-a-b.md'), body)
  }

  it('should report a cited row the plan does not name', async () => {
    await seedDesignRecord()
    await seedPlan(plan(CITING))

    const outcome = await validateRecords(root, 'plans')

    expect(outcome.ok && outcome.findings.map((found) => found.kind)).toEqual([
      'behavior-unstated',
    ])
  })

  it('should pass a cited row the section rules out with a reason', async () => {
    await seedDesignRecord()
    await seedPlan(
      plan(
        `${CITING}## Behavior rows\n\n- Escape closes the command menu: out, the menu ships later\n\n`,
      ),
    )

    const outcome = await validateRecords(root, 'plans')

    expect(outcome.ok && outcome.findings).toEqual([])
  })

  it('should skip the check where no design record exists', async () => {
    await seedPlan(plan(CITING))

    const outcome = await validateRecords(root, 'plans')

    expect(outcome.ok && outcome.findings).toEqual([])
  })

  it('should owe nothing for a plan citing no design', async () => {
    await seedDesignRecord()
    await seedPlan(plan(''))

    const outcome = await validateRecords(root, 'plans')

    expect(outcome.ok && outcome.findings).toEqual([])
  })
})
