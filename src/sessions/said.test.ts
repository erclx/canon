import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launchCwd, readSaid } from '@/sessions/said'

const HUMAN = { kind: 'human' }

let DIR: string

beforeEach(() => {
  DIR = mkdtempSync(join(tmpdir(), 'canon-said-'))
})

afterEach(() => {
  rmSync(DIR, { recursive: true, force: true })
})

/** A stamp on one fixed day, so a case states order by minute alone. */
function at(minute: number): string {
  return `2026-12-23T10:${String(minute).padStart(2, '0')}:00.000Z`
}

function typed(text: string, minute: number, extra: object = {}): object {
  return {
    type: 'user',
    origin: HUMAN,
    promptSource: 'typed',
    message: { role: 'user', content: text },
    timestamp: at(minute),
    ...extra,
  }
}

function midTurn(text: string, minute: number): object {
  return {
    type: 'attachment',
    attachment: {
      type: 'queued_command',
      prompt: text,
      commandMode: 'prompt',
      origin: HUMAN,
      timestamp: at(minute),
    },
    timestamp: at(minute),
  }
}

function reply(text: string, minute: number): object {
  return {
    type: 'assistant',
    message: { role: 'assistant', content: [{ type: 'text', text }] },
    timestamp: at(minute),
  }
}

function picked(answers: object, minute: number, extra: object = {}): object {
  return {
    type: 'user',
    message: {
      role: 'user',
      content: [{ type: 'tool_result', content: 'answered' }],
    },
    toolUseResult: { questions: [{ question: 'Which?' }], answers, ...extra },
    timestamp: at(minute),
  }
}

const BRIEF = typed('Build the parser row.', 0)

function seed(entries: readonly object[], tail = ''): string {
  const path = join(DIR, 'log.jsonl')
  const body = entries.map((entry) => `${JSON.stringify(entry)}\n`).join('')
  writeFileSync(path, body + tail)
  return path
}

describe('readSaid routes', () => {
  it('should return a typed turn with the reply it answered', () => {
    const path = seed([
      BRIEF,
      reply('Dispatch the parser row?', 1),
      typed('Yes, dispatch the parser row', 2),
    ])

    expect(readSaid(path, 'dispatch the parser row')).toEqual({
      state: 'matched',
      turns: [
        {
          at: at(2),
          route: 'typed',
          text: 'Yes, dispatch the parser row',
          answered: 'Dispatch the parser row?',
        },
      ],
      later: [],
    })
  })

  it('should return a message sent while a turn ran', () => {
    const path = seed([
      BRIEF,
      reply('Reading the board.', 1),
      midTurn('ship the parser row', 2),
    ])

    expect(readSaid(path, 'ship the parser row')).toEqual({
      state: 'matched',
      turns: [
        {
          at: at(2),
          route: 'mid-turn',
          text: 'ship the parser row',
          answered: 'Reading the board.',
        },
      ],
      later: [],
    })
  })

  it('should return a picked answer with its question', () => {
    const path = seed([
      BRIEF,
      picked({ 'Promote the parser row?': 'Promote it now' }, 1),
    ])

    expect(readSaid(path, 'promote it now')).toEqual({
      state: 'matched',
      turns: [
        {
          at: at(1),
          route: 'picked',
          text: 'Promote it now',
          answered: 'Promote the parser row?',
        },
      ],
      later: [],
    })
  })

  it('should read the note typed beside a picked answer', () => {
    const path = seed([
      BRIEF,
      picked({ 'Promote it?': 'Yes' }, 1, {
        annotations: { 'Promote it?': { notes: 'but after the release' } },
      }),
    ])

    expect(readSaid(path, 'after the release')).toMatchObject({
      state: 'matched',
      turns: [{ route: 'picked', text: 'Yes\nbut after the release' }],
    })
  })

  it('should read the text blocks of a turn carrying an image', () => {
    const path = seed([
      BRIEF,
      typed('', 1, {
        message: {
          role: 'user',
          content: [{ type: 'text', text: 'ship it' }, { type: 'image' }],
        },
      }),
    ])

    expect(readSaid(path, 'ship it')).toMatchObject({
      state: 'matched',
      turns: [{ text: 'ship it' }],
    })
  })
})

describe('readSaid on a pick of several choices', () => {
  const LAYERS = { 'Which layers?': ['Unit tests', 'Component tests'] }

  it('should find words said before one, and return it as a later turn', () => {
    const path = seed([BRIEF, typed('ship it', 1), picked(LAYERS, 2)])

    expect(readSaid(path, 'ship it')).toMatchObject({
      state: 'matched',
      turns: [{ at: at(1), text: 'ship it' }],
      later: [
        {
          at: at(2),
          route: 'picked',
          text: 'Unit tests, Component tests',
          answered: 'Which layers?',
        },
      ],
    })
  })

  it('should find one choice and return the whole pick as one turn', () => {
    const path = seed([BRIEF, picked(LAYERS, 1)])

    expect(readSaid(path, 'component tests')).toEqual({
      state: 'matched',
      turns: [
        {
          at: at(1),
          route: 'picked',
          text: 'Unit tests, Component tests',
          answered: 'Which layers?',
        },
      ],
      later: [],
    })
  })

  it('should keep the note typed beside one', () => {
    const path = seed([
      BRIEF,
      picked(LAYERS, 1, {
        annotations: { 'Which layers?': { notes: 'after the release' } },
      }),
    ])

    expect(readSaid(path, 'after the release')).toMatchObject({
      turns: [{ text: 'Unit tests, Component tests\nafter the release' }],
    })
  })

  it('should read one beside a single answer in the same dialog', () => {
    const path = seed([BRIEF, picked({ 'Ship it?': 'Yes', ...LAYERS }, 1)])

    expect(readSaid(path, 'yes')).toMatchObject({
      state: 'matched',
      turns: [{ text: 'Yes', answered: 'Ship it?' }],
      later: [{ text: 'Unit tests, Component tests' }],
    })
  })

  it('should read an empty one as an answer with no choice', () => {
    const path = seed([
      BRIEF,
      typed('ship it', 1),
      picked({ 'Which to keep?': [] }, 2),
    ])

    expect(readSaid(path, 'ship it')).toMatchObject({
      state: 'matched',
      later: [{ route: 'picked', text: '', answered: 'Which to keep?' }],
    })
  })

  it.each([
    ['a number', ['Unit tests', 4]],
    ['an object', ['Unit tests', { label: 'Component tests' }]],
  ])('should read unread when one holds %s', (_, answer) => {
    const path = seed([
      BRIEF,
      typed('ship it', 1),
      picked({ 'Which layers?': answer }, 2),
    ])

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'broken-entry',
    })
  })
})

describe('readSaid matching', () => {
  it('should ignore case and spacing', () => {
    const path = seed([BRIEF, typed('Ship  the\nparser', 1)])

    expect(readSaid(path, ' ship the PARSER ')).toMatchObject({
      state: 'matched',
      turns: [{ text: 'Ship  the\nparser' }],
    })
  })

  it('should not find the words inside a longer word', () => {
    const path = seed([BRIEF, typed('good category', 1)])

    expect(readSaid(path, 'go')).toEqual({ state: 'none' })
  })

  it('should read punctuation in the words literally', () => {
    const path = seed([BRIEF, typed('ship v2x5', 1)])

    expect(readSaid(path, 'v2.5')).toEqual({ state: 'none' })
  })

  it('should return the whole turn around a rejected quote', () => {
    const path = seed([BRIEF, typed("No, don't ship it yet", 1)])

    expect(readSaid(path, 'ship it')).toMatchObject({
      state: 'matched',
      turns: [{ text: "No, don't ship it yet" }],
    })
  })

  it('should put the newest of two matches first', () => {
    const path = seed([
      BRIEF,
      reply('Ship A?', 1),
      typed('go', 2),
      reply('Ship B?', 3),
      typed('go', 4),
    ])

    expect(readSaid(path, 'go')).toMatchObject({
      state: 'matched',
      turns: [
        { at: at(4), answered: 'Ship B?' },
        { at: at(2), answered: 'Ship A?' },
      ],
    })
  })
})

describe('readSaid and what a turn answered', () => {
  it('should skip a reply written after the operator typed mid-turn', () => {
    const path = seed([
      BRIEF,
      reply('Ship A?', 1),
      reply('Ship B too?', 3),
      midTurn('go', 2),
    ])

    expect(readSaid(path, 'go')).toMatchObject({
      turns: [{ answered: 'Ship A?' }],
    })
  })

  it('should date a queued turn from when it was typed', () => {
    const path = seed([
      BRIEF,
      reply('Ship A?', 1),
      {
        type: 'queue-operation',
        operation: 'enqueue',
        content: 'go',
        timestamp: at(2),
      },
      reply('Ship B too?', 3),
      typed('go', 4, { promptSource: 'queued' }),
    ])

    expect(readSaid(path, 'go')).toMatchObject({
      turns: [{ at: at(2), answered: 'Ship A?' }],
    })
  })

  it('should leave the reply null for a queued turn with no typed time', () => {
    const path = seed([
      BRIEF,
      reply('Ship A?', 1),
      typed('go', 2, { promptSource: 'queued' }),
    ])

    expect(readSaid(path, 'go')).toMatchObject({ turns: [{ answered: null }] })
  })

  it('should pass over a reply a subagent wrote', () => {
    const path = seed([
      BRIEF,
      reply('Ship A?', 1),
      { ...reply('Found three files.', 2), isSidechain: true },
      typed('go', 3),
    ])

    expect(readSaid(path, 'go')).toMatchObject({
      turns: [{ answered: 'Ship A?' }],
    })
  })
})

describe('readSaid and what the operator sent after a match', () => {
  it('should return a later turn that takes the go back in other words', () => {
    const path = seed([
      BRIEF,
      typed('ship the parser row', 1),
      reply('Shipping it.', 2),
      typed('wait, hold off on that', 3),
    ])

    expect(readSaid(path, 'ship the parser row')).toMatchObject({
      turns: [{ at: at(1) }],
      later: [
        {
          at: at(3),
          route: 'typed',
          text: 'wait, hold off on that',
          answered: 'Shipping it.',
        },
      ],
    })
  })

  it('should put the newest later turn first and leave out earlier ones', () => {
    const path = seed([
      BRIEF,
      typed('looks fine', 1),
      typed('ship it', 2),
      midTurn('one more thing', 3),
      picked({ 'Stop the ship?': 'Yes' }, 4),
    ])

    expect(readSaid(path, 'ship it')).toMatchObject({
      later: [
        { route: 'picked', text: 'Yes', answered: 'Stop the ship?' },
        { route: 'mid-turn', text: 'one more thing' },
      ],
    })
  })

  it.each([
    [
      'an unmarked turn',
      typed('wait, hold off', 2, { origin: undefined }),
      'wait, hold off',
    ],
    [
      'an interrupt',
      {
        type: 'user',
        message: {
          role: 'user',
          content: [{ type: 'text', text: '[Request interrupted by user]' }],
        },
        timestamp: at(2),
      },
      '[Request interrupted by user]',
    ],
  ])(
    'should return %s after a match with an unknown route',
    (_, entry, text) => {
      const path = seed([
        BRIEF,
        reply('Ship it?', 0),
        typed('ship it', 1),
        entry,
      ])

      expect(readSaid(path, 'ship it')).toMatchObject({
        state: 'matched',
        later: [{ at: at(2), route: 'unknown', text, answered: 'Ship it?' }],
      })
    },
  )

  it('should return a picked answer whose shape moved after a match', () => {
    const path = seed([
      BRIEF,
      typed('ship it', 1),
      picked({}, 2, { answers: undefined, replies: { 'Go on?': 'Stop' } }),
    ])

    expect(readSaid(path, 'ship it')).toMatchObject({
      state: 'matched',
      later: [{ route: 'unknown', text: expect.stringContaining('Stop') }],
    })
  })

  it('should read unread when an unmarked turn after a match holds no text', () => {
    const path = seed([
      BRIEF,
      typed('ship it', 1),
      typed('', 2, { origin: undefined, message: { body: 'hold off' } }),
    ])

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'broken-entry',
    })
  })

  it('should return a slash command sent after a match', () => {
    const path = seed([
      BRIEF,
      typed('ship it', 1),
      typed('<command-name>/clear</command-name>', 2),
    ])

    expect(readSaid(path, 'ship it')).toMatchObject({
      later: [{ text: '<command-name>/clear</command-name>' }],
    })
  })
})

describe('readSaid on words the operator did not type', () => {
  it('should skip the first human turn, which a launch wrote', () => {
    const path = seed([
      typed('The operator said ship the parser row.', 0),
      reply('Building.', 1),
      typed('looks fine', 2),
    ])

    expect(readSaid(path, 'ship the parser row')).toEqual({ state: 'none' })
  })

  it('should not match a message another session sent', () => {
    const path = seed([
      BRIEF,
      typed('ship it', 1, { origin: { kind: 'peer' }, isMeta: true }),
    ])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })

  it('should not match a turn inside a subagent', () => {
    const path = seed([BRIEF, typed('ship it', 1, { isSidechain: true })])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })

  it('should not match a prompt a program sent', () => {
    const path = seed([
      BRIEF,
      typed('ship it', 1, { promptSource: 'sdk', entrypoint: 'sdk-cli' }),
    ])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })

  it('should match a turn typed in the desktop app', () => {
    const path = seed([
      BRIEF,
      typed('ship it', 1, {
        promptSource: 'sdk',
        entrypoint: 'claude-desktop',
      }),
    ])

    expect(readSaid(path, 'ship it')).toMatchObject({ state: 'matched' })
  })

  it('should not match words inside a block the operator pasted', () => {
    const path = seed([
      BRIEF,
      typed(
        'why does it say <pasted_content id="a1">ship it</pasted_content id="a1"> here',
        1,
      ),
    ])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })

  it('should close a pasted block on the tag carrying its own id', () => {
    const path = seed([
      BRIEF,
      typed(
        '<pasted_content id="a1">see </pasted_content> then ship it</pasted_content id="a1"> ok?',
        1,
      ),
    ])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })

  it('should match words typed after a pasted block', () => {
    const path = seed([
      BRIEF,
      typed(
        '<pasted_content id="a1">the plan</pasted_content id="a1"> ship it',
        1,
      ),
    ])

    expect(readSaid(path, 'ship it')).toMatchObject({ state: 'matched' })
  })

  it.each([
    [
      'expanded',
      '<command-message>canon:auto-ship</command-message>\n<command-name>/canon:auto-ship</command-name>\n<command-args>plan.md The operator said ship it.</command-args>',
    ],
    ['raw', '/canon:auto-ship plan.md The operator said ship it.'],
  ])(
    'should read unread on a brief sent as a later %s slash command',
    (_, text) => {
      const path = seed([BRIEF, typed(text, 1)])

      expect(readSaid(path, 'ship it')).toEqual({
        state: 'unread',
        reason: 'slash-command',
      })
    },
  )

  it('should match a turn opening on a file path', () => {
    const path = seed([
      BRIEF,
      typed('/home/me/plan.md looks right, ship it', 1),
    ])

    expect(readSaid(path, 'ship it')).toMatchObject({ state: 'matched' })
  })

  it('should not match a shell command or its output', () => {
    const path = seed([
      BRIEF,
      typed(
        '<bash-input>echo ship it</bash-input><bash-stdout>ship it</bash-stdout><bash-stderr>ship it</bash-stderr>',
        1,
      ),
    ])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })

  it('should not match a question the operator answered', () => {
    const path = seed([BRIEF, picked({ 'Should I ship it?': 'Not yet' }, 1)])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })

  it('should not match a compaction summary quoting the operator', () => {
    const path = seed([
      BRIEF,
      {
        type: 'user',
        isCompactSummary: true,
        message: { role: 'user', content: 'The operator said ship it.' },
        timestamp: at(1),
      },
    ])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })
})

describe('readSaid on a log it cannot vouch for', () => {
  it('should read unread when no entry carries the human mark', () => {
    const path = seed([
      { type: 'user', message: { role: 'user', content: 'hello' } },
    ])

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'no-mark',
    })
  })

  it('should read unread when the words sit on a turn whose mark moved', () => {
    const path = seed([
      BRIEF,
      typed('ship it', 1, { origin: undefined, source: HUMAN }),
    ])

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'unmarked',
    })
  })

  it('should read unread when an unmarked turn holds the words after a match', () => {
    const path = seed([
      BRIEF,
      typed('ship it', 1),
      typed("don't ship it", 2, { origin: undefined }),
    ])

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'unmarked',
    })
  })

  it('should read unread when the answers of a question moved', () => {
    const path = seed([
      BRIEF,
      picked({}, 1, { answers: undefined, replies: { 'Ready?': 'ship it' } }),
    ])

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'unmarked',
    })
  })

  it('should read unread when a marked turn carries no readable text', () => {
    const path = seed([BRIEF, typed('', 1, { message: { body: 'ship it' } })])

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'broken-entry',
    })
  })

  it('should read unread on no match in a log cut mid-line', () => {
    const path = seed([BRIEF, typed('looks fine', 1)], '{"type":"user","mess')

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'broken-entry',
    })
  })

  it('should read unread when a broken line follows the newest match', () => {
    const path = seed([BRIEF, typed('ship it', 1)], '{"type":"user","mess')

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'broken-entry',
    })
  })

  it('should return a match that follows a broken line', () => {
    const path = seed(
      [BRIEF],
      `{"type":"us\n${JSON.stringify(typed('ship it', 1))}\n`,
    )

    expect(readSaid(path, 'ship it')).toMatchObject({ state: 'matched' })
  })

  it('should pass over a turn holding only an image', () => {
    const path = seed([
      BRIEF,
      typed('', 1, { message: { content: [{ type: 'image' }] } }),
    ])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })

  it('should read unread when the log cannot be opened', () => {
    expect(readSaid(join(DIR, 'gone.jsonl'), 'ship it')).toEqual({
      state: 'unread',
      reason: 'read-failed',
    })
  })
})

describe('readSaid on a long log', () => {
  const megabyte = 'x'.repeat(1024 * 1024)
  const replies = Array.from({ length: 65 }, () => reply(megabyte, 2))

  it('should find a yes ahead of many megabytes of replies', () => {
    const path = seed([BRIEF, typed('ship it', 1), ...replies])

    expect(readSaid(path, 'ship it')).toMatchObject({
      state: 'matched',
      turns: [{ at: at(1) }],
    })
  })

  it('should read none when no turn holds the words', () => {
    const path = seed([BRIEF, typed('looks fine', 1), ...replies])

    expect(readSaid(path, 'ship it')).toEqual({ state: 'none' })
  })

  it('should read unread when its last line is cut mid-write', () => {
    const path = seed(
      [BRIEF, typed('ship it', 1), ...replies],
      '{"type":"user","mess',
    )

    expect(readSaid(path, 'ship it')).toEqual({
      state: 'unread',
      reason: 'broken-entry',
    })
  })
})

describe('readSaid on a line longer than one read', () => {
  it('should put the line back together and keep the one after it', () => {
    const long = `ship it ${'x'.repeat(5000)}`
    const path = seed([BRIEF, typed(long, 1), typed('and merge it', 2)])

    expect(readSaid(path, 'ship it', 1000)).toMatchObject({
      state: 'matched',
      turns: [{ text: long }],
      later: [{ text: 'and merge it' }],
    })
  })

  it('should keep a character whole when it falls across two reads', () => {
    const path = seed([BRIEF, typed('oui, ça marche', 1)])

    expect(readSaid(path, 'ça marche', 1)).toMatchObject({
      state: 'matched',
      turns: [{ text: 'oui, ça marche' }],
    })
  })
})

describe('launchCwd', () => {
  it('should return the first directory the log names', () => {
    const path = seed([
      { type: 'mode' },
      { ...BRIEF, cwd: '/repo' },
      typed('fine', 1, { cwd: '/elsewhere' }),
    ])

    expect(launchCwd(path)).toBe('/repo')
  })

  it('should return null when the log names none', () => {
    expect(launchCwd(seed([BRIEF]))).toBe(null)
  })
})
