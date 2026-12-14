import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  readReelStrings,
  reelStringsPath,
  writeBeatStrings,
  writeReelStrings,
} from '@/take/strings'

/**
 * Covers the record of what a take's pages showed, from each beat's file to
 * the one a reel carries, read back the way a push reads it before scanning.
 */

describe('reel strings', () => {
  let out: string

  beforeEach(() => {
    out = mkdtempSync(join(tmpdir(), 'canon-strings-'))
  })

  afterEach(() => {
    rmSync(out, { recursive: true, force: true })
  })

  function filmedBeat(name: string, dir: string, strings: readonly string[]) {
    mkdirSync(join(out, dir), { recursive: true })
    const path = join(dir, 'strings.json')
    writeBeatStrings(join(out, path), strings)
    return { name, strings: path }
  }

  it('should carry each beat by name into the file beside the reel', () => {
    const reel = join(out, 'reel.webp')
    const beats = [
      filmedBeat('open', '01-open', ['Projects', '/srv/app/config.json']),
      filmedBeat('save', '02-save', ['Saved']),
    ]

    const written = writeReelStrings(out, beats, reel)

    expect(written).toBe(reelStringsPath(reel))
    expect(readReelStrings(reel)).toEqual({
      kind: 'read',
      beats: [
        { name: 'open', strings: ['Projects', '/srv/app/config.json'] },
        { name: 'save', strings: ['Saved'] },
      ],
    })
  })

  it('should refuse to write a reel file when a beat recorded no strings', () => {
    const reel = join(out, 'reel.webp')
    const beats = [{ name: 'open', strings: join('01-open', 'strings.json') }]

    expect(() => writeReelStrings(out, beats, reel)).toThrow(/open/)
    expect(readReelStrings(reel)).toEqual({ kind: 'missing' })
  })

  it('should read a reel with no file beside it as missing', () => {
    expect(readReelStrings(join(out, 'reel.webp'))).toEqual({ kind: 'missing' })
  })

  it.each([
    ['text that is not JSON', 'not json'],
    ['another version', '{"version":2,"beats":[{"name":"a","strings":[]}]}'],
    ['no beats', '{"version":1,"beats":[]}'],
    ['a beat with no name', '{"version":1,"beats":[{"strings":[]}]}'],
    [
      'a string that is not text',
      '{"version":1,"beats":[{"name":"a","strings":[1]}]}',
    ],
  ])('should read a file holding %s as malformed', (_label, text) => {
    const reel = join(out, 'reel.webp')
    writeFileSync(reelStringsPath(reel), text)

    expect(readReelStrings(reel)).toEqual({ kind: 'malformed' })
  })
})
