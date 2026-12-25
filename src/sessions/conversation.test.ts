import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readConversation } from '@/sessions/conversation'

let DIR: string

beforeEach(() => {
  DIR = mkdtempSync(join(tmpdir(), 'canon-conversation-'))
})

afterEach(() => {
  rmSync(DIR, { recursive: true, force: true })
})

/** A stamp on one fixed day, so a case states order by minute alone. */
function at(minute: number): string {
  return `2026-12-23T10:${String(minute).padStart(2, '0')}:00.000Z`
}

function user(content: unknown, minute: number, extra: object = {}): object {
  return {
    type: 'user',
    origin: { kind: 'human' },
    promptSource: 'typed',
    message: { role: 'user', content },
    timestamp: at(minute),
    ...extra,
  }
}

function assistant(content: unknown, minute: number, extra = {}): object {
  return {
    type: 'assistant',
    message: { role: 'assistant', content },
    timestamp: at(minute),
    ...extra,
  }
}

function reply(text: string, minute: number): object {
  return assistant([{ type: 'text', text }], minute)
}

function summary(text: string, minute: number): object {
  return user(text, minute, { origin: undefined, isCompactSummary: true })
}

function boundary(uuids: unknown): object {
  return {
    type: 'system',
    subtype: 'compact_boundary',
    compactMetadata: { preservedMessages: { uuids } },
  }
}

function queued(prompt: unknown, kind: string, minute: number): object {
  return {
    type: 'attachment',
    attachment: {
      type: 'queued_command',
      prompt,
      origin: { kind },
      isMeta: kind === 'peer',
      timestamp: at(minute),
    },
  }
}

function picked(answers: unknown, minute: number, extra: object = {}): object {
  return user([{ type: 'tool_result', content: 'answered' }], minute, {
    origin: undefined,
    toolUseResult: { questions: [{ question: 'Which?' }], answers, ...extra },
  })
}

function seed(entries: readonly object[], tail = ''): string {
  const path = join(DIR, 'log.jsonl')
  const body = entries.map((entry) => `${JSON.stringify(entry)}\n`).join('')
  writeFileSync(path, body + tail)
  return path
}

/** What each turn says and who said it, for a case that is about neither date. */
function spoken(path: string, options = {}): unknown {
  const reading = readConversation(path, options)
  return reading.state === 'read'
    ? reading.turns.map(({ from, text }) => [from, text])
    : reading
}

describe('readConversation turns', () => {
  it('should return each side in order with its date', () => {
    const path = seed([user('Build the row', 1), reply('Built it.', 2)])

    expect(readConversation(path)).toEqual({
      state: 'read',
      compacted: false,
      cut: false,
      turns: [
        { at: at(1), from: 'operator', text: 'Build the row', question: null },
        { at: at(2), from: 'session', text: 'Built it.', question: null },
      ],
    })
  })

  it('should leave out tool use, tool output, and thinking', () => {
    const path = seed([
      user('Go', 1),
      assistant([{ type: 'thinking', thinking: 'secret plan' }], 2),
      assistant([{ type: 'tool_use', name: 'Bash', input: {} }], 3),
      user([{ type: 'tool_result', content: 'output' }], 4, {
        origin: undefined,
      }),
      reply('Done.', 5),
    ])

    expect(spoken(path)).toEqual([
      ['operator', 'Go'],
      ['session', 'Done.'],
    ])
  })

  it('should leave out subagent turns and task notices', () => {
    const path = seed([
      user('Go', 1),
      user('Look at the parser', 2, { isSidechain: true }),
      assistant([{ type: 'text', text: 'Subagent words' }], 3, {
        isSidechain: true,
      }),
      user('<task-notification>', 4, { origin: { kind: 'task-notification' } }),
      queued('<task-notification>', 'task-notification', 5),
    ])

    expect(spoken(path)).toEqual([['operator', 'Go']])
  })

  it('should leave out text the client injected', () => {
    const path = seed([
      user('Go', 1),
      user('Base directory for this skill', 2, {
        origin: undefined,
        isMeta: true,
      }),
    ])

    expect(spoken(path)).toEqual([['operator', 'Go']])
  })

  it("should leave out the client's own copy of a request", () => {
    const path = seed([
      user('Go', 1),
      {
        type: 'api-request-blob',
        message: { role: 'user', content: [{ type: 'text', text: 'Go' }] },
      },
    ])

    expect(spoken(path)).toEqual([['operator', 'Go']])
  })

  it('should mark a message from another session as one', () => {
    const path = seed([
      user('Go', 1),
      user('The review is posted', 2, {
        origin: { kind: 'peer' },
        isMeta: true,
      }),
      queued('Rebase first', 'peer', 3),
    ])

    expect(spoken(path)).toEqual([
      ['operator', 'Go'],
      ['other-session', 'The review is posted'],
      ['other-session', 'Rebase first'],
    ])
  })

  it('should return a message the operator sent mid-turn', () => {
    const path = seed([user('Go', 1), queued('Use the parser', 'human', 2)])

    expect(spoken(path)).toEqual([
      ['operator', 'Go'],
      ['operator', 'Use the parser'],
    ])
  })

  it('should mark a turn the log names no sender for as unknown', () => {
    const path = seed([
      user('Go', 1),
      user('[Request interrupted by user]', 2, { origin: undefined }),
    ])

    expect(spoken(path)).toEqual([
      ['operator', 'Go'],
      ['unknown', '[Request interrupted by user]'],
    ])
  })

  it('should never call a prompt a script sent the operator', () => {
    const path = seed([user('Rank these', 1, { promptSource: 'sdk' })])

    expect(spoken(path)).toEqual([['unknown', 'Rank these']])
  })

  it('should read a prompt typed in the desktop app as the operator', () => {
    const path = seed([
      user('Go', 1, { promptSource: 'sdk', entrypoint: 'claude-desktop' }),
    ])

    expect(spoken(path)).toEqual([['operator', 'Go']])
  })

  it('should show a slash command as it was typed', () => {
    const path = seed([
      user(
        '<command-message>canon:auto-ship</command-message>\n<command-name>/canon:auto-ship</command-name>\n<command-args>plan.md\nCarry on</command-args>',
        1,
      ),
    ])

    expect(spoken(path)).toEqual([
      ['operator', '/canon:auto-ship plan.md\nCarry on'],
    ])
  })

  it('should leave out what a shell command the operator ran printed', () => {
    const path = seed([
      user('<bash-input>bun test</bash-input>', 1, { origin: undefined }),
      user(
        '<bash-stdout>12 passed</bash-stdout><bash-stderr></bash-stderr>',
        2,
        { origin: undefined },
      ),
    ])

    expect(spoken(path)).toEqual([
      ['unknown', '<bash-input>bun test</bash-input>'],
    ])
  })

  it('should say a turn held an image', () => {
    const path = seed([user([{ type: 'image', source: {} }], 1)])

    expect(spoken(path)).toEqual([['operator', '[image]']])
  })
})

describe('readConversation picked answers', () => {
  it('should show each answer with its question and any note', () => {
    const path = seed([
      picked({ 'Which layer?': 'Unit', 'Which cases?': ['Empty', 'Long'] }, 1, {
        annotations: { 'Which layer?': { notes: 'for now' } },
      }),
    ])

    expect(readConversation(path)).toMatchObject({
      turns: [
        { from: 'operator', question: 'Which layer?', text: 'Unit\nfor now' },
        { from: 'operator', question: 'Which cases?', text: 'Empty, Long' },
      ],
    })
  })

  it.each([
    ['an answer in an unknown shape', { id: 4 }],
    ['a list holding a number', ['Empty', 4]],
    ['a list holding an object', ['Empty', { label: 'Long' }]],
  ])('should read %s as unread', (_, answer) => {
    const path = seed([user('Go', 1), picked({ 'Which?': answer }, 2)])

    expect(readConversation(path)).toEqual({
      state: 'unread',
      reason: 'unknown-entry',
    })
  })
})

describe('readConversation compaction', () => {
  const COMPACTED = [
    user('Old ask', 1),
    summary('First summary', 2),
    user('Middle ask', 3),
    summary('Second summary', 4),
    user('New ask', 5),
  ]

  it('should start at the last summary', () => {
    const path = seed(COMPACTED)

    expect(readConversation(path)).toMatchObject({
      compacted: true,
      cut: false,
      turns: [
        { from: 'summary', text: 'Second summary' },
        { from: 'operator', text: 'New ask' },
      ],
    })
  })

  it('should go back past it when asked for everything', () => {
    const path = seed(COMPACTED)

    expect(spoken(path, { all: true })).toEqual([
      ['operator', 'Old ask'],
      ['summary', 'First summary'],
      ['operator', 'Middle ask'],
      ['summary', 'Second summary'],
      ['operator', 'New ask'],
    ])
  })

  it('should keep the messages a compaction kept word for word', () => {
    const path = seed([
      user('Old ask', 1, { uuid: 'u1' }),
      user('Kept ask', 2, { uuid: 'u2' }),
      { ...reply('Kept reply', 3), uuid: 'u3' },
      boundary(['u2', 'u3']),
      summary('Summary', 4),
      user('New ask', 5, { uuid: 'u5' }),
    ])

    expect(spoken(path)).toEqual([
      ['summary', 'Summary'],
      ['operator', 'Kept ask'],
      ['session', 'Kept reply'],
      ['operator', 'New ask'],
    ])
  })

  it.each([[false], [true]])(
    'should show a kept message logged again once, with all as %s',
    (all) => {
      const kept = user('Kept ask', 1, { uuid: 'u1' })
      const path = seed([kept, boundary(['u1']), summary('Summary', 2), kept])

      expect(spoken(path, { all })).toHaveLength(2)
    },
  )

  it('should drop what an earlier compaction kept and the last did not', () => {
    const path = seed([
      user('Kept once', 1, { uuid: 'u1' }),
      boundary(['u1']),
      summary('First', 2),
      boundary([]),
      summary('Second', 3),
    ])

    expect(spoken(path)).toEqual([['summary', 'Second']])
  })

  it.each([
    ['a kept message in an unknown shape', ['u1'], user(42, 1, { uuid: 'u1' })],
    ['a kept list in an unknown shape', 'u1', user('Go', 1, { uuid: 'u1' })],
  ])('should read %s as unread', (_name, uuids, entry) => {
    const path = seed([entry, boundary(uuids), summary('Summary', 2)])

    expect(readConversation(path)).toEqual({
      state: 'unread',
      reason: 'unknown-entry',
    })
  })

  it('should ignore an unknown shape the last compaction left behind', () => {
    const path = seed([user(42, 1), summary('Summary', 2)])

    expect(spoken(path)).toEqual([['summary', 'Summary']])
  })
})

describe('readConversation length', () => {
  it('should keep a conversation exactly at the limit whole', () => {
    const path = seed([user('12345', 1), reply('67890', 2)])

    expect(readConversation(path, { maxChars: 10 })).toMatchObject({
      cut: false,
      turns: [{ text: '12345' }, { text: '67890' }],
    })
  })

  it('should drop the oldest turns past the limit and say so', () => {
    const path = seed([user('oldest', 1), reply('middle', 2), user('new', 3)])

    expect(readConversation(path, { maxChars: 10 })).toMatchObject({
      cut: true,
      turns: [{ text: 'middle' }, { text: 'new' }],
    })
  })

  it('should keep the summary when it drops the turns after it', () => {
    const path = seed([
      summary('sum', 1),
      user('a long old turn', 2),
      user('new', 3),
    ])

    expect(readConversation(path, { maxChars: 10 })).toMatchObject({
      cut: true,
      turns: [{ text: 'sum' }, { text: 'new' }],
    })
  })

  it('should keep the newest turn even when it alone is past the limit', () => {
    const path = seed([user('old', 1), user('far too long', 2)])

    expect(readConversation(path, { maxChars: 5 })).toMatchObject({
      cut: true,
      turns: [{ text: 'far too long' }],
    })
  })
})

describe('readConversation on a log it cannot vouch for', () => {
  it.each([
    ['content that is neither text nor blocks', user(42, 2)],
    ['a block of an unknown kind', assistant([{ type: 'hologram' }], 2)],
    ['a text block with no text', assistant([{ type: 'text' }], 2)],
    [
      'a message under an unknown entry type',
      {
        type: 'speech',
        uuid: 'a1',
        message: { role: 'user', content: 'hi' },
      },
    ],
  ])('should read %s as unread', (_name, entry) => {
    const path = seed([user('Go', 1), entry])

    expect(readConversation(path)).toEqual({
      state: 'unread',
      reason: 'unknown-entry',
    })
  })

  it('should read a broken line as unread', () => {
    const path = seed([user('Go', 1)], '{"type":"us\n{"type":"mode"}\n')

    expect(readConversation(path)).toEqual({
      state: 'unread',
      reason: 'broken-entry',
    })
  })

  it('should pass over a last line still being written', () => {
    const path = seed([user('Go', 1)], '{"type":"assist')

    expect(spoken(path)).toEqual([['operator', 'Go']])
  })

  it('should read a log holding no turn as unread rather than empty', () => {
    const path = seed([{ type: 'mode' }])

    expect(readConversation(path)).toEqual({
      state: 'unread',
      reason: 'no-turns',
    })
  })

  it('should read a log that cannot be opened as unread', () => {
    expect(readConversation(join(DIR, 'gone.jsonl'))).toEqual({
      state: 'unread',
      reason: 'read-failed',
    })
  })

  it('should read an entry longer than one chunk whole', () => {
    const long = 'é'.repeat(5000)
    const path = seed([user(long, 1), reply('Done.', 2)])

    expect(spoken(path, { chunkBytes: 1000 })).toEqual([
      ['operator', long],
      ['session', 'Done.'],
    ])
  })
})
