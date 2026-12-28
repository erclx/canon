import { spawn } from 'child_process'
import { availableParallelism } from 'os'

import { CAPTURE_SLOTS } from './capture-slots'

/** Marks a run of the harness as one worker, which takes labels from the run that started it. */
export const WORKER_FLAG = '--capture-worker'

/** What one capture found, sent back by the worker that took it. */
export interface CaptureResult {
  readonly reflow: readonly string[]
  readonly consoleErrors: readonly string[]
  /** Why the capture did not finish. */
  readonly error?: string
}

export interface CaptureWorker {
  /** Rejects when the worker dies before it answers. */
  readonly capture: (label: string) => Promise<CaptureResult>
  readonly close: () => Promise<void>
}

/** Half the machine's threads unless `asked` names a number, never past the machine's slots or the captures to take. */
export function workerCount(
  jobs: number,
  asked?: number,
  threads: number = availableParallelism(),
): number {
  const limit = asked ?? Math.max(1, Math.floor(threads / 2))
  return Math.min(limit, CAPTURE_SLOTS, jobs)
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Hands each label to the next free worker. A capture that fails costs its own label alone, and its worker is started
 * again for the next one. A start answering nothing retires that worker, and labels left once all retire are failed.
 */
export async function captureAll(
  labels: readonly string[],
  starts: readonly ((
    isRestart: boolean,
  ) => Promise<CaptureWorker | undefined>)[],
): Promise<ReadonlyMap<string, CaptureResult>> {
  const results = new Map<string, CaptureResult>()
  const queue = [...labels]

  const work = async (start: (typeof starts)[number]): Promise<void> => {
    let worker = await start(false)
    while (worker !== undefined) {
      const label = queue.shift()
      if (label === undefined) break
      const result = await worker.capture(label).catch((error: unknown) => ({
        reflow: [],
        consoleErrors: [],
        error: reasonOf(error),
      }))
      results.set(label, result)
      if (result.error !== undefined && queue.length > 0) {
        await worker.close()
        worker = await start(true)
      }
    }
    await worker?.close()
  }

  await Promise.all(
    starts.map((start) =>
      work(start).catch((error: unknown) => {
        console.warn(`A capture worker stopped: ${reasonOf(error)}`)
      }),
    ),
  )
  for (const label of queue) {
    results.set(label, {
      reflow: [],
      consoleErrors: [],
      error: 'no capture worker was left to take it',
    })
  }
  return results
}

const CLOSE_TIMEOUT = 5_000

/**
 * Runs `script` as a worker process of its own, once it says it is ready. A process rather than a second browser in
 * this one, since a project's case files read the served address and the files behind it from the environment.
 */
export async function spawnWorker(
  script: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
): Promise<CaptureWorker> {
  const child = spawn(process.execPath, [script, ...args, WORKER_FLAG], {
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    env: { ...process.env, ...env },
  })
  let isGone = false
  const gone = new Promise<string>((resolve) => {
    const settle = (reason: string) => {
      isGone = true
      resolve(reason)
    }
    child.once('error', (error) => settle(error.message))
    child.once('exit', (code, signal) =>
      settle(`its worker exited early with ${signal ?? code}`),
    )
  })
  const answer = <T>(): Promise<T> =>
    new Promise((resolve, reject) => {
      const settle = (message: unknown) => resolve(message as T)
      child.once('message', settle)
      void gone.then((reason) => {
        child.off('message', settle)
        reject(new Error(reason))
      })
    })

  await answer()
  return {
    capture: (label) => {
      if (isGone) return Promise.reject(new Error('its worker had exited'))
      const result = answer<CaptureResult>()
      child.send(label)
      return result
    },
    close: async () => {
      if (isGone) return
      const timer = setTimeout(() => child.kill('SIGKILL'), CLOSE_TIMEOUT)
      child.disconnect()
      await gone
      clearTimeout(timer)
    },
  }
}

/** The worker's side of `spawnWorker`: answers each label with what `capture` found, until its parent goes. */
export function serveCaptures(
  capture: (label: string) => Promise<CaptureResult>,
): void {
  process.on('disconnect', () => process.exit())
  process.on('message', (label) => {
    void capture(String(label))
      .catch((error: unknown) => ({
        reflow: [],
        consoleErrors: [],
        error: error instanceof Error ? (error.stack ?? error.message) : error,
      }))
      .then((result) => process.send?.(result))
  })
  process.send?.('ready')
}
