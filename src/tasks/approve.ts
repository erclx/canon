import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { bodyLines } from '@/markdown/scan'
import { recordDirs } from '@/roots/record'
import {
  APPROVED_PREFIX,
  opensSection,
  readApproval,
  resolvePlanReference,
} from '@/tasks/answers'
import { isPlainApproval } from '@/tasks/approval'

/** The characters a session name cannot hold, which the gate's form reads as its end. */
const NAME_BREAKERS = /[,/`]/

export const APPROVE_REFUSALS = [
  'no-plan',
  'archived',
  'bad-input',
  'bad-name',
  'unplaced',
] as const

export type ApproveRefusal = (typeof APPROVE_REFUSALS)[number]

export interface ApproveRefused {
  readonly ok: false
  readonly reason: ApproveRefusal
  readonly message: string
}

export interface PlanApproved {
  readonly ok: true
  readonly plan: string
  readonly action: 'added' | 'replaced' | 'unchanged'
  /** The text after `Approved:`, as `canon tasks plan-answers` reports it. */
  readonly approved: string
  /** The approval the plan carried before. Undefined unless it changed. */
  readonly replaced: string | undefined
}

/** The session the operator approved the plan in, and the day they did. */
export interface ApprovalClaim {
  readonly name: string
  readonly sessionId: string
  readonly date: string
}

/**
 * Puts the approval where one already sits in the plan's opening, or last in it,
 * ahead of the first section. A fenced example is the plan's own text, so it
 * stays and never counts as the line.
 */
function placeApproval(text: string, approval: string): string {
  const lines = text.split('\n')
  const entry = `${APPROVED_PREFIX} ${approval}`
  const body = bodyLines(text).filter((line) => !line.fenced)
  const section = body.find((line) => opensSection(line.text))
  const end = section === undefined ? lines.length : section.number - 1

  const existing = body
    .filter(
      (line) =>
        line.number <= end && line.text.trim().startsWith(APPROVED_PREFIX),
    )
    .map((line) => line.number - 1)

  if (existing.length > 0) {
    const [first, ...extra] = existing
    return lines
      .map((line, index) => (index === first ? entry : line))
      .filter((_, index) => !extra.includes(index))
      .join('\n')
  }

  const opening = lines.slice(0, end).join('\n').trimEnd()
  return [
    ...(opening === '' ? [] : [opening, '']),
    entry,
    '',
    ...lines.slice(end),
  ].join('\n')
}

/**
 * Writes the operator's approval in the session form the gate reads, refusing a
 * line the gate would not accept. It records the calling session's claim and
 * proves nothing, so a controller still confirms it by the id.
 */
export async function approvePlan(
  root: string,
  reference: string,
  { name, sessionId, date }: ApprovalClaim,
): Promise<PlanApproved | ApproveRefused> {
  const resolved = resolvePlanReference(root, reference)
  if (!resolved.ok) return refuse(resolved.reason, resolved.message)

  const { path, plan } = resolved
  const folders = recordDirs(root, 'plans').map((dir) => resolve(dir))
  if (!folders.includes(dirname(resolve(path)))) {
    return refuse('no-plan', `${plan} is not a file in the plans folder.`)
  }

  const breaker = NAME_BREAKERS.exec(name)?.[0]
  if (breaker !== undefined) {
    return refuse(
      'bad-name',
      `This session's name, ${name}, holds a ${JSON.stringify(breaker)}, which an approval line cannot carry. Rename the session, then run this again.`,
    )
  }

  const approved = `operator, ${date}, in ${name} (${sessionId})`
  if (!isPlainApproval(root, approved)) {
    return refuse(
      'bad-name',
      `The approval gate does not read ${name} as a session name. A name opening on a word such as "the", or holding an intake folder's name, is refused. Rename the session, then run this again.`,
    )
  }

  const text = await readFile(path, 'utf8')
  const before = readApproval(text) ?? undefined
  if (before === approved) {
    return {
      ok: true,
      plan,
      action: 'unchanged',
      approved,
      replaced: undefined,
    }
  }

  const written = placeApproval(text, approved)
  if (readApproval(written) !== approved) {
    return refuse(
      'unplaced',
      `${plan} has no place above its first section where the approval would be read. Check its opening for a code block that never closes.`,
    )
  }

  await writeFile(path, written)
  return {
    ok: true,
    plan,
    action: before === undefined ? 'added' : 'replaced',
    approved,
    replaced: before,
  }
}

function refuse(reason: ApproveRefusal, message: string): ApproveRefused {
  return { ok: false, reason, message }
}
