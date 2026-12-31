import { existsSync, mkdirSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  archiveDir,
  archiveTask,
  declinedDir,
  declineTask,
  finishStoppedArchives,
  planCitations,
  tasksDir,
} from '@/tasks/archive'
import {
  archivedPlan,
  ROOT,
  seedPlan,
  seedSibling,
  seedTask,
  type TaskFixture,
  useRoot,
} from '@/tasks/archive/fixture'
import { backlogDir } from '@/tasks/locate'

useRoot()

const PARKED = 'v28.1-trigger-escalation'

const parkedPath = (stem = PARKED): string =>
  join(backlogDir(ROOT), `${stem}.md`)
const parkedIndex = (): string => join(backlogDir(ROOT), 'index.md')

/** A task in the backlog folder, listed by the index there. Links are written from that folder. */
async function seedParked(fixture: TaskFixture = {}): Promise<string> {
  const stem = await seedTask({ stem: PARKED, ...fixture })
  mkdirSync(backlogDir(ROOT), { recursive: true })
  await rename(join(tasksDir(ROOT), `${stem}.md`), parkedPath(stem))
  await writeFile(
    parkedIndex(),
    `---\ntitle: Backlog\nsubtitle: Parked tasks\n---\n\n# Backlog\n\nParked tasks\n\n- [${stem}](${stem}.md): parked\n`,
  )
  return stem
}

describe('archiving a parked task', () => {
  it('should move the file, its plan, and its links out of the backlog folder', async () => {
    await seedPlan()
    const stem = await seedParked({
      pullRequest: 7,
      plan: '../../plans/feature-trigger.md',
    })

    const result = await archiveTask(ROOT, { kind: 'pull-request', number: 7 })

    const to = join(archiveDir(ROOT), `${stem}.md`)
    expect(result).toMatchObject({
      ok: true,
      from: parkedPath(),
      to,
      priorityRowRemoved: false,
      backlogRowRemoved: true,
      plans: [{ to: archivedPlan() }],
    })
    expect(existsSync(parkedPath())).toBe(false)
    expect(await readFile(to, 'utf8')).toContain(
      'Plan: [feature-trigger](../../plans/archive/feature-trigger.md)',
    )
  })

  it('should drop the task from the backlog index', async () => {
    await seedParked()

    await archiveTask(ROOT, { kind: 'stem', stem: PARKED })

    expect(await readFile(parkedIndex(), 'utf8')).not.toContain(PARKED)
  })

  it('should repoint the links loose and parked tasks hold to it', async () => {
    await seedParked()
    const loose = await seedSibling(
      tasksDir(ROOT),
      'v30.1-loose',
      `After [it](backlog/${PARKED}.md).`,
    )
    const parked = await seedSibling(
      backlogDir(ROOT),
      'v30.2-parked',
      `After [it](${PARKED}.md).`,
    )

    await archiveTask(ROOT, { kind: 'stem', stem: PARKED })

    expect(await readFile(loose, 'utf8')).toContain(`(archive/${PARKED}.md)`)
    expect(await readFile(parked, 'utf8')).toContain(
      `(../archive/${PARKED}.md)`,
    )
  })

  it('should finish an archive that stopped after the file left the folder', async () => {
    await seedParked()
    const sibling = await seedSibling(
      backlogDir(ROOT),
      'v30.2-parked',
      `After [it](${PARKED}.md).`,
    )
    mkdirSync(archiveDir(ROOT))
    await rename(parkedPath(), join(archiveDir(ROOT), `${PARKED}.md`))

    const finished = await finishStoppedArchives(ROOT)

    expect(finished.map(({ stem }) => stem)).toEqual([PARKED])
    expect(await readFile(sibling, 'utf8')).toContain(
      `(../archive/${PARKED}.md)`,
    )
  })
})

describe('archiving a loose task beside parked ones', () => {
  it('should keep a plan a parked task still cites', async () => {
    const plan = await seedPlan()
    await seedParked({ plan: '../../plans/feature-trigger.md' })
    const stem = await seedTask({
      stem: 'v29.1-loose',
      plan: '../plans/feature-trigger.md',
    })

    const result = await archiveTask(ROOT, { kind: 'stem', stem })

    expect(result).toMatchObject({ ok: true, plans: [] })
    expect(existsSync(plan)).toBe(true)
  })

  it('should repoint the link a parked task holds to it', async () => {
    const stem = await seedTask({ stem: 'v29.1-loose' })
    const parked = await seedSibling(
      backlogDir(ROOT),
      'v30.2-parked',
      `After [it](../${stem}.md).`,
    )

    await archiveTask(ROOT, { kind: 'stem', stem })

    expect(await readFile(parked, 'utf8')).toContain(`(../archive/${stem}.md)`)
  })
})

describe('declining a parked task', () => {
  it('should move the file out of the backlog folder with its links fixed', async () => {
    await seedParked({ plan: '../../plans/feature-gone.md' })
    const parked = await seedSibling(
      backlogDir(ROOT),
      'v30.2-parked',
      `After [it](${PARKED}.md).`,
    )

    const result = await declineTask(ROOT, PARKED, 'no longer needed', 'Alex')

    const to = join(declinedDir(ROOT), `${PARKED}.md`)
    expect(result).toMatchObject({
      ok: true,
      from: parkedPath(),
      to,
      backlogRowRemoved: true,
    })
    expect(await readFile(to, 'utf8')).toContain(
      '(../../plans/feature-gone.md)',
    )
    expect(await readFile(parked, 'utf8')).toContain(
      `(../declined/${PARKED}.md)`,
    )
    expect(await readFile(parkedIndex(), 'utf8')).not.toContain(PARKED)
  })
})

describe('planCitations', () => {
  it('should read a parked task and the parked sibling sharing its plan', async () => {
    await seedPlan()
    await seedParked({ plan: '../../plans/feature-trigger.md' })
    await seedSibling(
      backlogDir(ROOT),
      'v30.2-parked',
      'Plan: [p](../../plans/feature-trigger.md)',
    )

    expect(await planCitations(ROOT, PARKED)).toMatchObject({
      ok: true,
      location: 'live',
      citedBy: ['v30.2-parked'],
    })
  })
})
