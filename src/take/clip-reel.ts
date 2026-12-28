import { spawn } from 'node:child_process'
import { rmSync, statSync } from 'node:fs'
import { finished } from '@/take/encode'
import { REEL_FPS, REEL_MAX_BYTES, REEL_WIDTH, webpOutput } from '@/take/reel'

/**
 * Turns a clip canon did not film into the animated WebP a pull request plays.
 * It carries no click log, so nothing is cropped and no pointer is drawn.
 */

export interface ClipReel {
  readonly bytes: number
  /** False when the lossless encode passed the cap and was written again lossy. */
  readonly lossless: boolean
}

/**
 * Renders `clip` to `file` at the reel's rate and no wider than its width,
 * lossless unless that passes `maxBytes`. A failed encode leaves no file.
 */
export async function renderClipReel(
  clip: string,
  file: string,
  maxBytes: number = REEL_MAX_BYTES,
): Promise<ClipReel> {
  try {
    const bytes = await encode(clip, file, true)
    if (bytes <= maxBytes) return { bytes, lossless: true }
    return { bytes: await encode(clip, file, false), lossless: false }
  } catch (error) {
    rmSync(file, { force: true })
    throw error
  }
}

async function encode(
  clip: string,
  file: string,
  lossless: boolean,
): Promise<number> {
  await finished(
    spawn(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        clip,
        '-an',
        '-vf',
        `fps=${REEL_FPS},scale=w='min(${REEL_WIDTH},iw)':h=-2:flags=area`,
        ...webpOutput(lossless),
        file,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    ),
  )
  return statSync(file).size
}
