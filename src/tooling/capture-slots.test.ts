import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  acquireSlots,
  CAPTURE_SLOTS,
  takeFreeSlots,
} from '../../tooling/web/configs/e2e/capture-slots'

let dir: string

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'capture-slots-')), 'slots')
})

afterEach(() => {
  rmSync(join(dir, '..'), { force: true, recursive: true })
})

/** The pid of a process that has already exited. */
const deadPid = (): number => {
  const { pid } = spawnSync(process.execPath, ['--version'])
  return pid
}

const writeHolder = (slot: number, holder: string): void => {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${slot}.lock`), holder)
}

describe('takeFreeSlots', () => {
  it('should take as many slots as asked for, each a different one', () => {
    const slots = takeFreeSlots(dir, 3)

    expect(slots.map((slot) => slot.index)).toEqual([0, 1, 2])
  })

  it('should give a second run only what the first left', () => {
    takeFreeSlots(dir, CAPTURE_SLOTS - 2)

    const second = takeFreeSlots(dir, CAPTURE_SLOTS)

    expect(second.map((slot) => slot.index)).toEqual([
      CAPTURE_SLOTS - 2,
      CAPTURE_SLOTS - 1,
    ])
  })

  it('should take over a slot whose holder has died', () => {
    writeHolder(0, JSON.stringify({ pid: deadPid(), started: 'gone' }))

    const slots = takeFreeSlots(dir, 1)

    expect(slots.map((slot) => slot.index)).toEqual([0])
    expect(JSON.parse(readFileSync(join(dir, '0.lock'), 'utf8'))).toMatchObject(
      { pid: process.pid },
    )
  })

  it('should take over a slot whose pid another process now holds', () => {
    writeHolder(
      0,
      JSON.stringify({ pid: process.pid, started: 'an earlier start' }),
    )

    expect(takeFreeSlots(dir, 1).map((slot) => slot.index)).toEqual([0])
  })

  it('should take over a slot file nothing can read', () => {
    writeHolder(0, '{')

    expect(takeFreeSlots(dir, 1).map((slot) => slot.index)).toEqual([0])
  })

  it('should leave no file behind once every slot is released', () => {
    for (const slot of takeFreeSlots(dir, CAPTURE_SLOTS)) slot.release()

    expect(readdirSync(dir)).toEqual([])
  })
})

describe('acquireSlots', () => {
  it('should wait on a full set and take a slot once one is released', async () => {
    const held = takeFreeSlots(dir, CAPTURE_SLOTS)
    const waits: number[] = []

    const slots = await acquireSlots(dir, 4, {
      onWait: () => waits.push(1),
      sleep: async () => held[5]?.release(),
    })

    expect(slots.map((slot) => slot.index)).toEqual([5])
    expect(waits).toHaveLength(1)
  })

  it('should start on one slot rather than wait for all it asked for', async () => {
    takeFreeSlots(dir, CAPTURE_SLOTS - 1)

    const slots = await acquireSlots(dir, 4, {
      sleep: () => Promise.reject(new Error('it waited')),
    })

    expect(slots).toHaveLength(1)
  })
})
