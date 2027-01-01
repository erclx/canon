import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  cutAtWord,
  firstLine,
  type ReportTitle,
  writtenTitle,
} from '@/feedback/body'
import { regenOne } from '@/indexes/regen'
import { tasksDir } from '@/tasks/archive'
import { type BoardRefusal, moveToBacklog } from '@/tasks/board'
import { claimLabel, type LabelRefused } from '@/tasks/label'
import { backlogDir } from '@/tasks/locate'
import { slugify } from '@/transcripts/metadata'

/** Where a report came from, which the board asks of every task. */
export interface ReportOrigin {
  /** The project the command ran in, used when the report names none. */
  readonly project: string
  /** The roster name and id, undefined for a report filed outside a session. */
  readonly session: string | undefined
  /** `YYYY-MM-DD`. */
  readonly date: string
}

export interface ReportFiled extends ReportTitle {
  readonly ok: true
  /** The absolute path of the task file. */
  readonly path: string
  /** False when the task is on the board and the index could not list it. */
  readonly indexed: boolean
}

export interface ReportRefused {
  readonly ok: false
  readonly reason: BoardRefusal | LabelRefused['reason'] | 'write-failed'
  readonly message: string
}

const SURFACE_MAX_LENGTH = 72
const LIST_MARKER = /^(?:[-*+]|\d+[.)])\s+/
/** The template's fallback for a report whose session settled on no fix. */
const NO_FIX = /^open\.?$/i
const INDEX_ATTEMPTS = 5

/** A link bracket or a pipe in a title breaks the backlog link and the board table built from it. */
function linkSafe(text: string): string {
  return text
    .replace(/[[\]|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function surfaceOf(body: string): string {
  const surface = linkSafe(firstLine(body, 'Surface') ?? 'the toolkit')
  return cutAtWord(surface, SURFACE_MAX_LENGTH)
}

interface TaskName extends ReportTitle {
  /** What the file name is built from, after the label. */
  readonly slug: string
}

function taskName(body: string): TaskName {
  const written = writtenTitle(body)
  const title = linkSafe(written?.title ?? '')
  if (title !== '') {
    return { title, slug: slugify(title), problem: written?.problem }
  }
  const surface = surfaceOf(body)
  return {
    title: `Feedback on ${surface}`,
    slug: slugify(`feedback ${surface}`),
    problem: 'untitled',
  }
}

function outcomeOf(body: string, surface: string): string {
  const fix = firstLine(body, 'Proposed fix')?.replace(LIST_MARKER, '') ?? ''
  return fix === '' || NO_FIX.test(fix) ? `Settle a fix for ${surface}` : fix
}

function yamlQuoted(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

/**
 * Quotes the report, since the board's readers match headings, outcome boxes,
 * and lines such as `Pull request:` at the start of a line.
 */
function quoted(body: string): string {
  return body
    .split('\n')
    .map((line) => `> ${line}`.trimEnd())
    .join('\n')
}

/** The lead opens on fixed words, so an observed line never starts one the board reads. */
function renderTask(title: string, body: string, origin: ReportOrigin): string {
  const project = firstLine(body, 'From project') ?? origin.project
  const session = origin.session ? `, session ${origin.session}` : ''
  const observed = firstLine(body, 'Observed') ?? title

  return `---
title: ${yamlQuoted(title)}
description: ${yamlQuoted(observed)}
---

# ${title}

What was seen: ${observed}

## Outcomes

- [ ] Outcome: ${outcomeOf(body, surfaceOf(body))}

## Findings

- **${project}${session}, ${origin.date}:** Filed through \`canon feedback\`. The report as it was filed.

${quoted(body)}
`
}

/**
 * Regenerates until a pass finds nothing to write. Two reports filed at once can
 * each write an index that misses the other, and the last writer rereads its own.
 */
async function refreshIndex(dir: string): Promise<boolean> {
  try {
    for (let attempt = 0; attempt < INDEX_ATTEMPTS; attempt += 1) {
      const { action } = await regenOne(dir, { dryRun: false })
      if (action !== 'written') return action === 'unchanged'
    }
  } catch {
    return false
  }
  return false
}

/** Takes the report back out, from whichever folder a stopped move left it in. */
async function removeReport(root: string, stem: string): Promise<void> {
  for (const dir of [tasksDir(root), backlogDir(root)]) {
    await rm(join(dir, `${stem}.md`), { force: true })
  }
}

function writeFailure(error: unknown): ReportRefused {
  return {
    ok: false,
    reason: 'write-failed',
    message: error instanceof Error ? error.message : String(error),
  }
}

/**
 * Files a report as a task on the backlog of the board at `root`. A refusal
 * leaves no task file behind, so the caller can hand the whole report back.
 */
export async function fileOnBoard(
  root: string,
  body: string,
  origin: ReportOrigin,
): Promise<ReportFiled | ReportRefused> {
  let filed: string | undefined
  try {
    const claimed = await claimLabel(root)
    if (!claimed.ok) return claimed

    const name = taskName(body)
    const stem = `${claimed.label}-${name.slug}`
    const dir = tasksDir(root)
    const title = `${claimed.label}: ${name.title}`

    filed = stem
    await writeFile(join(dir, `${stem}.md`), renderTask(title, body, origin))

    const placed = await moveToBacklog(root, stem)
    if (!placed.ok) {
      await removeReport(root, stem)
      return { ok: false, reason: placed.reason, message: placed.message }
    }

    const indexed =
      (await refreshIndex(backlogDir(root))) && (await refreshIndex(dir))
    return {
      ok: true,
      path: placed.path,
      indexed,
      title,
      problem: name.problem,
    }
  } catch (error) {
    if (filed !== undefined) await removeReport(root, filed)
    return writeFailure(error)
  }
}
