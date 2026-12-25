import { mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { recordDir } from '@/roots/record'
import { validateBoard, type ValidateReport } from '@/tasks/validate'
import {
  boardBody,
  inFlightTable,
  parkedTable,
  ROOT,
  seedBoard,
  seedTask,
  useRoot,
} from './fixture'

useRoot()

interface Queued {
  readonly stem: string
  readonly waiting: string
}

async function seedPlanned(stem: string): Promise<void> {
  const plans = recordDir(ROOT, 'plans')
  mkdirSync(plans, { recursive: true })
  await writeFile(
    join(plans, `feature-${stem}.md`),
    `# ${stem}\n\n**Files to touch:**\n\n- \`src/${stem}.ts\`: reason\n`,
  )
  await seedTask(stem)
}

async function report(
  queued: readonly Queued[],
  running: readonly string[] = [],
): Promise<ValidateReport> {
  for (const stem of [...queued.map((row) => row.stem), ...running]) {
    await seedPlanned(stem)
  }
  await seedBoard(
    boardBody([
      inFlightTable(
        running.map((stem) => ({ stem, touches: '1 file under `src/`' })),
      ),
      parkedTable(
        queued.map(
          ({ stem, waiting }) =>
            `| [${stem}](${stem}.md) | 1 file under \`src/\` | ${waiting} |`,
        ),
      ),
    ]),
  )

  const outcome = await validateBoard(ROOT)
  if (!outcome.ok) throw new Error(outcome.message)
  return outcome
}

/** Rows named in board order, `sizes[i]` of them opening on wave `i + 1`. */
function numbered(...sizes: readonly number[]): Queued[] {
  return sizes
    .flatMap((size, index) => Array<number>(size).fill(index + 1))
    .map((wave, index) => ({
      stem: `v1.${index}-row`,
      waiting: `Wave ${wave}. Launch on the operator's word`,
    }))
}

describe('validateBoard uneven waves', () => {
  it('should warn on waves of 5 and 1 when 3 and 3 fits, without a finding', async () => {
    const outcome = await report(numbered(5, 1))

    expect(outcome.uneven).toMatchObject([
      { reason: 'fairer-split', sizes: [5, 1], fairer: [3, 3] },
    ])
    expect(outcome.findings).toEqual([])
  })

  it('should stay silent when the waits allow nothing fairer', async () => {
    const rows = numbered(1, 5).map((row, index) =>
      index === 0
        ? row
        : { ...row, waiting: `${row.waiting}, after [v1.0-row](v1.0-row.md)` },
    )

    expect((await report(rows)).uneven).toEqual([])
  })

  it('should give no warning for a half-launched wave', async () => {
    const outcome = await report(numbered(1, 4), ['v2.0-run'])

    expect(outcome.uneven).toEqual([])
  })

  it('should say the check did not run on a partly numbered board', async () => {
    const rows = [
      ...numbered(5, 1),
      { stem: 'v3.0-bare', waiting: 'Planned, not dispatched yet' },
    ]

    expect((await report(rows)).uneven).toMatchObject([
      { reason: 'partly-numbered' },
    ])
  })
})
