import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  type CallerIndex,
  callersOf,
  readCallerIndex,
  verbsOfCommandFile,
} from '@/claude/skills-callers'
import {
  type Bullet,
  covers,
  parseBullet,
  readBullets,
  shorten,
} from '@/records/counterpart'

/**
 * What a plan's callers check reads off the project: the root, for the command
 * files a plan names, and the lines of every skill that may run their verbs.
 */
export interface CallersRoot {
  readonly root: string
  readonly index: CallerIndex
}

export interface CallersFinding {
  readonly kind: 'callers-unstated' | 'callers-malformed'
  readonly subject: string
  readonly message: string
}

/**
 * Reads nothing in a project shipping no `claude/skills/`, since a target's own
 * `src/commands/` has no shipped skills calling it.
 */
export function readCallersRoot(root: string): CallersRoot | undefined {
  if (!existsSync(join(root, 'claude', 'skills'))) return undefined
  return { root, index: readCallerIndex(root) }
}

const COMMAND_FILE = /^src\/commands\/.+\.ts$/

function isVerbChange(path: string): boolean {
  return COMMAND_FILE.test(path) && !path.endsWith('.test.ts')
}

interface CommandFile {
  readonly path: string
  /** Each `canon` command the file's own entry spells, without the prefix. */
  readonly spelled: readonly string[]
}

/** The start of a list item, or of a nested one naming a command file itself. */
function startsEntry(line: string): boolean {
  if (line.startsWith('- ')) return true
  return (
    /^\s+- /.test(line) && parseBullet(line.trim()).paths.some(isVerbChange)
  )
}

/**
 * A wrapped line or a nested bullet joins the entry above it. Prose after a
 * blank line stands alone, so its commands never read as that entry's own.
 */
function readFileEntries(lines: readonly string[]): string[] {
  const entries: string[] = []
  let afterBlank = true

  for (const line of lines) {
    if (line.trim() === '') {
      afterBlank = true
      continue
    }
    const standsAlone = afterBlank && !/^\s/.test(line)
    if (entries.length === 0 || startsEntry(line) || standsAlone) {
      entries.push(line.trim())
    } else {
      entries[entries.length - 1] += ` ${line.trim()}`
    }
    afterBlank = false
  }

  return entries
}

/** Drops the arguments and flags a span spells after the command's words. */
function commandWords(span: string): string {
  const words = span.split(/\s+/).slice(1)
  const end = words.findIndex((word) => !/^[a-z]/i.test(word))
  return words.slice(0, end === -1 ? undefined : end).join(' ')
}

function commandFiles(lines: readonly string[]): CommandFile[] {
  const own = new Map<string, string[]>()

  for (const entry of readFileEntries(lines)) {
    const spans = [...entry.matchAll(/`([^`]+)`/g)].map((match) =>
      match[1].trim().replace(/^\.\//, ''),
    )
    const spelled = spans.filter(isVerbBullet).map(commandWords)
    const subjects = parseBullet(entry).paths

    for (const path of spans.filter(isVerbChange)) {
      const known = own.get(path) ?? []
      own.set(path, subjects.includes(path) ? [...known, ...spelled] : known)
    }
  }

  return [...own].map(([path, spelled]) => ({ path, spelled }))
}

const VERDICT = /^(?:here\b|none\b[\s,;:]+[A-Za-z0-9])/i

const BULLET_FORM =
  'Write it as "- `<skill path>`: here, <what changes>", "- `<skill path>`: none, <why>", or "- `canon <verb>`: none, <why>" under ## Callers.'

function isVerbBullet(path: string): boolean {
  return path.startsWith('canon ')
}

function isUnder(verb: string, family: string): boolean {
  return verb === family || verb.startsWith(`${family} `)
}

function coversVerb(stated: string, verb: string): boolean {
  return isUnder(verb, stated.slice('canon '.length).trim())
}

/** A family names every verb under it, and a verb's arguments still name it. */
function namesVerb(spelled: string, verb: string): boolean {
  return isUnder(verb, spelled) || isUnder(spelled, verb)
}

function skillDirOf(file: string): string {
  return file.split('/').slice(0, 3).join('/')
}

function coversSkill(stated: string, dir: string): boolean {
  return covers(stated, dir) || stated.startsWith(`${dir}/`)
}

function unstatedCallers(
  verbs: readonly string[],
  stated: readonly string[],
  index: CallerIndex,
): CallersFinding[] {
  const findings: CallersFinding[] = []

  for (const verb of verbs) {
    if (stated.some((path) => isVerbBullet(path) && coversVerb(path, verb))) {
      continue
    }

    const reported = new Set<string>()
    for (const caller of callersOf(index, verb)) {
      const dir = skillDirOf(caller.file)
      if (reported.has(dir)) continue
      reported.add(dir)

      if (
        stated.some((path) => !isVerbBullet(path) && coversSkill(path, dir))
      ) {
        continue
      }

      findings.push({
        kind: 'callers-unstated',
        subject: dir,
        message: `runs canon ${verb} at ${caller.file}:${caller.line}, and no ## Callers bullet states what happens to it. List callers with canon claude skills callers "${verb}". ${BULLET_FORM}`,
      })
    }
  }

  return findings
}

function unnamedCommand(
  path: string,
  verbs: readonly string[],
): CallersFinding {
  const listed = verbs.map((verb) => `\`canon ${verb}\``).join(', ')
  const family = verbs[0].split(' ')[0]
  return {
    kind: 'callers-unstated',
    subject: path,
    message: `holds ${listed}, and its ## Files to touch entry spells none of them. Name the one that changes in that entry, or \`canon ${family}\` where all of them do. Where none does, write "- \`canon ${family}\`: none, <why>" under ## Callers.`,
  }
}

/**
 * Narrows a file holding several verbs to the ones its entry spells. With none
 * spelled it gives one finding on the file, unless the `## Callers` bullets
 * name one of its verbs or already cover every caller.
 */
export function checkCallers(
  filesToTouch: readonly string[],
  section: readonly string[] | undefined,
  context: CallersRoot,
): CallersFinding[] {
  const files = commandFiles(filesToTouch)
  if (files.length === 0) return []

  const bullets: Bullet[] = readBullets(section ?? []).map(parseBullet)
  const findings: CallersFinding[] = []

  for (const bullet of bullets) {
    if (
      bullet.paths.length > 0 &&
      bullet.verdict !== undefined &&
      VERDICT.test(bullet.verdict)
    ) {
      continue
    }
    findings.push({
      kind: 'callers-malformed',
      subject: shorten(bullet.text),
      message: `states no backticked path before a colon, or no verdict after it that reads as here or none with a reason. ${BULLET_FORM}`,
    })
  }

  const stated = bullets.flatMap((bullet) => bullet.paths)
  const statedVerbs = stated.filter(isVerbBullet).map(commandWords)

  for (const file of files) {
    const verbs = verbsOfCommandFile(context.root, file.path)
    const named = verbs.filter((verb) =>
      file.spelled.some((spelled) => namesVerb(spelled, verb)),
    )

    if (verbs.length === 1 || named.length > 0) {
      const changed = verbs.length === 1 ? verbs : named
      findings.push(...unstatedCallers(changed, stated, context.index))
      continue
    }

    const answered = verbs.some((verb) =>
      statedVerbs.some((spelled) => namesVerb(spelled, verb)),
    )
    if (!answered && unstatedCallers(verbs, stated, context.index).length > 0) {
      findings.push(unnamedCommand(file.path, verbs))
    }
  }

  return findings
}
