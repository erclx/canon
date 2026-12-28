import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { relative } from 'node:path'
import {
  HEADING,
  launchPath,
  type LinesRefused,
  refuseLine,
} from '@/dispatch/lines'

export interface WaveLimit {
  readonly ok: true
  /** The most rows one wave may hold, null when `launch.md` saves none. */
  readonly most: number | null
}

const SECTION_TITLE = 'waves'
const LIMIT = /^At most ([1-9]\d*) rows? per wave\.$/

/**
 * Reads the one line under `## Waves` in `launch.md`. Other text there, and the
 * line anywhere else, is refused, since a limit read as none oversizes a wave.
 * It is never a list item, which an older canon refuses outside its own lists.
 */
export async function readWaveLimit(
  root: string,
): Promise<WaveLimit | LinesRefused> {
  const file = launchPath(root)
  const path = relative(root, file)
  const text = existsSync(file) ? await readFile(file, 'utf8') : ''
  let depth = 0
  let most: number | null = null

  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.trimEnd()
    const heading = HEADING.exec(line)
    if (heading && (depth === 0 || heading[1].length <= depth)) {
      depth = heading[2].toLowerCase() === SECTION_TITLE ? heading[1].length : 0
      continue
    }
    const limit = LIMIT.exec(line)
    if (depth === 0) {
      if (limit === null) continue
      return refuseLine(
        path,
        index,
        line,
        'outside the "## Waves" section. Move it under that heading, or fix the heading above it.',
      )
    }
    if (line === '') continue

    if (limit === null || most !== null) {
      return refuseLine(
        path,
        index,
        line,
        'under "## Waves", which holds one line and nothing else. Write it as "At most 5 rows per wave.", with no list mark.',
      )
    }
    most = Number(limit[1])
  }

  return { ok: true, most }
}
