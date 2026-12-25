import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execa } from 'execa'
import { sessionKey } from '@/hooks/plan-guard'
import { readStamp, stampedDispositions } from '@/sync/stamp'

/** An object read out of a hook payload, its values unread until a check asks for one. */
export type Fields = Readonly<Record<string, unknown>>

/** What one check decided. It is one answer rather than a list, so stdout stays one JSON object or none. */
export type CheckAnswer =
  | { readonly kind: 'pass' }
  | {
      readonly kind: 'note'
      readonly event: 'PreToolUse' | 'PostToolUse'
      readonly text: string
    }
  | { readonly kind: 'block'; readonly reason: string }
  /** Nothing was judged, reported without blocking. */
  | { readonly kind: 'unjudged'; readonly reason: string }
  /** A failure on an event nobody reads, so it goes to the debug log alone. */
  | { readonly kind: 'logged'; readonly line: string }

export const PASS: CheckAnswer = { kind: 'pass' }

export const note = (
  event: 'PreToolUse' | 'PostToolUse',
  text: string,
): CheckAnswer => ({ event, kind: 'note', text })

export const block = (reason: string): CheckAnswer => ({
  kind: 'block',
  reason,
})

/** The tools that write one file named by `file_path`. */
export const EDIT_TOOLS: readonly string[] = ['Write', 'Edit', 'MultiEdit']

export interface CanonRun {
  readonly exitCode: number
  readonly stdout: string
  /** Stdout and stderr as they interleaved. */
  readonly output: string
}

/** Runs one `canon` verb from a folder, or answers undefined when no `canon` is on PATH. */
export type RunCanon = (
  args: readonly string[],
  cwd: string,
) => Promise<CanonRun | undefined>

export interface CheckInput {
  readonly payload: Fields
  /** The project root, where a check reads and writes its scratch. */
  readonly project: string
  readonly canon: RunCanon
}

export type Check = (input: CheckInput) => Promise<CheckAnswer>

export interface CheckOutput {
  readonly code: 0 | 1 | 2
  readonly stdout: string
  readonly stderr: string
}

export interface CheckDeps {
  /** Every check by the name its project script carries, less the extension. */
  readonly checks: Readonly<Record<string, Check>>
  readonly project: string
  readonly canon: RunCanon
}

export function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A string field, or an empty string where the payload carries none. */
export function textAt(fields: Fields, key: string): string {
  const value = fields[key]
  return typeof value === 'string' ? value : ''
}

/** An object field, or an empty object where the payload carries none. */
export function fieldsAt(fields: Fields, key: string): Fields {
  const value = fields[key]
  return isFields(value) ? value : {}
}

/** The object some JSON text holds, or undefined for anything else. */
export function parseFields(text: string): Fields | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return isFields(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

export const runCanonOnPath: RunCanon = async (args, cwd) => {
  if (Bun.which('canon') === null) return undefined
  const result = await execa('canon', [...args], {
    all: true,
    cwd,
    reject: false,
    stdin: 'ignore',
  })
  return {
    exitCode: result.exitCode ?? 1,
    output: result.all ?? '',
    stdout: result.stdout ?? '',
  }
}

/**
 * Whether this is a check's first firing in a session, marked in the file the project script marks, so
 * the two forms share one count. A marker that cannot be written lets the note repeat.
 */
export function isFirstInSession(
  project: string,
  name: string,
  session: string,
): boolean {
  const folder = join(project, '.canon/tmp/hooks', name)
  const marker = join(folder, sessionKey(session))
  if (existsSync(marker)) return false
  try {
    mkdirSync(folder, { recursive: true })
    writeFileSync(marker, '')
  } catch {
    return true
  }
  return true
}

const isDeclined = (project: string, name: string): boolean =>
  stampedDispositions(readStamp(project), 'claude')[`.claude/hooks/${name}.sh`]
    ?.disposition === 'declined'

/** Judges one hook payload by the named check and answers in the hook protocol. */
export async function runCheck(
  name: string,
  input: string,
  deps: CheckDeps,
): Promise<CheckOutput> {
  const check = Object.hasOwn(deps.checks, name) ? deps.checks[name] : undefined
  if (check === undefined) {
    const known = Object.keys(deps.checks).sort().join(', ')
    return toOutput({
      kind: 'unjudged',
      reason: `canon has no check named ${name}, so nothing was checked. It has: ${known}.`,
    })
  }
  if (isDeclined(deps.project, name)) return toOutput(PASS)

  const payload = parseFields(input)
  if (payload === undefined) {
    return toOutput({
      kind: 'unjudged',
      reason: `The canon ${name} check could not parse its payload as JSON, so nothing was checked.`,
    })
  }
  return toOutput(
    await check({ canon: deps.canon, payload, project: deps.project }),
  )
}

function toOutput(answer: CheckAnswer): CheckOutput {
  switch (answer.kind) {
    case 'pass':
      return { code: 0, stderr: '', stdout: '' }
    case 'note':
      return {
        code: 0,
        stderr: '',
        stdout: `${JSON.stringify({
          hookSpecificOutput: {
            hookEventName: answer.event,
            additionalContext: answer.text,
          },
        })}\n`,
      }
    case 'block':
      return { code: 2, stderr: `${answer.reason}\n`, stdout: '' }
    case 'unjudged':
      return { code: 1, stderr: `${answer.reason}\n`, stdout: '' }
    case 'logged':
      return { code: 0, stderr: `${answer.line}\n`, stdout: '' }
  }
}
