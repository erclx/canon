import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { contextTokens, runsAt } from '@/sessions/context'
import { readSessionTail } from '@/sessions/tail'

const ID = '2cb831b1-b32c-4d57-80a8-d23cbc5ef81e'
const MIB = 1024 * 1024

const USER = { type: 'user', message: { role: 'user', content: 'go' } }

interface Usage {
  readonly input_tokens?: unknown
  readonly cache_read_input_tokens?: unknown
  readonly cache_creation_input_tokens?: unknown
  readonly output_tokens?: unknown
}

function turn(usage: Usage, fields: object = {}): object {
  return {
    type: 'assistant',
    isSidechain: false,
    message: {
      model: 'claude-fable-5-2',
      content: [{ type: 'text', text: 'Done.' }],
      usage,
    },
    ...fields,
  }
}

const EARLIER = turn({
  input_tokens: 10,
  cache_read_input_tokens: 2000,
  cache_creation_input_tokens: 300,
  output_tokens: 50,
})

let DIR: string

function seed(content: string): void {
  const folder = join(DIR, '-machine-repo')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${ID}.jsonl`), content)
}

function lines(...entries: object[]): string {
  return entries.map((entry) => `${JSON.stringify(entry)}\n`).join('')
}

function read(): number | null {
  return contextTokens(readSessionTail(ID, DIR))
}

beforeEach(() => {
  DIR = mkdtempSync(join(tmpdir(), 'canon-context-'))
})

afterEach(() => {
  rmSync(DIR, { recursive: true, force: true })
})

describe('contextTokens over a whole transcript', () => {
  it('should sum input, cache read, and cache creation of the last assistant entry', () => {
    seed(
      lines(
        EARLIER,
        USER,
        turn({
          input_tokens: 7,
          cache_read_input_tokens: 180000,
          cache_creation_input_tokens: 4200,
          output_tokens: 900,
        }),
      ),
    )

    expect(read()).toBe(184207)
  })

  it('should keep the count when only a user entry follows the turn', () => {
    seed(lines(EARLIER, USER))

    expect(read()).toBe(2310)
  })

  it('should count a usage whose three keys are all zero', () => {
    seed(
      lines(
        turn({
          input_tokens: 0,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
        }),
      ),
    )

    expect(read()).toBe(0)
  })

  it('should skip a sidechain entry at the tail', () => {
    const subagent = turn(
      {
        input_tokens: 1,
        cache_read_input_tokens: 1,
        cache_creation_input_tokens: 1,
      },
      { isSidechain: true },
    )
    seed(lines(EARLIER, subagent))

    expect(read()).toBe(2310)
  })

  it('should walk past a synthetic entry carrying a zeroed usage', () => {
    const restart = {
      type: 'assistant',
      isSidechain: false,
      message: {
        model: '<synthetic>',
        content: [{ type: 'text', text: 'No response requested.' }],
        usage: {
          input_tokens: 0,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
        },
      },
    }
    seed(lines(EARLIER, restart))

    expect(read()).toBe(2310)
  })

  it('should walk past an API error entry', () => {
    const failed = turn(
      {
        input_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
      { isApiErrorMessage: true },
    )
    seed(lines(EARLIER, failed))

    expect(read()).toBe(2310)
  })

  it('should skip a line that does not parse', () => {
    seed(`${lines(EARLIER)}{"type":"assistant","message":\n`)

    expect(read()).toBe(2310)
  })
})

describe('contextTokens after a compaction', () => {
  function boundary(compactMetadata: object): object {
    return {
      type: 'system',
      subtype: 'compact_boundary',
      isSidechain: false,
      compactMetadata,
    }
  }

  it('should read the tokens kept by a compaction no turn has followed', () => {
    seed(lines(EARLIER, boundary({ preTokens: 2310, postTokens: 420 }), USER))

    expect(read()).toBe(420)
  })

  it('should read the turn that follows a compaction', () => {
    seed(lines(boundary({ preTokens: 900000, postTokens: 420 }), USER, EARLIER))

    expect(read()).toBe(2310)
  })

  it('should read null when the boundary carries no kept count', () => {
    seed(lines(EARLIER, boundary({ preTokens: 2310 })))

    expect(read()).toBeNull()
  })

  it('should skip a boundary a subagent wrote', () => {
    const sidechain = {
      ...boundary({ preTokens: 2310, postTokens: 420 }),
      isSidechain: true,
    }
    seed(lines(EARLIER, sidechain))

    expect(read()).toBe(2310)
  })
})

describe('contextTokens when the usage moved shape', () => {
  it.each([
    [
      'input_tokens',
      { cache_read_input_tokens: 5, cache_creation_input_tokens: 5 },
    ],
    [
      'cache_read_input_tokens',
      { input_tokens: 5, cache_creation_input_tokens: 5 },
    ],
    [
      'cache_creation_input_tokens',
      { input_tokens: 5, cache_read_input_tokens: 5 },
    ],
  ])('should read null when the last entry lacks %s', (_missing, usage) => {
    seed(lines(EARLIER, turn(usage)))

    expect(read()).toBeNull()
  })

  it('should read null when a key holds no number', () => {
    seed(
      lines(
        turn({
          input_tokens: '7',
          cache_read_input_tokens: 5,
          cache_creation_input_tokens: 5,
        }),
      ),
    )

    expect(read()).toBeNull()
  })

  it('should read null when the last entry carries no usage', () => {
    seed(
      lines(EARLIER, {
        type: 'assistant',
        isSidechain: false,
        message: { model: 'claude-fable-5-2', content: [] },
      }),
    )

    expect(read()).toBeNull()
  })
})

describe('contextTokens over a cut window', () => {
  const filler = `${JSON.stringify({ type: 'user', pad: 'x'.repeat(4096) })}\n`

  it('should find the last turn at the tail of a file past the window', () => {
    seed(
      `${filler.repeat(Math.ceil((2 * MIB) / filler.length))}${lines(EARLIER)}`,
    )

    expect(read()).toBe(2310)
  })

  it('should read null when the window holds no assistant entry', () => {
    seed(
      `${lines(EARLIER)}${filler.repeat(Math.ceil((2 * MIB) / filler.length))}`,
    )

    expect(read()).toBeNull()
  })

  it('should drop the first line of a cut window even when it parses', () => {
    const last = lines(EARLIER)
    const padLine = (size: number) =>
      `${JSON.stringify({ type: 'user', pad: 'x'.repeat(size - 25) })}\n`
    seed(`${lines(USER)}${last}${padLine(MIB - Buffer.byteLength(last))}`)

    expect(read()).toBeNull()
  })
})

describe('contextTokens when nothing can be read', () => {
  it('should read null for a whole file carrying no assistant entry', () => {
    seed(lines(USER))

    expect(read()).toBeNull()
  })

  it('should read null for a row with no session id', () => {
    expect(contextTokens(readSessionTail(null, DIR))).toBeNull()
  })

  it('should read null when no transcript carries the id', () => {
    expect(read()).toBeNull()
  })

  it('should read null when the read throws', () => {
    mkdirSync(join(DIR, '-machine-repo', `${ID}.jsonl`), { recursive: true })

    expect(read()).toBeNull()
  })
})

describe('runsAt', () => {
  const NO_USAGE: Usage = {}

  function reply(model: string, effort?: unknown, fields: object = {}): object {
    return {
      ...turn(NO_USAGE, fields),
      ...(effort === undefined ? {} : { effort }),
      message: { model, content: [{ type: 'text', text: 'Done.' }] },
    }
  }

  const OPUS = reply('claude-opus-5-6', 'high')
  const RUNS_OPUS = { model: 'claude-opus-5-6', effort: 'high' }
  const UNREAD = { model: null, effort: null }

  function readRunsAt(): ReturnType<typeof runsAt> {
    return runsAt(readSessionTail(ID, DIR))
  }

  it('should read the last reply after a change made partway', () => {
    seed(lines(OPUS, USER, reply('claude-sonnet-5-6', 'medium'), USER))

    expect(readRunsAt()).toEqual({
      model: 'claude-sonnet-5-6',
      effort: 'medium',
    })
  })

  it.each([
    [
      'a subagent entry',
      reply('claude-haiku-5-5', 'low', { isSidechain: true }),
    ],
    [
      'an API error',
      reply('claude-haiku-5-5', 'low', { isApiErrorMessage: true }),
    ],
    ['a restart marker', reply('<synthetic>')],
    [
      'a compaction',
      {
        type: 'system',
        subtype: 'compact_boundary',
        compactMetadata: { postTokens: 420 },
      },
    ],
  ])('should pass over %s at the end of the log', (_name, entry) => {
    seed(lines(OPUS, entry))

    expect(readRunsAt()).toEqual(RUNS_OPUS)
  })

  it.each([
    ['no effort', reply('claude-opus-5-6')],
    ['an effort that is not a string', reply('claude-opus-5-6', 3)],
  ])(
    'should blank the effort alone when the last reply carries %s',
    (_name, last) => {
      seed(lines(OPUS, last))

      expect(readRunsAt()).toEqual({ model: 'claude-opus-5-6', effort: null })
    },
  )

  it('should blank the model alone when the last reply names none', () => {
    seed(
      lines(OPUS, {
        type: 'assistant',
        effort: 'high',
        message: { content: [] },
      }),
    )

    expect(readRunsAt()).toEqual({ model: null, effort: 'high' })
  })

  it('should read both blank before the first reply', () => {
    seed(lines(USER))

    expect(readRunsAt()).toEqual(UNREAD)
  })

  it('should read both blank when no transcript carries the id', () => {
    expect(readRunsAt()).toEqual(UNREAD)
  })
})
