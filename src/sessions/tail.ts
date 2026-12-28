import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { locateTranscript, projectsDir } from '@/sessions/transcript'

export interface TranscriptTail {
  readonly text: string
  /** True when the file runs past the window, so the first line may start mid-entry. */
  readonly cut: boolean
}

/**
 * The largest measured distance from a final stop to the end of its file is
 * under 4 KiB, while a live transcript reaches hundreds of megabytes, so the
 * read stays positional and never loads the file.
 */
const WINDOW_BYTES = 1024 * 1024

const CHUNK_BYTES = 8 * 1024 * 1024
const NEWLINE = 0x0a

function readSpan(fd: number, start: number, length: number): string {
  const buffer = Buffer.alloc(length)
  let filled = 0
  while (filled < length) {
    const read = readSync(fd, buffer, filled, length - filled, start + filled)
    if (read === 0) break
    filled += read
  }
  return buffer.subarray(0, filled).toString('utf8')
}

/** Reads the last `windowBytes` of a transcript, and throws where it cannot. */
export function readTail(
  path: string,
  windowBytes: number = WINDOW_BYTES,
): TranscriptTail {
  const fd = openSync(path, 'r')
  try {
    const { size } = fstatSync(fd)
    const length = Math.min(size, windowBytes)
    const start = size - length
    return { text: readSpan(fd, start, length), cut: start > 0 }
  } finally {
    closeSync(fd)
  }
}

/** Reads the first 1 MiB of a transcript, and throws where it cannot. */
export function readHead(path: string): string {
  const fd = openSync(path, 'r')
  try {
    return readSpan(fd, 0, Math.min(fstatSync(fd).size, WINDOW_BYTES))
  } finally {
    closeSync(fd)
  }
}

/**
 * Yields each line of a log of any size, holding one chunk and one line at a
 * time. `ended` is false on a last line still missing its newline.
 */
export function* readLines(
  path: string,
  chunkBytes: number = CHUNK_BYTES,
): Generator<{ readonly line: string; readonly ended: boolean }> {
  const fd = openSync(path, 'r')
  try {
    const chunk = Buffer.alloc(chunkBytes)
    let pending: Buffer[] = []
    for (;;) {
      const read = readSync(fd, chunk, 0, chunkBytes, null)
      if (read === 0) break

      let start = 0
      let end = chunk.subarray(0, read).indexOf(NEWLINE)
      while (end !== -1) {
        pending.push(chunk.subarray(start, end))
        yield { line: Buffer.concat(pending).toString('utf8'), ended: true }
        pending = []
        start = end + 1
        end = chunk.subarray(0, read).indexOf(NEWLINE, start)
      }
      // Copied, since the next read overwrites the chunk.
      pending.push(Buffer.from(chunk.subarray(start, read)))
    }
    yield { line: Buffer.concat(pending).toString('utf8'), ended: false }
  } finally {
    closeSync(fd)
  }
}

/**
 * Reads the tail of one session's transcript, once, for every reader of a
 * roster row. Null means no id, no transcript carrying it, or a failed read.
 */
export function readSessionTail(
  sessionId: string | null,
  dir: string = projectsDir(),
): TranscriptTail | null {
  if (sessionId === null) return null

  const located = locateTranscript(sessionId, dir)
  if (located === null) return null

  try {
    return readTail(located.transcript)
  } catch {
    return null
  }
}

export function parseEntry(line: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(line)
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export function entryMessage(
  entry: Record<string, unknown>,
): Record<string, unknown> {
  return typeof entry.message === 'object' && entry.message !== null
    ? (entry.message as Record<string, unknown>)
    : {}
}
