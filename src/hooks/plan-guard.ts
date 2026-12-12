import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { isAbsolute, join } from 'node:path'

// A new plan passes only on an unspent `canon:plan-change` invocation or an
// `auto-ship` naming its path, since a heredoc loads no path-scoped rule. The
// log and marker formats are shared with the standalone bash copy a target
// seeded before this verb keeps, so neither may change shape.

/** One transcript line holding a needle, numbered from 1 as `grep -n` does. */
export interface TranscriptLine {
  readonly n: number
  readonly text: string
}

export interface TranscriptRead {
  /** The newline count, as `wc -l` reports it. */
  readonly lines: number
  readonly matching: readonly TranscriptLine[]
}

export type ReadTranscript = (
  path: string,
  needles: readonly string[],
) => TranscriptRead | undefined

export interface PlanGuardDeps {
  /** The main worktree root, where plans and the decision log live. */
  readonly root: string
  /** The session's directory, which a relative write target resolves against. */
  readonly cwd: string
  readonly now: () => Date
  readonly wait: (ms: number) => Promise<void>
  readonly readTranscript: ReadTranscript
}

export interface PlanGuardVerdict {
  readonly code: 0 | 2
  readonly message?: string
}

const PASS: PlanGuardVerdict = { code: 0 }

const NEEDLES = [
  'plan-change',
  'plan-feature', // canon-keep-retired
  'auto-ship',
  '"tool_use"',
  '"Read"',
] as const

const CHUNK = 1 << 20

/**
 * Reads only the lines carrying a needle, testing the raw bytes before any
 * decode, since a controller's transcript runs to hundreds of megabytes.
 */
export const readTranscriptLines: ReadTranscript = (path, needles) => {
  let fd: number
  try {
    fd = openSync(path, 'r')
  } catch {
    return undefined
  }
  const matching: TranscriptLine[] = []
  let lines = 0
  let carry = Buffer.alloc(0)
  const take = (line: Buffer, n: number): void => {
    if (needles.some((needle) => line.includes(needle))) {
      matching.push({ n, text: line.toString('utf8') })
    }
  }
  try {
    const buffer = Buffer.alloc(CHUNK)
    for (;;) {
      const read = readSync(fd, buffer, 0, CHUNK, null)
      if (read === 0) break
      const data = Buffer.concat([carry, buffer.subarray(0, read)])
      let start = 0
      for (;;) {
        const end = data.indexOf(10, start)
        if (end === -1) break
        lines++
        take(data.subarray(start, end), lines)
        start = end + 1
      }
      carry = Buffer.from(data.subarray(start))
    }
  } catch {
    return undefined
  } finally {
    closeSync(fd)
  }
  if (carry.length > 0) take(carry, lines + 1)
  return { lines, matching }
}

// The scanner prints only the words a write lands on, after `>` or `>>`, as a
// `tee` argument, or as a `cp` target, so a command merely naming a plan
// passes. A scanner, not a parser: a path built in a variable or by `printf`
// passes unseen. It ports the bash copy's `awk` program case for case.
const WRAPPERS = /^(sudo|env|command|exec|time|nice|xargs)$/
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/

/** The words a shell command writes to, in the order the scanner meets them. */
export function writeTargets(command: string): string[] {
  const s = command.replace(/\n+$/, '')
  const out: string[] = []
  const tags: { tag: string; dash: boolean }[] = []
  let word = ''
  let inword = false
  let redirect = false
  let tag = false
  let dash = false
  let cmd = ''
  let last = ''
  let q = ''

  const endcmd = (): void => {
    if (last !== '') out.push(last)
    last = ''
    cmd = ''
  }
  const flush = (): void => {
    if (!inword) return
    if (redirect) out.push(word)
    else if (tag) tags.push({ dash, tag: word })
    else if (cmd === '') {
      const w = word.replace(/^[\s\S]*\//, '')
      if (!ASSIGNMENT.test(w) && !WRAPPERS.test(w)) cmd = w
    } else if (cmd === 'tee' && !word.startsWith('-')) out.push(word)
    else if (cmd === 'cp' && !word.startsWith('-')) last = word
    word = ''
    inword = false
    redirect = false
    tag = false
  }

  let i = 0
  while (i < s.length) {
    const c = s.charAt(i)
    if (q !== '') {
      if (c === q) q = ''
      else if (q === '"' && c === '\\') {
        word += s.charAt(i + 1)
        i += 2
        continue
      } else word += c
      i++
      continue
    }
    if (c === "'" || c === '"') {
      q = c
      inword = true
      i++
      continue
    }
    if (c === '\\') {
      word += s.charAt(i + 1)
      inword = true
      i += 2
      continue
    }
    if (c === ' ' || c === '\t') {
      flush()
      i++
      continue
    }
    if (c === '>') {
      flush()
      i++
      if (s.charAt(i) === '>' || s.charAt(i) === '|') i++
      if (s.charAt(i) === '&') {
        i++
        continue
      }
      redirect = true
      continue
    }
    if (
      c === '<' &&
      s.slice(i, i + 2) === '<<' &&
      s.slice(i, i + 3) !== '<<<'
    ) {
      flush()
      i += 2
      dash = false
      if (s.charAt(i) === '-') {
        dash = true
        i++
      }
      tag = true
      continue
    }
    if (';|&()<`'.includes(c)) {
      flush()
      if (c !== '<') endcmd()
      i++
      continue
    }
    if (c === '\n') {
      flush()
      endcmd()
      i++
      for (const pending of tags) {
        while (i < s.length) {
          const e = s.indexOf('\n', i)
          let line: string
          if (e === -1) {
            line = s.slice(i)
            i = s.length
          } else {
            line = s.slice(i, e)
            i = e + 1
          }
          if (pending.dash) line = line.replace(/^\t+/, '')
          if (line === pending.tag) break
        }
      }
      tags.length = 0
      continue
    }
    word += c
    inword = true
    i++
  }
  flush()
  endcmd()
  return out.flatMap((target) => target.split('\n'))
}

interface Payload {
  readonly command?: string
  readonly filePath?: string
  readonly session: string
  readonly toolName: string
  readonly transcript: string
}

const text = (value: unknown): string =>
  typeof value === 'string' ? value : ''

function readPayload(payload: unknown): Payload | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined
  const fields = payload as Record<string, unknown>
  const input =
    typeof fields.tool_input === 'object' && fields.tool_input !== null
      ? (fields.tool_input as Record<string, unknown>)
      : {}
  return {
    command: text(input.command),
    filePath: text(input.file_path),
    session: text(fields.session_id),
    toolName: text(fields.tool_name),
    transcript: text(fields.transcript_path),
  }
}

/** A path resolved through symlinks, or undefined where it names nothing. */
function physical(path: string): string | undefined {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}

/** The plan a target names and how it stands, the first new one winning. */
interface Target {
  readonly existing: string
  readonly isNew: boolean
  readonly rest: string
}

class Paths {
  readonly plansDir: string | undefined

  constructor(
    readonly root: string,
    readonly cwd: string,
  ) {
    this.plansDir = physical(join(root, '.canon/plans'))
  }

  /**
   * Whether a path lands on the main-root plan named by `rest`, read through
   * symlinks. A path built on a variable cannot be resolved, so it counts.
   */
  atRoot(path: string, rest: string): boolean {
    if (path.includes('$')) return true
    const slash = path.lastIndexOf('/')
    const head = slash === -1 ? path : path.slice(0, slash)
    const dir = isAbsolute(path) ? head : `${this.cwd}/${head}`
    const base = path.slice(slash + 1)
    const resolved = physical(dir === '' ? '/' : dir)
    return (
      this.plansDir !== undefined &&
      resolved !== undefined &&
      `${resolved}/${base}` === `${this.plansDir}/${rest}`
    )
  }

  /**
   * A write onto an existing plan is an amendment its owner judges, and an
   * archive path holds a shipped plan, so only a path naming no file yet asks
   * for the skill.
   */
  classify(targets: readonly string[]): Target | undefined {
    let existing = ''
    let existingRest = ''
    for (const path of targets) {
      const at = path.lastIndexOf('.canon/plans/')
      if (at === -1) continue
      const rest = path.slice(at + '.canon/plans/'.length)
      if (rest === '' || rest.startsWith('archive/')) continue
      if (rest.includes('$') || rest.includes('*')) continue
      if (!rest.endsWith('.md')) continue
      if (existsSync(join(this.root, '.canon/plans', rest))) {
        if (existing === '' && this.atRoot(path, rest)) {
          existing = `.canon/plans/${rest}`
          existingRest = rest
        }
        continue
      }
      if (isAbsolute(path) && existsSync(path)) continue
      return { existing: '', isNew: true, rest }
    }
    if (existing === '') return undefined
    return { existing, isNew: false, rest: existingRest }
  }
}

/** The session id as a file name, byte for byte as `tr -c 'A-Za-z0-9' '_'`. */
export function sessionKey(session: string): string {
  return [...Buffer.from(session, 'utf8')]
    .map((byte) =>
      (byte >= 48 && byte <= 57) ||
      (byte >= 65 && byte <= 90) ||
      (byte >= 97 && byte <= 122)
        ? String.fromCharCode(byte)
        : '_',
    )
    .join('')
}

const parse = (line: string): unknown => {
  try {
    return JSON.parse(line) as unknown
  } catch {
    return undefined
  }
}

/** A field as jq's `// "" | tostring` prints it. */
const stringOf = (value: unknown): string =>
  value === undefined || value === null || value === false
    ? ''
    : typeof value === 'string'
      ? value
      : JSON.stringify(value)

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The entries `.message.content[]?` yields, objects alone. */
function contentObjects(line: unknown): Record<string, unknown>[] {
  if (!isObject(line) || !isObject(line.message)) return []
  const content = line.message.content
  const items = Array.isArray(content)
    ? content
    : isObject(content)
      ? Object.values(content)
      : []
  return items.filter(isObject)
}

function contentText(line: Record<string, unknown>): string {
  const content = isObject(line.message) ? line.message.content : undefined
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((item) => isObject(item) && item.type === 'text')
    .map((item) => text((item as Record<string, unknown>).text))
    .join('\n')
}

const skillCall = (item: Record<string, unknown>, name: RegExp): boolean =>
  item.type === 'tool_use' &&
  item.name === 'Skill' &&
  isObject(item.input) &&
  name.test(text(item.input.skill))

const PLAN_SKILL = /^(canon:)?(plan-change|plan-feature)$/ // canon-keep-retired
const SHIP_SKILL = /^(canon:)?auto-ship$/
const PLAN_TYPED =
  /<command-name>\/?(canon:)?(plan-change|plan-feature)<\/command-name>/ // canon-keep-retired
const SHIP_TYPED = /<command-name>\/?(canon:)?auto-ship<\/command-name>/

interface Invocations {
  /** Each `auto-ship` launch's arguments, which name the plan it licenses. */
  readonly launches: readonly string[]
  /** The transcript line of the latest `plan-change` invocation. */
  readonly latest: number | undefined
  readonly lines: number
}

const NEEDS_INVOCATION = ['plan-change', 'plan-feature', 'auto-ship'] // canon-keep-retired

/**
 * A Skill call or a typed command, as `plan-change` or `plan-feature` for one
 * release past the rename, counts as an invocation, and `auto-ship` as a
 * launch, since a worker writes its launch's plan verbatim.
 */
function readInvocations(read: TranscriptRead): Invocations {
  const launches: string[] = []
  let latest: number | undefined
  for (const { n, text: raw } of read.matching) {
    if (!NEEDS_INVOCATION.some((needle) => raw.includes(needle))) continue
    const line = parse(raw)
    if (!isObject(line)) continue
    if (line.type === 'assistant') {
      for (const item of contentObjects(line)) {
        if (skillCall(item, PLAN_SKILL)) latest = n
        else if (skillCall(item, SHIP_SKILL)) {
          const args = isObject(item.input) ? item.input.args : undefined
          // The bash copy matched line by line, so only the first line of
          // a launch's arguments carries the `A` mark it matched on.
          launches.push(
            (args === undefined ? '' : stringOf(args)).split('\n')[0] ?? '',
          )
        }
      }
    } else if (line.type === 'user') {
      const body = contentText(line)
      if (PLAN_TYPED.test(body)) latest = n
      else if (SHIP_TYPED.test(body)) launches.push(body.replace(/\n/g, ' '))
    }
  }
  return { launches, latest, lines: read.lines }
}

/**
 * Whether any assistant `tool_use` parses. None means the transcript format
 * changed, so a caller passes and logs it apart rather than block on a read
 * it cannot see.
 */
function parses(read: TranscriptRead): boolean {
  return read.matching.some(
    ({ text: raw }) =>
      raw.includes('"tool_use"') &&
      (() => {
        const line = parse(raw)
        return (
          isObject(line) &&
          line.type === 'assistant' &&
          contentObjects(line).some(
            (item) => item.type === 'tool_use' && typeof item.name === 'string',
          )
        )
      })(),
  )
}

/** The latest stamp on a `Read` of the main-root plan, to the second. */
function latestRead(
  read: TranscriptRead,
  rest: string,
  paths: Paths,
): string | undefined {
  let latest: string | undefined
  const suffix = `/.canon/plans/${rest}`
  for (const { text: raw } of read.matching) {
    if (!raw.includes('"Read"')) continue
    const line = parse(raw)
    if (!isObject(line) || line.type !== 'assistant') continue
    const stamp = line.timestamp
    if (typeof stamp !== 'string' || [...stamp].length < 19) continue
    const second = [...stamp].slice(0, 19).join('')
    for (const item of contentObjects(line)) {
      if (item.type !== 'tool_use' || item.name !== 'Read') continue
      const file = isObject(item.input) ? stringOf(item.input.file_path) : ''
      if (!file.endsWith(suffix) || !file.startsWith('/')) continue
      if (!paths.atRoot(file, rest)) continue
      if (latest === undefined || second > latest) latest = second
    }
  }
  return latest
}

/** The owner is the session on the last `pass` line naming this plan. */
function readOwner(
  log: string,
  rest: string,
): { at: string; who: string } | undefined {
  let source: string
  try {
    source = readFileSync(log, 'utf8')
  } catch {
    return undefined
  }
  let owner: { at: string; who: string } | undefined
  for (const line of source.split('\n')) {
    const fields = line.trim().split(/\s+/)
    if (fields[1] === 'pass' && fields[3] === rest) {
      owner = { at: fields[0] ?? '', who: fields[2] ?? '' }
    }
  }
  return owner?.who ? owner : undefined
}

const digits = (value: string): string => value.replace(/[^0-9]/g, '')

const stamp = (now: Date): string => now.toISOString().replace(/\.\d{3}Z$/, 'Z')

class Ledger {
  readonly dir: string
  readonly marker: string
  spent = 0
  spentPlan = ''

  constructor(
    root: string,
    readonly key: string,
    readonly rest: string,
    readonly now: () => Date,
  ) {
    this.dir = join(root, '.canon/tmp/hooks/plan-guard')
    this.marker = join(this.dir, key)
    // The marker holds the spent invocation's line and the plan it licensed,
    // so a retry or the `cp` after a worktree `Write` passes on the same plan.
    try {
      if (!statSync(this.marker).isFile()) return
      const first = readFileSync(this.marker, 'utf8').split('\n')[0] ?? ''
      const trimmed = first.replace(/^ +| +$/g, '')
      const space = trimmed.indexOf(' ')
      const spent = space === -1 ? trimmed : trimmed.slice(0, space)
      this.spentPlan =
        space === -1 ? '' : trimmed.slice(space + 1).replace(/^ +/, '')
      this.spent = /^[0-9]+$/.test(spent) ? Number(spent) : 0
    } catch {
      return
    }
  }

  spend(line: number): void {
    try {
      mkdirSync(this.dir, { recursive: true })
      writeFileSync(this.marker, `${line} ${this.rest}\n`)
    } catch {
      return
    }
  }

  /**
   * One line per plan judged, carrying the numbers it was judged on, so a
   * wrong block can be explained after the fact. A failed write never changes
   * the decision.
   */
  log(verdict: string, judged: string): void {
    try {
      mkdirSync(this.dir, { recursive: true })
      appendFileSync(
        join(this.dir, 'decisions.log'),
        `${stamp(this.now())} ${verdict} ${this.key} ${this.rest} ${judged}\n`,
      )
    } catch {
      return
    }
  }
}

function licensed(ledger: Ledger, found: Invocations): boolean {
  const named = `.canon/plans/${ledger.rest}`
  if (found.launches.some((args) => args.includes(named))) return true
  if (ledger.spent > 0 && ledger.spentPlan === ledger.rest) return true
  if (found.latest !== undefined && found.latest > ledger.spent) {
    ledger.spend(found.latest)
    return true
  }
  return false
}

/**
 * Another session must read an owned plan at or after the owner's time, since
 * a read taken before the owner's write is the race. No readable `pass` line
 * means no owner, so the write passes.
 */
function judgeAmendment(
  ledger: Ledger,
  existing: string,
  read: TranscriptRead,
  paths: Paths,
): PlanGuardVerdict {
  const owned = readOwner(join(ledger.dir, 'decisions.log'), ledger.rest)
  if (!owned) return PASS
  const ownedN = digits([...owned.at].slice(0, 19).join(''))
  if (ownedN.length !== 14) return PASS
  const readAt =
    owned.who === ledger.key
      ? '-'
      : (latestRead(read, ledger.rest, paths) ?? '-')
  const judged = `owner=${owned.who} owned_at=${owned.at} read_at=${readAt}`
  const readN = digits(readAt)
  if (owned.who === ledger.key || (readN.length === 14 && readN >= ownedN)) {
    ledger.log('amend', judged)
    return PASS
  }
  if (!parses(read)) {
    ledger.log('unread', judged)
    return PASS
  }
  ledger.log('block-owned', judged)
  return {
    code: 2,
    message: `Session ${owned.who} licensed ${existing} at ${owned.at}, and this session has not read it since, so this write would replace text it never saw. Read the plan with the Read tool, then resend the write.`,
  }
}

const RETRY_MS = 1000

async function judgeNewPlan(
  ledger: Ledger,
  first: TranscriptRead,
  transcript: string,
  deps: PlanGuardDeps,
): Promise<PlanGuardVerdict> {
  const empty: TranscriptRead = { lines: 0, matching: [] }
  let found = readInvocations(first)
  let judged = `latest=${found.latest ?? '-'} spent=${ledger.spent} spent_plan=${ledger.spentPlan || '-'} lines=${found.lines}`
  if (licensed(ledger, found)) {
    ledger.log('pass', judged)
    return PASS
  }
  if (!parses(first)) {
    ledger.log('unread', judged)
    return PASS
  }

  // Refusals have come on a write sent right after an invocation a later
  // replay found, which fits a transcript not yet holding it, so a refusal
  // reads once more after a wait well inside the hook timeout.
  await deps.wait(RETRY_MS)
  found = readInvocations(deps.readTranscript(transcript, NEEDLES) ?? empty)
  judged += ` retry_latest=${found.latest ?? '-'} retry_lines=${found.lines}`
  if (licensed(ledger, found)) {
    ledger.log('pass', judged)
    return PASS
  }

  const other = `.canon/plans/${ledger.spentPlan || 'another plan'}`
  const why =
    found.latest === undefined
      ? 'This session has not invoked canon:plan-change'
      : found.latest === ledger.spent
        ? `The latest canon:plan-change invocation in this session, at transcript line ${found.latest}, was spent on ${other}`
        : `The latest canon:plan-change invocation in this session, at transcript line ${found.latest}, is not after line ${ledger.spent}, which was spent on ${other}`
  ledger.log('block', judged)
  return {
    code: 2,
    message: `${why}, so .canon/plans/${ledger.rest} would be written outside the skill that owns its shape. Invoke the canon:plan-change skill for this plan, then resend the write. A session writing several plans invokes it once per new plan.`,
  }
}

/**
 * Judges one PreToolUse payload. Every input the guard cannot read passes,
 * since blocking on it would stop every plan.
 */
export async function judgePlanWrite(
  payload: unknown,
  deps: PlanGuardDeps,
): Promise<PlanGuardVerdict> {
  const fields = readPayload(payload)
  if (!fields) return PASS
  const targets =
    fields.toolName === 'Write'
      ? (fields.filePath ?? '').split('\n')
      : fields.toolName === 'Bash'
        ? writeTargets(fields.command ?? '')
        : []

  const paths = new Paths(deps.root, deps.cwd)
  const target = paths.classify(targets)
  if (!target) return PASS
  // Without a session id or a readable transcript there is nothing to read
  // the invocation from, and blocking on that would stop every plan.
  if (fields.session === '' || fields.transcript === '') return PASS
  const first = deps.readTranscript(fields.transcript, NEEDLES)
  if (first === undefined) return PASS

  const ledger = new Ledger(
    deps.root,
    sessionKey(fields.session),
    target.rest,
    deps.now,
  )
  return target.isNew
    ? judgeNewPlan(ledger, first, fields.transcript, deps)
    : judgeAmendment(ledger, target.existing, first, paths)
}
