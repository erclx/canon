import type { PromptRefused } from '@/dispatch/prompts'
import { SESSION_ID_PATTERN } from '@/tasks/archive'

/** What the command line says about a judge, on any row it could belong to. */
export interface JudgeInput {
  readonly role?: string
  readonly topic?: string
  readonly table?: string
  readonly log?: string
  readonly designSession?: string
}

export interface JudgeBrief {
  readonly controller: string
  readonly table: string
  readonly log?: string
  readonly designSession?: string
}

const LABEL_PREFIX = 'judge-'
/** A topic ends a label and a session name, neither of which holds a space. */
const TOPIC = /^[A-Za-z0-9][\w.-]*$/

function refuse(message: string): PromptRefused {
  return { ok: false, reason: 'bad-input', message }
}

function isOneLine(value: string): boolean {
  return value.trim() !== '' && !value.includes('\n')
}

/** A judge belongs to a design session's topic, and no other row takes one. */
export function checkJudgeTopic(input: JudgeInput): PromptRefused | null {
  const { role, topic } = input
  if (topic === undefined) {
    return role === 'judge'
      ? refuse(
          'A judge row takes --topic <topic> in place of a task, matching the topic of its design session.',
        )
      : null
  }
  if (role !== undefined && role !== 'judge') {
    return refuse('--topic belongs to a judge row alone.')
  }

  return TOPIC.test(topic)
    ? null
    : refuse(
        `--topic takes letters, digits, dots, underscores, and dashes, not "${topic}".`,
      )
}

/** Checks the flags that fill in a judge's brief, on a row being queued. */
export function checkJudgeFlags(input: JudgeInput): PromptRefused | null {
  const { role, table, log, designSession } = input
  if (role !== 'judge') {
    const given = Object.entries({
      '--table': table,
      '--log': log,
      '--for': designSession,
    }).find(([, value]) => value !== undefined)

    return given ? refuse(`${given[0]} belongs to a judge row alone.`) : null
  }
  if (table === undefined || !isOneLine(table)) {
    return refuse(
      'A judge row takes --table <path>, the verdict file its design session reads.',
    )
  }
  if (log !== undefined && !isOneLine(log)) {
    return refuse(
      '--log takes the path of a drive log. Leave it out when there is none.',
    )
  }
  if (designSession !== undefined && !SESSION_ID_PATTERN.test(designSession)) {
    return refuse(
      `--for takes the full sessionId of the design session, not ${designSession}.`,
    )
  }

  return null
}

export function judgeLabel(topic: string): string {
  return `${LABEL_PREFIX}${topic}`
}

/** The topic a judge row's label carries. */
export function judgeTopic(label: string): string {
  return label.startsWith(LABEL_PREFIX)
    ? label.slice(LABEL_PREFIX.length)
    : label
}

/**
 * What a judge is told first, in the words of the background launch in
 * `orchestrator-design-launch.md`. A test compares the two.
 */
export function judgeBrief(input: JudgeBrief): string {
  const { controller, table, log = 'no drive log', designSession } = input
  const sentences = [
    'Run /canon:role-judge.',
    `Judge the rounds a design session sends you, reading canon/DESIGN.md and ${log} first and canon/REQUIREMENTS.md before a round showing product behavior, and write your verdict table to ${table}.`,
    `Your controller is the session whose sessionId is ${controller}.`,
    'Resolve its current name from that id through canon sessions list --json at the moment you send, and never resolve an addressee by name prefix.',
    'Message it if you stop on a question.',
    'Stay open until the design session sends its close, however long it goes between rounds, and end only on that close.',
  ]
  if (designSession !== undefined) {
    sentences.push(
      `Your design session is the session whose sessionId is ${designSession}, and it switches to you from its next round.`,
    )
  }

  return sentences.join(' ')
}
