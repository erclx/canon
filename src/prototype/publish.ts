import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import {
  buildPrototype,
  findPlace,
  PAGE,
  type Place,
  type PlaceRefusal,
  shownPage,
} from '@/prototype/build'
import { checkSection, type SectionCheck } from '@/prototype/section-styles'
import {
  appendVersion,
  nextNumber,
  readVersions,
  shownPath,
  sourcePath,
  unlistedNumbers,
} from '@/prototype/versions'

export interface PublishRequest {
  readonly folder: string
  readonly what?: string
  readonly who?: string
  /** `same`, `asked`, or the board frame of a picked option. */
  readonly look?: string
  readonly date: string
}

export type PublishRefusal =
  | PlaceRefusal
  | 'what-missing'
  | 'who-missing'
  | 'look-missing'
  | 'look-unknown'
  | 'look-frame-missing'
  | 'no-page'
  | 'section-unmarked'
  | 'section-repeated'
  | 'section-style-outside'

export type PublishOutcome =
  | {
      readonly kind: 'refused'
      readonly reason: PublishRefusal
      readonly message: string
    }
  | {
      readonly kind: 'unchanged'
      readonly version: number
      readonly unlisted: readonly number[]
    }
  | {
      readonly kind: 'published'
      readonly version: number
      readonly look: string
      readonly source: string
      readonly shown: string
      readonly frames: readonly string[]
      readonly unlisted: readonly number[]
    }

type Refused = Extract<PublishOutcome, { kind: 'refused' }>

/**
 * Saves the page before its line and its line before the board, so a publish
 * that stops halfway leaves no line without a file and the board as it was.
 */
export function publishPrototype(request: PublishRequest): PublishOutcome {
  const read = findPlace(request.folder)
  if (read.kind === 'refused') return read
  const { place } = read

  const what = request.what?.trim()
  const who = request.who?.trim()
  if (!what) {
    return refuse('what-missing', 'Say what changed with --what "<change>".')
  }
  if (!who) {
    return refuse(
      'who-missing',
      'Say who asked with --who, such as --who "the operator".',
    )
  }
  const look = readLook(request.look, place)
  if (typeof look !== 'string') return look

  const path = join(place.folder, PAGE)
  if (!existsSync(path)) {
    return refuse(
      'no-page',
      `No ${PAGE} in ${place.folder}, so there is nothing to publish.`,
    )
  }
  const page = readFileSync(path, 'utf8')
  const section = refuseSection(checkSection(page))
  if (section) return section

  const unlisted = unlistedNumbers(place.folder)
  const last = readVersions(place.folder)[0]?.n
  if (last !== undefined && isSavedAs(place.folder, last, page)) {
    // The publish that saved it may have stopped before its board was written.
    buildPrototype(place)
    return { kind: 'unchanged', version: last, unlisted }
  }

  const version = saveSource(place.folder, page)
  const shown = shownPath(place.folder, version)
  writeFileSync(shown, shownPage(place, page))
  appendVersion(place.folder, {
    n: version,
    date: request.date,
    what,
    who,
    look,
  })
  buildPrototype(place)
  return {
    kind: 'published',
    version,
    look,
    source: sourcePath(place.folder, version),
    shown,
    frames: place.frames,
    unlisted,
  }
}

function refuse(reason: PublishRefusal, message: string): Refused {
  return { kind: 'refused', reason, message }
}

const LOOKS =
  'same when no look changed, asked when the operator asked for this change to a part already picked, or the board frame of the option they picked'

function readLook(look: string | undefined, place: Place): string | Refused {
  const given = look?.trim().replace(/\.html$/, '')
  if (!given) {
    return refuse(
      'look-missing',
      `Say where the look came from with --look: ${LOOKS}.`,
    )
  }
  if (given === 'same' || given === 'asked') return given

  const parts = given.split('/')
  const named = parts.every((part) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part))
  if (!named || (parts.length !== 2 && parts.length !== 3)) {
    return refuse(
      'look-unknown',
      `--look takes ${LOOKS}, as <page>/<frame>. It read ${given}.`,
    )
  }
  const board = dirname(place.project)
  const [frame = '', page = '', project = basename(place.project)] = [
    ...parts,
  ].reverse()
  if (!existsSync(join(board, project, page, `${frame}.html`))) {
    return refuse(
      'look-frame-missing',
      `The board holds no frame ${project}/${page}/${frame}. Draw a new look as an option, and publish it once the operator picks it.`,
    )
  }
  return given
}

function refuseSection(check: SectionCheck): Refused | undefined {
  switch (check.kind) {
    case 'whole':
    case 'section':
      return undefined
    case 'unmarked':
      return refuse(
        'section-unmarked',
        `The ${check.part} of section ${check.id} sits between no marks, so nothing could check it. Put it between ${marks(check.id, check.part)}, empty where the section has none.`,
      )
    case 'repeated':
      return refuse(
        'section-repeated',
        `The page holds the ${check.part} of section ${check.id} more than once. Take the older copy out.`,
      )
    case 'reaches-out':
      return refuse(
        'section-style-outside',
        `${check.selector} is not under #${check.id}, so it would restyle another section. Start it with #${check.id}, or open a name the whole page shares, such as a keyframe, with ${check.id}-.`,
      )
  }
}

function marks(id: string, part: 'markup' | 'style' | 'script'): string {
  return part === 'markup'
    ? `<!-- section: ${id} --> and <!-- end: ${id} -->`
    : `/* section: ${id} */ and /* end: ${id} */`
}

function isSavedAs(folder: string, n: number, page: string): boolean {
  const saved = sourcePath(folder, n)
  return existsSync(saved) && readFileSync(saved, 'utf8') === page
}

/** Takes the next free number, since another session may take the same one first. */
function saveSource(folder: string, page: string): number {
  for (let n = nextNumber(folder); ; n += 1) {
    const path = sourcePath(folder, n)
    mkdirSync(dirname(path), { recursive: true })
    try {
      writeFileSync(path, page, { flag: 'wx' })
      return n
    } catch (error) {
      if (!isTaken(error)) throw error
    }
  }
}

function isTaken(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST'
}
