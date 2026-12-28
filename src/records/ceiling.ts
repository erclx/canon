import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ceilingFor, lengthExemption } from '@/markdown/ceiling'
import { documentHeight } from '@/markdown/structure'

/** Rendered lines under a document's own gate ceiling from which it counts as near it. */
const NEAR_MARGIN = 20

/** The fixed phrase an entry uses to state an edit replaces lines in place. */
const IN_PLACE_PHRASE = 'adds no line'

export interface CeilingFinding {
  readonly kind: 'ceiling-unstated'
  readonly subject: string
  readonly message: string
}

/** Reads a project-relative document, or nothing where it does not exist yet. */
export type ReadDocument = (rel: string) => string | undefined

export function documentReader(root: string): ReadDocument {
  return (rel) => {
    const path = join(root, rel)
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined
  }
}

function spans(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((match) =>
    match[1].trim().replace(/^\.\//, ''),
  )
}

/** Splits an entry at its first colon outside a code span. */
export function splitAtColon(entry: string): [string, string] {
  let inSpan = false
  for (let at = 0; at < entry.length; at++) {
    if (entry[at] === '`') inSpan = !inSpan
    if (entry[at] === ':' && !inSpan) {
      return [entry.slice(0, at), entry.slice(at + 1)]
    }
  }
  return [entry, '']
}

const isMarkdown = (path: string) => /\.md$/i.test(path)

/** Joins a wrapped line or nested bullet onto the entry above it. */
function readEntries(lines: readonly string[]): string[] {
  const entries: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    if (trimmed.startsWith('- ')) entries.push(trimmed)
    else if (entries.length > 0) entries[entries.length - 1] += ` ${trimmed}`
  }
  return entries
}

/**
 * Reports each entry whose first-span markdown target is near the ceiling and
 * names no second markdown path. Measured with the gate's own height.
 */
export function checkCeiling(
  filesToTouch: readonly string[],
  read: ReadDocument,
): CeilingFinding[] {
  const findings: CeilingFinding[] = []
  const seen = new Set<string>()

  for (const entry of readEntries(filesToTouch)) {
    const [head, tail] = splitAtColon(entry)
    const [target] = spans(head)
    const rest = spans(tail)
    if (target === undefined || !isMarkdown(target) || seen.has(target))
      continue

    const source = read(target)
    if (source === undefined || lengthExemption(target, source) !== null)
      continue

    const lines = documentHeight(source)
    const ceiling = ceilingFor(target)
    const near = ceiling - NEAR_MARGIN
    if (lines < near) continue

    seen.add(target)
    const stated =
      tail.toLowerCase().includes(IN_PLACE_PHRASE) ||
      rest.some((path) => isMarkdown(path) && path !== target)
    if (stated) continue

    findings.push({
      kind: 'ceiling-unstated',
      subject: target,
      message: `renders at ${lines} lines, ${near} or more of the ${ceiling} ceiling, and its entry names no second markdown path for the new content and does not say "${IN_PLACE_PHRASE}". Say in the entry which reference the content goes to or which split comes first.`,
    })
  }

  return findings
}
