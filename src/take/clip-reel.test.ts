import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderClipReel } from '@/take/clip-reel'
import { readReel } from '@/take/stills'

const encoders = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], {
  encoding: 'utf8',
})
const canEncode =
  encoders.status === 0 && encoders.stdout.includes('libwebp_anim')

describe.skipIf(!canEncode)('renderClipReel', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'canon-clip-reel-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  function filmed(size: string): string {
    const clip = join(dir, 'clip.mp4')
    spawnSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `testsrc=s=${size}:d=0.5:r=30`,
      '-pix_fmt',
      'yuv420p',
      clip,
    ])
    return clip
  }

  function sizeOf(file: string): { width: number; height: number } {
    const read = readReel(readFileSync(file))
    if (read.kind === 'refused') throw new Error(read.detail)
    return { width: read.reel.width, height: read.reel.height }
  }

  it('should shrink a wide clip to the width a reel posts at', async () => {
    const file = join(dir, 'reel.webp')

    const reel = await renderClipReel(filmed('1280x800'), file)

    expect(reel.lossless).toBe(true)
    expect(sizeOf(file)).toEqual({ width: 960, height: 600 })
  })

  it('should keep a clip narrower than a reel at its own size', async () => {
    const file = join(dir, 'reel.webp')

    await renderClipReel(filmed('640x400'), file)

    expect(sizeOf(file)).toEqual({ width: 640, height: 400 })
  })

  it('should write a clip past the cap again lossy', async () => {
    const reel = await renderClipReel(
      filmed('640x400'),
      join(dir, 'reel.webp'),
      1,
    )

    expect(reel.lossless).toBe(false)
  })

  it('should leave no reel behind for a file that is no clip', async () => {
    const clip = join(dir, 'clip.mp4')
    writeFileSync(clip, 'not a clip')

    await expect(renderClipReel(clip, join(dir, 'reel.webp'))).rejects.toThrow(
      /ffmpeg/,
    )
    expect(existsSync(join(dir, 'reel.webp'))).toBe(false)
  })
})
