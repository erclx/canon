import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkJudgeFlags,
  checkJudgeTopic,
  judgeBrief,
  type JudgeInput,
} from '@/dispatch/judge'

const CONTROLLER = 'ac740c2e-f2f8-4056-86f0-f1711b41c410'
const DESIGN = 'b6b7dad1-05e9-4358-8757-87251411bdf3'
const TABLE = '.canon/intake/12-logo/evidence/judge.md'
const LOG = '.canon/intake/12-logo/evidence/drive-log.md'

const RUNBOOK = readFileSync(
  join(
    import.meta.dirname,
    '../../claude/skills/role-orchestrator/references/orchestrator-design-launch.md',
  ),
  'utf8',
)

const runbookText = (pattern: RegExp): string => {
  const found = pattern.exec(RUNBOOK)
  if (!found) throw new Error(`The runbook holds nothing matching ${pattern}`)

  return found[1]
}

const LAUNCH_BRIEF = runbookText(
  /^claude --bg .* -n "judge-<project>-<topic>" "(.+)"$/m,
)
const MID_RUN_SENTENCE = runbookText(/`(Your design session is [^`]+)`/)

const buildInput = (overrides: Partial<JudgeInput> = {}): JudgeInput => ({
  role: 'judge',
  topic: 'logo',
  table: TABLE,
  ...overrides,
})

describe('judgeBrief', () => {
  it('should match the brief of the background launch, naming the drive log', () => {
    expect(judgeBrief({ controller: CONTROLLER, table: TABLE, log: LOG })).toBe(
      LAUNCH_BRIEF.replace('<dispatcher-id>', CONTROLLER)
        .replace('<table>', TABLE)
        .replace('<log>', LOG),
    )
  })

  it('should say there is no drive log when none is named', () => {
    expect(judgeBrief({ controller: CONTROLLER, table: TABLE })).toContain(
      'reading canon/DESIGN.md and no drive log first',
    )
  })

  it('should end on the sentence naming a design session that already runs', () => {
    const input = { controller: CONTROLLER, table: TABLE }

    expect(judgeBrief({ ...input, designSession: DESIGN })).toBe(
      `${judgeBrief(input)} ${MID_RUN_SENTENCE.replace('<design-id>', DESIGN)}`,
    )
  })
})

describe('checkJudgeTopic', () => {
  it.each(['logo', 'v5.178.0', 'card_grid-2'])(
    'should take %s as a topic',
    (topic) => {
      expect(checkJudgeTopic(buildInput({ topic }))).toBeNull()
    },
  )

  it.each([
    ['a space', 'the logo'],
    ['a slash', 'web/logo'],
    ['a colon', 'logo:'],
    ['nothing', ''],
    ['a leading dash', '-logo'],
  ])('should refuse a topic holding %s', (_, topic) => {
    expect(checkJudgeTopic(buildInput({ topic }))).toMatchObject({
      ok: false,
      reason: 'bad-input',
    })
  })

  it('should refuse a judge with no topic', () => {
    expect(checkJudgeTopic(buildInput({ topic: undefined }))).toMatchObject({
      reason: 'bad-input',
      message: expect.stringContaining('--topic'),
    })
  })

  it('should refuse a topic on another role', () => {
    expect(checkJudgeTopic(buildInput({ role: 'worker' }))).toMatchObject({
      reason: 'bad-input',
    })
  })
})

describe('checkJudgeFlags', () => {
  it('should take a judge naming a table, a log, and a design session', () => {
    const input = buildInput({ log: LOG, designSession: DESIGN })

    expect(checkJudgeFlags(input)).toBeNull()
  })

  it.each([
    ['no table', { table: undefined }, '--table'],
    ['a blank table', { table: ' ' }, '--table'],
    ['a table on two lines', { table: 'a\nb' }, '--table'],
    ['a blank log', { log: '' }, '--log'],
    ['a log on two lines', { log: 'a\nb' }, '--log'],
    ['a short design session id', { designSession: 'b6b7dad1' }, '--for'],
  ])('should refuse a judge with %s', (_, overrides, flag) => {
    expect(checkJudgeFlags(buildInput(overrides))).toMatchObject({
      reason: 'bad-input',
      message: expect.stringContaining(flag),
    })
  })

  it.each([
    ['--table', { table: TABLE }],
    ['--log', { log: LOG }],
    ['--for', { designSession: DESIGN }],
  ])('should refuse %s on another role', (flag, given) => {
    expect(checkJudgeFlags({ role: 'planner', ...given })).toMatchObject({
      reason: 'bad-input',
      message: expect.stringContaining(flag),
    })
  })
})
