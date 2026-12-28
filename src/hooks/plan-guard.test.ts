import { execa } from 'execa'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'
import {
  judgePlanWrite,
  type PlanGuardDeps,
  type PlanGuardVerdict,
  readTranscriptLines,
  sessionKey,
  type TranscriptLine,
  writeTargets,
} from '@/hooks/plan-guard'

// The line shapes the guard reads an invocation from, pinned because the transcript format is Claude Code's.
const skillCall = (skill: string, args?: string): string =>
  JSON.stringify({
    message: {
      content: [
        {
          input: args === undefined ? { skill } : { args, skill },
          name: 'Skill',
          type: 'tool_use',
        },
      ],
    },
    type: 'assistant',
  })
const slashCommand = (skill: string, args = ''): string =>
  JSON.stringify({
    message: {
      content: `<command-name>/${skill}</command-name>${args === '' ? '' : `\n<command-args>${args}</command-args>`}`,
    },
    type: 'user',
  })
const SKILL_CALL = skillCall('canon:plan-change')
const NAMING_CALL = skillCall(
  'canon:plan-change',
  '.canon/plans/feature-a.md, `.canon/plans/feature-b.md` and .canon/plans/feature-c.md.',
)
// A tool call naming no plan skill reads as today's format with no invocation, not an unread one.
const OTHER_CALL = JSON.stringify({
  message: {
    content: [{ input: { command: 'ls' }, name: 'Bash', type: 'tool_use' }],
  },
  type: 'assistant',
})
const readCall = (path: string, timestamp?: string): string =>
  JSON.stringify({
    message: {
      content: [{ input: { file_path: path }, name: 'Read', type: 'tool_use' }],
    },
    ...(timestamp === undefined ? {} : { timestamp }),
    type: 'assistant',
  })

const NOW = new Date('2026-12-12T10:00:00.000Z')
const SESSION = 'plan-guard-session'
const KEY = 'plan_guard_session'
const OWNER_AT = '2026-11-23T10:00:20Z'

let fixture: string
let count = 0

beforeAll(() => {
  fixture = mkdtempSync(join(tmpdir(), 'plan-guard-'))
})

afterAll(() => {
  rmSync(fixture, { force: true, recursive: true })
})

interface Project {
  readonly root: string
  readonly transcript: string
}

/** A main root holding one existing plan and a transcript opening on a tool call. */
const planProject = (transcript = ''): Project => {
  count++
  const root = join(fixture, `project-${count}`)
  mkdirSync(join(root, '.canon/plans'), { recursive: true })
  writeFileSync(join(root, '.canon/plans/feature-old.md'), '# Old\n')
  const path = join(root, 'transcript.jsonl')
  writeFileSync(path, `${OTHER_CALL}\n${transcript}`)
  return { root, transcript: path }
}

const depsFor = (
  project: Project,
  overrides: Partial<PlanGuardDeps> = {},
): PlanGuardDeps => ({
  cwd: project.root,
  now: () => NOW,
  readTranscript: readTranscriptLines,
  root: project.root,
  wait: () => Promise.resolve(),
  ...overrides,
})

const bash = (
  project: Project,
  command: string,
  session = SESSION,
): Record<string, unknown> => ({
  session_id: session,
  tool_input: { command },
  tool_name: 'Bash',
  transcript_path: project.transcript,
})

const judge = (
  project: Project,
  payload: Record<string, unknown>,
  overrides: Partial<PlanGuardDeps> = {},
): Promise<PlanGuardVerdict> =>
  judgePlanWrite(payload, depsFor(project, overrides))

const heredoc = (path: string): string => `cat > ${path} <<'EOF'\n# Plan\nEOF`

/** Judges each plan's write and lands its file, as the harness does on a pass. */
const landPlans = async (
  project: Project,
  ...plans: readonly string[]
): Promise<void> => {
  for (const plan of plans) {
    await judge(project, bash(project, heredoc(`.canon/plans/${plan}`)))
    writeFileSync(join(project.root, '.canon/plans', plan), '# Plan\n')
  }
}

const logLines = (root: string): string[] => {
  const log = join(root, '.canon/tmp/hooks/plan-guard/decisions.log')
  return existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n') : []
}

// The owner is read off the decision log, so a case seeds the line a planner's licensed write leaves.
const ownedBy = (
  project: Project,
  owner = 'planner_a',
  plan = 'feature-old.md',
): void => {
  const dir = join(project.root, '.canon/tmp/hooks/plan-guard')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'decisions.log'),
    `${OWNER_AT} pass ${owner} ${plan} latest=2 spent=0 spent_plan=- lines=2\n`,
  )
}
const oldPlan = (project: Project): string =>
  join(project.root, '.canon/plans/feature-old.md')

describe('writeTargets', () => {
  it.each([
    ['a redirect', 'echo x > a.md', ['a.md']],
    ['an append', 'echo x >> a.md', ['a.md']],
    ['a clobber redirect', 'echo x >| a.md', ['a.md']],
    ['a tee with a flag', 'echo x | tee -a a.md b.md', ['a.md', 'b.md']],
    ['a cp target', 'cp -r src.md dest.md', ['dest.md']],
    ['a heredoc target', "cat > a.md <<'EOF'\nbody > b.md\nEOF", ['a.md']],
    [
      'a dashed heredoc',
      'cat > a.md <<-EOF\nx > b.md\n\tEOF\necho y > c.md',
      ['a.md', 'c.md'],
    ],
    ['a quoted target', 'echo x > "a b.md"', ['a b.md']],
    ['a command after a wrapper', 'sudo tee a.md', ['a.md']],
  ])('should find %s', (_, command, expected) => {
    expect(writeTargets(command)).toEqual(expected)
  })

  it.each([
    ['a read', 'cat .canon/plans/a.md'],
    ['a move', 'mv a.md b.md'],
    ['a redirect inside quotes', 'git commit -m "write > a.md"'],
    ['a descriptor duplication', 'ls 2>&1'],
  ])('should find no write in %s', (_, command) => {
    expect(writeTargets(command)).toEqual([])
  })
})

describe('sessionKey', () => {
  it('should replace every byte outside letters and digits', () => {
    expect(sessionKey('ab-12.é')).toBe('ab_12___')
  })
})

describe('judgePlanWrite on a new plan', () => {
  it.each([
    ['a heredoc', heredoc('.canon/plans/feature-new.md')],
    ['a tee', 'echo x | tee -a .canon/plans/feature-new.md'],
    ['a cp', 'cp /tmp/draft.md .canon/plans/feature-new.md'],
    [
      'a heredoc onto a main-root variable',
      heredoc('"$root/.canon/plans/feature-new.md"'),
    ],
  ])(
    'should block one written by %s with no invocation',
    async (_, command) => {
      const project = planProject()

      const verdict = await judge(project, bash(project, command))

      expect(verdict.code).toBe(2)
      expect(verdict.message).toContain('.canon/plans/feature-new.md')
      expect(verdict.message).toContain('Invoke the canon:plan-change skill')
    },
  )

  it('should block a Write creating one with no invocation', async () => {
    const project = planProject()

    const verdict = await judge(project, {
      session_id: SESSION,
      tool_input: {
        file_path: join(project.root, '.canon/plans/feature-new.md'),
      },
      tool_name: 'Write',
      transcript_path: project.transcript,
    })

    expect(verdict.code).toBe(2)
  })

  it.each([
    ['a Skill tool call', SKILL_CALL],
    ['a typed slash command', slashCommand('canon:plan-change')],
    ['a Skill tool call under the old name', skillCall('canon:plan-feature')], // canon-keep-retired
    [
      'a typed slash command under the old name',
      slashCommand('canon:plan-feature'),
    ], // canon-keep-retired
  ])('should pass one after %s', async (_, line) => {
    const project = planProject(`${line}\n`)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-new.md')),
    )

    expect(verdict).toEqual({ code: 0 })
  })

  it('should block a second new plan on one invocation', async () => {
    const project = planProject(`${SKILL_CALL}\n`)
    await judge(project, bash(project, heredoc('.canon/plans/feature-a.md')))

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-b.md')),
    )

    expect(verdict.code).toBe(2)
    expect(verdict.message).toContain('at transcript line 2')
    expect(verdict.message).toContain('spent on .canon/plans/feature-a.md')
    expect(verdict.message).toContain('once per new plan')
  })

  it('should name no invocation line for a write sent before any invocation', async () => {
    const project = planProject()

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-new.md')),
    )

    expect(verdict.message).toContain('has not invoked canon:plan-change')
    expect(verdict.message).not.toContain('transcript line')
  })

  it('should pass the second new plan once a second invocation follows', async () => {
    const project = planProject(`${SKILL_CALL}\n`)
    await judge(project, bash(project, heredoc('.canon/plans/feature-a.md')))
    appendFileSync(project.transcript, `${SKILL_CALL}\n`)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-b.md')),
    )

    expect(verdict.code).toBe(0)
  })

  it('should pass the third of three plans one call names', async () => {
    const project = planProject(`${NAMING_CALL}\n`)
    await landPlans(project, 'feature-a.md', 'feature-b.md')

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-c.md')),
    )

    expect(verdict).toEqual({ code: 0 })
  })

  it('should pass the plans a typed command names on its arguments', async () => {
    const project = planProject(
      `${slashCommand('canon:plan-change', '.canon/plans/feature-a.md feature-b.md')}\n`,
    )
    await landPlans(project, 'feature-a.md')

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-b.md')),
    )

    expect(verdict.code).toBe(0)
  })

  it('should block a fourth plan the naming call leaves out once the three have landed', async () => {
    const project = planProject(`${NAMING_CALL}\n`)
    await landPlans(project, 'feature-a.md', 'feature-b.md', 'feature-c.md')

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-d.md')),
    )

    expect(verdict.code).toBe(2)
    expect(verdict.message).toContain(
      'at transcript line 2, names feature-a.md, feature-b.md, feature-c.md and not this plan',
    )
  })

  it('should license one new plan on a call citing only a plan already there', async () => {
    const project = planProject(
      `${skillCall('canon:plan-change', 'Follow .canon/plans/feature-old.md')}\n`,
    )
    const first = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-a.md')),
    )

    const second = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-b.md')),
    )

    expect([first.code, second.code]).toEqual([0, 2])
  })

  it('should license one new plan on a later call citing a plan this session wrote before it', async () => {
    const project = planProject(`${NAMING_CALL}\n`)
    await landPlans(project, 'feature-a.md')
    const later = {
      ...JSON.parse(skillCall('canon:plan-change', 'After feature-a.md')),
      timestamp: '2026-12-12T11:00:00.000Z',
    }
    appendFileSync(project.transcript, `${JSON.stringify(later)}\n`)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-d.md')),
    )

    expect(verdict.code).toBe(0)
  })

  // A PreToolUse pass is not a landed write, so a retry reaches the guard twice for one plan.
  it('should pass a second write onto the plan an invocation already licensed', async () => {
    const project = planProject(`${SKILL_CALL}\n`)
    await judge(project, bash(project, heredoc('.canon/plans/feature-a.md')))

    const verdict = await judge(
      project,
      bash(project, "printf '%s\\n' '# Plan' > .canon/plans/feature-a.md"),
    )

    expect(verdict.code).toBe(0)
  })

  it('should pass the main-root cp after a worktree Write of the same plan', async () => {
    const project = planProject(`${SKILL_CALL}\n`)
    await judge(project, {
      session_id: SESSION,
      tool_input: {
        file_path: join(fixture, 'elsewhere/.canon/plans/feature-a.md'),
      },
      tool_name: 'Write',
      transcript_path: project.transcript,
    })

    const verdict = await judge(
      project,
      bash(
        project,
        'cp /wt/.canon/plans/feature-a.md .canon/plans/feature-a.md',
      ),
    )

    expect(verdict.code).toBe(0)
  })

  it.each([
    [
      'an auto-ship Skill call',
      skillCall('canon:auto-ship', '.canon/plans/feature-new.md'),
    ],
    [
      'a typed auto-ship command',
      slashCommand(
        'auto-ship',
        '.canon/plans/feature-new.md\nWrite the plan below verbatim',
      ),
    ],
  ])(
    'should pass the plan %s names with no plan-change invocation',
    async (_, line) => {
      const project = planProject(`${line}\n`)

      const verdict = await judge(
        project,
        bash(project, heredoc('.canon/plans/feature-new.md')),
      )

      expect(verdict.code).toBe(0)
    },
  )

  it('should block a plan other than the one auto-ship names', async () => {
    const project = planProject(
      `${skillCall('canon:auto-ship', '.canon/plans/feature-new.md')}\n`,
    )

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-other.md')),
    )

    expect(verdict.code).toBe(2)
  })

  // The bash copy matched launches line by line, so a plan named past the first line never licensed.
  it('should block a plan an auto-ship call names only past its first line', async () => {
    const project = planProject(
      `${skillCall('canon:auto-ship', 'Build it\n.canon/plans/feature-new.md')}\n`,
    )

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-new.md')),
    )

    expect(verdict.code).toBe(2)
  })
})

describe('judgePlanWrite on writes it never judges', () => {
  it.each([
    [
      'a heredoc overwrite of an existing plan',
      heredoc('.canon/plans/feature-old.md'),
    ],
    ['a read of an existing plan', 'cat .canon/plans/feature-old.md'],
    [
      'an archive move',
      'mv .canon/plans/feature-old.md .canon/plans/archive/feature-old.md',
    ],
    [
      'a write under the archive',
      heredoc('.canon/plans/archive/feature-new.md'),
    ],
    [
      'a verb naming a new plan',
      'canon tasks plan-link .canon/plans/feature-new.md',
    ],
    [
      'a heredoc body quoting a plan path',
      "cat > notes.md <<'EOF'\nsee > .canon/plans/feature-new.md\nEOF",
    ],
    [
      'a redirect inside a quoted argument',
      'git commit -m "write > .canon/plans/feature-new.md"',
    ],
    ['a plan path built from a variable', 'echo x > "$dir/feature-new.md"'],
  ])('should pass %s with no invocation', async (_, command) => {
    const project = planProject()

    const verdict = await judge(project, bash(project, command))

    expect(verdict).toEqual({ code: 0 })
    expect(logLines(project.root)).toEqual([])
  })

  it('should pass an Edit of an existing plan with no invocation', async () => {
    const project = planProject()

    const verdict = await judge(project, {
      session_id: SESSION,
      tool_input: { file_path: oldPlan(project) },
      tool_name: 'Edit',
      transcript_path: project.transcript,
    })

    expect(verdict.code).toBe(0)
  })

  it.each([
    ['no session id', { session_id: undefined }],
    ['no transcript path', { transcript_path: undefined }],
    ['an unreadable transcript', { transcript_path: '/nowhere/t.jsonl' }],
  ])('should fail open on %s', async (_, override) => {
    const project = planProject()

    const verdict = await judge(project, {
      ...bash(project, heredoc('.canon/plans/feature-new.md')),
      ...override,
    })

    expect(verdict.code).toBe(0)
  })
})

// The suspected cause of a wrong refusal is a transcript not yet holding a fresh invocation.
describe('judgePlanWrite retry before a refusal', () => {
  const lagging = (project: Project, line: string) => {
    const waits: number[] = []
    return {
      wait: (ms: number): Promise<void> => {
        waits.push(ms)
        appendFileSync(project.transcript, `${line}\n`)
        return Promise.resolve()
      },
      waits,
    }
  }

  it('should pass a write whose invocation lands during the wait', async () => {
    const project = planProject()
    const lag = lagging(project, SKILL_CALL)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-a.md')),
      { wait: lag.wait },
    )

    expect(verdict.code).toBe(0)
    expect(lag.waits).toEqual([1000])
  })

  it('should spend an invocation the retry found on this plan', async () => {
    const project = planProject()
    const lag = lagging(project, SKILL_CALL)
    await judge(project, bash(project, heredoc('.canon/plans/feature-a.md')), {
      wait: lag.wait,
    })

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-b.md')),
    )

    expect(verdict.message).toContain('spent on .canon/plans/feature-a.md')
  })

  it('should still refuse when the retry finds no invocation', async () => {
    const project = planProject()
    const lag = lagging(project, OTHER_CALL)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-a.md')),
      { wait: lag.wait },
    )

    expect(verdict.code).toBe(2)
    expect(lag.waits).toEqual([1000])
  })

  it.each([
    ['a first read that passes', `${SKILL_CALL}\n`, {}],
    ['an unreadable transcript', '', { transcript_path: '/nowhere/t.jsonl' }],
  ])('should not wait on %s', async (_, transcript, override) => {
    const project = planProject(transcript)
    const lag = lagging(project, SKILL_CALL)

    await judge(
      project,
      { ...bash(project, heredoc('.canon/plans/feature-a.md')), ...override },
      { wait: lag.wait },
    )

    expect(lag.waits).toEqual([])
  })
})

describe("judgePlanWrite on another session's plan", () => {
  it('should refuse an unread heredoc onto a plan another session licensed', async () => {
    const project = planProject()
    ownedBy(project)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(2)
    expect(verdict.message).toContain('planner_a')
    expect(verdict.message).toContain(OWNER_AT)
    expect(verdict.message).toContain('Read the plan')
  })

  it.each([
    ['at the owner time', '2026-11-23T10:00:20.000Z'],
    ['after the owner time', '2026-11-23T10:05:00.512Z'],
  ])('should pass once this session read the plan %s', async (_, stamp) => {
    const project = planProject()
    writeFileSync(
      project.transcript,
      `${OTHER_CALL}\n${readCall(oldPlan(project), stamp)}\n`,
    )
    ownedBy(project)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict).toEqual({ code: 0 })
  })

  it.each([
    ['before the owner time', '2026-11-23T10:00:00.000Z'],
    ['with no timestamp', undefined],
  ])('should refuse a read stamped %s', async (_, stamp) => {
    const project = planProject()
    writeFileSync(
      project.transcript,
      `${OTHER_CALL}\n${readCall(oldPlan(project), stamp)}\n`,
    )
    ownedBy(project)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(2)
  })

  it('should refuse when the read names a different plan', async () => {
    const project = planProject()
    writeFileSync(
      project.transcript,
      `${OTHER_CALL}\n${readCall(join(project.root, '.canon/plans/feature-x.md'), '2026-11-23T11:00:00.000Z')}\n`,
    )
    ownedBy(project)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(2)
  })

  it('should pass the owner rewriting its own plan with no read', async () => {
    const project = planProject()
    ownedBy(project, KEY)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(0)
  })

  it('should judge ownership by the last pass line naming the plan', async () => {
    const project = planProject()
    ownedBy(project)
    appendFileSync(
      join(project.root, '.canon/tmp/hooks/plan-guard/decisions.log'),
      `2026-11-23T10:01:00Z pass ${KEY} feature-old.md latest=4 spent=2 spent_plan=- lines=4\n2026-11-23T10:02:00Z amend planner_a feature-old.md owner=${KEY} owned_at=2026-11-23T10:01:00Z\n`,
    )

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(0)
  })

  it.each([
    ['no pass line names it', 'feature-other.md', OWNER_AT],
    ['the owner time is malformed', 'feature-old.md', '2026-11-23'],
  ])('should pass an existing plan when %s', async (_, plan, at) => {
    const project = planProject()
    const dir = join(project.root, '.canon/tmp/hooks/plan-guard')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'decisions.log'),
      `${at} pass planner_a ${plan} latest=2\n`,
    )

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(0)
  })

  it('should pass the main-root cp onto a plan this session licensed', async () => {
    const project = planProject()
    ownedBy(project, KEY)

    const verdict = await judge(
      project,
      bash(
        project,
        'cp /wt/.canon/plans/feature-old.md .canon/plans/feature-old.md',
      ),
    )

    expect(verdict.code).toBe(0)
  })

  it.each([
    [
      'an absolute main-root path',
      (root: string) => heredoc(join(root, '.canon/plans/feature-old.md')),
    ],
    [
      'a main-root variable',
      () => heredoc('"$root/.canon/plans/feature-old.md"'),
    ],
  ])('should refuse an unread write naming %s', async (_, command) => {
    const project = planProject()
    ownedBy(project)

    const verdict = await judge(project, bash(project, command(project.root)))

    expect(verdict.code).toBe(2)
  })

  it('should pass a cp reading the owned plan as its source', async () => {
    const project = planProject()
    ownedBy(project)

    const verdict = await judge(
      project,
      bash(project, 'cp .canon/plans/feature-old.md notes.md'),
    )

    expect(verdict.code).toBe(0)
  })

  it('should pass a write onto the same plan name in another plans folder', async () => {
    const project = planProject()
    ownedBy(project)
    const other = join(fixture, `other-${count}`)
    mkdirSync(join(other, '.canon/plans'), { recursive: true })
    writeFileSync(join(other, '.canon/plans/feature-old.md'), '# Other\n')

    const verdict = await judge(
      project,
      bash(project, heredoc(join(other, '.canon/plans/feature-old.md'))),
    )

    expect(verdict.code).toBe(0)
  })

  it('should refuse after a read of a same-named plan outside the main root', async () => {
    const project = planProject()
    const copy = join(project.root, '.claude/worktrees/wt/.canon/plans')
    mkdirSync(copy, { recursive: true })
    writeFileSync(join(copy, 'feature-old.md'), '# Copy\n')
    writeFileSync(
      project.transcript,
      `${OTHER_CALL}\n${readCall(join(copy, 'feature-old.md'), '2026-11-23T11:00:00.000Z')}\n`,
    )
    ownedBy(project)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(2)
  })

  it('should pass after a read through a symlinked main root', async () => {
    const project = planProject()
    const link = join(fixture, `link-${count}`)
    symlinkSync(project.root, link)
    writeFileSync(
      project.transcript,
      `${OTHER_CALL}\n${readCall(join(link, '.canon/plans/feature-old.md'), '2026-11-23T11:00:00.000Z')}\n`,
    )
    ownedBy(project)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(0)
  })

  it('should pass an owned plan when no line parses as a tool call', async () => {
    const project = planProject()
    writeFileSync(project.transcript, '')
    ownedBy(project)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(0)
  })

  it('should fail open on an unreadable decision log', async () => {
    const project = planProject()
    mkdirSync(join(project.root, '.canon/tmp/hooks/plan-guard/decisions.log'), {
      recursive: true,
    })

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-old.md')),
    )

    expect(verdict.code).toBe(0)
  })
})

describe('judgePlanWrite transcript format', () => {
  // The Skill call the guard reads, moved under a key Claude Code might rename it to.
  const RESHAPED_CALL = JSON.stringify({
    message: {
      content: [
        {
          input: { skill: 'canon:plan-change' },
          name: 'Skill',
          type: 'tool_call',
        },
      ],
    },
    type: 'assistant',
  })

  it('should pass a new plan when no line parses as a tool call', async () => {
    const project = planProject()
    writeFileSync(project.transcript, `${RESHAPED_CALL}\nnot json "tool_use"\n`)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-new.md')),
    )

    expect(verdict).toEqual({ code: 0 })
    expect(logLines(project.root)[0]).toContain(` unread ${KEY} feature-new.md`)
  })

  it('should still block a new plan when tool calls parse but none invokes the skill', async () => {
    const project = planProject(`${OTHER_CALL}\n`)

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-new.md')),
    )

    expect(verdict.code).toBe(2)
  })
})

describe('judgePlanWrite decision log', () => {
  it('should log a pass with the time, the session key, and the numbers it was judged on', async () => {
    const project = planProject(`${SKILL_CALL}\n`)

    await judge(project, bash(project, heredoc('.canon/plans/feature-a.md')))

    expect(logLines(project.root)).toEqual([
      `2026-12-12T10:00:00Z pass ${KEY} feature-a.md latest=2 spent=0 spent_plan=- lines=2`,
    ])
  })

  it('should log both reads of a refusal that retried', async () => {
    const project = planProject(`${SKILL_CALL}\n`)
    await judge(project, bash(project, heredoc('.canon/plans/feature-a.md')))

    await judge(project, bash(project, heredoc('.canon/plans/feature-b.md')))

    expect(logLines(project.root)[1]).toBe(
      `2026-12-12T10:00:00Z block ${KEY} feature-b.md latest=2 spent=2 spent_plan=feature-a.md lines=2 retry_latest=2 retry_lines=2`,
    )
  })

  it('should log block-owned with the owner and its time', async () => {
    const project = planProject()
    ownedBy(project)

    await judge(project, bash(project, heredoc('.canon/plans/feature-old.md')))

    expect(logLines(project.root)[1]).toBe(
      `2026-12-12T10:00:00Z block-owned ${KEY} feature-old.md owner=planner_a owned_at=${OWNER_AT} read_at=-`,
    )
  })

  it('should log amend with the second the plan was read', async () => {
    const project = planProject()
    writeFileSync(
      project.transcript,
      `${OTHER_CALL}\n${readCall(oldPlan(project), '2026-11-23T10:01:00.000Z')}\n`,
    )
    ownedBy(project)

    await judge(project, bash(project, heredoc('.canon/plans/feature-old.md')))

    expect(logLines(project.root)[1]).toBe(
      `2026-12-12T10:00:00Z amend ${KEY} feature-old.md owner=planner_a owned_at=${OWNER_AT} read_at=2026-11-23T10:01:00`,
    )
  })

  it.each([
    ['a pass', `${SKILL_CALL}\n`, 0],
    ['a block', '', 2],
  ])(
    'should still decide %s when the log folder cannot be created',
    async (_, transcript, code) => {
      const project = planProject(transcript)
      writeFileSync(join(project.root, '.canon/tmp'), 'not a folder')

      const verdict = await judge(
        project,
        bash(project, heredoc('.canon/plans/feature-a.md')),
      )

      expect(verdict.code).toBe(code)
    },
  )
})

describe('readTranscriptLines', () => {
  it('should number lines from one and count newlines as wc does', () => {
    const path = join(fixture, `lines-${++count}.jsonl`)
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
    const path = join(fixture, `lines-${++count}.jsonl`)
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

// A target seeded before the verb keeps the bash copy, and both copies share one log and one marker,
// so each must read what the other wrote. The bash side runs the script as targets hold it.
describe('interop with the bash copy', () => {
  const script = join(import.meta.dirname, 'fixtures/plan-guard-bash.sh')

  const runBash = (project: Project, payload: Record<string, unknown>) => {
    const bin = join(fixture, 'bin-instant-sleep')
    if (!existsSync(bin)) {
      mkdirSync(bin)
      writeFileSync(join(bin, 'sleep'), '#!/usr/bin/env bash\nexit 0\n')
      chmodSync(join(bin, 'sleep'), 0o755)
    }
    return spawnSync('bash', [script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: project.root,
        PATH: [bin, process.env.PATH ?? ''].join(delimiter),
      },
      input: JSON.stringify({ cwd: project.root, ...payload }),
    })
  }

  it("should read a pass line the bash copy wrote as the plan's owner", async () => {
    const project = planProject(`${SKILL_CALL}\n`)
    const licensed = runBash(
      project,
      bash(project, heredoc('.canon/plans/feature-a.md'), 'planner-a'),
    )
    writeFileSync(join(project.root, '.canon/plans/feature-a.md'), '# A\n')

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-a.md')),
    )

    expect(licensed.status).toBe(0)
    expect(verdict.code).toBe(2)
    expect(verdict.message).toContain('Session planner_a licensed')
  })

  it('should leave a pass line the bash copy reads as the owner', async () => {
    const project = planProject(`${SKILL_CALL}\n`)
    await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-a.md'), 'planner-a'),
    )
    writeFileSync(join(project.root, '.canon/plans/feature-a.md'), '# A\n')

    const refused = runBash(
      project,
      bash(project, heredoc('.canon/plans/feature-a.md')),
    )

    expect(refused.status).toBe(2)
    expect(refused.stderr).toContain('Session planner_a licensed')
  })

  it('should read a marker the bash copy spent', async () => {
    const project = planProject(`${SKILL_CALL}\n`)
    runBash(project, bash(project, heredoc('.canon/plans/feature-a.md')))

    const verdict = await judge(
      project,
      bash(project, heredoc('.canon/plans/feature-b.md')),
    )

    expect(verdict.message).toContain('spent on .canon/plans/feature-a.md')
  })

  it('should leave a marker the bash copy reads as spent', async () => {
    const project = planProject(`${SKILL_CALL}\n`)
    await judge(project, bash(project, heredoc('.canon/plans/feature-a.md')))

    const refused = runBash(
      project,
      bash(project, heredoc('.canon/plans/feature-b.md')),
    )

    expect(refused.status).toBe(2)
    expect(refused.stderr).toContain('spent on .canon/plans/feature-a.md')
  })
})

// The verb resolves the main root from the payload's cwd, so a session in a linked worktree logs where its
// planner's session does.
describe('canon hooks plan-guard', () => {
  const CLI = join(import.meta.dirname, '../cli.ts')
  let main: string
  let linked: string

  const git = (cwd: string, ...args: string[]) =>
    execa('git', ['-C', cwd, ...args], { env: gitEnv(), extendEnv: false })

  const verb = (input: string) =>
    execa('bun', [CLI, 'hooks', 'plan-guard'], { input, reject: false })

  beforeAll(async () => {
    const base = realpathSync(mkdtempSync(join(fixture, 'verb-')))
    main = join(base, 'main')
    linked = join(base, 'linked')
    mkdirSync(main)
    await git(main, 'init', '-q', '-b', 'main')
    await git(
      main,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'init',
    )
    await git(main, 'worktree', 'add', '-q', '-b', 'feat/x', linked)
    mkdirSync(join(main, '.canon/plans'), { recursive: true })
  })

  const payload = (transcript: string, plan: string): string => {
    const path = join(main, `${plan}.jsonl`)
    writeFileSync(path, `${OTHER_CALL}\n${transcript}`)
    return JSON.stringify({
      cwd: linked,
      session_id: SESSION,
      tool_input: { command: heredoc(`"$root/.canon/plans/${plan}.md"`) },
      tool_name: 'Bash',
      transcript_path: path,
    })
  }

  it('should pass a licensed plan and log it at the main root', async () => {
    const result = await verb(payload(`${SKILL_CALL}\n`, 'feature-a'))

    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    expect(logLines(main)[0]).toContain(` pass ${KEY} feature-a.md `)
  })

  it('should exit 2 with the reason on stderr for an unlicensed plan', async () => {
    const result = await verb(payload('', 'feature-b'))

    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('Invoke the canon:plan-change skill')
  })

  it('should exit 1 with a reason on a payload that does not parse', async () => {
    const result = await verb('{"tool_name": "Bash", ".canon/plans/')

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('did not parse')
  })
})
