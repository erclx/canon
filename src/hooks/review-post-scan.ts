import { statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import {
  block,
  type Check,
  type CheckAnswer,
  type CheckInput,
  fieldsAt,
  note,
  PASS,
  textAt,
} from '@/hooks/check'

interface Heredoc {
  readonly tag: string
  readonly dash: boolean
}

/** The offset past the arithmetic expression opening at `start`, whose `<<` is a shift. */
function endOfArithmetic(s: string, start: number): number {
  let depth = 0
  for (let i = start; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')' && --depth === 0) return i + 1
  }
  return s.length
}

/** The heredoc a `<<` at `start` opens, with the offset past its tag, or undefined for a bare `<<`. */
function readHeredoc(
  s: string,
  start: number,
): (Heredoc & { readonly end: number }) | undefined {
  const opener = /<<(-?)[ \t]*(?:['"](\w+)['"]?|(\w+))/y
  opener.lastIndex = start
  const match = opener.exec(s)
  const tag = match?.[2] ?? match?.[3]
  if (tag === undefined) return undefined
  return { dash: match?.[1] === '-', end: opener.lastIndex, tag }
}

/** The offset past the bodies of the heredocs a line opened, each running to its own tag. */
function endOfBodies(
  s: string,
  start: number,
  heredocs: readonly Heredoc[],
): number {
  let i = start
  for (const { dash, tag } of heredocs) {
    while (i < s.length) {
      const newline = s.indexOf('\n', i)
      const end = newline === -1 ? s.length : newline
      const line = s.slice(i, end)
      i = end + 1
      if ((dash ? line.replace(/^\t+/, '') : line) === tag) break
    }
  }
  return Math.min(i, s.length)
}

/**
 * Cuts a shell string into the commands it runs, dropping comments and heredoc bodies and splitting
 * outside quotes only, so a quoted `gh api` is text and only a command starting with one is a post.
 */
export function splitCommands(s: string): string[] {
  const commands: string[] = []
  let command = ''
  let quote = ''
  let heredocs: Heredoc[] = []
  const emit = (): void => {
    const line = command.replaceAll('\n', ' ').replace(/^[ \t]+/, '')
    if (line !== '') commands.push(line)
    command = ''
  }

  let i = 0
  while (i < s.length) {
    const c = s.charAt(i)
    if (c === '\\' && quote !== "'") {
      command += s.slice(i, i + 2)
      i += 2
      continue
    }
    if (quote !== '') {
      if (c === quote) quote = ''
      command += c
      i++
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      command += c
      i++
      continue
    }
    if (c === '#' && /(^|[ \t])$/.test(command)) {
      const newline = s.indexOf('\n', i)
      i = newline === -1 ? s.length : newline
      continue
    }
    if (s.startsWith('((', i)) {
      const end = endOfArithmetic(s, i)
      command += s.slice(i, end)
      i = end
      continue
    }
    if (s.startsWith('<<<', i)) {
      command += '<<<'
      i += 3
      continue
    }
    if (s.startsWith('<<', i)) {
      if (/^[ \t]*let[ \t]/.test(command)) {
        command += '<<'
        i += 2
        continue
      }
      const heredoc = readHeredoc(s, i)
      if (heredoc !== undefined) {
        heredocs.push(heredoc)
        i = heredoc.end
        continue
      }
    }
    if (c === '\n') {
      emit()
      i = endOfBodies(s, i + 1, heredocs)
      heredocs = []
      continue
    }
    // An ampersand beside a redirect names a descriptor rather than ending the command.
    const isRedirect = c === '&' && (/[<>]$/.test(command) || s[i + 1] === '>')
    if (';|()`&'.includes(c) && !isRedirect) {
      emit()
      i++
      continue
    }
    command += c
    i++
  }
  emit()
  return commands
}

const STARTS_GH_API =
  /^([A-Za-z_][A-Za-z0-9_]*=\S*\s+)*((command|exec)\s+)?gh\s+api(\s|$)/

/** A review, a pull request comment, or an inline comment and its replies, posted or edited. */
const ENDPOINT =
  /(pulls\/[^/\s'"]+\/reviews(\/[^/\s'"]+)?|pulls\/[^/\s'"]+\/comments(\/[^/\s'"]+\/replies)?|pulls\/comments\/[^/\s'"]+|issues\/[^/\s'"]+\/comments|issues\/comments\/[^/\s'"]+)(['" ?]|$)/

const NAMED_METHOD = /\s(?:-X|--method)[\s=]*([A-Za-z]+)/
const FIELD_FLAG = /\s(-f|-F|--field|--raw-field|--input)([\s=]|$)/
const BODY_INLINE = /\s(-f|-F|--field|--raw-field)[\s=]*['"]?body=/
const BODY_FILE = /\s(?:-F|--field)[\s=]*['"]?body=@([^'"\s]+)/
const BODY_VARIABLE = /\s(-F|--field)[\s=]*['"]?body=@['"]?[^'"\s]*\$/

/** gh sends POST when a field flag is present and no method is named, and a call naming neither is a read. */
function isWrite(call: string): boolean {
  const named = NAMED_METHOD.exec(call)?.[1]
  if (named === undefined) return FIELD_FLAG.test(call)
  return ['POST', 'PATCH', 'PUT'].includes(named.toUpperCase())
}

const isFile = (path: string): boolean =>
  statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** Scans the body one `gh api` call would post, or refuses a body the scan cannot read. */
async function judgeCall(
  call: string,
  { canon, payload, project }: CheckInput,
): Promise<CheckAnswer> {
  if (!ENDPOINT.test(call) || !isWrite(call)) return PASS

  // A same-call edit can change the file after this check read it, so a variable is refused, not resolved.
  if (BODY_VARIABLE.test(call)) {
    return block(
      'This post names its body through a shell variable, which the label scan cannot resolve before the command runs. `canon pr post <number> --body-file <path>` scans and posts in one process, so it takes a variable. A bare gh api post needs the path spelled out, as -F body=@<path>.',
    )
  }
  const named = BODY_FILE.exec(call)?.[1]
  if (named === undefined) {
    return BODY_INLINE.test(call)
      ? block(
          'This review or comment post passes its body inline, so the label scan cannot read it. Write the body to a file and post it with `canon pr post <number> --body-file <file>`, or in a later call as -F body=@<file>.',
        )
      : PASS
  }
  if (named === '-') {
    return block(
      'This post reads its body from stdin, so the label scan cannot read it. Write the body to a file and post it with `canon pr post <number> --body-file <file>`, or in a later call as -F body=@<file>.',
    )
  }

  // The payload's own directory is the one a relative path was written against.
  const cwd = textAt(payload, 'cwd') || project
  const file = isAbsolute(named) ? named : `${cwd}/${named}`

  // No --title, since a review body carries none and a title grades it as a pull request body.
  const run = await canon(['labels', 'scan', '--body-file', file], cwd)
  if (run === undefined) {
    return note(
      'PreToolUse',
      'The label scan did not run on this review or comment post, since canon is not on PATH. Run canon labels scan --body-file on the body once it is.',
    )
  }
  if (!isFile(file)) {
    return block(
      `The body file ${file} does not exist yet, so the label scan cannot read it. \`canon pr post <number> --body-file <file>\` can follow the write in one command, and a bare gh api post needs the body written in an earlier call.`,
    )
  }
  if (run.exitCode === 0) return PASS

  const warnings =
    run.output
      .split('\n')
      .filter((line) => line.includes('!'))
      .join('\n') || run.output
  return block(
    run.exitCode === 2
      ? `The label scan found text this post would publish. Fix the body file and post it with \`canon pr post <number> --body-file <file>\`.\n${warnings}`
      : `The label scan could not grade ${file} (exit ${run.exitCode}). Fix what it reports and post it with \`canon pr post <number> --body-file <file>\`.\n${warnings}`,
  )
}

/** Refuses a `gh api` review or comment post whose body carries text the label scan fails. */
export const reviewPostScan: Check = async (input) => {
  if (textAt(input.payload, 'tool_name') !== 'Bash') return PASS
  const command = textAt(fieldsAt(input.payload, 'tool_input'), 'command')
  if (!command.includes('gh api')) return PASS

  for (const call of splitCommands(command)) {
    if (!STARTS_GH_API.test(call)) continue
    const answer = await judgeCall(call, input)
    if (answer.kind !== 'pass') return answer
  }
  return PASS
}
