import { type IntakeRefused, refuse } from '@/intake/folder'
import { answeredCall, INDEX_FILE } from '@/intake/items'
import {
  addRows,
  builtSection,
  type ClusterFile,
  editOverview,
  isReady,
  itemKey,
  itemRow,
  parseOverview,
  readReadyRows,
  type ReadyRow,
  removeRows,
  renderOverview,
  rowKeys,
  unreadable,
} from '@/intake/overview'
import { type Reach, type ReachLine, readReach } from '@/tasks/approval'

/** The items an agreement names in one cluster file. */
export interface NamedItems {
  readonly file: string
  readonly labels: readonly string[]
}

export interface Agreement {
  /** The items to group under `name`, or to keep apart where it is absent. */
  readonly group?: {
    readonly name: string | undefined
    readonly items: readonly NamedItems[]
  }
  readonly reach?: Reach
}

export interface AgreeWritten {
  readonly ok: true
  readonly slug: string
  readonly path: string
  /** False when the overview already recorded this reach and nothing else was asked. */
  readonly written: boolean
  readonly added: readonly string[]
  /** Rows the group replaced, being the items' own and any bundle nobody agreed to. */
  readonly removed: readonly string[]
}

function joinWords(words: readonly string[]): string {
  if (words.length < 3) return words.join(' and ')
  return `${words.slice(0, -1).join(', ')}, and ${words.at(-1)}`
}

function groupRow(
  name: string | undefined,
  items: readonly NamedItems[],
  today: string,
): string {
  const refs = items
    .map(
      ({ file, labels }) =>
        `\`${file}\` item${labels.length > 1 ? 's' : ''} ${joinWords(labels)}`,
    )
    .join(', ')
  const agreed = `${refs}, agreed by the operator on ${today}`

  return name === undefined
    ? `- Kept apart: ${agreed}`
    : `- Bundle ${name}: ${agreed}, standing in for those items' own rows`
}

function reachRow({ reach, covers, date }: ReachLine): string {
  return `- Reach: ${reach}, covering ${covers} item${covers === 1 ? '' : 's'}, agreed by the operator on ${date}`
}

/** The named items in folder order, each once, or the refusal the first bad ones earn. */
function resolveNamed(
  named: readonly NamedItems[],
  clusters: readonly ClusterFile[],
): readonly NamedItems[] | IntakeRefused {
  const wanted = new Set(
    named.flatMap(({ file, labels }) =>
      labels.map((label) =>
        itemKey(
          file.endsWith('.md') ? file : `${file}.md`,
          label.toLowerCase(),
        ),
      ),
    ),
  )
  const found = clusters.flatMap((cluster) =>
    cluster.items
      .map((item) => ({
        file: cluster.name,
        key: itemKey(cluster.name, item.label),
        item,
      }))
      .filter(({ key }) => wanted.has(key)),
  )

  const known = new Set(found.map(({ key }) => key))
  const missing = [...wanted].filter((key) => !known.has(key))
  if (missing.length > 0) {
    return refuse(
      'no-item',
      `The folder holds no ${joinWords(missing.map(spell))}.`,
      missing.map(spell),
    )
  }

  for (const [call, reason, why] of [
    ['unread', 'unread', 'no answer yet'],
    ['pending', 'undecided', 'an answer that waits on a pick'],
    ['decline', 'declined', 'an answer that declines it'],
  ] as const) {
    const bad = found.filter(({ item }) => answeredCall(item) === call)
    if (bad.length === 0) continue
    const names = bad.map(({ key }) => spell(key))
    return refuse(
      reason,
      `${joinWords(names)} carries ${why}, so nothing was written.`,
      names,
    )
  }

  return clusters
    .map((cluster) => ({
      file: cluster.name,
      labels: found
        .filter(({ file }) => file === cluster.name)
        .map(({ item }) => item.label),
    }))
    .filter(({ labels }) => labels.length > 0)
}

function spell(key: string): string {
  return key.replace('#', ' item ')
}

/** Lands the group row, taking out each row it stands in for. */
function writeGroup(
  lines: string[],
  rows: readonly ReadyRow[],
  name: string | undefined,
  items: readonly NamedItems[],
  clusters: readonly ClusterFile[],
  today: string,
): Pick<AgreeWritten, 'added' | 'removed'> | IntakeRefused {
  const keys = new Set(
    items.flatMap(({ file, labels }) =>
      labels.map((label) => itemKey(file, label)),
    ),
  )
  const touches = (row: ReadyRow) => rowKeys(row).some((key) => keys.has(key))
  const groups = rows.filter(
    (row) => row.kind === 'bundle' || row.kind === 'apart',
  )

  const settled = groups.find((row) => row.agreed && touches(row))
  if (settled) {
    const taken = rowKeys(settled)
      .filter((key) => keys.has(key))
      .map(spell)
    return refuse(
      'grouped',
      `${joinWords(taken)} already sits in ${settled.name === undefined ? 'the Kept apart row' : `the group ${settled.name}`}, so nothing was written.`,
      taken,
    )
  }

  // An unagreed bundle is the filing's proposal, which either answer settles.
  const proposals = groups.filter(touches)
  if (
    name !== undefined &&
    groups.some((row) => row.name === name && !proposals.includes(row))
  ) {
    return refuse('bad-input', `Another group is already named ${name}.`)
  }

  const replaced = rows.filter(
    (row) =>
      proposals.includes(row) ||
      (name !== undefined && row.kind === 'item' && touches(row)),
  )
  const listed = new Set(
    rows
      .filter((row) => row.kind === 'item' && !replaced.includes(row))
      .flatMap(rowKeys),
  )
  const freed = new Set(
    replaced
      .flatMap(rowKeys)
      .filter(
        (key) => !listed.has(key) && !(name !== undefined && keys.has(key)),
      ),
  )
  const own = clusters.flatMap((cluster) =>
    cluster.items
      .filter(
        (item) =>
          freed.has(itemKey(cluster.name, item.label)) &&
          (isReady(item) || answeredCall(item) === 'other'),
      )
      .map((item) => itemRow(cluster.name, item)),
  )
  const row = groupRow(name, items, today)

  const removed = removeRows(lines, replaced)
  addRows(lines, 'item', own)
  addRows(lines, name === undefined ? 'apart' : 'bundle', [row])
  return { added: [...own, row], removed }
}

/**
 * Records what the operator agreed to under `## Ready`, dated `today`. It writes
 * only what it is passed, so a caller owes it the operator's own grouping and reach.
 */
export async function recordAgreement(
  root: string,
  slug: string,
  agreement: Agreement,
  today: string,
): Promise<AgreeWritten | IntakeRefused> {
  const outcome = await editOverview(root, slug, ({ text, clusters }) => {
    if (text === undefined) {
      return refuse(
        'no-overview',
        `No ${INDEX_FILE} in ${slug}. Build it with canon intake overview first.`,
      )
    }

    const overview = parseOverview(text)
    if (typeof overview === 'string') return unreadable(overview)
    const { lines } = builtSection(overview, 'Ready')
    const rows = readReadyRows(lines)
    if (typeof rows === 'string') {
      return unreadable(`carries a \`## Ready\` section where ${rows}`)
    }

    const added: string[] = []
    const removed: string[] = []

    if (agreement.group) {
      const { name } = agreement.group
      const items = resolveNamed(agreement.group.items, clusters)
      if ('ok' in items) return items
      const size = items.flatMap(({ labels }) => labels).length
      if (name !== undefined && size < 2) {
        return refuse('bad-input', 'A group holds two items or more.')
      }

      const group = writeGroup(lines, rows, name, items, clusters, today)
      if ('ok' in group) return group
      added.push(...group.added)
      removed.push(...group.removed)
    }

    if (agreement.reach !== undefined) {
      const unread = clusters.flatMap((cluster) =>
        cluster.items
          .filter((item) => answeredCall(item) === 'unread')
          .map((item) => spell(itemKey(cluster.name, item.label))),
      )
      if (unread.length > 0) {
        return refuse(
          'unread',
          `A reach covers a whole answered folder, and ${unread.length} item(s) carry no answer yet.`,
          unread,
        )
      }

      const line: ReachLine = {
        reach: agreement.reach,
        covers: clusters.reduce((sum, { items }) => sum + items.length, 0),
        date: today,
      }
      const row = reachRow(line)
      const isNewest = () => {
        const newest = readReach(renderOverview(overview))
        return typeof newest === 'object' && reachRow(newest) === row
      }
      if (!isNewest()) {
        addRows(lines, 'reach', [row])
        added.push(row)
        if (!isNewest()) {
          return unreadable(
            'holds another `Reach:` line that is unreadable, dated later, or below `## Ready`',
          )
        }
      }
    }

    return {
      text: added.length > 0 ? renderOverview(overview) : text,
      value: { added, removed },
    }
  })
  if (!outcome.ok) return outcome

  const { file, written, value } = outcome
  return { ok: true, slug: file.slug, path: file.path, written, ...value }
}
