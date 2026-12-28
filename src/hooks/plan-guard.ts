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

// A target seeded before this verb keeps the standalone bash copy, which reads
// and writes the same decision log and marker, so neither may change shape.

/** One transcript line holding a needle, numbered from 1 as `grep -n` does. */
export interface TranscriptLine {
  readonly n: number
  readonly text: string
}

/**
 * Hands each line holding a needle to `visit` as it is read, and returns the
 * newline count as `wc -l` reports it, or undefined for a file that will not read.
 */
export type ReadTranscript = (
  path: string,
  needles: readonly string[],
  visit: (line: TranscriptLine) => void,
) => number | undefined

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
 * Tests each line's raw bytes for a needle before any decode and keeps nothing
 * once `visit` returns, since a controller's transcript runs to hundreds of
 * megabytes.
 */
export const readTranscriptLines: ReadTranscript = (path, needles, visit) => {
  let fd: number
  try {
    fd = openSync(path, 'r')
  } catch {
    return undefined
  }
  let lines = 0
  let pending: Buffer[] = []
  const take = (line: Buffer, n: number): void => {
    if (needles.some((needle) => line.includes(needle))) {
      visit({ n, text: line.toString('utf8') })
    }
  }
  try {
    const buffer = Buffer.alloc(CHUNK)
    for (;;) {
      const read = readSync(fd, buffer, 0, CHUNK, null)
      if (read === 0) break
      const data = buffer.subarray(0, read)
      let start = 0
      for (;;) {
        const end = data.indexOf(10, start)
        if (end === -1) break
        lines++
        take(Buffer.concat([...pending, data.subarray(start, end)]), lines)
        pending = []
        start = end + 1
      }
      if (start < read) pending.push(Buffer.from(data.subarray(start)))
    }
  } catch {
    return undefined
  } finally {
    closeSync(fd)
  }
  if (pending.length > 0) take(Buffer.concat(pending), lines + 1)
  return lines
}

// A scanner, not a parser, ported case for case from the bash copy's `awk`
// program: a path built in a variable or by `printf` passes unseen.
const WRAPPERS = /^(sudo|env|command|exec|time|nice|xargs)$/
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/

/**
 * The words a command writes to, after a redirect, as a `tee` argument, or as
 * a `cp` target, so a command merely naming a plan passes.
 */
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

const PLAN_ARGS = /<command-args>([\s\S]*?)<\/command-args>/

/** A path under the plans folder, or a bare `feature-<slug>.md` outside any other folder. */
const PLAN_NAME =
  /\.canon\/plans\/(?!archive\/)([\w./-]+?\.md)\b|(?<![\w./-])(feature-[\w.-]+?\.md)\b/g

const planNames = (args: string): string[] => [
  ...new Set(
    [...args.matchAll(PLAN_NAME)].map((match) => match[1] ?? match[2] ?? ''),
  ),
]

/** One `plan-change` invocation and the plans its arguments name. */
interface PlanCall {
  readonly line: number
  /** Its time to the second as digits alone, empty where the line carries none. */
  readonly at: string
  readonly names: readonly string[]
}

/** What one transcript read yields, folded line by line so no text is kept. */
interface TranscriptFacts {
  /** Every `plan-change` invocation, in transcript order. */
  readonly calls: readonly PlanCall[]
  /** Whether an `auto-ship` launch names the plan, which licenses it. */
  readonly launched: boolean
  readonly lines: number
  /** Whether any assistant tool call parses, which a format change would end. */
  readonly parses: boolean
  /** The latest stamp on a `Read` of the main-root plan, to the second. */
  readonly readAt: string | undefined
}

const NEEDS_INVOCATION = ['plan-change', 'plan-feature', 'auto-ship'] // canon-keep-retired

const digits = (value: string): string => value.replace(/[^0-9]/g, '')

/** A timestamp cut to the second, or undefined for one too short to hold it. */
const second = (value: unknown): string | undefined => {
  const characters = [...text(value)]
  return characters.length < 19 ? undefined : characters.slice(0, 19).join('')
}

const isToolCall = (line: Record<string, unknown>): boolean =>
  line.type === 'assistant' &&
  contentObjects(line).some(
    (item) => item.type === 'tool_use' && typeof item.name === 'string',
  )

/**
 * A Skill call or a typed command, as `plan-change` or `plan-feature` for one
 * release past the rename, counts as an invocation, and `auto-ship` as a
 * launch, since a worker writes its launch's plan verbatim.
 */
function readFacts(
  deps: PlanGuardDeps,
  transcript: string,
  rest: string,
  paths: Paths,
): TranscriptFacts | undefined {
  const named = `.canon/plans/${rest}`
  const suffix = `/.canon/plans/${rest}`
  const calls: PlanCall[] = []
  let launched = false
  let parses = false
  let readAt: string | undefined

  const lines = deps.readTranscript(transcript, NEEDLES, ({ n, text: raw }) => {
    const invokes = NEEDS_INVOCATION.some((needle) => raw.includes(needle))
    const reads = raw.includes('"Read"')
    const tools = !parses && raw.includes('"tool_use"')
    if (!invokes && !reads && !tools) return
    const line = parse(raw)
    if (!isObject(line)) return
    if (tools && isToolCall(line)) parses = true

    const at = second(line.timestamp)
    const called = (args: string): void => {
      calls.push({ line: n, at: digits(at ?? ''), names: planNames(args) })
    }

    if (invokes && line.type === 'assistant') {
      for (const item of contentObjects(line)) {
        const args = isObject(item.input) ? stringOf(item.input.args) : ''
        if (skillCall(item, PLAN_SKILL)) called(args)
        else if (skillCall(item, SHIP_SKILL)) {
          // The bash copy matched launches line by line, so only the first counts.
          if (args.split('\n')[0]?.includes(named)) launched = true
        }
      }
    } else if (invokes && line.type === 'user') {
      const body = contentText(line)
      if (PLAN_TYPED.test(body)) called(PLAN_ARGS.exec(body)?.[1] ?? '')
      else if (SHIP_TYPED.test(body) && body.includes(named)) launched = true
    }

    if (!reads || line.type !== 'assistant' || at === undefined) return
    for (const item of contentObjects(line)) {
      if (item.type !== 'tool_use' || item.name !== 'Read') continue
      const file = isObject(item.input) ? stringOf(item.input.file_path) : ''
      if (!file.endsWith(suffix) || !file.startsWith('/')) continue
      if (!paths.atRoot(file, rest)) continue
      if (readAt === undefined || at > readAt) readAt = at
    }
  })
  if (lines === undefined) return undefined
  return { calls, launched, lines, parses, readAt }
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

const stamp = (now: Date): string => now.toISOString().replace(/\.\d{3}Z$/, 'Z')

// The marker holds the spent invocation's line and the plan it licensed, so a
// retry or the `cp` after a worktree `Write` passes on the same plan.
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

/**
 * Splits the invocations by whether they name the plans they are for. A call whose
 * every named plan stood before it cites them as context, so it reads as naming none.
 */
function splitCalls(
  ledger: Ledger,
  root: string,
  calls: readonly PlanCall[],
): { bare: number | undefined; naming: readonly PlanCall[] } {
  const wroteSince = (name: string, call: PlanCall): boolean => {
    const owner = readOwner(join(ledger.dir, 'decisions.log'), name)
    return (
      owner?.who === ledger.key && digits(second(owner.at) ?? '') >= call.at
    )
  }
  const isNaming = (call: PlanCall): boolean =>
    call.names.some(
      (name) =>
        !existsSync(join(root, '.canon/plans', name)) || wroteSince(name, call),
    )
  return {
    bare: calls.findLast((call) => !isNaming(call))?.line,
    naming: calls.filter(isNaming),
  }
}

/** Whether the plan may be written, with the two readings a refusal is explained by. */
interface License {
  readonly granted: boolean
  readonly bare: number | undefined
  readonly naming: PlanCall | undefined
}

function license(
  ledger: Ledger,
  root: string,
  found: TranscriptFacts,
): License {
  const { bare, naming } = splitCalls(ledger, root, found.calls)
  const read = { bare, naming: naming.at(-1) }
  if (
    found.launched ||
    naming.some((call) => call.names.includes(ledger.rest)) ||
    (ledger.spent > 0 && ledger.spentPlan === ledger.rest)
  ) {
    return { ...read, granted: true }
  }
  if (bare !== undefined && bare > ledger.spent) {
    ledger.spend(bare)
    return { ...read, granted: true }
  }
  return { ...read, granted: false }
}

/** Why no invocation covers the plan, read off the latest one in the session. */
function refusalReason(ledger: Ledger, { bare, naming }: License): string {
  const latest = (line: number): string =>
    `The latest canon:plan-change invocation in this session, at transcript line ${line},`
  if (naming !== undefined && naming.line > (bare ?? 0)) {
    return `${latest(naming.line)} names ${naming.names.join(', ')} and not this plan`
  }
  if (bare === undefined) {
    return 'This session has not invoked canon:plan-change'
  }
  const other = `.canon/plans/${ledger.spentPlan || 'another plan'}`
  return bare === ledger.spent
    ? `${latest(bare)} was spent on ${other}`
    : `${latest(bare)} is not after line ${ledger.spent}, which was spent on ${other}`
}

/**
 * Another session must read an owned plan at or after the owner's time, since
 * a read taken before the owner's write is the race. No readable `pass` line
 * means no owner, so the write passes.
 */
function judgeAmendment(
  ledger: Ledger,
  existing: string,
  read: TranscriptFacts,
): PlanGuardVerdict {
  const owned = readOwner(join(ledger.dir, 'decisions.log'), ledger.rest)
  if (!owned) return PASS
  const ownedN = digits([...owned.at].slice(0, 19).join(''))
  if (ownedN.length !== 14) return PASS
  const readAt = owned.who === ledger.key ? '-' : (read.readAt ?? '-')
  const judged = `owner=${owned.who} owned_at=${owned.at} read_at=${readAt}`
  const readN = digits(readAt)
  if (owned.who === ledger.key || (readN.length === 14 && readN >= ownedN)) {
    ledger.log('amend', judged)
    return PASS
  }
  if (!read.parses) {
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

/**
 * A refusal waits and reads once more, since a write sent right after an
 * invocation can reach the guard before the transcript holds it.
 */
async function judgeNewPlan(
  ledger: Ledger,
  first: TranscriptFacts,
  reread: () => TranscriptFacts | undefined,
  deps: PlanGuardDeps,
): Promise<PlanGuardVerdict> {
  let read = license(ledger, deps.root, first)
  let judged = `latest=${read.bare ?? '-'} spent=${ledger.spent} spent_plan=${ledger.spentPlan || '-'} lines=${first.lines}`
  if (read.granted) {
    ledger.log('pass', judged)
    return PASS
  }
  if (!first.parses) {
    ledger.log('unread', judged)
    return PASS
  }

  // A transcript may not yet hold a fresh invocation, so a refusal reads again.
  await deps.wait(RETRY_MS)
  const again = reread() ?? { ...first, calls: [], launched: false, lines: 0 }
  read = license(ledger, deps.root, again)
  judged += ` retry_latest=${read.bare ?? '-'} retry_lines=${again.lines}`
  if (read.granted) {
    ledger.log('pass', judged)
    return PASS
  }

  ledger.log('block', judged)
  return {
    code: 2,
    message: `${refusalReason(ledger, read)}, so .canon/plans/${ledger.rest} would be written outside the skill that owns its shape. Invoke the canon:plan-change skill for this plan, then resend the write. A session writing several plans names each file in that one call, or invokes it once per new plan.`,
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
  if (fields.session === '' || fields.transcript === '') return PASS
  const reread = () => readFacts(deps, fields.transcript, target.rest, paths)
  const first = reread()
  if (first === undefined) return PASS

  const ledger = new Ledger(
    deps.root,
    sessionKey(fields.session),
    target.rest,
    deps.now,
  )
  return target.isNew
    ? judgeNewPlan(ledger, first, reread, deps)
    : judgeAmendment(ledger, target.existing, first)
}
