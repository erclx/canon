import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  archiveDir,
  declinedDir,
  readOutcomes,
  readPendingBranches,
  readPullRequest,
  tasksDir,
} from '@/tasks/archive'
import type { TrunkReader } from '@/tasks/trunk'
import type {
  BoardGroup,
  Finding,
  Untested,
  BoardRow,
} from '@/tasks/validate/types'
import {
  linkTargets,
  stemOf,
  readPaths,
  sharesPath,
  RANK_VERB,
  listTaskStems,
} from '@/tasks/validate/read-board'

/** The task stems in each folder a bare label can resolve through, live first. */
interface LabelFolders {
  readonly live: readonly string[]
  readonly archived: readonly string[]
  readonly declined: readonly string[]
}

type LabelCitation =
  | { readonly kind: 'stems'; readonly stems: readonly string[] }
  | { readonly kind: 'ambiguous'; readonly label: string }

/**
 * Reads every bare `vNNN.N` phase label a `Waiting on` cell names outside a
 * link, each resolved to one task, the live folder answering first. Two matches
 * leave the row untested, and a label no folder holds reads as prose.
 */
function bareLabels(cell: string, folders: LabelFolders): LabelCitation {
  const prose = cell.replace(/\[[^\]]*\]\([^)]*\)/g, ' ')
  const stems: string[] = []

  for (const match of prose.matchAll(/\bv\d+\.\d+\b/g)) {
    const prefix = `${match[0]}-`
    for (const folder of [folders.live, folders.archived, folders.declined]) {
      const hits = folder.filter((stem) => stem.startsWith(prefix))
      if (hits.length > 1) return { kind: 'ambiguous', label: match[0] }
      if (hits.length === 1) {
        if (!stems.includes(hits[0])) stems.push(hits[0])
        break
      }
    }
  }

  return { kind: 'stems', stems }
}

/**
 * Tests every task a cell cites by bare label, and reports the row only when
 * none of them is still open. A cell naming settled history beside its live
 * blocker would otherwise read as settled on the history alone.
 */
async function checkCitedTasks(
  group: BoardGroup,
  subject: string,
  stems: readonly string[],
  root: string,
  trunk: TrunkReader,
): Promise<CitedResult> {
  const results = await Promise.all(
    stems.map((stem) => checkCitedTask(group, subject, stem, root, trunk)),
  )
  const open = results.some(
    (result) => result.findings.length === 0 && result.untested.length === 0,
  )
  if (open) return nothing()

  return {
    findings: results.flatMap((result) => result.findings),
    untested: results.flatMap((result) => result.untested),
  }
}

async function readLabelFolders(root: string): Promise<LabelFolders> {
  const read = async (dir: string): Promise<string[]> =>
    existsSync(dir) ? listTaskStems(dir) : []
  const [live, archived, declined] = await Promise.all([
    read(tasksDir(root)),
    read(archiveDir(root)),
    read(declinedDir(root)),
  ])

  return { live, archived, declined }
}

/** Where a blocker clause ends. A comma after a label ends it, a dot inside a filename does not, and `and` does not. */
const BLOCKER_BREAK = /\.(?=\s|$)|[;,]|\bbecause\b/i

/** The phrase a `Waiting on` cell carries to keep a row out of every automatic launch. */
const OPERATOR_HELD = /launch\s+on\s+the\s+operator['’]s\s+word/i

/** Whether a cell holds its row for the operator's word, so no wave launches it. */
export function isOperatorHeld(cell: string): boolean {
  return OPERATOR_HELD.test(cell)
}

/** A verb saying the row sits beside a task, never behind it. A bare `with` is one, since a blocker never opens on it. */
const BESIDE_VERB = new RegExp(
  `${RANK_VERB.source}|\\bshares\\b|\\brebases\\b|\\bwith\\b`,
  'i',
)

/** A word saying the tasks after it gate the row, whatever placing verb came before it in the clause. */
const BLOCKER_VERB =
  /\b(?:after|behind|waits?\s+(?:on|for)|waiting\s+on|depends\s+on|blocked\s+(?:by|on)|needs|once|until)\b/i

/** A task followed by `merging`, which gates even inside a placing verb's reach. */
const MERGING_TASK = /(?:\uE000\d+\uE001|\bv\d+\.\d+\b)(?=\s+merging\b)/gi

/** What a clause leaves once its citations, `and`, and punctuation go, which is nothing for a bare list of tasks. */
const CITATION_LIST_RESIDUE = /\uE000\d+\uE001|\bv\d+\.\d+\b|\band\b|[\s,&]/gi

/** One clause of a `Waiting on` cell as read, and the tasks it blocks on. */
export interface BlockerClause {
  readonly clause: string
  readonly stems: readonly string[]
}

/**
 * The part of a clause that can gate. A placing verb cuts what follows it up
 * to the next blocker verb, sparing a task followed by `merging`, and a blocker
 * verb ahead of it governs the rest.
 */
function gatingText(clause: string): string {
  const placing = clause.search(BESIDE_VERB)
  if (placing < 0) return clause

  const blocker = clause.search(BLOCKER_VERB)
  if (blocker >= 0 && blocker < placing) return clause

  const cut = clause.slice(placing, blocker < 0 ? undefined : blocker)
  const spared = (cut.match(MERGING_TASK) ?? []).join(' ')
  const tail = blocker < 0 ? '' : clause.slice(blocker)
  return `${clause.slice(0, placing)} ${spared} ${tail}`
}

/**
 * Reads each clause of a `Waiting on` cell. A placing verb never gates what it
 * governs, and a bare list of tasks after a placing clause joins it. Links are
 * masked so a filename's dot is no break.
 */
export async function readBlockerClauses(
  cell: string,
  root: string,
): Promise<BlockerClause[]> {
  const links: string[] = []
  const masked = cell.replace(/\[[^\]]*\]\([^)]*\)/g, (link) => {
    links.push(link)
    return `\uE000${links.length - 1}\uE001`
  })
  const restore = (text: string) =>
    text.replace(/\uE000(\d+)\uE001/g, (_, index) => links[Number(index)])
  const folders = await readLabelFolders(root)

  const read = (text: string): string[] => {
    const cited = linkTargets(text)
      .map((target) => target.split('#')[0])
      .filter((target) => target && !target.includes('/'))
      .map((target) => stemOf(target))
    const bare = bareLabels(text.replace(/\uE000\d+\uE001/g, ' '), folders)
    const labels = bare.kind === 'stems' ? bare.stems : []
    return [
      ...new Set([...cited, ...labels].filter((stem) => stem !== undefined)),
    ]
  }

  const pieces = masked.split(new RegExp(`(${BLOCKER_BREAK.source})`, 'i'))
  let placing: boolean = false
  const clauses: BlockerClause[] = []
  for (let index = 0; index < pieces.length; index += 2) {
    const clause = pieces[index].trim()
    if (!clause) continue

    const afterComma = (pieces[index - 1] ?? '').trim() === ','
    const joins: boolean =
      placing && afterComma && clause.replace(CITATION_LIST_RESIDUE, '') === ''
    const stems: string[] = joins ? [] : read(restore(gatingText(clause)))
    const verb = clause.search(BESIDE_VERB)
    placing =
      joins ||
      (verb >= 0 &&
        stems.length === 0 &&
        clause.search(BLOCKER_VERB) < 0 &&
        read(restore(clause.slice(verb))).length > 0)
    clauses.push({ clause: restore(clause), stems })
  }

  return clauses
}

/** What one blocker citation produced, since a row can be neither settled nor open. */
interface CitedResult {
  readonly findings: readonly Finding[]
  readonly untested: readonly Untested[]
}

function nothing(): CitedResult {
  return { findings: [], untested: [] }
}

/**
 * Reports what a cited task does to the row waiting on it. An archived file
 * settles the row, and a live one only once its pull request is on the trunk,
 * since outcomes are ticked first. A citation in neither folder is a broken pointer.
 */
async function checkCitedTask(
  group: BoardGroup,
  subject: string,
  cited: string,
  root: string,
  trunk: TrunkReader,
): Promise<CitedResult> {
  const live = join(tasksDir(root), `${cited}.md`)

  if (!existsSync(live)) {
    if (existsSync(join(archiveDir(root), `${cited}.md`))) {
      return settled(group, subject, `waits on ${cited}, which is archived.`)
    }

    if (existsSync(join(declinedDir(root), `${cited}.md`))) {
      return {
        findings: [
          {
            kind: 'blocker-declined',
            group,
            subject,
            message: `waits on ${cited}, which was declined.`,
          },
        ],
        untested: [],
      }
    }

    return {
      findings: [
        {
          kind: 'blocker-unresolved',
          group,
          subject,
          message: `waits on ${cited}, which is neither on the board nor archived.`,
        },
      ],
      untested: [],
    }
  }

  const text = await readFile(live, 'utf8')
  const { open, closed, operator } = readOutcomes(text)
  if (open.length > 0 || closed.length + operator.length === 0) {
    return nothing()
  }

  const pending = readPendingBranches(text)
  if (pending.length > 0) {
    return untestedRow(
      group,
      subject,
      `waits on ${cited}, which closed every outcome but holds a pending branch (${pending.join(', ')}) that has yet to record its pull request.`,
    )
  }

  // Only the newest slice says whether the work reached trunk, since an earlier one closed unmerged.
  const pullRequest = readPullRequest(text).at(-1)
  if (pullRequest === undefined) {
    return untestedRow(
      group,
      subject,
      `waits on ${cited}, which closed every outcome but names no pull request, so nothing tests whether the work reached the trunk.`,
    )
  }

  const landed = await trunk(pullRequest)
  if (landed === undefined) {
    return untestedRow(
      group,
      subject,
      `waits on ${cited}, whose pull request #${pullRequest} could not be read against the trunk.`,
    )
  }

  if (!landed) return nothing()

  return settled(
    group,
    subject,
    `waits on ${cited}, whose pull request #${pullRequest} reached the trunk.`,
  )
}

/** What a cited blocker reads as: merged, still open, or neither where nothing confirms a merge. */
export type BlockerState = 'settled' | 'open' | 'unconfirmed'

/** Reads one cited task the way the parked-row check does, so a verb clears only what `validate` reports. */
export async function readBlockerState(
  cited: string,
  root: string,
  trunk: TrunkReader,
): Promise<BlockerState> {
  const { findings, untested } = await checkCitedTask(
    'Up next',
    cited,
    cited,
    root,
    trunk,
  )
  if (findings.some(({ kind }) => kind === 'blocker-settled')) return 'settled'
  return findings.length + untested.length === 0 ? 'open' : 'unconfirmed'
}

function settled(
  group: BoardGroup,
  subject: string,
  message: string,
): CitedResult {
  return {
    findings: [{ kind: 'blocker-settled', group, subject, message }],
    untested: [],
  }
}

function untestedRow(
  group: BoardGroup,
  subject: string,
  message: string,
): CitedResult {
  return { findings: [], untested: [{ group, subject, message }] }
}

/**
 * Re-takes the cited-task and cited-path blockers outside `## In flight`, and
 * returns a row neither half reached as untested, so silence never reads clean.
 */
export async function checkParked(
  rows: readonly BoardRow[],
  root: string,
  trunk: TrunkReader,
): Promise<{ findings: Finding[]; untested: Untested[] }> {
  const findings: Finding[] = []
  const untested: Untested[] = []
  const running = rows.filter((row) => row.group === 'In flight')
  const folders = await readLabelFolders(root)

  for (const row of rows) {
    if (row.group === 'In flight') continue

    const subject = row.stem ?? row.label
    const cell = row.waiting ?? ''
    const bare = bareLabels(cell, folders)
    const clauses = await readBlockerClauses(cell, root)
    const cited = [...new Set(clauses.flatMap((clause) => clause.stems))]
    const contested = readPaths(cell)

    if (bare.kind === 'ambiguous') {
      untested.push({
        group: row.group,
        subject,
        message: `waits on ${bare.label}, which labels more than one task, so the blocker is not read.`,
      })
      continue
    }

    if (cited.length > 0) {
      const result = await checkCitedTasks(
        row.group,
        subject,
        cited,
        root,
        trunk,
      )
      findings.push(...result.findings)
      untested.push(...result.untested)
    }

    const held = contested.filter((path) =>
      running.some((run) =>
        (run.touches ?? []).some((other) => sharesPath(path, other)),
      ),
    )

    if (contested.length > 0 && held.length === 0) {
      findings.push({
        kind: 'blocker-settled',
        group: row.group,
        subject,
        message: `waits on ${contested.join(', ')}, which nothing under In flight holds.`,
      })
    }

    if (cited.length === 0 && contested.length === 0) {
      untested.push({
        group: row.group,
        subject,
        message:
          'cites no task and no file, so neither half of its blocker is mechanical.',
      })
    }
  }

  return { findings, untested }
}
