import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The record of every string a take's pages showed, kept apart from the log so
 * a push can scan a reel for local paths, since the push itself sees only pixels.
 */

export const STRINGS_VERSION = 1

export interface BeatStrings {
  readonly name: string
  readonly strings: readonly string[]
}

export type ReelStringsRead =
  | { readonly kind: 'read'; readonly beats: readonly BeatStrings[] }
  | { readonly kind: 'missing' }
  | { readonly kind: 'malformed' }

/** Writes one beat's strings to `path`, the file `take.json` lists for it. */
export function writeBeatStrings(
  path: string,
  strings: readonly string[],
): void {
  writeFileSync(
    path,
    `${JSON.stringify({ version: STRINGS_VERSION, strings }, null, 2)}\n`,
  )
}

/** Where a reel's strings sit, beside the reel so a push finds them from its path alone. */
export function reelStringsPath(reel: string): string {
  return `${reel}.strings.json`
}

/**
 * Joins the beats' strings into the file beside `reel` and returns its path.
 * A beat whose file is absent or unreadable throws, so no reel carries a
 * record that passes a scan over a beat nothing read.
 */
export function writeReelStrings(
  out: string,
  beats: readonly { readonly name: string; readonly strings: string }[],
  reel: string,
): string {
  const joined = beats.map((beat) => {
    const strings = readStrings(join(out, beat.strings))
    if (strings === undefined) {
      throw new Error(
        `${beat.name} recorded no strings at ${beat.strings}, so the reel's text cannot be scanned. Film the take again.`,
      )
    }
    return { name: beat.name, strings }
  })
  return writeReelBeats(reel, joined)
}

/** Writes what each beat of `reel` showed into the file beside it, and returns that file's path. */
export function writeReelBeats(
  reel: string,
  beats: readonly BeatStrings[],
): string {
  const path = reelStringsPath(reel)
  writeFileSync(
    path,
    `${JSON.stringify({ version: STRINGS_VERSION, beats }, null, 2)}\n`,
  )
  return path
}

/** Reads the strings beside `reel`, telling an absent file from one no scan can trust. */
export function readReelStrings(reel: string): ReelStringsRead {
  let text: string
  try {
    text = readFileSync(reelStringsPath(reel), 'utf8')
  } catch {
    return { kind: 'missing' }
  }
  const record = parse(text)
  if (!isRecord(record) || record.version !== STRINGS_VERSION) {
    return { kind: 'malformed' }
  }
  const { beats } = record
  if (!Array.isArray(beats) || beats.length === 0 || !beats.every(isBeat)) {
    return { kind: 'malformed' }
  }
  return {
    kind: 'read',
    beats: beats.map(({ name, strings }) => ({ name, strings })),
  }
}

function readStrings(path: string): readonly string[] | undefined {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
  const record = parse(text)
  if (!isRecord(record) || record.version !== STRINGS_VERSION) return undefined
  return isStrings(record.strings) ? record.strings : undefined
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isBeat(value: unknown): value is BeatStrings {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    isStrings(value.strings)
  )
}
