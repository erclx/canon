import { resolve } from 'node:path'
import type { Command } from 'commander'
import { intro, logInfo, logStep, outro } from '@/cli/ui'
import {
  PULL_REFUSALS,
  type ReadOptions,
  readPages,
  refuseWith,
} from '@/commands/pr/pull'

/** One open pull request, as the listing reports it. */
export interface OpenPull {
  readonly number: number
  readonly headRef: string
  readonly title: string
}

/** What a reader does about each way a paged listing produced nothing. */
export const LISTING_REFUSALS = {
  'gh-missing': PULL_REFUSALS['gh-missing'],
  'gh-failed':
    'A page of the listing could not be read. A short list would report an open pull request as closed, so nothing is reported.',
  unparsed:
    'A page of the listing was not a JSON array of objects, so nothing is reported rather than a partial list.',
} as const

export function registerList(pr: Command): void {
  pr.command('list')
    .description(
      'List the open pull requests, each page read through the etag store',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Each page is its own conditional GET, so a page GitHub answers with a',
        '304 costs no core quota and is served from the stored body. Any change',
        'to any open pull request changes the listing, so expect a 304 only',
        'while nothing moved.',
        '',
        'Record: pulls, each carrying number, headRef, and title, sorted by number',
        '',
        'Refusals, read off `reason`:',
        '  gh-missing    `gh` is not on the path',
        '  gh-failed     a page could not be read, so no short list is reported',
        '  rate-limited  GitHub refused a read for a spent quota, named with',
        '                `bucket` and `resetAt`, so wait for the reset',
        '  unparsed      a page was not a JSON array of objects',
        '',
        'Exit codes:',
        '  0  the listing was read whole',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr list',
        '  canon pr list --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: ReadOptions) => {
      process.exitCode = await runList(opts)
    })
}

async function runList(opts: ReadOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr list')

  if (Bun.which('gh') === null) {
    return refuseWith(
      'gh-missing',
      LISTING_REFUSALS['gh-missing'],
      emitJson,
      root,
    )
  }

  const read = await readPages(root, 'repos/{owner}/{repo}/pulls?state=open')
  if (read.kind === 'refused') {
    return refuseWith(
      read.reason,
      LISTING_REFUSALS[read.reason],
      emitJson,
      root,
    )
  }

  const pulls = read.rows
    .flatMap((row) => {
      const pull = openPullOf(row)
      return pull === undefined ? [] : [pull]
    })
    .toSorted((a, b) => a.number - b.number)

  logStep('Open')
  if (pulls.length === 0) logInfo('no pull request is open')
  for (const pull of pulls) {
    logInfo(`#${pull.number} ${pull.headRef} ${pull.title}`)
  }
  outro()

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ root, pulls })}\n`)
  }
  return 0
}

/** The three fields off a REST pull row, or undefined for a row carrying no number. */
export function openPullOf(row: Record<string, unknown>): OpenPull | undefined {
  const { number, title, head } = row
  if (typeof number !== 'number') return undefined
  const ref =
    typeof head === 'object' && head !== null
      ? (head as Record<string, unknown>).ref
      : undefined
  return {
    number,
    headRef: typeof ref === 'string' ? ref : '',
    title: typeof title === 'string' ? title : '',
  }
}
