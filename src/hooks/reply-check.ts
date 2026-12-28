import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { basename, isAbsolute, relative, sep } from 'node:path'
import { findMissingReplyLinks, formatMissing } from '@/hooks/reply-links'
import { bodyLines } from '@/markdown/scan'
import { CONTROLLER_PREFIX } from '@/sessions/reap'

/** The fields of a Claude Code `Stop` payload the check reads. */
export interface StopPayload {
  readonly event: string | undefined
  readonly active: boolean
  readonly reply: string
  readonly cwd: string | undefined
  readonly transcriptPath: string | undefined
  readonly promptId: string | undefined
  readonly sessionId: string | undefined
}

/** One live session as the roster reports it, by the two fields the check reads. */
export interface RosterSession {
  readonly name: string
  readonly sessionId: string
}

export type ReplyFinding =
  | {
      readonly kind: 'unnamed-write'
      /** The path the turn wrote. */
      readonly path: string
      /** The text the reply has to carry for the write to count as named. */
      readonly expected: string
    }
  | {
      readonly kind: 'missing-link'
      readonly destination: string
      readonly path: string
      readonly suggestion?: string
    }
  | {
      readonly kind: 'bare-session'
      /** The 8-character id prefix as the reply wrote it. */
      readonly id: string
      readonly name: string
    }
  | { readonly kind: 'launch-prompt' }

/** A check the reply could not be measured against, named so a pass never stands in for it. */
export type UncheckedCheck = 'sessions' | 'launch-prompt'

export interface ReplyCheck {
  readonly ok: boolean
  readonly findings: readonly ReplyFinding[]
  readonly unchecked?: readonly UncheckedCheck[]
  readonly message?: string
}

export interface ReplyCheckInputs {
  /** The main worktree root, which a relative link resolves against. */
  readonly root: string
  /** The working tree the session runs in, the same as `root` outside a linked worktree. */
  readonly worktree: string
  /** Whether `worktree` is a linked one, which a submodule's tree is not. */
  readonly isLinked: boolean
  /** Every path the turn wrote or edited. */
  readonly written: readonly string[]
  /** The id of the session that wrote the reply, or undefined when the payload named none. */
  readonly session: string | undefined
  readonly exists: (path: string) => boolean
  /** The live roster, or undefined when it could not be read. Read only when the reply holds an id. */
  readonly roster: () => Promise<readonly RosterSession[] | undefined>
}

const WORKTREE_SEGMENT = '/.claude/worktrees/'
const SCRATCH_SEGMENT = '/.canon/tmp/'

// A session id reaches a reply as its first 8 hex characters, standing alone
// between characters that are not letters, digits, or a slash, so an id inside a
// path passes. A 40-character hash never matches, and a short one only until the roster read.
const SESSION_TOKEN = /(?<![0-9A-Za-z/])[0-9a-f]{8}(?![0-9A-Za-z/])/g

// The two forms a launch prompt names its controller in. A `--controller` flag
// carries the same id in a command to type, so a leading dash rules it out.
const CONTROLLER_LINE =
  /(?<![-\w])controller(?::| is\b.*?)\s*[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** Undefined when the text is not a JSON object, which the verb refuses. */
export function parseStopPayload(input: string): StopPayload | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(input)
  } catch {
    return undefined
  }
  return isRecord(parsed) ? readStopPayload(parsed) : undefined
}

/** The fields the check reads, off a payload already parsed. */
export function readStopPayload(
  parsed: Readonly<Record<string, unknown>>,
): StopPayload {
  return {
    event: text(parsed.hook_event_name),
    active: parsed.stop_hook_active === true,
    reply: text(parsed.last_assistant_message) ?? '',
    cwd: text(parsed.cwd),
    transcriptPath: text(parsed.transcript_path),
    promptId: text(parsed.prompt_id),
    sessionId: text(parsed.session_id),
  }
}

/**
 * Yields the file's lines from the last to the first, reading fixed chunks from
 * the end. A newline byte never sits inside a UTF-8 sequence, so splitting the
 * bytes on it keeps every character whole.
 */
function* linesFromEnd(fd: number, chunkSize: number): Generator<string> {
  let position = fstatSync(fd).size
  let head = Buffer.alloc(0)
  while (position > 0) {
    const length = Math.min(chunkSize, position)
    position -= length
    const chunk = Buffer.alloc(length)
    readSync(fd, chunk, 0, length, position)
    const buffer = Buffer.concat([chunk, head])
    let end = buffer.length
    let newline = buffer.lastIndexOf(0x0a, end - 1)
    while (newline !== -1) {
      if (end > newline + 1) yield buffer.toString('utf8', newline + 1, end)
      end = newline
      newline = end === 0 ? -1 : buffer.lastIndexOf(0x0a, end - 1)
    }
    head = buffer.subarray(0, end)
  }
  if (head.length > 0) yield head.toString('utf8')
}

/**
 * The turn's lines from the first stamped with its prompt id, or undefined. It walks back from the
 * end, since a transcript grows past 800 MB, and stops at a line stamped with another prompt id.
 */
export function readTurnLines(
  path: string,
  promptId: string,
  chunkSize = 1 << 20,
): string[] | undefined {
  const own = `"promptId":"${promptId}"`
  const kept: string[] = []
  let start = -1

  let fd: number
  try {
    fd = openSync(path, 'r')
  } catch {
    return undefined
  }
  try {
    for (const line of linesFromEnd(fd, chunkSize)) {
      if (line.includes(own)) {
        kept.push(line)
        start = kept.length
        continue
      }
      if (line.includes('"promptId":"')) break
      kept.push(line)
    }
  } finally {
    closeSync(fd)
  }

  return start === -1 ? undefined : kept.slice(0, start).reverse()
}

/** Each path a Write, Edit, or MultiEdit call in these lines named, once, sorted. */
export function writtenPaths(lines: readonly string[]): string[] {
  const paths = new Set<string>()
  for (const line of lines) {
    let entry: unknown
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    if (!isRecord(entry) || entry.type !== 'assistant') continue
    const content = isRecord(entry.message) ? entry.message.content : undefined
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (
        isRecord(block) &&
        block.type === 'tool_use' &&
        typeof block.name === 'string' &&
        WRITE_TOOLS.has(block.name) &&
        isRecord(block.input) &&
        typeof block.input.file_path === 'string'
      ) {
        paths.add(block.input.file_path)
      }
    }
  }
  return [...paths].sort()
}

/** The path from `root` down to `path`, or undefined when it sits outside. */
function pathWithin(root: string, path: string): string | undefined {
  const inner = relative(root, path)
  return inner === '..' || inner.startsWith(`..${sep}`) || isAbsolute(inner)
    ? undefined
    : inner
}

/**
 * Whether a reader of the project would look for the file. Scratch is matched
 * below the tree holding the path, so a project under a scratch folder keeps its own files.
 */
function isProjectFile(path: string, root: string, worktree: string): boolean {
  const inner = pathWithin(worktree, path) ?? pathWithin(root, path)
  return inner !== undefined && !`/${inner}`.includes(SCRATCH_SEGMENT)
}

const isLinkedWrite = (path: string, inputs: ReplyCheckInputs): boolean =>
  path.includes(WORKTREE_SEGMENT) ||
  (inputs.isLinked && pathWithin(inputs.worktree, path) !== undefined)

/**
 * A worktree path must appear whole, since a relative form resolves against no
 * editor root. Elsewhere the basename is enough, unless two written paths share
 * it, where one mention would cover both.
 */
function unnamedWrites(
  reply: string,
  written: readonly string[],
  inputs: ReplyCheckInputs,
): ReplyFinding[] {
  const counts = new Map<string, number>()
  for (const path of written) {
    counts.set(basename(path), (counts.get(basename(path)) ?? 0) + 1)
  }
  return written.flatMap((path) => {
    const expected =
      isLinkedWrite(path, inputs) || (counts.get(basename(path)) ?? 0) > 1
        ? path
        : basename(path)
    return reply.includes(expected)
      ? []
      : [{ kind: 'unnamed-write' as const, path, expected }]
  })
}

/** A session counts as named when its roster name appears anywhere in the reply. */
function bareSessions(
  reply: string,
  ids: readonly string[],
  roster: readonly RosterSession[],
): ReplyFinding[] {
  const lowered = reply.toLowerCase()
  return ids.flatMap((id) => {
    const session = roster.find(
      (entry) => entry.name !== '' && entry.sessionId.startsWith(id),
    )
    return session === undefined || lowered.includes(session.name.toLowerCase())
      ? []
      : [{ kind: 'bare-session' as const, id, name: session.name }]
  })
}

const holdsLaunchPrompt = (reply: string): boolean =>
  bodyLines(reply).some(
    (line) => line.fenced && CONTROLLER_LINE.test(line.text),
  )

const isOrchestrator = (
  id: string,
  roster: readonly RosterSession[],
): boolean =>
  roster.some(
    (entry) =>
      entry.sessionId === id && entry.name.startsWith(CONTROLLER_PREFIX),
  )

/**
 * Runs the four reply checks on one final reply: every project file written named,
 * every link resolving, every live session named rather than given by id, and no
 * launch prompt pasted by an orchestrator.
 */
export async function checkReply(
  reply: string,
  inputs: ReplyCheckInputs,
): Promise<ReplyCheck> {
  const written = inputs.written.filter((path) =>
    isProjectFile(path, inputs.root, inputs.worktree),
  )
  const findings: ReplyFinding[] = [
    ...unnamedWrites(reply, written, inputs),
    ...findMissingReplyLinks(reply, inputs.root, inputs.exists).map(
      (missing) => ({ kind: 'missing-link' as const, ...missing }),
    ),
  ]
  const unchecked: UncheckedCheck[] = []

  const ids = [...new Set(reply.match(SESSION_TOKEN) ?? [])]
  if (ids.length > 0) {
    const roster = await inputs.roster()
    if (roster === undefined) unchecked.push('sessions')
    else findings.push(...bareSessions(reply, ids, roster))

    // A launch prompt holds its controller's id, so none escapes the token test.
    if (inputs.session !== undefined && holdsLaunchPrompt(reply)) {
      if (roster === undefined) unchecked.push('launch-prompt')
      else if (isOrchestrator(inputs.session, roster)) {
        findings.push({ kind: 'launch-prompt' })
      }
    }
  }

  const message = formatReplyCheck(findings, unchecked, inputs)
  return {
    ok: findings.length === 0,
    findings,
    ...(unchecked.length > 0 ? { unchecked } : {}),
    ...(message === undefined ? {} : { message }),
  }
}

/** The one block reason the wrapper hands back, a section per check that found something. */
function formatReplyCheck(
  findings: readonly ReplyFinding[],
  unchecked: readonly UncheckedCheck[],
  inputs: ReplyCheckInputs,
): string | undefined {
  const sections: string[] = []

  const writes = findings.filter((finding) => finding.kind === 'unnamed-write')
  if (writes.length > 0) {
    sections.push(
      [
        'This turn wrote or edited a file the final reply did not name:',
        ...writes.map((finding) =>
          isLinkedWrite(finding.path, inputs)
            ? `- ${finding.path} (a linked worktree path, so name it in this absolute form)`
            : `- ${finding.path}`,
        ),
        '',
        'Name every touched path in the reply.',
      ].join('\n'),
    )
  }

  const links = findings.filter((finding) => finding.kind === 'missing-link')
  if (links.length > 0) sections.push(formatMissing(links))

  const sessions = findings.filter((finding) => finding.kind === 'bare-session')
  if (sessions.length > 0) {
    sections.push(
      [
        'The final reply names a live session by its id alone, while the operator finds sessions by name. Rewrite it with the name, and keep the id in brackets beside it where a command takes the id:',
        ...sessions.map((finding) => `- ${finding.id} is ${finding.name}`),
      ].join('\n'),
    )
  }

  if (findings.some((finding) => finding.kind === 'launch-prompt')) {
    sections.push(
      'The final reply holds a launch prompt, which belongs in .canon/dispatch/prompts.md, where the operator copies it from. Queue it with canon dispatch prompts add and give that path instead. The one exception is the operator saying to write it in the chat, in those words and not by a guess.',
    )
  }

  if (sections.length > 0) {
    sections.push(
      'Fix each in a short follow-up. This block fires once, so the follow-up ends the turn whatever it says.',
    )
  }
  if (unchecked.includes('sessions')) {
    sections.push(
      'The session check did not run, since the session roster could not be read.',
    )
  }
  if (unchecked.includes('launch-prompt')) {
    sections.push(
      'The launch prompt check did not run, since the session roster could not be read.',
    )
  }
  return sections.length > 0 ? sections.join('\n\n') : undefined
}
