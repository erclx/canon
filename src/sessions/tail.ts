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

function readTail(path: string): TranscriptTail {
  const fd = openSync(path, 'r')
  try {
    const { size } = fstatSync(fd)
    const length = Math.min(size, WINDOW_BYTES)
    const start = size - length
    const buffer = Buffer.alloc(length)
    let filled = 0
    while (filled < length) {
      const read = readSync(fd, buffer, filled, length - filled, start + filled)
      if (read === 0) break
      filled += read
    }
    return {
      text: buffer.subarray(0, filled).toString('utf8'),
      cut: start > 0,
    }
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
