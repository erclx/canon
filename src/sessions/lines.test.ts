import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readTranscriptLines, type TranscriptLine } from '@/sessions/lines'

let fixture: string

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), 'canon-sessions-lines-'))
})

afterEach(() => {
  rmSync(fixture, { recursive: true, force: true })
})

describe('readTranscriptLines', () => {
  it('should number lines from one and count newlines as wc does', () => {
    const path = join(fixture, 'lines.jsonl')
    writeFileSync(path, 'a\nneedle b\nc\nneedle tail')
    const seen: TranscriptLine[] = []

    const lines = readTranscriptLines(path, ['needle'], (line) =>
      seen.push(line),
    )

    expect(lines).toBe(3)
    expect(seen).toEqual([
      { n: 2, text: 'needle b' },
      { n: 4, text: 'needle tail' },
    ])
  })

  // A line spanning three chunks proves the pieces join in order, not only a pair.
  it('should keep a line split across several read chunks whole', () => {
    const path = join(fixture, 'lines.jsonl')
    const long = `${'x'.repeat((1 << 20) * 2 + 5)}needle`
    writeFileSync(path, `before\n${long}\nafter\n`)
    const seen: TranscriptLine[] = []

    const lines = readTranscriptLines(path, ['needle'], (line) =>
      seen.push(line),
    )

    expect(lines).toBe(3)
    expect(seen).toEqual([{ n: 2, text: long }])
  })

  it('should read nothing from a path that does not open', () => {
    expect(
      readTranscriptLines('/nowhere/t.jsonl', [], () => {}),
    ).toBeUndefined()
  })
})
