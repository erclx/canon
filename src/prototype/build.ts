import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { sectionId } from '@/prototype/section-styles'
import {
  readVersions,
  shownPath,
  sourcePath,
  type Version,
} from '@/prototype/versions'

/**
 * Puts the version bar on a prototype's newest version and writes it to the
 * frames its board page already has. The board owns adding a frame.
 */

export const PAGE = 'page.html'
const SCENARIOS = 'scenarios.js'

/** Styles every section prototype of a project shows, beside their folders. */
const SHARED = 'prototype-shared.css'

/** What an open page reads to learn that a newer version is out. */
const LIST = 'versions.json'

export interface Place {
  /** The prototype's own folder, `<project>/assets/<page>`. */
  readonly folder: string
  /** The board page's name, which the folder shares. */
  readonly page: string
  readonly project: string
  readonly frames: readonly string[]
}

export type PlaceRefusal = 'not-in-assets' | 'no-prototype-frame'

export type PlaceRead =
  | { readonly kind: 'placed'; readonly place: Place }
  | {
      readonly kind: 'refused'
      readonly reason: PlaceRefusal
      readonly message: string
    }

export function findPlace(path: string): PlaceRead {
  const folder = resolve(path)
  const page = basename(folder)
  const assets = dirname(folder)
  if (basename(assets) !== 'assets') {
    return {
      kind: 'refused',
      reason: 'not-in-assets',
      message: `${folder} is not directly in a board project's assets folder. Name the prototype as <project>/assets/<page>, after the board page that shows it.`,
    }
  }
  const project = dirname(assets)
  const frames = prototypeFrames(join(project, page))
  if (frames.length === 0) {
    return {
      kind: 'refused',
      reason: 'no-prototype-frame',
      message: `The board page ${basename(project)}/${page} holds no prototype-<px> frame. Add one with frameboard frame add ${page}/prototype-1280 --width 1280 --device on --scroll.`,
    }
  }
  return { kind: 'placed', place: { folder, page, project, frames } }
}

function prototypeFrames(directory: string): string[] {
  if (!existsSync(directory)) return []
  return readdirSync(directory)
    .filter((name) => /^prototype-\d+\.html$/.test(name))
    .sort()
    .map((name) => join(directory, name))
}

export interface Build {
  readonly version: number
  readonly frames: readonly string[]
}

export function newestVersion(place: Place): number | undefined {
  return openable(place.folder)[0]?.n
}

/** Undefined where nothing is published yet, since a build raises no number. */
export function buildPrototype(place: Place): Build | undefined {
  const versions = openable(place.folder)
  const newest = versions[0]?.n
  if (newest === undefined) return undefined

  const page = framePage(place, newest, versions)
  for (const frame of place.frames) writeFileSync(frame, page)
  // After the frames, so an open page told of a version finds it on reload.
  writeFileSync(join(place.folder, LIST), listing(versions))

  // Another session may have published while these were being written.
  if (newestVersion(place) !== newest) return buildPrototype(place)
  return { version: newest, frames: place.frames }
}

/** Leaves out a line whose saved page is gone, since the bar could not open it. */
function openable(folder: string): Version[] {
  return readVersions(folder).filter(
    ({ n }) =>
      existsSync(sourcePath(folder, n)) && existsSync(shownPath(folder, n)),
  )
}

function listing(versions: readonly Version[]): string {
  return JSON.stringify(
    versions.map(({ n, date, what }) => ({ n, date, what })),
  )
}

/** The page a reader opens by itself, which carries no bar of its own. */
export function shownPage(place: Place, source: string): string {
  // A saved copy sits in `assets/`, one folder away from the frame it was written for.
  return withSharedStyles(place, source).replace(
    /(["'`(=,\s])\.\.\/assets\//g,
    (_match, before: string) => `${before}../`,
  )
}

function framePage(
  place: Place,
  newest: number,
  versions: readonly Version[],
): string {
  const source = readFileSync(sourcePath(place.folder, newest), 'utf8')
  const data = JSON.stringify({
    rows: versions.map(({ n, date, what }) => ({ n, date, what })),
    folder: `../assets/${place.page}/`,
  }).replaceAll('<', '\\u003c')
  const scenarios = join(place.folder, SCENARIOS)

  return insertBefore(
    withSharedStyles(place, source),
    '</body>',
    'last',
    [
      `<prototype-bar data-version="${newest}"><template shadowrootmode="open">`,
      `<style>\n${asset('styles.css')}</style>`,
      asset('markup.html').trimEnd(),
      `<script type="application/json" class="data">${data}</script>`,
      '</template></prototype-bar>',
      script('', asset('script.js')),
      ...(existsSync(scenarios)
        ? [script(' type="module"', readFileSync(scenarios, 'utf8'))]
        : []),
      '',
    ].join('\n'),
  )
}

function asset(name: string): string {
  return readFileSync(new URL(`./bar/${name}`, import.meta.url), 'utf8')
}

function script(attributes: string, code: string): string {
  const safe = code.replace(/<\/script/gi, '<\\/script')
  return `<script${attributes}>\n${safe}</script>`
}

function withSharedStyles(place: Place, page: string): string {
  const shared = join(dirname(place.folder), SHARED)
  if (!sectionId(page) || !existsSync(shared)) return page
  const css = readFileSync(shared, 'utf8')
  return insertBefore(page, '</head>', 'first', `<style>\n${css}</style>\n`)
}

function insertBefore(
  page: string,
  tag: string,
  which: 'first' | 'last',
  added: string,
): string {
  const found = [...page.matchAll(new RegExp(tag, 'gi'))]
  const at = found.at(which === 'first' ? 0 : -1)?.index
  if (at === undefined)
    return which === 'first' ? `${added}${page}` : `${page}${added}`
  return `${page.slice(0, at)}${added}${page.slice(at)}`
}
