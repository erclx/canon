import { closeSync, openSync, readSync } from 'node:fs'

/** One transcript line holding a needle, numbered from 1 as `grep -n` does. */
export interface TranscriptLine {
  readonly n: number
  readonly text: string
}

/**
 * Hands each line holding a needle to `visit` as it is read, and returns the
 * newline count as `wc -l` reports it, or undefined for a file that will not read.
 */
export type ReadTranscript = (
  path: string,
  needles: readonly string[],
  visit: (line: TranscriptLine) => void,
) => number | undefined

const CHUNK = 1 << 20

/**
 * Tests each line's raw bytes for a needle before any decode and keeps nothing
 * once `visit` returns, since a controller's transcript runs to hundreds of
 * megabytes.
 */
export const readTranscriptLines: ReadTranscript = (path, needles, visit) => {
  let fd: number
  try {
    fd = openSync(path, 'r')
  } catch {
    return undefined
  }
  let lines = 0
  let pending: Buffer[] = []
  const take = (line: Buffer, n: number): void => {
    if (needles.some((needle) => line.includes(needle))) {
      visit({ n, text: line.toString('utf8') })
    }
  }
  try {
    const buffer = Buffer.alloc(CHUNK)
    for (;;) {
      const read = readSync(fd, buffer, 0, CHUNK, null)
      if (read === 0) break
      const data = buffer.subarray(0, read)
      let start = 0
      for (;;) {
        const end = data.indexOf(10, start)
        if (end === -1) break
        lines++
        take(Buffer.concat([...pending, data.subarray(start, end)]), lines)
        pending = []
        start = end + 1
      }
      if (start < read) pending.push(Buffer.from(data.subarray(start)))
    }
  } catch {
    return undefined
  } finally {
    closeSync(fd)
  }
  if (pending.length > 0) take(Buffer.concat(pending), lines + 1)
  return lines
}
