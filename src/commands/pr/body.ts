import type { Command } from 'commander'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { intro, logInfo, logStep, outro } from '@/cli/ui'
import { scanPhaseLabels } from '@/labels/phase'
import { carryMarkerLines } from '@/pr/body'
import {
  patchPullBody,
  type ReadOptions,
  readIdentity,
  refusePull,
  refuseWith,
} from '@/commands/pr/pull'

interface BodyOptions extends ReadOptions {
  readonly file: string
}

type BodyReason =
  | 'file-missing'
  | 'marker-edited'
  | 'scan-failed'
  | 'patch-refused'

const BODY_REFUSALS: Record<BodyReason, string> = {
  'file-missing':
    '--file names no readable file, so there is no body to send. Write the body to a file first.',
  'marker-edited':
    'The file changes a marker line the live body carries, or adds a UI pass line, which only `canon pr tick` writes. Nothing was sent. Drop the line from the file and the verb carries the live one in.',
  'scan-failed':
    'The composed body carries a phase label, a board identifier, or a session link, which no hook scans on a body edit. Nothing was sent. Delete each hit from the file and run the verb again.',
  'patch-refused':
    'gh could not edit the pull request body, so the remote body is unchanged. Run the verb again to retry.',
}

export function registerBody(pr: Command): void {
  pr.command('body')
    .description(
      "Replace a pull request body from a file, carrying the toolkit's marker lines from the live body",
    )
    .argument('<number>', 'Pull request to edit')
    .helpOption('-h, --help', 'Show this help message')
    .requiredOption('--file <path>', 'The body to send, as markdown')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Sends the file as the new body, so a skill never hand-copies a line',
        'another verb or a hook owns. Two lines are owned: the UI pass line',
        '`canon pr tick` keeps in ## Testing, and the `Fan-in members:` line',
        'the post-merge hook reads. A file that drops either gets the live',
        'line carried in, the UI pass line where a tick puts it and the member',
        'line at the end of the section that holds it live. A file that',
        'changes either is refused, as is one adding a UI pass line.',
        '',
        'The composed body is scanned for phase labels, board identifiers, and',
        'session links before it is sent, since no hook scans a body edit.',
        'Every refusal sends nothing.',
        '',
        'Read `reason` on the JSON record:',
        '  patched        the body was sent, with `carried` naming the lines',
        '                 the live body supplied',
        '  unchanged      the composed body matches the live one, nothing sent',
        '  marker-edited  the file changes a marker line, with `markers`',
        '  scan-failed    the scan found a hit, with `hits`',
        '  file-missing   --file names no readable file',
        '  patch-refused  gh could not edit the body',
        '  no-pull        no pull request carries the number',
        '  bad-input      the number is not a positive whole number',
        '  gh-failed      the pull request could not be read',
        '',
        'Exit codes:',
        '  0  the body was sent, or already matched',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr body 1341 --file .canon/tmp/pr/body.md --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: BodyOptions) => {
      process.exitCode = await runBody(number, opts)
    })
}

/**
 * Sends a body file with the live marker lines carried in. Every check runs
 * ahead of the one PATCH, so a refusal leaves the remote body as it was.
 */
async function runBody(number: string, opts: BodyOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr body')

  const refuseBody = (
    reason: BodyReason,
    extra: Record<string, unknown> = {},
  ): number => refuseWith(reason, BODY_REFUSALS[reason], emitJson, root, extra)

  let file: string
  try {
    file = readFileSync(resolve(opts.file), 'utf8')
  } catch {
    return refuseBody('file-missing', { file: opts.file })
  }

  const read = await readIdentity(root, number)
  if (read.kind === 'refused') return refusePull(read, emitJson, root)
  const { identity } = read
  // GitHub can hand back a body with CRLF endings a web edit wrote.
  const live = (identity.body ?? '').replaceAll('\r\n', '\n')
  const pullNumber = identity.number ?? Number(number)

  const carry = carryMarkerLines(live, file)
  if (carry.kind === 'refused') {
    return refuseBody('marker-edited', { markers: carry.markers })
  }

  const scan = scanPhaseLabels({
    title: '',
    body: carry.body,
    headRefName: identity.branch,
  })
  const hits = [
    ...scan.phaseLabels,
    ...scan.boardReferences,
    ...scan.sessionLinks,
  ]
  if (hits.length > 0) return refuseBody('scan-failed', { hits })

  const report = (reason: 'patched' | 'unchanged'): number => {
    logStep(reason === 'patched' ? 'Patched' : 'Unchanged')
    logInfo(
      carry.carried.length === 0
        ? `#${pullNumber} body from ${opts.file}`
        : `#${pullNumber} body from ${opts.file}, carrying ${carry.carried.join(', ')}`,
    )
    outro()
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ root, number: pullNumber, reason, carried: carry.carried })}\n`,
      )
    }
    return 0
  }

  if (carry.body.trimEnd() === live.trimEnd()) return report('unchanged')
  if (!(await patchPullBody(root, pullNumber, carry.body))) {
    return refuseBody('patch-refused')
  }
  return report('patched')
}
