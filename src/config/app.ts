import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The one file a project's app settings live in, one table per concern. */
export const APP_CONFIG_REL = join('canon', 'config', 'app.toml')

/** The tables that lived in a file of their own before `app.toml`. */
export const LEGACY_APP_TABLES = [
  'drive',
  'preview',
  'health',
  'painted',
  'device-classes',
] as const

export const APP_TABLES = [...LEGACY_APP_TABLES, 'prove', 'full-run'] as const

export type LegacyAppTable = (typeof LEGACY_APP_TABLES)[number]

export type AppTable = (typeof APP_TABLES)[number]

/**
 * The file each table lived in before `app.toml`, and how its keys map onto the
 * table's. A `nested` file already holds the table under its own name, so the
 * table is read from inside it rather than from the whole file.
 */
export interface LegacyAppFile {
  readonly rel: string
  readonly format: 'toml' | 'json'
  readonly nested: boolean
  /** Old key to new key, for the top-level keys whose spelling changed. */
  readonly renames: Readonly<Record<string, string>>
}

type LegacyAppFiles = Readonly<Record<LegacyAppTable, LegacyAppFile>>

export const LEGACY_APP_FILES: LegacyAppFiles = {
  drive: {
    rel: join('canon', 'config', 'app-drive.toml'),
    format: 'toml',
    nested: false,
    renames: {},
  },
  preview: {
    rel: join('canon', 'config', 'preview.json'),
    format: 'json',
    nested: false,
    renames: {},
  },
  health: {
    rel: join('canon', 'config', 'local.toml'),
    format: 'toml',
    nested: false,
    renames: { health: 'paths' },
  },
  painted: {
    rel: join('canon', 'config', 'painted.json'),
    format: 'json',
    nested: false,
    renames: {
      painted: 'paths',
      unpainted: 'exclude',
      reelInputs: 'reel-inputs',
    },
  },
  'device-classes': {
    rel: join('canon', 'config', 'device-classes.toml'),
    format: 'toml',
    nested: true,
    renames: {},
  },
}

/**
 * `value` is unknown, since a file can hold the name as something other than a table, which each reader refuses in its
 * own words. `spell` maps a key path in the table's spelling to the source file's, so a refusal names what was written.
 */
export type AppTableRead =
  | { readonly kind: 'absent' }
  | {
      readonly kind: 'table'
      readonly value: unknown
      readonly source: string
      readonly spell: (key: string) => string
    }
  | {
      readonly kind: 'unparsable'
      readonly source: string
      /** The fault as a predicate on the source path, such as `is not valid TOML`. */
      readonly detail: string
    }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

type Parsed =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly detail: string }

/**
 * The config files as text, keyed by the path under the project root, so the
 * same table logic reads a checkout's disk or a pull request head. `where`
 * names a source other than the checkout, and every refusal carries it.
 */
export interface ConfigFiles {
  /** The file's text, or undefined when it is absent. */
  readonly read: (rel: string) => string | undefined
  readonly where?: string
}

/** The files on disk under `root`. */
export function diskFiles(root: string): ConfigFiles {
  return {
    read: (rel) => {
      const path = join(root, rel)
      return existsSync(path) ? readFileSync(path, 'utf8') : undefined
    },
  }
}

function sourceOf(files: ConfigFiles, rel: string): string {
  return files.where === undefined ? rel : `${rel} at ${files.where}`
}

function parseText(text: string, format: 'toml' | 'json'): Parsed {
  try {
    return {
      ok: true,
      value: format === 'json' ? JSON.parse(text) : Bun.TOML.parse(text),
    }
  } catch {
    return {
      ok: false,
      detail:
        format === 'json' ? 'does not parse as JSON' : 'is not valid TOML',
    }
  }
}

/**
 * The renamed keys take the new names, and a key already spelled the new way
 * is dropped, since the old reader never read it and must not start to.
 */
function renameKeys(
  value: unknown,
  renames: Readonly<Record<string, string>>,
): unknown {
  if (!isRecord(value)) return value
  const targets = new Set(Object.values(renames))
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) => {
      const renamed = renames[key]
      if (renamed !== undefined) return [[renamed, entry]]
      return targets.has(key) ? [] : [[key, entry]]
    }),
  )
}

function respell(
  key: string,
  renames: Readonly<Record<string, string>>,
): string {
  const [head = '', ...rest] = key.split('.')
  const old = Object.entries(renames).find(([, next]) => next === head)?.[0]
  return [old ?? head, ...rest].join('.')
}

/**
 * A table in `app.toml` wins over its old file, and an `app.toml` that does not parse stops every table rather than
 * falling back, since the project has moved and the old file is stale.
 */
export function readAppTable(root: string, table: AppTable): AppTableRead {
  return readAppTableFrom(diskFiles(root), table)
}

/** `readAppTable` over files handed in as text, such as a pull request head's. */
export function readAppTableFrom(
  files: ConfigFiles,
  table: AppTable,
): AppTableRead {
  const text = files.read(APP_CONFIG_REL)
  if (text !== undefined) {
    const source = sourceOf(files, APP_CONFIG_REL)
    const parsed = parseText(text, 'toml')
    if (!parsed.ok) {
      return { kind: 'unparsable', source, detail: parsed.detail }
    }
    if (isRecord(parsed.value) && table in parsed.value) {
      return {
        kind: 'table',
        value: parsed.value[table],
        source,
        spell: (key) => `${table}.${key}`,
      }
    }
  }

  return isLegacyTable(table)
    ? readLegacyTableFrom(files, table)
    : { kind: 'absent' }
}

function isLegacyTable(table: AppTable): table is LegacyAppTable {
  return table in LEGACY_APP_FILES
}

/** The table as its old file alone reads, for a project that has not moved and for the move's own read-back. */
export function readLegacyTable(
  root: string,
  table: LegacyAppTable,
): AppTableRead {
  return readLegacyTableFrom(diskFiles(root), table)
}

function readLegacyTableFrom(
  files: ConfigFiles,
  table: LegacyAppTable,
): AppTableRead {
  const legacy = LEGACY_APP_FILES[table]
  const text = files.read(legacy.rel)
  if (text === undefined) return { kind: 'absent' }
  const source = sourceOf(files, legacy.rel)
  const parsed = parseText(text, legacy.format)
  if (!parsed.ok) {
    return { kind: 'unparsable', source, detail: parsed.detail }
  }
  if (legacy.nested) {
    if (!isRecord(parsed.value) || !(table in parsed.value)) {
      return { kind: 'absent' }
    }
    return {
      kind: 'table',
      value: parsed.value[table],
      source,
      spell: (key) => `${table}.${key}`,
    }
  }
  return {
    kind: 'table',
    value: renameKeys(parsed.value, legacy.renames),
    source,
    spell: (key) => respell(key, legacy.renames),
  }
}
