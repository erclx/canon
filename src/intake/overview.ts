import { existsSync } from 'node:fs'
import { chmod, readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { formatTable } from '@/design/document'
import { parseFrontmatter, readField } from '@/indexes/frontmatter'
import {
  expandLabels,
  LABEL_LIST,
  type Reference,
  readGroupRow,
} from '@/intake/bundles'
import {
  type IntakeRefused,
  listClusters,
  openFolder,
  refuse,
} from '@/intake/folder'
import {
  answeredCall,
  type Call,
  INDEX_FILE,
  type IntakeItem,
  readItems,
  suggestedCall,
} from '@/intake/items'
import { bodyLines } from '@/markdown/scan'
import { withLock } from '@/records/push-lock'
import { writeAtomic } from '@/upstream/cursor'

const LOCK_TIMING = { waitMs: 5_000, staleMs: 30_000 }

/** The sections a rebuild owns, in the order a new overview carries them. */
const BUILT = ['Clusters', 'Verdicts', 'Ready', 'Open questions'] as const
type Built = (typeof BUILT)[number]

const NONE_READY = 'Nothing here is ready to ship yet.'
const NONE_OPEN = 'No question is waiting on an answer.'

const HEADERS = ['File', 'Holds', 'Items', 'Open'] as const
/** Any markdown file name a table cell, a row, or a link can carry. */
const FILE_NAME = '[^`|#()[\\]]+\\.md'
const CLUSTER_NAME = new RegExp(`(?:^|[\`[(])(${FILE_NAME})`)
const COUNT_LINE = /^- (?:Suggested: \d|Answered: \d+ of \d+)/
const QUESTION = new RegExp(
  `^(\\d+)(\\.\\s+\\[.+\\]\\((${FILE_NAME})#(\\d+[a-z]*)(?:-[^)]*)?\\).*)$`,
  'i',
)
const ONE_ITEM = new RegExp(
  `^-\\s+\`(${FILE_NAME})\`\\s+item\\s+(\\d+[a-z]*)\\b`,
  'i',
)
const MANY_ITEMS = new RegExp(
  `^-\\s+\`(${FILE_NAME})\`\\s+items\\s+(${LABEL_LIST})\\b`,
  'i',
)
const REACH_ROW = /^-\s+Reach:/i

export interface ClusterFile {
  readonly name: string
  /** What the file's own frontmatter says it holds, empty when it says nothing. */
  readonly holds: string
  readonly items: readonly IntakeItem[]
}

/** A stretch of the overview under one heading, the heading line first. */
interface Section {
  readonly heading: string
  readonly lines: string[]
}

export interface Overview {
  /** Everything above the first section, being the frontmatter, title, and opening text. */
  readonly head: string[]
  readonly sections: Section[]
}

export interface OverviewWritten {
  readonly ok: true
  readonly slug: string
  readonly path: string
  readonly created: boolean
  /** False when the overview already read this way and was left untouched. */
  readonly written: boolean
  readonly items: number
  readonly open: number
  readonly unread: number
  /** Lines a rebuild took out, since their items are settled, grouped, or gone. */
  readonly dropped: readonly string[]
  /** Items answered in words no token covers and listed in no row, which a person has to place. */
  readonly unplaced: readonly string[]
}

/** One `- ` row under `## Ready` that names items, and the lines it spans. */
export interface ReadyRow {
  readonly kind: 'item' | 'bundle' | 'apart' | 'reach'
  readonly start: number
  readonly count: number
  readonly name: string | undefined
  readonly agreed: boolean
  readonly refs: readonly Reference[]
}

const ROW_ORDER: readonly ReadyRow['kind'][] = [
  'item',
  'bundle',
  'apart',
  'reach',
]

export function itemKey(file: string, label: string): string {
  return `${file}#${label}`
}

/**
 * Splits an overview at its unfenced `#` and `##` headings, or says why it
 * cannot. Joining the parts back gives the text byte for byte.
 */
export function parseOverview(text: string): Overview | string {
  const lines = text.split('\n')
  // The probe line reads as fenced only when a fence above it never closed.
  const marks = bodyLines(`${text}\nprobe\n`)
  if (marks.at(-1)?.fenced) return 'holds a code fence that never closes'

  const starts = marks
    .filter((line) => !line.fenced && /^##?\s/.test(line.text))
    .filter((line, index) => index > 0 || line.text.startsWith('## '))
    .map((line) => line.number - 1)

  const sections = starts.map((start, index) => ({
    heading: lines[start].replace(/^##?\s+/, '').trim(),
    lines: lines.slice(start, starts[index + 1] ?? lines.length),
  }))

  for (const name of BUILT) {
    if (sections.filter((section) => isNamed(section, name)).length > 1) {
      return `holds more than one \`## ${name}\` section`
    }
  }

  return { head: lines.slice(0, starts[0] ?? lines.length), sections }
}

export function renderOverview(overview: Overview): string {
  return [
    ...overview.head,
    ...overview.sections.flatMap((section) => section.lines),
  ].join('\n')
}

function isNamed(section: Section, name: Built): boolean {
  return section.heading.toLowerCase() === name.toLowerCase()
}

/** The named section, added empty in its own order when the overview has none. */
export function builtSection(overview: Overview, name: Built): Section {
  const { head, sections } = overview
  const found = sections.find((section) => isNamed(section, name))
  if (found) return found

  const before = BUILT.slice(0, BUILT.indexOf(name))
  const at =
    sections.findLastIndex((section) =>
      before.some((built) => isNamed(section, built)),
    ) + 1
  const index = at === 0 ? sections.length : at

  const above = index === 0 ? head : sections[index - 1].lines
  if (above.at(-1) !== '') above.push('')

  const section = { heading: name, lines: [`## ${name}`, ''] }
  sections.splice(index, 0, section)
  return section
}

/** Replaces `count` lines at `at` with a block, one blank line on each side of it. */
function putBlock(
  lines: string[],
  at: number,
  count: number,
  block: readonly string[],
): void {
  const above = lines[at - 1]
  const below = lines[at + count]

  if (block.length === 0) {
    const doubled = above === '' && below === ''
    lines.splice(at, count + (doubled ? 1 : 0))
    return
  }

  const inList = (a: string | undefined, b: string) =>
    (/^\s*-\s/.test(a ?? '') && b.startsWith('- ')) ||
    (/^\d+\.\s/.test(a ?? '') && /^\d+\.\s/.test(b))
  const lead = above !== undefined && above !== '' && !inList(above, block[0])
  const trail =
    below === undefined || (below !== '' && !inList(below, block.at(-1) ?? ''))

  lines.splice(
    at,
    count,
    ...(lead ? [''] : []),
    ...block,
    ...(trail ? [''] : []),
  )
}

/** Which lines of a section sit in a code fence, where nothing is a row. */
function fencedLines(lines: readonly string[]): boolean[] {
  return bodyLines(`${lines.join('\n')}\n`).map((line) => line.fenced)
}

/** How many lines a list row spans, its indented continuation included. */
function rowSpan(lines: readonly string[], start: number): number {
  let end = start + 1
  while (end < lines.length && /^\s+\S/.test(lines[end])) end++
  return end - start
}

function readReadyRow(
  text: string,
): Omit<ReadyRow, 'start' | 'count'> | string | undefined {
  if (REACH_ROW.test(text)) {
    return { kind: 'reach', name: undefined, agreed: true, refs: [] }
  }

  const group = readGroupRow(text)
  if (group) {
    const { name } = group
    if ('failed' in group) {
      return `${name === undefined ? 'Kept apart' : `Bundle ${name}`} ${group.failed}`
    }
    return {
      kind: name === undefined ? 'apart' : 'bundle',
      name,
      agreed: group.agreed,
      refs: group.refs,
    }
  }

  const match = ONE_ITEM.exec(text) ?? MANY_ITEMS.exec(text)
  if (!match) return undefined
  return {
    kind: 'item',
    name: undefined,
    agreed: false,
    refs: [{ file: match[1], labels: expandLabels(match[2]) }],
  }
}

/** Every row under `## Ready` that names items or a reach, or the one that cannot be read. */
export function readReadyRows(lines: readonly string[]): ReadyRow[] | string {
  const fenced = fencedLines(lines)
  const rows: ReadyRow[] = []

  for (const [start, text] of lines.entries()) {
    if (fenced[start]) continue
    const row = readReadyRow(text)
    if (typeof row === 'string') return row
    if (row) rows.push({ ...row, start, count: rowSpan(lines, start) })
  }

  return rows
}

export function rowKeys(row: ReadyRow): string[] {
  return row.refs.flatMap((ref) =>
    ref.labels.map((label) => itemKey(ref.file, label)),
  )
}

/** Takes rows out from the bottom up, so each index still holds, and returns their text. */
export function removeRows(
  lines: string[],
  rows: readonly Pick<ReadyRow, 'start' | 'count'>[],
): string[] {
  const removed = rows.map((row) =>
    lines.slice(row.start, row.start + row.count).join('\n'),
  )
  for (const row of rows.toReversed()) putBlock(lines, row.start, row.count, [])
  return removed
}

/**
 * Adds rows of one kind above the first `###` heading, since a heading below it
 * groups rows by a reason no command can read. A reach follows the last one
 * wherever that sits, because the last line within a day is the one that counts.
 */
export function addRows(
  lines: string[],
  kind: ReadyRow['kind'],
  added: readonly string[],
): void {
  if (added.length === 0) return

  const read = readReadyRows(lines)
  const rows = typeof read === 'string' ? [] : read
  const fenced = fencedLines(lines)
  const heading = lines.findIndex(
    (line, index) => !fenced[index] && line.startsWith('###'),
  )
  let end = heading === -1 ? lines.length : heading
  while (end > 1 && lines[end - 1] === '') end--

  const rank = ROW_ORDER.indexOf(kind)
  const zone = rows.filter((row) => row.start < end)
  const above =
    kind === 'reach' && rows.some((row) => row.kind === 'reach')
      ? rows.findLast((row) => row.kind === 'reach')
      : zone.findLast((row) => ROW_ORDER.indexOf(row.kind) <= rank)
  const below = zone.find((row) => ROW_ORDER.indexOf(row.kind) > rank)

  putBlock(
    lines,
    above ? above.start + above.count : (below?.start ?? end),
    0,
    added,
  )
}

export function itemRow(file: string, item: IntakeItem): string {
  return `- \`${file}\` item ${item.label}, ${item.title}`
}

/** Whether an item waits to be promoted, on its answer or on the filing's own call. */
export function isReady(item: IntakeItem): boolean {
  const call = answeredCall(item)
  return (
    call === 'plan' || (call === 'unread' && suggestedCall(item) === 'plan')
  )
}

function isWaiting(item: IntakeItem): boolean {
  const call = answeredCall(item)
  return item.open !== undefined && (call === 'unread' || call === 'pending')
}

function rebuildClusters(
  lines: string[],
  clusters: readonly ClusterFile[],
): string[] | string {
  const fenced = fencedLines(lines)
  const cells = (index: number) =>
    lines[index]
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split(/(?<!\\)\|/)
      .map((cell) => cell.trim())
  const isRow = (index: number) =>
    index < lines.length &&
    !fenced[index] &&
    lines[index].trimStart().startsWith('|')

  const tables = lines
    .map((_, index) => index)
    .filter(
      (index) =>
        isRow(index) &&
        !(index > 0 && isRow(index - 1)) &&
        cells(index)[0].toLowerCase() === 'file',
    )
  if (tables.length > 1) return 'holds more than one table of files'

  const start = tables.at(0)
  const holds = new Map<string, string>()
  const dropped: string[] = []
  let end = start ?? 1

  if (start !== undefined) {
    if (cells(start).join('|') !== HEADERS.join('|')) {
      return `opens its table on other columns than ${HEADERS.join(', ')}`
    }
    end = start + 2
    for (; isRow(end); end++) {
      const row = cells(end)
      const name = CLUSTER_NAME.exec(row[0])?.[1]
      if (name === undefined || row.length !== HEADERS.length) {
        return `holds a table row naming no cluster file, being ${lines[end].trim()}`
      }
      holds.set(name, row[1])
      if (!clusters.some((cluster) => cluster.name === name)) {
        dropped.push(lines[end])
      }
    }
  }

  const table = formatTable(
    HEADERS,
    clusters.map((cluster) => [
      `\`${cluster.name}\``,
      holds.get(cluster.name) || cluster.holds.replace(/(?<!\\)\|/g, '\\|'),
      String(cluster.items.length),
      String(cluster.items.filter(isWaiting).length),
    ]),
  )
  putBlock(lines, start ?? 1, end - (start ?? 1), table.split('\n'))
  return dropped
}

const CALL_NAMES: readonly (readonly [Call, string])[] = [
  ['plan', 'plan'],
  ['ask', 'ask'],
  ['later', 'later'],
  ['decline', 'decline'],
  ['pending', 'waiting on a pick'],
  ['other', 'in other words'],
]

const TALLY = `\\d+ (?:${CALL_NAMES.map(([, name]) => name).join('|')})`
/** A count line exactly as this module writes one, so any other holds words a person added. */
const BUILT_COUNT = new RegExp(
  `^- (?:Suggested: |Answered: \\d+ of \\d+(?:, as |$))(?:${TALLY}(?:, ${TALLY})*)?$`,
)

function tally(calls: readonly Call[]): string {
  return CALL_NAMES.map(
    ([call, name]) =>
      [calls.filter((entry) => entry === call).length, name] as const,
  )
    .filter(([count]) => count > 0)
    .map(([count, name]) => `${count} ${name}`)
    .join(', ')
}

function rebuildVerdicts(
  lines: string[],
  items: readonly IntakeItem[],
): string[] {
  const fenced = fencedLines(lines)
  const picked = lines
    .map((text, start) => ({ text, start, count: 1 }))
    .filter(({ text, start }) => !fenced[start] && COUNT_LINE.test(text))
  const answered = items.map(answeredCall).filter((call) => call !== 'unread')
  const block = [
    `- Suggested: ${tally(items.map(suggestedCall))}`,
    `- Answered: ${answered.length} of ${items.length}${answered.length > 0 ? `, as ${tally(answered)}` : ''}`,
  ]

  const at = picked.at(0)?.start ?? 1
  const gone = new Set(picked.map(({ start }) => start))
  const kept = lines.filter((_, index) => !gone.has(index))
  lines.splice(0, lines.length, ...kept)
  putBlock(lines, at, 0, block)

  return picked
    .map(({ text }) => text)
    .filter((text) => !BUILT_COUNT.test(text))
}

/** States an empty section in words, and takes the words out once it holds something. */
function settleEmpty(lines: string[], sentence: string): void {
  const at = lines.indexOf(sentence)
  const holds = lines.some(
    (line, index) => index > 0 && index !== at && line.trim() !== '',
  )
  if (holds && at !== -1) putBlock(lines, at, 1, [])
  if (!holds && at === -1) putBlock(lines, 1, 0, [sentence])
}

function rebuildReady(
  lines: string[],
  clusters: readonly ClusterFile[],
): string[] | string {
  const rows = readReadyRows(lines)
  if (typeof rows === 'string') return rows

  const known = new Map(
    clusters.flatMap((cluster) =>
      cluster.items.map(
        (item) => [itemKey(cluster.name, item.label), item] as const,
      ),
    ),
  )
  const bundled = new Set(
    rows.filter((row) => row.kind === 'bundle').flatMap(rowKeys),
  )
  for (const row of rows) {
    if (row.kind === 'item') continue
    const missing = rowKeys(row).find((key) => !known.has(key))
    if (missing !== undefined) {
      return `a group row names ${missing.replace('#', ' item ')}, which the folder does not hold`
    }
  }

  const wanted = (key: string) => {
    const item = known.get(key)
    return item !== undefined && isReady(item) && !bundled.has(key)
  }
  // An answer in the operator's own words may accept the item, so its row is not this module's to drop.
  const keeps = (key: string) => {
    const item = known.get(key)
    const isOwnWords = item !== undefined && answeredCall(item) === 'other'
    return wanted(key) || (isOwnWords && !bundled.has(key))
  }
  const single = rows.filter((row) => row.kind === 'item')
  const stale = single.filter((row) => !rowKeys(row).some(keeps))
  const listed = new Set(single.flatMap(rowKeys))
  const added = clusters.flatMap((cluster) =>
    cluster.items
      .filter((item) => {
        const key = itemKey(cluster.name, item.label)
        return wanted(key) && !listed.has(key)
      })
      .map((item) => itemRow(cluster.name, item)),
  )

  const dropped = removeRows(lines, stale)
  addRows(lines, 'item', added)
  settleEmpty(lines, NONE_READY)
  return dropped
}

/** The fragment GitHub gives a heading, which drops punctuation and keeps every space as a hyphen. */
function headingAnchor(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replaceAll(' ', '-')
}

/** The question an item asks, or its title where the question is only the token to answer with. */
function questionText(item: IntakeItem): string {
  const open = item.open ?? ''
  const isToken = open === '' || /^plan, ask, or decline\b/i.test(open)
  return (isToken ? item.title : open).replace(/[[\]]/g, '\\$&')
}

interface QuestionRow {
  readonly start: number
  readonly count: number
  readonly number: number
  /** The line after its number, being the link and any words beside it. */
  readonly rest: string
  readonly key: string
}

function readQuestions(lines: readonly string[]): QuestionRow[] {
  const fenced = fencedLines(lines)
  return lines.flatMap((text, start) => {
    const match = fenced[start] ? null : QUESTION.exec(text)
    if (!match) return []
    return [
      {
        start,
        count: rowSpan(lines, start),
        number: Number(match[1]),
        rest: match[2],
        key: itemKey(match[3], match[4].toLowerCase()),
      },
    ]
  })
}

/**
 * Renumbers the questions still waiting where each one stands, and lists new
 * ones after the last above any `###` heading. A list whose numbers start over
 * starts over again, so questions sorted under headings keep their own counts.
 */
function rebuildQuestions(
  lines: string[],
  clusters: readonly ClusterFile[],
): string[] {
  const waiting = clusters.flatMap((cluster) =>
    cluster.items.filter(isWaiting).map((item) => ({ cluster, item })),
  )
  const keys = new Set(
    waiting.map(({ cluster, item }) => itemKey(cluster.name, item.label)),
  )
  const before = readQuestions(lines)
  const stale = before.filter((row) => !keys.has(row.key))
  const emptied =
    stale.length === before.length ? stale.at(0)?.start : undefined

  // Which list each kept row is in, counted before a removal can hide where one starts over.
  let list = 0
  const lists = before.flatMap((row, index) => {
    if (index > 0 && row.number <= before[index - 1].number) list++
    return keys.has(row.key) ? [list] : []
  })
  const dropped = removeRows(lines, stale)

  const kept = readQuestions(lines).map((row, index) => ({
    ...row,
    list: lists[index],
  }))
  const listed = new Set(kept.map((row) => row.key))
  const added = waiting
    .filter(
      ({ cluster, item }) => !listed.has(itemKey(cluster.name, item.label)),
    )
    .map(({ cluster, item }) => {
      const anchor = headingAnchor(`${item.label}. ${item.title}`)
      return `. [${questionText(item)}](${cluster.name}#${anchor})`
    })

  const fenced = fencedLines(lines)
  const heading = lines.findIndex(
    (line, index) => !fenced[index] && line.startsWith('###'),
  )
  const above = kept.filter((row) => heading === -1 || row.start < heading)
  const last = above.at(-1)
  const joined = last?.list ?? (heading === -1 ? 0 : -1)

  const counts = new Map<number, number>()
  const next = (key: number) => {
    const number = (counts.get(key) ?? 0) + 1
    counts.set(key, number)
    return number
  }
  for (const row of above) lines[row.start] = `${next(row.list)}${row.rest}`
  const block = added.map((rest) => `${next(joined)}${rest}`)
  for (const row of kept.slice(above.length)) {
    lines[row.start] = `${next(row.list)}${row.rest}`
  }

  const at = last ? last.start + last.count : (emptied ?? 1)
  if (block.length > 0) {
    putBlock(lines, heading === -1 ? at : Math.min(at, heading), 0, block)
  }
  settleEmpty(lines, NONE_OPEN)
  return dropped
}

/** Rebuilds the four sections in place and returns the rows that went, or why one cannot be read. */
export function rebuildOverview(
  overview: Overview,
  clusters: readonly ClusterFile[],
): string[] | string {
  const items = clusters.flatMap((cluster) => cluster.items)

  const table = rebuildClusters(
    builtSection(overview, 'Clusters').lines,
    clusters,
  )
  if (typeof table === 'string') {
    return `carries a \`## Clusters\` section that ${table}`
  }

  const counts = rebuildVerdicts(
    builtSection(overview, 'Verdicts').lines,
    items,
  )

  const ready = rebuildReady(builtSection(overview, 'Ready').lines, clusters)
  if (typeof ready === 'string') {
    return `carries a \`## Ready\` section where ${ready}`
  }

  const questions = rebuildQuestions(
    builtSection(overview, 'Open questions').lines,
    clusters,
  )
  return [...table, ...counts, ...ready, ...questions]
}

/** A new overview up to its first built section, with the words only a person can write left as slots. */
function newOverview(slug: string, today: string): string {
  const words = slug.replace(/^\d+-/, '').replaceAll('-', ' ')
  const title = words.charAt(0).toUpperCase() + words.slice(1)

  return `---
title: ${title}
description: <one line naming what the dump covers>
date: ${today}
---

# ${title}

<One line on what the dump covers and the commit it was measured against.>

## The answer contract

\`You:\` ships empty and empty means unread. Accepting a verdict is typed as \`- **You:** ok\`. Nothing here is decided by silence.
`
}

/** Every file holding an item, in read order, since a note beside them is no cluster. */
export async function readClusterFiles(folder: string): Promise<ClusterFile[]> {
  const files = await Promise.all(
    (await listClusters(folder)).map(async (name) => {
      const text = await readFile(join(folder, name), 'utf8')
      const holds = readField(parseFrontmatter(text), 'description') ?? ''
      return { name, holds, items: readItems(text) }
    }),
  )
  return files.filter(({ items }) => items.length > 0)
}

export interface OverviewFile {
  readonly folder: string
  readonly slug: string
  readonly path: string
  /** The overview as read, absent when the folder has none. */
  readonly text: string | undefined
  readonly clusters: readonly ClusterFile[]
}

/**
 * Reads, edits, and writes one overview under a lock beside it, so two commands
 * on a folder run in turn. A person's editor takes no lock, so the file is
 * compared again before the write. An edit returning the same text writes nothing.
 */
export async function editOverview<T>(
  root: string,
  slug: string,
  edit: (
    file: OverviewFile,
  ) => { readonly text: string; readonly value: T } | IntakeRefused,
): Promise<
  | {
      readonly ok: true
      readonly file: OverviewFile
      readonly written: boolean
      readonly value: T
    }
  | IntakeRefused
> {
  const folder = await openFolder(root, slug)
  if (typeof folder !== 'string') return folder

  const path = join(folder, INDEX_FILE)
  const read = async () =>
    existsSync(path) ? await readFile(path, 'utf8') : undefined

  const locked = await withLock(`${path}.lock`, LOCK_TIMING, async () => {
    const [text, clusters] = await Promise.all([
      read(),
      readClusterFiles(folder),
    ])
    const file = { folder, slug: basename(folder), path, text, clusters }

    const edited = edit(file)
    if ('ok' in edited) return edited

    const written = edited.text !== text
    if (written) {
      if ((await read()) !== text) {
        return refuse(
          'changed',
          `${INDEX_FILE} changed while this call ran, so nothing was written. Run it again.`,
        )
      }
      const mode = text === undefined ? undefined : (await stat(path)).mode
      await writeAtomic(path, edited.text)
      if (mode !== undefined) await chmod(path, mode)
    }
    return { ok: true as const, file, written, value: edited.value }
  })

  return locked.busy
    ? refuse(
        'busy',
        `Another command holds ${path}.lock. Run this one again once it finishes.`,
      )
    : locked.value
}

function listUnplaced(
  overview: Overview,
  clusters: readonly ClusterFile[],
): string[] {
  const rows = readReadyRows(builtSection(overview, 'Ready').lines)
  const placed = new Set(typeof rows === 'string' ? [] : rows.flatMap(rowKeys))

  return clusters.flatMap(({ name, items }) =>
    items
      .filter(
        (item) =>
          answeredCall(item) === 'other' &&
          !placed.has(itemKey(name, item.label)),
      )
      .map((item) => `${name} item ${item.label}`),
  )
}

/** The refusal for an overview no command can edit without losing something in it. */
export function unreadable(why: string): IntakeRefused {
  return refuse(
    'unreadable',
    `${INDEX_FILE} ${why}, so nothing was written. Fix it by hand and run this again.`,
  )
}

/** Builds the overview of a folder from its items, or rebuilds the parts of one it built. */
export async function writeOverview(
  root: string,
  slug: string,
  today: string,
): Promise<OverviewWritten | IntakeRefused> {
  const outcome = await editOverview(root, slug, (file) => {
    if (file.clusters.length === 0) {
      return refuse('no-item', `${file.slug} holds no item to index.`)
    }

    const overview = parseOverview(file.text ?? newOverview(file.slug, today))
    if (typeof overview === 'string') return unreadable(overview)

    const dropped = rebuildOverview(overview, file.clusters)
    if (typeof dropped === 'string') return unreadable(dropped)

    return {
      text: `${renderOverview(overview).replace(/\n+$/, '')}\n`,
      value: { dropped, unplaced: listUnplaced(overview, file.clusters) },
    }
  })
  if (!outcome.ok) return outcome

  const { file, written, value } = outcome
  const items = file.clusters.flatMap((cluster) => cluster.items)
  return {
    ok: true,
    slug: file.slug,
    path: file.path,
    created: file.text === undefined,
    written,
    items: items.length,
    open: items.filter(isWaiting).length,
    unread: items.filter((item) => answeredCall(item) === 'unread').length,
    ...value,
  }
}
