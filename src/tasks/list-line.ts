import { dirname, join } from 'node:path'
import { shellQuote } from '@/cli/shell-quote'
import { LENGTH_EXTENSIONS } from '@/code/length'
import { INDEX_FILE } from '@/indexes/walk'

const LINE_LIMIT = 200
const NAMED_FILES_LIMIT = 2

const DOCUMENT_EXTENSIONS = [
  'html',
  'json',
  'md',
  'mdx',
  'toml',
  'txt',
  'yaml',
  'yml',
]

const FILE_NAME = new RegExp(
  String.raw`[\w@$<>{}*./-]*[\w>}]\.(?:${[...LENGTH_EXTENSIONS, ...DOCUMENT_EXTENSIONS].join('|')})(?!\w|\.\w)`,
  'g',
)

/** A library such as Node.js, which ends like a file and names none. */
const LIBRARY_NAME = /^[A-Z]\w*\.js$/

/** `long` is over 200 characters, and `file-names` is two or more files named. */
export type LineFault = 'long' | 'file-names'

export interface ListLine {
  /** What the task list shows for the task, as its `description:` carries it. */
  readonly line: string
  /** Left out when the line has none. */
  readonly lineFaults?: readonly LineFault[]
}

const firstSentence = (text: string): string =>
  /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text

function faultsIn(line: string): LineFault[] {
  const names = line.match(FILE_NAME) ?? []
  const files = new Set(names.filter((name) => !LIBRARY_NAME.test(name)))
  return [
    ...(line.length > LINE_LIMIT ? (['long'] as const) : []),
    ...(files.size >= NAMED_FILES_LIMIT ? (['file-names'] as const) : []),
  ]
}

/** The first sentence of a task's text, or its title when it has no text. */
export function listLine(text: string, title: string): ListLine {
  const line = firstSentence(text) || title
  const lineFaults = faultsIn(line)
  return lineFaults.length === 0 ? { line } : { line, lineFaults }
}

/** The call that refreshes the task list in one folder of the board. */
export const refreshCommand = (root: string, dir: string): string =>
  `canon indexes regen --no-stage --root ${shellQuote(root)} ${shellQuote(join(dir, INDEX_FILE))}`

const FAULT_WORDS: Record<LineFault, string> = {
  long: `is over ${LINE_LIMIT} characters`,
  'file-names': 'names two or more files',
}

/** What is wrong with a filed task's line and how to change it, `path` being the task file. */
export function lineWarning(
  root: string,
  path: string,
  faults: readonly LineFault[],
): string {
  const wrong = faults.map((fault) => FAULT_WORDS[fault]).join(' and ')
  return `The task list line ${wrong}. Reword description: in ${path}, then run: ${refreshCommand(root, dirname(path))}`
}
