import { describe, expect, it } from 'vitest'
import {
  captureAll,
  type CaptureResult,
  type CaptureWorker,
  workerCount,
} from '../../tooling/web/configs/e2e/capture-workers'

const CLEAN: CaptureResult = { reflow: [], consoleErrors: [] }

/** A worker answering each label through `capture`, as a spawned process would. */
const workerOf = (
  capture: (label: string) => Promise<CaptureResult>,
): CaptureWorker => ({ capture, close: async () => {} })

const errorsOf = (results: ReadonlyMap<string, CaptureResult>) =>
  Object.fromEntries([...results].map(([label, { error }]) => [label, error]))

describe('workerCount', () => {
  it.each([
    ['half the threads', 100, undefined, 12, 6],
    ['two on four threads, as in CI', 100, undefined, 4, 2],
    ['one on a single thread', 100, undefined, 1, 1],
    ['eight at most on a large machine', 100, undefined, 32, 8],
    ['one for a single capture', 1, undefined, 32, 1],
    ['the number asked for', 100, 3, 32, 3],
    ['eight at most when more are asked for', 100, 20, 32, 8],
  ])('should give %s', (_label, jobs, asked, threads, expected) => {
    expect(workerCount(jobs, asked, threads)).toBe(expected)
  })
})

describe('captureAll', () => {
  it('should take every label once over several workers', async () => {
    const taken: string[] = []
    const start = async () =>
      workerOf(async (label) => {
        taken.push(label)
        return CLEAN
      })

    await captureAll(['a', 'b', 'c', 'd', 'e'], [start, start])

    expect(taken.sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('should fail only the label a worker died on and take the rest', async () => {
    const start = async () =>
      workerOf((label) =>
        label === 'b'
          ? Promise.reject(new Error('worker died'))
          : Promise.resolve(CLEAN),
      )

    const results = await captureAll(['a', 'b', 'c'], [start])

    expect(errorsOf(results)).toEqual({
      a: undefined,
      b: 'worker died',
      c: undefined,
    })
  })

  it('should leave the queue to the others when a worker cannot start again', async () => {
    const broken = async (isRestart: boolean) =>
      isRestart
        ? undefined
        : workerOf(() => Promise.reject(new Error('server gone')))
    const sound = async () => workerOf(async () => CLEAN)

    const results = await captureAll(['a', 'b', 'c', 'd'], [broken, sound])

    expect(errorsOf(results)).toEqual({
      a: 'server gone',
      b: undefined,
      c: undefined,
      d: undefined,
    })
  })

  it('should fail the labels left when no worker remains', async () => {
    const results = await captureAll(['a', 'b'], [async () => undefined])

    expect(errorsOf(results)).toEqual({
      a: 'no capture worker was left to take it',
      b: 'no capture worker was left to take it',
    })
  })
})
