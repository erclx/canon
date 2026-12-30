import { bodyLines, FENCE } from '@/markdown/scan'
import { type CoverageRoot, SECTION } from '@/records/coverage'

export interface OutsideFinding {
  readonly kind: 'source-unstated'
  readonly subject: string
  readonly message: string
}

/** The sections a builder follows. The others record commands already run. */
const INSTRUCTING = new Set([
  'Constraints',
  'Files to touch',
  'Verbatim',
  'Risks',
  'Review focus',
])

/** Outside commands a plan names that no project declares as a dependency. */
const OUTSIDE_COMMANDS = [
  'aws',
  'claude',
  'docker',
  'ffmpeg',
  'frameboard',
  'gcloud',
  'gh',
  'kubectl',
  'playwright',
  'prisma',
  'stripe',
  'supabase',
  'terraform',
  'vercel',
  'wrangler',
]

const LINK_HOST = /https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi
/** Captures the tool a package runner fetches, never the runner itself. */
const COMMAND_SPAN =
  /`(?:(?:npx|bunx|pnpm dlx)(?: -[^\s`]*)* )?([a-z][a-z0-9-]*)(?:@[^\s`]+)? [a-z-][^`]*`/g
const CODE_SPAN = /`[^`]*`/g

const SOURCE_FORM =
  'Open the tool\'s own docs and add "- [<title>](<url>), backing <decision>: "<passage>"" under ## Sources, or cite its `<command> --help` in place of the link. Write "- <tool>: none, <why>" where nothing in the plan rests on how it behaves.'

/**
 * Every line of each section by section name, fenced wording included. A fence's
 * own delimiter reads as blank, since its ticks would pair up as a code span
 * around the wording between them.
 */
function readSections(text: string): Map<string, string> {
  const sections = new Map<string, string>()
  let current: string | undefined

  for (const line of bodyLines(text)) {
    const marker = line.fenced ? null : SECTION.exec(line.text.trim())
    if (marker) {
      current = marker[1] ?? marker[2]
      continue
    }
    if (current === undefined) continue
    const isDelimiter = line.fenced && FENCE.test(line.text.trim())
    const body = isDelimiter ? '' : line.text
    sections.set(current, `${sections.get(current) ?? ''}${body}\n`)
  }

  return sections
}

interface Manifest {
  readonly name?: string
  readonly bin?: string | Readonly<Record<string, string>>
  readonly dependencies?: Readonly<Record<string, string>>
  readonly devDependencies?: Readonly<Record<string, string>>
}

function readManifest(source: string | undefined): Manifest {
  try {
    const parsed: unknown = JSON.parse(source ?? '{}')
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    return {}
  }
}

function scopeOf(name: string): string | undefined {
  return /^@([^/]+)\//.exec(name)?.[1]
}

/** `@playwright/test` and `playwright-core` both belong to the tool `playwright`. */
function toolOf(dependency: string): string {
  return (scopeOf(dependency) ?? dependency).replace(/-core$/, '')
}

/** Leaves out the project's own packages, by workspace version or by scope. */
function dependencyTools(manifest: Manifest): string[] {
  const ownScope = scopeOf(manifest.name ?? '')
  const declared = { ...manifest.dependencies, ...manifest.devDependencies }

  return Object.entries(declared)
    .filter(([name, version]) => {
      const scope = scopeOf(name)
      const isOwn =
        version.startsWith('workspace:') ||
        (scope !== undefined && scope === ownScope)
      return !isOwn && scope !== 'types'
    })
    .map(([name]) => toolOf(name))
}

function ownCommands(manifest: Manifest): Set<string> {
  const bins = typeof manifest.bin === 'object' ? manifest.bin : {}
  const name = manifest.name?.replace(/^@[^/]+\//, '')
  return new Set([...(name ? [name] : []), ...Object.keys(bins)])
}

/**
 * Skips a name opening a sentence or following a colon, since a dependency such
 * as `next` or `open` is also an ordinary word there.
 */
function namesInProse(prose: string, tool: string): boolean {
  const name = RegExp.escape(tool[0].toUpperCase() + tool.slice(1))
  return new RegExp(String.raw`(?<=[a-z0-9,;(]\s?)\b${name}\b`).test(prose)
}

function isNamedIn(sources: string, tool: string): boolean {
  return new RegExp(String.raw`\b${RegExp.escape(tool)}\b`, 'i').test(sources)
}

/**
 * Names each outside tool a plan's instructions rest on that no `## Sources`
 * entry names. It reads tools and never claims, so one source settles every
 * claim about its tool.
 */
export function checkOutsideTools(
  text: string,
  read: CoverageRoot['read'],
): OutsideFinding[] {
  const sections = readSections(text)
  const sources = sections.get('Sources') ?? ''
  const instructions = [...sections]
    .filter(([name]) => INSTRUCTING.has(name))
    .map(([, body]) => body)
    .join('\n')

  const manifest = readManifest(read('package.json'))
  const own = ownCommands(manifest)
  const dependencies = dependencyTools(manifest)
  const commands = new Set([...OUTSIDE_COMMANDS, ...dependencies])
  const prose = instructions.replace(CODE_SPAN, '')

  const hosts = [...instructions.matchAll(LINK_HOST)].map((match) => match[1])
  const run = [...instructions.matchAll(COMMAND_SPAN)]
    .map((match) => match[1])
    .filter((command) => commands.has(command))
  const named = dependencies.filter((tool) => namesInProse(prose, tool))

  return [...new Set([...run, ...named, ...hosts])]
    .filter((tool) => !own.has(tool) && !isNamedIn(sources, tool))
    .map((tool) => ({
      kind: 'source-unstated',
      subject: tool,
      message: `is an outside tool or page the plan relies on, and no ## Sources entry names it. ${SOURCE_FORM}`,
    }))
}
