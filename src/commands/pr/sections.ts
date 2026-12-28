import { resolve } from 'node:path'
import type { Command } from 'commander'
import { intro, logInfo, logStep, outro } from '@/cli/ui'
import { type ReadOptions, readPull, refusePull } from '@/commands/pr/pull'
import { PERF_TITLE } from '@/labels/measurement'
import { readClaim, sortSections } from '@/pr/body-sections'

export function registerSections(pr: Command): void {
  pr.command('sections')
    .description(
      "Print the sections of a pull request's description a reviewer may read",
    )
    .argument('[number]', 'Pull request to read, defaulting to this branch')
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Prints Outcome, Key changes, Testing, and For the reviewer, in the order',
        'the description has them. Every other part is held back, being the',
        "author's argument for the change, and named without its text. A heading",
        'in a code block starts and ends nothing.',
        '',
        'Record: number, title, head, url, sections (heading, text), and heldBack,',
        'the names of the parts held back. A `perf` title adds claim, the second',
        'sentence of the Summary, where the headline number sits, or null when',
        'there is none. A section the description lacks is left out.',
        '',
        'Refusals, read off `reason`:',
        '  ambiguous-pull  two open pull requests share the branch against',
        '                  different bases, so name a number',
        '  gh-missing      `gh` is not on the path',
        '  gh-failed       `gh` could not answer for this pull request',
        '  rate-limited    GitHub refused a read for a spent quota, named with',
        '                  `bucket` and `resetAt`, so wait for the reset',
        '  bad-input       the number named is not a positive whole number,',
        '                  refused before any call to GitHub',
        '  no-pull         no pull request carries the number named',
        '  no-object-head  the pull request object reported no head commit',
        '',
        'Exit codes:',
        '  0  the description was read, an empty one included',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr sections 1341',
        '  canon pr sections 1341 --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string | undefined, opts: ReadOptions) => {
      process.exitCode = await runSections(number, opts)
    })
}

async function runSections(
  number: string | undefined,
  opts: ReadOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr sections')

  if (Bun.which('gh') === null) {
    return refusePull({ reason: 'gh-missing' }, emitJson, root)
  }

  const read = await readPull(root, number)
  if (read.kind === 'refused') return refusePull(read, emitJson, root)

  const { row } = read
  const head = row.head?.sha
  if (head === undefined) {
    return refusePull({ reason: 'no-object-head' }, emitJson, root)
  }

  const title = row.title ?? ''
  const body = row.body ?? ''
  const { sections, heldBack } = sortSections(body)
  const claim = PERF_TITLE.test(title) ? readClaim(body) : undefined

  logStep('Scope')
  logInfo(`#${row.number} at ${head.slice(0, 8)}, ${title}`)
  if (typeof claim === 'string') {
    logStep('Claim')
    logInfo(claim)
  }
  logStep('Held back')
  if (heldBack.length === 0) logInfo('nothing')
  for (const name of heldBack) logInfo(name)
  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        number: row.number,
        title,
        head,
        url: row.html_url,
        sections,
        heldBack,
        ...(claim !== undefined && { claim }),
      })}\n`,
    )
  } else if (sections.length > 0) {
    const printed = sections.map(({ heading, text }) =>
      `## ${heading}\n\n${text}`.trimEnd(),
    )
    process.stdout.write(`${printed.join('\n\n')}\n`)
  }
  return 0
}
