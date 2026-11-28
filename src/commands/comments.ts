import { stat } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { Command } from 'commander'
import {
  BLOCK_LINE_CHECKPOINT,
  BODY_BLOCK_CAP,
  density,
  FILE_SHARE_CAP,
  FILE_SHARE_FLOOR,
  HEAD_TEXT_CAP,
  HISTORY_PATTERNS,
  type Language,
  LANGUAGES,
  type LanguageCount,
  type ScanTarget,
  scanPaths,
} from '@/comments/scan'
import { type TrendPoint, trend } from '@/comments/trend'
import { loadVocabulary, type Vocabulary } from '@/comments/vocabulary'
import { currentWorktreeRoot } from '@/git/worktree'
import { intro, logInfo, logStep, logWarn, outro, pipeOutput } from '@/cli/ui'

interface ScanCommandOptions {
  readonly json?: boolean
  readonly since?: string
  readonly languages?: string
}

const LABELS: Record<Language, string> = {
  ts: 'TypeScript',
  astro: 'Astro',
  sh: 'Bash',
  py: 'Python',
  config: 'Config',
}

export function register(program: Command): void {
  const comments = program
    .command('comments')
    .description('Measure comment density and trend across a source tree')
    .helpOption('-h, --help', 'Show this help message')

  comments
    .command('scan')
    .description(
      'Report comment density by language and kind, every comment run past the checkpoint with its placement, and what the comment caps would fail',
    )
    .argument(
      '[paths...]',
      'Directories or files to scan, defaulting to the current directory',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--since <rev>', 'Report the trend from this revision instead')
    .option(
      '--languages <list>',
      `Comma-separated subset of ${LANGUAGES.join(',')}`,
    )
    .addHelpText(
      'after',
      [
        '',
        'Paths:',
        '  A directory reports its files relative to itself, and a file relative',
        '  to the current directory, or absolute outside it. A file in a language',
        '  outside the scan, or under a pruned folder such as fixtures/, is',
        '  skipped, as the gate skips it. --since takes one directory alone.',
        '',
        'Placement:',
        '  head  outside every function body, such as a doc block above one',
        '  body  inside a function body, a nested function heading included',
        '  -     unread, as for every bash run and a Python file the reader',
        '        refused, which the record lists under unreadFiles',
        '',
        'Caps, which canon gate run fails on and this report only lists, a run cap',
        'when the branch changed the run and history anywhere in a touched file:',
        `  a head run past ${HEAD_TEXT_CAP} text lines, a config # block included`,
        `  an in-body run past ${BODY_BLOCK_CAP} text line`,
        '  a comment carrying a date, a commit hash, or an issue reference',
        '',
        'A text line is a comment line carrying more than a bare delimiter, such',
        'as /**, /*, */, *, //, #, or """, and no tool directive, such as biome-ignore,',
        '@ts-expect-error, shellcheck, noqa, or a canon-allow- or canon-keep- marker.',
        '',
        `Share, which canon gate run reports and fails nothing on: a file of`,
        `${FILE_SHARE_FLOOR} or more non-blank lines whose comment text passes ${FILE_SHARE_CAP * 100}% of them.`,
        '',
        'The scan reports and never fails on a finding.',
        '',
        'Exit codes:',
        '  0  the scan completed',
        '  1  refused, with the reason on stderr',
        '',
        'Examples:',
        '  canon comments scan',
        '  canon comments scan src --json',
        '  canon comments scan src/cli.ts src/cli/ui.ts',
        '  canon comments scan --since v0.5.0',
        '',
      ].join('\n'),
    )
    .action(async (paths: string[], opts: ScanCommandOptions) => {
      process.exitCode = await runScan(paths, opts)
    })
}

function parseLanguages(list: string | undefined): Language[] | string {
  if (!list) return [...LANGUAGES]

  const requested = list
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)

  const unknown = requested.filter(
    (entry) => !LANGUAGES.includes(entry as Language),
  )
  if (unknown.length > 0) {
    return `Unknown language: ${unknown.join(', ')}. Known: ${LANGUAGES.join(', ')}.`
  }

  return requested as Language[]
}

/** Sorts each path by kind, or names the first one missing from disk. */
async function resolveTargets(
  paths: readonly string[],
): Promise<ScanTarget[] | { readonly missing: string }> {
  const targets = await Promise.all(
    paths.map(async (path) => {
      const info = await stat(path).catch(() => undefined)
      if (!info) return undefined
      if (info.isDirectory()) return { kind: 'directory' as const, path }
      const checkout = await currentWorktreeRoot(dirname(path))
      return { kind: 'file' as const, path, checkout }
    }),
  )

  const missing = paths.find((_, index) => targets[index] === undefined)
  if (missing !== undefined) return { missing }
  return targets.filter((target) => target !== undefined)
}

function refuse(
  root: string,
  reason: string,
  message: string,
  emitJson: boolean,
): number {
  logStep('Refused')
  logWarn(message)
  outro()

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ root, reason, message })}\n`)
  }
  return 1
}

async function runScan(
  paths: readonly string[],
  opts: ScanCommandOptions,
): Promise<number> {
  const resolved = (paths.length > 0 ? paths : [process.cwd()]).map((path) =>
    resolve(path),
  )
  const root = resolved[0]
  const emitJson = opts.json ?? false
  const languages = parseLanguages(opts.languages)

  intro('canon comments scan')

  if (typeof languages === 'string') {
    return refuse(root, 'bad-languages', languages, emitJson)
  }

  const targets = await resolveTargets(resolved)
  if ('missing' in targets) {
    return refuse(
      targets.missing,
      'missing-path',
      `No file or directory at ${targets.missing}.`,
      emitJson,
    )
  }

  const [first] = targets
  if (opts.since && (targets.length > 1 || first.kind !== 'directory')) {
    return refuse(
      root,
      'since-needs-tree',
      '--since reads one directory. Pass a single directory, or drop --since.',
      emitJson,
    )
  }

  // A path argument reads the rules from the checkout holding it, not the path.
  const vocabulary = await loadVocabulary(
    first.kind === 'file'
      ? first.checkout
      : await currentWorktreeRoot(first.path),
  )
  const scanOptions = {
    languages,
    vocabulary: vocabulary.kind === 'loaded' ? vocabulary.terms : [],
  }

  const snapshot = await scanPaths(targets, process.cwd(), scanOptions)
  reportSnapshot(snapshot)

  const points = opts.since
    ? await trend(root, { ...scanOptions, since: opts.since })
    : []

  if (opts.since) reportTrend(points, languages)

  reportLongBlocks(snapshot)
  reportCaps(snapshot)
  reportFileShares(snapshot)
  reportVocabulary(vocabulary, snapshot)
  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        path: root,
        paths: resolved,
        vocabulary:
          vocabulary.kind === 'loaded'
            ? { source: vocabulary.source, terms: vocabulary.terms }
            : null,
        blockCheckpoint: BLOCK_LINE_CHECKPOINT,
        headTextCap: HEAD_TEXT_CAP,
        historyTerms: HISTORY_PATTERNS.map(({ term }) => term),
        bodyBlockCap: BODY_BLOCK_CAP,
        fileShareCap: FILE_SHARE_CAP,
        fileShareFloor: FILE_SHARE_FLOOR,
        snapshot: snapshot.map((count) => ({
          ...record(count),
          blocks: count.blocks,
          headBlocks: count.headBlocks,
          bodyBlocks: count.bodyBlocks,
          fileShares: count.fileShares,
          unreadFiles: count.unreadFiles,
        })),
        // Summary keys alone, so a long range repeats no block list per revision.
        trend: points.map((point) => ({
          rev: point.rev,
          date: point.date,
          languages: point.languages.map(record),
        })),
      })}\n`,
    )
  }

  return 0
}

function record(count: LanguageCount): Record<string, unknown> {
  return {
    language: count.language,
    files: count.files,
    lines: count.lines,
    commentLines: count.commentLines,
    density: Number(density(count).toFixed(4)),
    docBlocks: count.docBlocks,
    inlineComments: count.inlineComments,
    degradationHits: count.degradationHits,
    longBlocks: count.longBlocks,
  }
}

function percent(count: LanguageCount): string {
  return `${(density(count) * 100).toFixed(1)}%`
}

function reportSnapshot(snapshot: readonly LanguageCount[]): void {
  logStep('Snapshot')

  for (const count of snapshot) {
    if (count.files === 0) {
      logInfo(`${LABELS[count.language]}: no files`)
      continue
    }

    logInfo(
      `${LABELS[count.language]}: ${count.commentLines} comment lines in ${count.lines} (${percent(count)}), ${count.files} files`,
    )
    logInfo(
      `  ${count.docBlocks} doc blocks, ${count.inlineComments} inline comments`,
    )
    for (const file of count.unreadFiles) {
      logWarn(
        `  ${file.file}:${file.line} was not read for placement: ${file.reason}`,
      )
    }
  }
}

function reportTrend(
  points: readonly TrendPoint[],
  languages: readonly Language[],
): void {
  logStep('Trend')

  if (points.length === 0) {
    logWarn('No commits in range. Check the revision passed to --since.')
    return
  }

  for (const language of languages) {
    const rows = points
      .map((point) => {
        const count = point.languages.find(
          (entry) => entry.language === language,
        )
        if (!count) return undefined
        return `${point.rev.slice(0, 8)}  ${point.date}  ${String(count.lines).padStart(6)} lines  ${String(count.commentLines).padStart(5)} comments  ${percent(count).padStart(6)}`
      })
      .filter((row): row is string => row !== undefined)

    // An absent language would print zeros, which read as a measured decline.
    const measured = points.some((point) =>
      point.languages.some(
        (entry) => entry.language === language && entry.files > 0,
      ),
    )
    if (rows.length === 0 || !measured) continue

    logInfo(LABELS[language])
    pipeOutput(rows.join('\n'))
  }
}

/**
 * Lists every run past the checkpoint, longest first, as a prompt to read it
 * against its code, since some belong where they are.
 */
function reportLongBlocks(snapshot: readonly LanguageCount[]): void {
  logStep('Long comment blocks')

  const blocks = snapshot
    .flatMap((count) => count.blocks)
    .sort((a, b) => b.lines - a.lines || a.file.localeCompare(b.file))

  if (blocks.length === 0) {
    logInfo(`None past ${BLOCK_LINE_CHECKPOINT} lines.`)
    return
  }

  const files = snapshot.reduce(
    (sum, count) => sum + count.longBlocks.length,
    0,
  )
  logInfo(
    `${blocks.length} runs past ${BLOCK_LINE_CHECKPOINT} lines in ${files} files`,
  )
  pipeOutput(
    blocks
      .map(
        (block) =>
          `${block.file}:${block.line}  ${block.lines} lines  ${block.placement ?? '-'}`,
      )
      .join('\n'),
  )
}

/** Lists what the two comment caps `canon gate run` holds would fail. */
function reportCaps(snapshot: readonly LanguageCount[]): void {
  logStep('Comment caps')

  const head = snapshot.flatMap((count) => count.headBlocks)
  const body = snapshot.flatMap((count) => count.bodyBlocks)

  if (head.length === 0) {
    logInfo(`No head run past ${HEAD_TEXT_CAP} text lines.`)
  } else {
    logWarn(`${head.length} head runs past ${HEAD_TEXT_CAP} text lines`)
    pipeOutput(
      head
        .map(
          (block) =>
            `${block.file}:${block.line}  ${block.textLines} text lines`,
        )
        .join('\n'),
    )
  }

  if (body.length === 0) {
    logInfo(`No in-body run past ${BODY_BLOCK_CAP} text line.`)
  } else {
    logWarn(`${body.length} in-body runs past ${BODY_BLOCK_CAP} text line`)
    pipeOutput(
      body
        .map(
          (block) =>
            `${block.file}:${block.line}  ${block.textLines} text lines`,
        )
        .join('\n'),
    )
  }
}

/** Lists every file past the share cap, densest first. */
function reportFileShares(snapshot: readonly LanguageCount[]): void {
  logStep('Comment share')

  const shares = snapshot
    .flatMap((count) => count.fileShares)
    .map((share) => ({
      ...share,
      share: share.textLines / share.nonBlankLines,
    }))
    .sort((a, b) => b.share - a.share || a.file.localeCompare(b.file))
  const cap = `${FILE_SHARE_CAP * 100}%`

  if (shares.length === 0) {
    logInfo(
      `No file of ${FILE_SHARE_FLOOR} lines or more past ${cap} comment text.`,
    )
    return
  }

  logWarn(`${shares.length} files past ${cap} comment text`)
  pipeOutput(
    shares
      .map(
        (share) =>
          `${share.file}  ${(share.share * 100).toFixed(1)}%  ${share.textLines} of ${share.nonBlankLines} lines`,
      )
      .join('\n'),
  )
}

/**
 * Says the vocabulary was skipped when no rule publishes one, since zero hits
 * against an empty vocabulary would read as a clean codebase.
 */
function reportVocabulary(
  vocabulary: Vocabulary,
  snapshot: readonly LanguageCount[],
): void {
  logStep('Degradation sweep')

  if (vocabulary.kind === 'absent') {
    logWarn(
      'Vocabulary skipped. No rule publishes a "Degradation vocabulary" heading.',
    )
  } else {
    logInfo(`${vocabulary.terms.length} terms from ${vocabulary.source}`)
  }
  logInfo(`${HISTORY_PATTERNS.length} history patterns`)

  const hits = snapshot.flatMap((count) => count.degradationHits)

  if (hits.length === 0) {
    logInfo('No hits.')
    return
  }

  logWarn(`${hits.length} hits`)
  pipeOutput(
    hits.map((hit) => `${hit.file}:${hit.line}  ${hit.term}`).join('\n'),
  )
}
