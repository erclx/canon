import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launchPath } from '@/dispatch/lines'
import { recordDir } from '@/roots/record'
import { orderingPath, readBoard } from '@/tasks/validate'
import {
  applyWaves,
  planShares,
  planWaves,
  type WavesOptions,
  type WavesReport,
} from '@/tasks/waves'

let ROOT: string

interface Queued {
  readonly stem: string
  readonly paths?: readonly string[]
  readonly waiting?: string
}

async function writeTask(stem: string, plan: string | undefined) {
  const dir = recordDir(ROOT, 'tasks')
  mkdirSync(dir, { recursive: true })
  const link = plan ? `Plan: [${plan}](../plans/${plan})\n` : ''
  await writeFile(join(dir, `${stem}.md`), `# ${stem}\n\n${link}`, 'utf8')
}

async function writePlan(stem: string, paths: readonly string[]) {
  const dir = recordDir(ROOT, 'plans')
  mkdirSync(dir, { recursive: true })
  const lines = paths.map((path) => `- \`${path}\`: reason`)
  await writeFile(
    join(dir, `feature-${stem}.md`),
    `# Feature: ${stem}\n\n**Files to touch:**\n\n${lines.join('\n')}\n`,
    'utf8',
  )
}

async function board(
  queued: readonly Queued[],
  running: readonly Queued[] = [],
) {
  for (const row of [...queued, ...running]) {
    const planned = row.paths !== undefined
    if (planned) await writePlan(row.stem, row.paths ?? [])
    await writeTask(row.stem, planned ? `feature-${row.stem}.md` : undefined)
  }

  const cell = (row: Queued) => `[${row.stem}: A row](${row.stem}.md)`
  const text = [
    '# Priority',
    '',
    '## In flight',
    '',
    '| Task | Touches | Session |',
    '| ---- | ------- | ------- |',
    ...running.map((row) => `| ${cell(row)} | 1 file | worker |`),
    '',
    '## Up next',
    '',
    '| Task | Touches | Launch | Waiting on |',
    '| ---- | ------- | ------ | ---------- |',
    ...queued.map(
      (row) =>
        `| ${cell(row)} | 1 file | worker, opus, high, background | ${row.waiting ?? 'Planned, not dispatched yet'} |`,
    ),
    '',
  ].join('\n')

  mkdirSync(recordDir(ROOT, 'tasks'), { recursive: true })
  await writeFile(orderingPath(ROOT), text, 'utf8')
}

async function saveLaunch(...lines: readonly string[]) {
  mkdirSync(dirname(launchPath(ROOT)), { recursive: true })
  await writeFile(launchPath(ROOT), `${lines.join('\n')}\n`, 'utf8')
}

async function read(options: WavesOptions = {}): Promise<WavesReport> {
  const outcome = await planWaves(ROOT, options)
  if (!outcome.ok) throw new Error(outcome.message)
  return outcome
}

const stems = (report: WavesReport) =>
  report.waves.map((wave) => wave.rows.map((row) => row.stem))

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'waves-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('planWaves', () => {
  it('puts rows declaring no common path in one wave', async () => {
    await board([
      { stem: 'a', paths: ['src/a.ts'] },
      { stem: 'b', paths: ['src/b.ts'] },
    ])

    const report = await read()
    expect(stems(report)).toEqual([['a', 'b']])
    expect(report.shared).toEqual([])
  })

  it('moves the later of two rows sharing a path to the next wave and names it', async () => {
    await board([
      { stem: 'a', paths: ['src/x.ts', 'src/a.ts'] },
      { stem: 'b', paths: ['src/x.ts'] },
    ])

    const report = await read()
    expect(stems(report)).toEqual([['a'], ['b']])
    expect(report.shared).toEqual([
      { path: 'src/x.ts', stems: ['a', 'b'], rebases: 'b' },
    ])
  })

  it.each([
    ['by label', 'After v2.2'],
    ['by link', 'After [v2.2](backlog/v2.2-parked.md)'],
  ])(
    'keeps a wait on a task parked in the backlog, cited %s',
    async (_, waiting) => {
      await board([{ stem: 'a', paths: ['src/a.ts'], waiting }])
      const backlog = recordDir(ROOT, 'tasks', 'backlog')
      mkdirSync(backlog)
      await writeFile(join(backlog, 'v2.2-parked.md'), '# v2.2: Parked\n')

      const report = await read()
      expect(report.waves[0].rows[0].after).toEqual(['v2.2-parked'])
    },
  )

  it('places a row after the task its Waiting on cell cites', async () => {
    await board([
      { stem: 'a', paths: ['src/a.ts'], waiting: '[a](b.md)' },
      { stem: 'b', paths: ['src/b.ts'] },
    ])

    const report = await read()
    expect(stems(report)).toEqual([['b'], ['a']])
    expect(report.waves[1].rows[0].after).toEqual(['b'])
  })

  it('places a row beside the task its Waiting on cell only ranks it against', async () => {
    await board([
      { stem: 'v1.2-second', paths: ['src/a.ts'], waiting: 'Follows v1.1' },
      { stem: 'v1.1-first', paths: ['src/b.ts'] },
    ])

    const report = await read()
    expect(stems(report)).toEqual([['v1.2-second', 'v1.1-first']])
    expect(report.waves[0].rows[0].after).toEqual([])
  })

  it('keeps a row waiting on a task its cell cites as a blocker', async () => {
    await board([
      { stem: 'v1.2-second', paths: ['src/a.ts'], waiting: 'Waits on v1.1' },
      { stem: 'v1.1-first', paths: ['src/b.ts'] },
    ])

    const report = await read()
    expect(stems(report)).toEqual([['v1.1-first'], ['v1.2-second']])
    expect(report.waves[1].rows[0].after).toEqual(['v1.1-first'])
  })

  it('waits on the blocker alone when a cell carries a ranking clause and a blocker', async () => {
    await board([
      {
        stem: 'v1.3-third',
        paths: ['src/a.ts'],
        waiting: 'Follows v1.1, waits on [v1.2](v1.2-second.md)',
      },
      { stem: 'v1.2-second', paths: ['src/b.ts'] },
      { stem: 'v1.1-first', paths: ['src/c.ts'] },
    ])

    const report = await read()
    const third = report.waves
      .flatMap((wave) => wave.rows)
      .find((row) => row.stem === 'v1.3-third')
    expect(third?.after).toEqual(['v1.2-second'])
  })

  it('records each clause of a cell with whether it blocks, for the parse', async () => {
    await board([
      {
        stem: 'v1.3-third',
        paths: ['src/a.ts'],
        waiting: 'shares a.ts with v1.1, and after v1.2 merging',
      },
      { stem: 'v1.2-second', paths: ['src/b.ts'] },
      { stem: 'v1.1-first', paths: ['src/c.ts'] },
    ])

    const report = await read()
    const third = report.waves
      .flatMap((wave) => wave.rows)
      .find((row) => row.stem === 'v1.3-third')
    expect(third?.parse).toEqual([
      { clause: 'shares a.ts with v1.1', blocks: false },
      { clause: 'and after v1.2 merging', blocks: true },
    ])
    expect(third?.after).toEqual(['v1.2-second'])
  })

  it('places a row beside the tasks a joined share and a ranked-above cell name', async () => {
    await board([
      {
        stem: 'v1.3-third',
        paths: ['src/a.ts'],
        waiting: 'shares a.ts with v1.1 and v1.2, and cli.md with v1.4',
      },
      {
        stem: 'v1.4-fourth',
        paths: ['src/d.ts'],
        waiting: 'product, plan ready; ranked above v1.1',
      },
      { stem: 'v1.2-second', paths: ['src/b.ts'] },
      { stem: 'v1.1-first', paths: ['src/c.ts'] },
    ])

    const report = await read()
    const afters = report.waves
      .flatMap((wave) => wave.rows)
      .map((row) => [row.stem, row.after])
    expect(afters).toEqual(
      expect.arrayContaining([
        ['v1.3-third', []],
        ['v1.4-fourth', []],
      ]),
    )
  })

  it('blocks a row ranked ahead of one task only on the task it waits on', async () => {
    await board([
      {
        stem: 'v1.3-third',
        paths: ['src/a.ts'],
        waiting: 'ranked ahead of v1.2, after v1.1 merging',
      },
      { stem: 'v1.2-second', paths: ['src/b.ts'] },
      { stem: 'v1.1-first', paths: ['src/c.ts'] },
    ])

    const report = await read()
    const third = report.waves
      .flatMap((wave) => wave.rows)
      .find((row) => row.stem === 'v1.3-third')
    expect(third?.after).toEqual(['v1.1-first'])
  })

  it('keeps a row held for the operator out of every wave', async () => {
    await board([
      {
        stem: 'v1.2-second',
        paths: ['src/a.ts'],
        waiting: 'product; launch on the operator’s word, after v1.1',
      },
      { stem: 'v1.1-first', paths: ['src/b.ts'] },
    ])

    const report = await read()
    expect(report.held).toEqual(['v1.2-second'])
    expect(stems(report)).toEqual([['v1.1-first']])
  })

  it('leaves a task its cell only shares a file with out of after', async () => {
    await board([
      {
        stem: 'v1.3-third',
        paths: ['src/a.ts'],
        waiting:
          'Follows v1.1; shares evidence.md with v1.2, second to merge rebases',
      },
      { stem: 'v1.2-second', paths: ['src/b.ts'] },
      { stem: 'v1.1-first', paths: ['src/c.ts'] },
    ])

    const report = await read()
    expect(stems(report)).toEqual([['v1.3-third', 'v1.2-second', 'v1.1-first']])
  })

  it('leaves the members a fan-in row launches with out of after', async () => {
    await board([
      {
        stem: 'v1.3-third',
        paths: ['src/a.ts'],
        waiting: 'Fan-in member 3, launches with v1.1 and v1.2',
      },
      { stem: 'v1.2-second', paths: ['src/b.ts'] },
      { stem: 'v1.1-first', paths: ['src/c.ts'] },
    ])

    const report = await read()
    expect(stems(report)).toEqual([['v1.3-third', 'v1.2-second', 'v1.1-first']])
  })

  it('keeps every task a blocker clause joins with and', async () => {
    await board([
      {
        stem: 'v1.3-third',
        paths: ['src/a.ts'],
        waiting: 'Waits on v1.1 and v1.2 merging',
      },
      { stem: 'v1.2-second', paths: ['src/b.ts'] },
      { stem: 'v1.1-first', paths: ['src/c.ts'] },
    ])

    const report = await read()
    const third = report.waves
      .flatMap((wave) => wave.rows)
      .find((row) => row.stem === 'v1.3-third')
    expect(third?.after).toEqual(['v1.1-first', 'v1.2-second'])
  })

  it('reads a folder declaration as covering a file under it', async () => {
    await board([
      { stem: 'a', paths: ['src/tasks/'] },
      { stem: 'b', paths: ['src/tasks/waves.ts'] },
    ])

    const report = await read()
    expect(stems(report)).toEqual([['a'], ['b']])
    expect(report.shared[0].path).toBe('src/tasks')
  })

  it('reports a row with no plan apart from the waves', async () => {
    await board([{ stem: 'a' }, { stem: 'b', paths: ['src/b.ts'] }])

    const report = await read()
    expect(report.unplanned).toEqual(['a'])
    expect(stems(report)).toEqual([['b']])
  })

  it('names an In flight holder in a shared entry without delaying the row', async () => {
    await board(
      [{ stem: 'a', paths: ['src/x.ts'] }],
      [{ stem: 'r', paths: ['src/x.ts'] }],
    )

    const report = await read()
    expect(stems(report)).toEqual([['a']])
    expect(report.shared).toEqual([
      { path: 'src/x.ts', stems: ['a', 'r'], rebases: 'a' },
    ])
  })

  it('keeps a row waiting on an In flight task in wave 1 and names the blocker', async () => {
    await board(
      [{ stem: 'a', paths: ['src/a.ts'], waiting: '[r](r.md)' }],
      [{ stem: 'r', paths: ['src/r.ts'] }],
    )

    const report = await read()
    expect(stems(report)).toEqual([['a']])
    expect(report.waves[0].rows[0].after).toEqual(['r'])
  })

  it('drops a blocker whose task is no longer live from after', async () => {
    await board([
      { stem: 'a', paths: ['src/a.ts'], waiting: '[gone](gone.md)' },
    ])

    const report = await read()
    expect(stems(report)).toEqual([['a']])
    expect(report.waves[0].rows[0].after).toEqual([])
  })

  it('reports two rows waiting on each other instead of looping', async () => {
    await board([
      { stem: 'a', paths: ['src/a.ts'], waiting: '[b](b.md)' },
      { stem: 'b', paths: ['src/b.ts'], waiting: '[a](a.md)' },
      { stem: 'c', paths: ['src/c.ts'] },
    ])

    const report = await read()
    expect(report.cyclic).toEqual(['a', 'b'])
    expect(stems(report)).toEqual([['c']])
    expect(report.cycles).toEqual([
      {
        stem: 'a',
        edges: [{ to: 'b', source: 'waiting' }],
        parse: [{ clause: '[b](b.md)', blocks: true }],
      },
      {
        stem: 'b',
        edges: [{ to: 'a', source: 'waiting' }],
        parse: [{ clause: '[a](a.md)', blocks: true }],
      },
    ])
  })

  it('places an earlier row waiting on a later row it shares a path with, rather than in a cycle', async () => {
    await board([
      { stem: 'a', paths: ['src/x.ts'], waiting: '[b](b.md)' },
      { stem: 'b', paths: ['src/x.ts'] },
    ])

    const report = await read()
    expect(report.cyclic).toEqual([])
    expect(stems(report)).toEqual([['b'], ['a']])
  })

  it('keeps a waiting edge to a later row sharing no path, and a shared edge named for its path', async () => {
    await board([
      { stem: 'a', paths: ['src/x.ts'], waiting: '[c](c.md)' },
      { stem: 'b', paths: ['src/x.ts'], waiting: '[a](a.md)' },
      { stem: 'c', paths: ['src/c.ts'], waiting: '[b](b.md)' },
    ])

    const report = await read()
    expect(report.cycles.find((cycle) => cycle.stem === 'b')?.edges).toEqual([
      { to: 'a', source: 'waiting' },
      { to: 'a', source: 'shared', path: 'src/x.ts' },
    ])
  })

  it('lists a row whose cell holds it for the operator apart from every wave', async () => {
    await board([
      {
        stem: 'a',
        paths: ['src/a.ts'],
        waiting: "Never auto-dispatched, launch on the operator's word",
      },
      { stem: 'b', paths: ['src/b.ts'] },
    ])

    const report = await read()
    expect(report.held).toEqual(['a'])
    expect(stems(report)).toEqual([['b']])
  })

  it('lists a held row that waits in a cycle as held alone', async () => {
    await board([
      {
        stem: 'a',
        paths: ['src/a.ts'],
        waiting: "[b](b.md), launch on the operator's word",
      },
      { stem: 'b', paths: ['src/b.ts'], waiting: '[a](a.md)' },
    ])

    const report = await read()
    expect(report.held).toEqual(['a'])
    expect(report.cyclic).not.toContain('a')
  })

  it('reads a held row linking no plan as held and not unplanned', async () => {
    await board([{ stem: 'a', waiting: "Launch on the operator's word" }])

    const report = await read()
    expect(report.held).toEqual(['a'])
    expect(report.unplanned).toEqual([])
  })

  it('places a row beside the task its cell only rebases over', async () => {
    await board([
      {
        stem: 'v1.3-third',
        paths: ['src/a.ts'],
        waiting: 'Follows v1.1, rebases over v1.2',
      },
      { stem: 'v1.2-second', paths: ['src/b.ts'] },
      { stem: 'v1.1-first', paths: ['src/c.ts'] },
    ])

    const report = await read()
    const third = report.waves
      .flatMap((wave) => wave.rows)
      .find((row) => row.stem === 'v1.3-third')
    expect(third?.after).toEqual([])
  })

  describe('the suggested split', () => {
    const split = (report: WavesReport) =>
      report.suggested.waves.map((wave) => wave.rows.map((row) => row.stem))
    const HELD = "Wave 1. Launch on the operator's word"

    it('counts held rows and leaves them under held', async () => {
      await board([
        { stem: 'a', paths: ['src/a.ts'], waiting: HELD },
        { stem: 'b', paths: ['src/b.ts'], waiting: HELD },
        { stem: 'c', paths: ['src/c.ts'], waiting: HELD },
        {
          stem: 'd',
          paths: ['src/d.ts'],
          waiting: "Wave 2. Launch on the operator's word",
        },
      ])

      const report = await read()
      expect(split(report)).toEqual([
        ['a', 'b'],
        ['c', 'd'],
      ])
      expect(report.held).toEqual(['a', 'b', 'c', 'd'])
      expect(report.waves).toEqual([])
    })

    it('orders a held row after the task its cell waits on', async () => {
      await board([
        {
          stem: 'a',
          paths: ['src/a.ts'],
          waiting: "Wave 1. Launch on the operator's word, after [b](b.md)",
        },
        { stem: 'b', paths: ['src/b.ts'], waiting: HELD },
      ])

      expect(split(await read())).toEqual([['b'], ['a']])
    })

    it('does not order a row by a task in flight, merged, or gone', async () => {
      await board(
        [
          {
            stem: 'a',
            paths: ['src/a.ts'],
            waiting: 'After [run](run.md), after [gone](gone.md)',
          },
        ],
        [{ stem: 'run', paths: ['src/run.ts'] }],
      )

      const report = await read()
      expect(report.suggested.waves).toEqual([
        { wave: 1, rows: [{ stem: 'a', after: ['run'] }] },
      ])
    })

    it('counts every plan a task links', async () => {
      await board([
        { stem: 'a', paths: ['src/a.ts'] },
        { stem: 'b', paths: ['src/b.ts'] },
      ])
      await writePlan('more', ['src/b.ts'])
      await writeFile(
        join(recordDir(ROOT, 'tasks'), 'a.md'),
        '# a\n\nPlan: [a](../plans/feature-a.md), [more](../plans/feature-more.md)\n',
        'utf8',
      )

      expect(split(await read())).toEqual([['a'], ['b']])
    })

    it('reads a declared directory as a folder even when two plans name it', async () => {
      mkdirSync(join(ROOT, 'claude/skills'), { recursive: true })
      await board([
        { stem: 'a', paths: ['claude/skills/'] },
        { stem: 'b', paths: ['claude/skills/'] },
      ])

      const report = await read()
      expect(split(report)).toEqual([['a', 'b']])
      expect(report.suggested.folders).toEqual([
        { path: 'claude/skills', stems: ['a', 'b'] },
      ])
    })

    it('takes the wave count it is given', async () => {
      await board([
        { stem: 'a', paths: ['src/a.ts'] },
        { stem: 'b', paths: ['src/b.ts'] },
      ])

      expect(split(await read({ waves: 2 }))).toEqual([['a'], ['b']])
    })

    describe('the most-per-wave limit', () => {
      const three = ['a', 'b', 'c'].map((stem) => ({
        stem,
        paths: [`src/${stem}.ts`],
      }))

      it('applies a saved limit when none is typed, and says it was saved', async () => {
        await board(three)
        await saveLaunch('## Waves', '', 'At most 2 rows per wave.')

        const report = await read()

        expect(split(report)).toEqual([['a', 'b'], ['c']])
        expect(report.limit).toEqual({ most: 2, source: 'saved' })
      })

      it('takes a typed limit over a saved one', async () => {
        await board(three)
        await saveLaunch('## Waves', '', 'At most 2 rows per wave.')

        const report = await read({ most: 1 })

        expect(split(report)).toEqual([['a'], ['b'], ['c']])
        expect(report.limit).toEqual({ most: 1, source: 'typed' })
      })

      it('reports no limit when none is typed or saved', async () => {
        await board(three)

        const report = await read()

        expect(split(report)).toEqual([['a', 'b', 'c']])
        expect(report.limit).toBeNull()
      })

      it('refuses a saved limit it cannot read', async () => {
        await board(three)
        await saveLaunch('## Waves', '', 'Waves of two.')

        expect(await planWaves(ROOT)).toMatchObject({
          ok: false,
          reason: 'malformed-launch',
        })
      })

      it.each([0, 2.5, Number.NaN])('refuses a limit of %s', async (most) => {
        await board(three)

        expect(await planWaves(ROOT, { most })).toMatchObject({
          ok: false,
          reason: 'bad-input',
        })
      })
    })
  })

  describe('behind', () => {
    const HELD = "Wave 5. Launch on the operator's word"

    it('puts a row waiting on a held row in no wave and names the held row', async () => {
      await board([
        { stem: 'v1.1-a', paths: ['src/a.ts'], waiting: HELD },
        {
          stem: 'v1.2-b',
          paths: ['src/b.ts'],
          waiting: 'Wave 5. Launch after v1.1',
        },
      ])

      const report = await read()
      expect(stems(report)).toEqual([])
      expect(report.held).toEqual(['v1.1-a'])
      expect(report.behind).toEqual([{ stem: 'v1.2-b', held: ['v1.1-a'] }])
    })

    it('follows a wait two rows deep to the held row', async () => {
      await board([
        { stem: 'v1.1-a', paths: ['src/a.ts'], waiting: HELD },
        { stem: 'v1.2-b', paths: ['src/b.ts'], waiting: 'After v1.1' },
        { stem: 'v1.3-c', paths: ['src/c.ts'], waiting: 'After v1.2' },
      ])

      const report = await read()
      expect(stems(report)).toEqual([])
      expect(report.behind).toEqual([
        { stem: 'v1.2-b', held: ['v1.1-a'] },
        { stem: 'v1.3-c', held: ['v1.1-a'] },
      ])
    })

    it('follows a wait through a row with no plan', async () => {
      await board([
        { stem: 'v1.1-a', paths: ['src/a.ts'], waiting: HELD },
        { stem: 'v1.2-b', waiting: 'After v1.1' },
        { stem: 'v1.3-c', paths: ['src/c.ts'], waiting: 'After v1.2' },
      ])

      const report = await read()
      expect(stems(report)).toEqual([])
      expect(report.unplanned).toEqual(['v1.2-b'])
      expect(report.behind).toEqual([{ stem: 'v1.3-c', held: ['v1.1-a'] }])
    })

    it('leaves a row in a wait cycle under cyclic alone', async () => {
      await board([
        { stem: 'v1.1-a', paths: ['src/a.ts'], waiting: HELD },
        { stem: 'v1.2-b', paths: ['src/b.ts'], waiting: 'After v1.1 and v1.3' },
        { stem: 'v1.3-c', paths: ['src/c.ts'], waiting: 'After v1.2' },
      ])

      const report = await read()
      expect(report.cyclic).toEqual(['v1.2-b', 'v1.3-c'])
      expect(report.behind).toEqual([])
    })

    it('keeps a row sharing a path with a row behind a held one in the first wave', async () => {
      await board([
        { stem: 'v1.1-a', paths: ['src/a.ts'], waiting: HELD },
        { stem: 'v1.2-b', paths: ['src/x.ts'], waiting: 'After v1.1' },
        { stem: 'v1.3-c', paths: ['src/x.ts'] },
      ])

      const report = await read()
      expect(stems(report)).toEqual([['v1.3-c']])
      expect(report.shared).toEqual([
        { path: 'src/x.ts', stems: ['v1.2-b', 'v1.3-c'], rebases: 'v1.3-c' },
      ])
    })
  })

  it.each([0, 1.5, Number.NaN])('refuses %s as a wave count', async (waves) => {
    await board([{ stem: 'a', paths: ['src/a.ts'] }])

    expect(await planWaves(ROOT, { waves })).toMatchObject({
      ok: false,
      reason: 'bad-input',
    })
  })

  it('reports an empty Up next as ok with no waves', async () => {
    await board([])

    const report = await read()
    expect(report.waves).toEqual([])
  })

  it('refuses when no board is on disk', async () => {
    const outcome = await planWaves(ROOT)
    expect(outcome).toMatchObject({ ok: false, reason: 'no-board' })
  })
})

describe('planShares', () => {
  async function shares(reference: string) {
    const outcome = await planShares(ROOT, reference)
    if (!outcome.ok) throw new Error(outcome.message)
    return outcome
  }

  it('lists held rows and running rows naming the same files, each with its paths and wave', async () => {
    await board(
      [
        { stem: 'own', paths: ['src/x.ts', 'src/y.ts', 'src/own.ts'] },
        {
          stem: 'held',
          paths: ['src/y.ts', 'src/x.ts', 'src/held.ts'],
          waiting: "Wave 7. Launch on the operator's word",
        },
        { stem: 'apart', paths: ['src/apart.ts'] },
      ],
      [{ stem: 'run', paths: ['src/x.ts'] }],
    )

    expect(await shares('own')).toEqual({
      ok: true,
      plan: 'feature-own',
      declared: 3,
      shares: [
        {
          plan: 'feature-held',
          stem: 'held',
          group: 'Up next',
          wave: 7,
          held: true,
          paths: ['src/x.ts', 'src/y.ts'],
        },
        {
          plan: 'feature-run',
          stem: 'run',
          group: 'In flight',
          wave: null,
          held: false,
          paths: ['src/x.ts'],
        },
      ],
    })
  })

  it('lists a live plan no row links, with no stem or group', async () => {
    await board([{ stem: 'own', paths: ['src/x.ts'] }])
    await writePlan('loose', ['src/x.ts'])

    expect((await shares('own')).shares).toEqual([
      {
        plan: 'feature-loose',
        stem: null,
        group: null,
        wave: null,
        held: false,
        paths: ['src/x.ts'],
      },
    ])
  })

  it('names the row of a plan its task links second', async () => {
    await board([
      { stem: 'own', paths: ['src/x.ts'] },
      { stem: 'other', paths: ['src/other.ts'] },
    ])
    await writePlan('second', ['src/x.ts'])
    await writeFile(
      join(recordDir(ROOT, 'tasks'), 'other.md'),
      '# other\n\nPlan: [a](../plans/feature-other.md), [b](../plans/feature-second.md)\n',
      'utf8',
    )

    expect((await shares('own')).shares).toMatchObject([
      { plan: 'feature-second', stem: 'other' },
    ])
  })

  it('names the folder where one plan declares a folder over the file', async () => {
    await board([
      { stem: 'own', paths: ['src/tasks/x.ts'] },
      { stem: 'wide', paths: ['src/tasks'] },
    ])

    expect((await shares('own')).shares).toMatchObject([
      { stem: 'wide', paths: ['src/tasks'] },
    ])
  })

  it('refuses a plan that resolves to no file', async () => {
    await board([])

    expect(await planShares(ROOT, 'gone')).toMatchObject({
      ok: false,
      reason: 'no-plan',
    })
  })
})

describe('applyWaves', () => {
  const text = () => readFile(orderingPath(ROOT), 'utf8')
  const notes = async () =>
    readBoard(await text()).rows.map((row) => row.waiting)

  /** Reads the trunk as an offline or unborn clone does, which confirms nothing. */
  const unread = async () => undefined

  async function apply(trunk = unread as () => Promise<boolean | undefined>) {
    const outcome = await applyWaves(ROOT, { trunk })
    if (!outcome.ok) throw new Error(outcome.message)
    return outcome
  }

  /** Closes a live task's outcomes under a pull request, leaving its file unarchived. */
  async function closeTask(stem: string) {
    await writeFile(
      join(recordDir(ROOT, 'tasks'), `${stem}.md`),
      `# ${stem}\n\nPull request: #7\n\n## Outcomes\n\n- [x] ships\n`,
      'utf8',
    )
  }

  async function archiveTask(stem: string) {
    const dir = join(recordDir(ROOT, 'tasks'), 'archive')
    mkdirSync(dir, { recursive: true })
    await writeFile(join(dir, `${stem}.md`), `# ${stem}\n`, 'utf8')
  }

  const HELD = "Launch on the operator's word"

  it('numbers the rows by the split from the lowest wave and keeps them held in order', async () => {
    await board([
      { stem: 'v2.1-a', paths: ['src/x.ts'], waiting: `Wave 3. ${HELD}` },
      { stem: 'v2.2-b', paths: ['src/x.ts'], waiting: `Wave 3. ${HELD}` },
      { stem: 'v2.3-c', paths: ['src/c.ts'], waiting: `Wave 4. ${HELD}` },
    ])

    const applied = await apply()

    expect(applied).toMatchObject({ written: true, start: 3 })
    const after = await read()
    expect(after.held).toEqual(['v2.1-a', 'v2.2-b', 'v2.3-c'])
    expect(await notes()).toEqual([
      `Wave 3. ${HELD}`,
      `Wave 4. ${HELD}`,
      `Wave 4. ${HELD}`,
    ])
  })

  it('cuts a wait on a merged task whose link names the backlog folder', async () => {
    await board([
      {
        stem: 'v2.1-a',
        paths: ['src/a.ts'],
        waiting: 'After [v2.0](backlog/v2.0-done.md)',
      },
    ])
    await archiveTask('v2.0-done')

    await apply()

    expect((await notes())[0]).not.toContain('v2.0-done')
  })

  it('writes a saved limit from the first number it is given', async () => {
    await board([
      { stem: 'v2.1-a', paths: ['src/a.ts'], waiting: 'Wave 10. Ready' },
      { stem: 'v2.2-b', paths: ['src/b.ts'], waiting: 'Wave 10. Ready' },
    ])
    await saveLaunch('## Waves', '', 'At most 1 row per wave.')

    const applied = await applyWaves(ROOT, { first: 11, trunk: unread })

    expect(applied).toMatchObject({
      ok: true,
      start: 11,
      limit: { most: 1, source: 'saved' },
    })
    expect(await notes()).toEqual(['Wave 11. Ready', 'Wave 12. Ready'])
  })

  it('writes nothing when the first number is not a wave number', async () => {
    await board([
      { stem: 'v2.1-a', paths: ['src/a.ts'], waiting: 'Wave 10. Ready' },
    ])
    const before = await text()

    expect(await applyWaves(ROOT, { first: 0 })).toMatchObject({
      ok: false,
      reason: 'bad-input',
    })
    expect(await text()).toBe(before)
  })

  it('writes nothing on a second run', async () => {
    await archiveTask('v2.0-z')
    await board([
      {
        stem: 'v2.1-a',
        paths: ['src/x.ts'],
        waiting: 'Wave 3. Ready, after v2.0',
      },
      { stem: 'v2.2-b', paths: ['src/x.ts'], waiting: 'Wave 3. Ready' },
    ])
    expect((await apply()).written).toBe(true)
    const once = await text()

    const again = await apply()

    expect(again).toMatchObject({ written: false, changed: [] })
    expect(await text()).toBe(once)
  })

  it('clears a wait on an archived task and on one whose pull request landed', async () => {
    await archiveTask('v2.0-z')
    await board([
      {
        stem: 'v2.1-a',
        paths: ['src/a.ts'],
        waiting: 'Wave 1. Ready, after v2.0 and v2.9',
      },
    ])
    await closeTask('v2.9-y')

    const applied = await apply(async () => true)

    expect(applied.changed.map((change) => change.new)).toEqual([
      'Wave 1. Ready',
    ])
  })

  it('keeps a note whose cut would change what it still waits on', async () => {
    await archiveTask('v2.0-z')
    await board([
      {
        stem: 'v2.1-a',
        paths: ['src/a.ts'],
        waiting: 'Wave 1. After v2.0, needs v2.0 for the contract',
      },
    ])

    const applied = await apply()

    expect(applied).toMatchObject({
      written: false,
      kept: [{ stem: 'v2.1-a', task: 'v2.0-z', reason: 'wording' }],
    })
  })

  it('still waits on the open task beside a merged one it cut', async () => {
    await archiveTask('v2.0-z')
    await board([
      {
        stem: 'v2.1-a',
        paths: ['src/a.ts'],
        waiting: 'Wave 1. After v2.0; v2.2',
      },
      { stem: 'v2.2-b', paths: ['src/b.ts'], waiting: 'Wave 1. Ready' },
    ])

    await apply()

    const report = await read()
    expect(stems(report)).toEqual([['v2.2-b'], ['v2.1-a']])
  })

  it('keeps a wait whose merge the trunk cannot confirm, and names it', async () => {
    await board([
      {
        stem: 'v2.1-a',
        paths: ['src/a.ts'],
        waiting: 'Wave 1. Ready, after v2.9',
      },
    ])
    await closeTask('v2.9-y')
    const before = await text()

    const applied = await apply()

    expect(applied).toMatchObject({
      written: false,
      changed: [],
      kept: [{ stem: 'v2.1-a', task: 'v2.9-y', reason: 'unconfirmed' }],
    })
    expect(await text()).toBe(before)
  })

  it('leaves the notes of cyclic and unplanned rows and names both', async () => {
    await board([
      { stem: 'v2.1-a', paths: ['src/a.ts'], waiting: 'After v2.2' },
      { stem: 'v2.2-b', paths: ['src/b.ts'], waiting: 'After v2.1' },
      { stem: 'v2.3-c', waiting: 'Ready' },
      { stem: 'v2.4-d', paths: ['src/d.ts'], waiting: 'Ready' },
    ])

    const applied = await apply()

    expect(applied.changed.map((change) => change.stem)).toEqual(['v2.4-d'])
    expect(applied.left).toEqual([
      { stem: 'v2.1-a', reason: 'cyclic' },
      { stem: 'v2.2-b', reason: 'cyclic' },
      { stem: 'v2.3-c', reason: 'unplanned' },
    ])
  })

  it('refuses when no board is on disk', async () => {
    expect(await applyWaves(ROOT)).toMatchObject({
      ok: false,
      reason: 'no-board',
    })
  })
})
