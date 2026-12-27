import { existsSync, statSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Turns the files and served addresses `--frames` names into targets the walk
 * opens. A file is labeled by its path under the shared directory and an address
 * by its path on the board, since a round's arms repeat basenames across pages.
 */

export interface FrameTarget {
  readonly label: string
  readonly url: string
  /** The width the frame was drawn at, absent where its name ends in none. */
  readonly width?: number
}

export type FrameResolution =
  | { readonly kind: 'resolved'; readonly frames: readonly FrameTarget[] }
  | { readonly kind: 'missing'; readonly paths: readonly string[] }

export function resolveFrames(
  paths: readonly string[],
  cwd: string,
): FrameResolution {
  const files = paths.filter((path) => !isAddress(path))
  const missing = files.filter((path) => !isFile(resolve(cwd, path)))
  if (missing.length > 0) return { kind: 'missing', paths: missing }

  const base = commonDirectory(files.map((path) => dirname(resolve(cwd, path))))
  return {
    kind: 'resolved',
    frames: paths.map((path) => {
      if (isAddress(path)) return target(addressLabel(path), path)
      const absolute = resolve(cwd, path)
      const label = relative(base, absolute).split(sep).join('/')
      return target(label, pathToFileURL(absolute).href)
    }),
  }
}

function target(label: string, url: string): FrameTarget {
  const width = drawnWidth(label)
  return { label, url, ...(width === undefined ? {} : { width }) }
}

function isAddress(path: string): boolean {
  return /^https?:\/\//i.test(path) && URL.canParse(path)
}

/** A board serves every frame under `/frames/`, which says nothing in a label. */
function addressLabel(address: string): string {
  return new URL(address).pathname.replace(/^\/(frames\/)?/, '')
}

/** The narrowest width a round measures, so a shorter number in a name is no width. */
const NARROWEST_PX = 320

/** A round names each frame `<arm>-<px>`, which is the width its text was drawn for. */
function drawnWidth(label: string): number | undefined {
  const width = Number(label.match(/-(\d{3,4})\.html$/)?.[1])
  return width >= NARROWEST_PX ? width : undefined
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile()
}

function commonDirectory(directories: readonly string[]): string {
  const [first = [], ...rest] = directories.map((directory) =>
    directory.split(sep),
  )
  let depth = first.length
  for (const parts of rest) {
    let shared = 0
    while (shared < depth && parts[shared] === first[shared]) shared += 1
    depth = shared
  }
  return first.slice(0, depth).join(sep) || sep
}
