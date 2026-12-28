import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  checkPlan,
  type Finding,
  type FindingKind,
  type PathExists,
  recordsDir,
  validateRecords,
} from '@/records/validate'

let ROOT: string

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-records-context-'))
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

function kinds(findings: readonly Finding[]): FindingKind[] {
  return findings.map((found) => found.kind)
}

function plan(contextRead?: string): string {
  return [
    '# Feature: A standard owns the plan format',
    '',
    'One paragraph on what is being built.',
    '',
    '## Summary',
    '',
    '- The goal',
    '',
    ...(contextRead === undefined
      ? []
      : ['## Context read', '', contextRead, '']),
    '## Files to touch',
    '',
    '- `standards/plan.md`: the sections and the answer contract',
    '',
    '## Verification',
    '',
    '- The validator reports both sections: `bun test src/records`',
    '',
    '## Risks',
    '',
    'None identified.',
    '',
    '## Review focus',
    '',
    'None identified.',
    '',
    '## Questions',
    '',
    'None identified.',
    '',
  ].join('\n')
}

/** Checks a plan as a project carrying context entries, reading paths through `exists`. */
function checkInContextProject(body: string, exists: PathExists): Finding[] {
  return checkPlan(
    'feature-a-b.md',
    body,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    exists,
  )
}

const TREE = new Set([
  'canon',
  'canon/context/features/take.md',
  'docs',
  'docs/take.md',
])
const inTree: PathExists = (rel) => TREE.has(rel)

async function seedPlan(body: string): Promise<void> {
  const dir = recordsDir(ROOT, 'plans')
  mkdirSync(dir, { recursive: true })
  await writeFile(join(dir, 'feature-a-b.md'), body)
}

describe('checkPlan Context read', () => {
  it('should report a missing section where the project carries context entries', () => {
    const findings = checkInContextProject(plan(), inTree)

    expect(kinds(findings)).toEqual(['section-missing'])
    expect(findings[0].subject).toBe('## Context read')
  })

  it('should ask nothing of a plan where the project carries no context entries', () => {
    expect(checkPlan('feature-a-b.md', plan())).toEqual([])
  })

  it('should accept None identified in place of the entries', () => {
    expect(checkInContextProject(plan('None identified.'), inTree)).toEqual([])
  })

  it('should report a section holding neither an entry nor None identified', () => {
    const findings = checkInContextProject(plan('Read the take entry.'), inTree)

    expect(kinds(findings)).toEqual(['section-missing'])
    expect(findings[0].subject).toBe('## Context read')
  })

  it('should report a section whose bullets cite no entry', () => {
    const findings = checkInContextProject(
      plan('- the take entry settled the order'),
      inTree,
    )

    expect(kinds(findings)).toEqual(['section-missing'])
  })

  it('should report a cited entry that does not exist', () => {
    const findings = checkInContextProject(
      plan('- `canon/context/features/gone.md`: settled the refusal order'),
      inTree,
    )

    expect(kinds(findings)).toEqual(['context-unresolved'])
    expect(findings[0].subject).toBe('canon/context/features/gone.md')
  })

  it('should drop a heading anchor before testing the cited entry', () => {
    const findings = checkInContextProject(
      plan(
        '- `canon/context/features/take.md#begin-frame`: settled the timed list',
      ),
      inTree,
    )

    expect(findings).toEqual([])
  })

  it('should pass a cited docs page that exists', () => {
    const findings = checkInContextProject(
      plan('- `docs/take.md`: promises the frame order to a user'),
      inTree,
    )

    expect(findings).toEqual([])
  })
})

describe('validateRecords Context read', () => {
  it('should require the section where the project carries canon/context', async () => {
    mkdirSync(join(ROOT, 'canon', 'context'), { recursive: true })
    await seedPlan(plan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && kinds(outcome.findings)).toEqual(['section-missing'])
  })

  it('should require the section where the project carries .claude/context alone', async () => {
    mkdirSync(join(ROOT, '.claude', 'context'), { recursive: true })
    await seedPlan(plan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && kinds(outcome.findings)).toEqual(['section-missing'])
  })

  it('should resolve a cited entry against the root it validates', async () => {
    mkdirSync(join(ROOT, 'canon', 'context'), { recursive: true })
    await writeFile(join(ROOT, 'canon', 'context', 'take.md'), '# Take\n')
    await seedPlan(plan('- `canon/context/take.md`: settled the order'))

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && outcome.findings).toEqual([])
  })

  it('should ask nothing where the project carries no context folder', async () => {
    await seedPlan(plan())

    const outcome = await validateRecords(ROOT, 'plans')

    expect(outcome.ok && outcome.findings).toEqual([])
  })
})

describe('validateRecords unread pages', () => {
  const SESSION = 'planner-1'
  const PAGE = 'canon/context/take.md'
  const LINES = Array.from(
    { length: 20 },
    (_, at) =>
      `- Fact ${at + 1} about the take domain, long enough that a session shown it read the page`,
  )

  /** Lands a page, a plan listing it, and the guard's line naming the plan's writer. */
  async function seedWrittenPlan(
    listed = PAGE,
    writer = 'planner_1',
  ): Promise<void> {
    mkdirSync(join(ROOT, 'canon', 'context'), { recursive: true })
    await writeFile(join(ROOT, listed), LINES.join('\n'))
    await seedPlan(plan(`- \`${listed}\`: settled the order`))
    const ledger = join(ROOT, '.canon/tmp/hooks/plan-guard')
    mkdirSync(ledger, { recursive: true })
    await writeFile(
      join(ledger, 'decisions.log'),
      `<YYYY-MM-DD> pass ${writer} feature-a-b.md latest=2\n`,
    )
  }

  /** A transcript whose one tool result printed these lines. */
  async function showing(lines: readonly string[]): Promise<string> {
    const path = join(ROOT, 'session.jsonl')
    const content = [{ type: 'tool_result', content: lines.join('\n') }]
    await writeFile(
      path,
      `${JSON.stringify({ type: 'user', message: { content } })}\n`,
    )
    return path
  }

  async function unreadFor(id: string | null, transcript: string | null) {
    const outcome = await validateRecords(ROOT, 'plans', undefined, {
      id,
      transcript,
    })
    return outcome.ok ? outcome.unread : undefined
  }

  it('should name a page shown under a tenth, with its count', async () => {
    await seedWrittenPlan()

    const unread = await unreadFor(SESSION, await showing(LINES.slice(0, 1)))

    expect(unread).toMatchObject([
      { kind: 'context-unread', record: 'feature-a-b.md', subject: PAGE },
    ])
    expect(unread?.[0].message).toContain('1 of the 20 lines')
  })

  it('should pass a page shown exactly a tenth', async () => {
    await seedWrittenPlan()

    expect(await unreadFor(SESSION, await showing(LINES.slice(0, 2)))).toEqual(
      [],
    )
  })

  it('should skip an index page CLAUDE.md loads', async () => {
    const index = 'canon/context/index.md'
    await seedWrittenPlan(index)
    await writeFile(join(ROOT, 'CLAUDE.md'), `# App\n\n@${index}\n`)

    expect(await unreadFor(SESSION, await showing([]))).toEqual([])
  })

  it.each([
    ['no session id', null, 'planner_1', 'nothing names'],
    ['another writer', SESSION, 'planner_2', 'another session wrote'],
    ['no logged writer', SESSION, '', 'logged no session'],
    ['no transcript', SESSION, 'planner_1', 'no transcript'],
  ])(
    'should say it compared nothing with %s',
    async (_, id, writer, reason) => {
      await seedWrittenPlan(PAGE, writer)

      const unread = await unreadFor(id, null)

      expect(unread).toMatchObject([{ kind: 'context-uncompared' }])
      expect(unread?.[0].message).toContain(reason)
    },
  )

  it('should say it compared nothing with a transcript that will not open', async () => {
    await seedWrittenPlan()

    const unread = await unreadFor(SESSION, join(ROOT, 'absent.jsonl'))

    expect(unread).toMatchObject([{ kind: 'context-uncompared' }])
    expect(unread?.[0].message).toContain('did not read')
  })

  it('should say nothing for a plan listing no page', async () => {
    await seedPlan(plan('None identified.'))

    expect(await unreadFor(null, null)).toEqual([])
  })
})
