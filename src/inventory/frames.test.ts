import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveFrames } from '@/inventory/frames'

let root: string

const frame = (path: string): string => {
  const full = join(root, path)
  mkdirSync(join(full, '..'), { recursive: true })
  writeFileSync(full, '<p>frame</p>')
  return path
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'inventory-frames-'))
})

afterEach(() => {
  rmSync(root, { force: true, recursive: true })
})

describe('resolveFrames', () => {
  it('should label one frame by its file name', () => {
    const path = frame('landing/00-current/04-craft.html')

    const result = resolveFrames([path], root)

    expect(result).toEqual({
      kind: 'resolved',
      frames: [
        {
          label: '04-craft.html',
          url: pathToFileURL(join(root, path)).href,
        },
      ],
    })
  })

  it('should keep two frames sharing a basename apart by their page', () => {
    const first = frame('round/01-hero/arm-1.html')
    const second = frame('round/02-craft/arm-1.html')

    const result = resolveFrames([first, second], root)

    expect(
      result.kind === 'resolved' && result.frames.map((entry) => entry.label),
    ).toEqual(['01-hero/arm-1.html', '02-craft/arm-1.html'])
  })

  it('should label frames in one folder by file name alone', () => {
    const first = frame('round/01-hero/arm-1.html')
    const second = frame('round/01-hero/arm-2.html')

    const result = resolveFrames([first, second], root)

    expect(
      result.kind === 'resolved' && result.frames.map((entry) => entry.label),
    ).toEqual(['arm-1.html', 'arm-2.html'])
  })

  it('should name every path that is not a file', () => {
    const present = frame('round/arm-1.html')

    const result = resolveFrames([present, 'round/gone.html', 'round'], root)

    expect(result).toEqual({
      kind: 'missing',
      paths: ['round/gone.html', 'round'],
    })
  })

  it('should take a served address as given, labeled by its path on the board', () => {
    const url = 'http://127.0.0.1:4173/frames/landing/01-hero/arm-1.html'

    const result = resolveFrames([url], root)

    expect(result).toEqual({
      kind: 'resolved',
      frames: [{ label: 'landing/01-hero/arm-1.html', url }],
    })
  })

  it('should keep a file and an address in the order they were named', () => {
    const file = frame('round/arm-1.html')
    const url = 'http://localhost:4173/other/arm-2.html'

    const result = resolveFrames([url, file], root)

    expect(
      result.kind === 'resolved' && result.frames.map((entry) => entry.label),
    ).toEqual(['other/arm-2.html', 'arm-1.html'])
  })

  it.each([
    ['arm-1-390.html', 390],
    ['arm-1-window-1600.html', 1600],
    ['arm-1.html', undefined],
    ['drive-241.html', undefined],
  ])('should read the width %s names as %s', (name, width) => {
    const result = resolveFrames([frame(`round/${name}`)], root)

    expect(result.kind === 'resolved' && result.frames[0]?.width).toBe(width)
  })
})
