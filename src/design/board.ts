/** The tallest a page may run, which `design-pick`'s `drawing.md` states under its layout. */
export const PAGE_HEIGHT_LIMIT = 16_000

export interface BoardFrame {
  readonly name: string
  readonly hidden: boolean
  readonly top: number
  readonly bottom: number
}

interface BoardSection {
  readonly name: string
  readonly frames: readonly string[]
}

export interface BoardPage {
  readonly name: string
  readonly frames: readonly BoardFrame[]
  readonly sections: readonly BoardSection[]
}

/** `absent` when the board holds no such page, and `unreadable` when its record lacks a field the readings need. */
export type BoardPageLookup =
  | { readonly kind: 'page'; readonly page: BoardPage }
  | { readonly kind: 'absent' }
  | { readonly kind: 'unreadable' }

export interface BoardReading {
  readonly clean: boolean
  /** Visible frames that belong in a section and sit in none, sorted by name. */
  readonly loose: readonly string[]
  readonly height: number
  readonly tooTall: boolean
  /** The topics an intake page's frames are named for, sorted, or null on any other page. */
  readonly topics: readonly string[] | null
  readonly mixed: boolean
}

const PAGE_NOTE = /^(page-note|notes)(-\d+)?$/
const CAPTION = /^(.+)-caption(-\d|$)/
const STATES_STRIP = /^states-\d+-\d+$/
const SIBLINGS_STRIP = /^siblings-\d/
const WORKING_COPY = /(^|-)live(-|$)/
const CURRENT_STATE = /^(.+?)-current(-|$)/

/** `<cluster nn>-<item n>-<topic>`, whose short item number keeps a drive's `01-404-page` out. */
const INTAKE_PAGE = /^\d{2}-\d{1,2}-./

/** Judges one page against the drawing rules a listing can show. */
export function readBoardPage(page: BoardPage): BoardReading {
  const loose = looseFrames(page)
  const height = pageHeight(page.frames)
  const tooTall = height > PAGE_HEIGHT_LIMIT
  const topics = INTAKE_PAGE.test(page.name) ? frameTopics(page.frames) : null
  const mixed = topics !== null && topics.length > 1
  return {
    clean: loose.length === 0 && !tooTall && !mixed,
    loose,
    height,
    tooTall,
    topics,
    mixed,
  }
}

function looseFrames(page: BoardPage): string[] {
  const drawn = page.frames.filter((frame) => !PAGE_NOTE.test(frame.name))
  if (drawn.length <= 1) return []

  const held = new Set(page.sections.flatMap((section) => section.frames))
  return drawn
    .filter((frame) => !frame.hidden && !held.has(frame.name))
    .map((frame) => frame.name)
    .filter((name) => !isUngrouped(name))
    .toSorted()
}

/** True for a frame the drawing rules leave outside every section. */
function isUngrouped(name: string): boolean {
  return [CAPTION, STATES_STRIP, WORKING_COPY].some((rule) => rule.test(name))
}

function pageHeight(frames: readonly BoardFrame[]): number {
  if (frames.length === 0) return 0
  const top = Math.min(...frames.map((frame) => frame.top))
  const bottom = Math.max(...frames.map((frame) => frame.bottom))
  return bottom - top
}

/**
 * The topics a page's frames open on. A caption states its topic whole, so it
 * settles the names it covers before a current state does, and only a frame
 * neither covers falls back to its first word.
 */
function frameTopics(frames: readonly BoardFrame[]): string[] {
  const names = frames
    .filter((frame) => !frame.hidden)
    .map((frame) => frame.name)
    .filter((name) => !isShared(name))

  const topics = new Set<string>()
  for (const topicOf of [
    (name: string) => CAPTION.exec(name)?.[1],
    (name: string) => CURRENT_STATE.exec(name)?.[1],
    (name: string) => name.split('-')[0],
  ]) {
    const uncovered = names.filter((name) => !isCovered(name, topics))
    for (const name of uncovered) {
      const topic = topicOf(name)
      if (topic !== undefined) topics.add(topic)
    }
  }
  return [...topics].toSorted()
}

/** True for a frame named for its role on the page rather than for a topic. */
function isShared(name: string): boolean {
  return [PAGE_NOTE, STATES_STRIP, SIBLINGS_STRIP, WORKING_COPY].some((rule) =>
    rule.test(name),
  )
}

function isCovered(name: string, topics: ReadonlySet<string>): boolean {
  return [...topics].some((topic) => name.startsWith(`${topic}-`))
}

/**
 * Finds one page in the document `frameboard list --json` prints. Frameboard
 * owns the record, so a missing field reads as `unreadable` and never as a clean
 * page. Only the page asked for is parsed, so another one's fault refuses nothing.
 */
export function findBoardPage(
  listing: unknown,
  project: string,
  page: string,
): BoardPageLookup {
  const projects = field(field(listing, 'data'), 'projects')
  if (!Array.isArray(projects)) return { kind: 'unreadable' }
  const heldProject = projects.find((entry) => field(entry, 'name') === project)
  if (heldProject === undefined) return { kind: 'absent' }

  const pages = field(heldProject, 'pages')
  if (!Array.isArray(pages)) return { kind: 'unreadable' }
  const heldPage = pages.find((entry) => field(entry, 'name') === page)
  if (heldPage === undefined) return { kind: 'absent' }

  const parsed = parsePage(heldPage)
  return parsed === undefined
    ? { kind: 'unreadable' }
    : { kind: 'page', page: parsed }
}

function parsePage(value: unknown): BoardPage | undefined {
  // A page whose layout did not load lists its frames with no section and no real place.
  if ((field(value, 'layoutError') ?? null) !== null) return undefined

  const name = field(value, 'name')
  const frames = parseList(field(value, 'frames'), parseFrame)
  const sections = parseList(field(value, 'sections'), parseSection)
  if (
    typeof name !== 'string' ||
    frames === undefined ||
    sections === undefined
  ) {
    return undefined
  }
  return { name, frames, sections }
}

function parseFrame(value: unknown): BoardFrame | undefined {
  const name = field(value, 'name')
  const hidden = field(value, 'hidden')
  const top = field(field(value, 'box'), 'y')
  const height = field(field(value, 'box'), 'height')
  if (
    typeof name !== 'string' ||
    typeof hidden !== 'boolean' ||
    typeof top !== 'number' ||
    typeof height !== 'number'
  ) {
    return undefined
  }
  return { name, hidden, top, bottom: top + height }
}

function parseSection(value: unknown): BoardSection | undefined {
  const name = field(value, 'name')
  const frames = parseList(field(value, 'frames'), (frame) =>
    typeof frame === 'string' ? frame : undefined,
  )
  if (typeof name !== 'string' || frames === undefined) return undefined
  return { name, frames }
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined
  return (value as Record<string, unknown>)[key]
}

/** Parses every entry, or nothing when the list or one entry does not read. */
function parseList<T>(
  value: unknown,
  parse: (entry: unknown) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const parsed = value.map(parse)
  const read = parsed.filter((entry) => entry !== undefined)
  return read.length === parsed.length ? read : undefined
}
