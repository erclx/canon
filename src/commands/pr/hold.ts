import { resolve } from 'node:path'
import type { Command } from 'commander'
import {
  HOLD_LABEL,
  hasHoldLabel,
  hold,
  type HoldApi,
  type HoldRefusal,
  release,
} from '@/pr/hold'
import { intro, logInfo, logStep, outro } from '@/cli/ui'
import {
  forgetGhReads,
  gh,
  parsePullNumber,
  PULL_REFUSALS,
  type ReadOptions,
  readPull,
  refusePull,
  refuseWith,
} from '@/commands/pr/pull'

interface HoldCommandOptions extends ReadOptions {
  readonly off?: boolean
}

export function registerHold(pr: Command): void {
  pr.command('hold')
    .description(
      'Hold one pull request so no canon merge takes it, a run already going included, or take the hold off',
    )
    .argument('<number>', 'Pull request to hold')
    .helpOption('-h, --help', 'Show this help message')
    .option('--off', 'Take the hold off')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        `The hold is the \`${HOLD_LABEL}\` label on the pull request, so any session or`,
        'machine sees it, and adding or removing it on the page works the same',
        'way. The verb creates the label in a repository that lacks it.',
        '',
        '`canon pr merge` refuses a held pull request as `held`, reading the label',
        'first and again just before it sends the merge. A --when-ready run waits',
        'on that row and keeps merging the others, so nothing needs stopping.',
        '',
        'A merge already being sent can still land. The verb reads the pull request',
        'again after adding the label and refuses already-merged when it did. The',
        'merge button on GitHub does not read the hold.',
        '',
        'Record: number, isChanged (false when it already stood that way)',
        '',
        'Reasons:',
        '  held, released (--off)',
        '  already-merged, pull-closed, label-failed (the label did not read back),',
        '  gh-failed, rate-limited, gh-missing, bad-input (a number that is not a',
        '  positive whole number, refused before any call), no-pull (a number',
        '  naming no pull request)',
        '',
        'Every call is REST.',
        '',
        'Exit codes:',
        '  0  held or released, or it already stood that way',
        '  1  refused, with the reason in the JSON record',
        '',
        'Examples:',
        '  canon pr hold 1341',
        '  canon pr hold 1341 --off --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string, opts: HoldCommandOptions) => {
      process.exitCode = await runHold(number, opts)
    })
}

const HOLD_REFUSALS: Record<HoldRefusal, string> = {
  'no-pull': PULL_REFUSALS['no-pull'],
  'gh-failed':
    'GitHub could not be read, so whether the pull request is held is unknown. Run the verb again.',
  'already-merged':
    'The pull request has merged, so there is nothing left to hold.',
  'pull-closed': 'The pull request is closed, so there is nothing to hold.',
  'label-failed': `GitHub did not take the change to the \`${HOLD_LABEL}\` label. Change it on the pull request page, or check that this account can write to the repository.`,
}

function holdApi(root: string, number: string): HoldApi {
  const label = `repos/{owner}/{repo}/labels/${HOLD_LABEL}`
  const onPull = `repos/{owner}/{repo}/issues/${number}/labels`
  return {
    readPull: async () => {
      forgetGhReads()
      const read = await readPull(root, number)
      if (read.kind === 'refused') {
        return read.reason === 'no-pull' ? 'absent' : undefined
      }
      const { row } = read
      return {
        state:
          typeof row.merged_at === 'string'
            ? 'merged'
            : row.state === 'open'
              ? 'open'
              : 'closed',
        isHeld: hasHoldLabel(row.labels),
      }
    },
    addLabel: async () => {
      if ((await gh(root, ['api', label])) === null) {
        await gh(root, [
          'api',
          '-X',
          'POST',
          'repos/{owner}/{repo}/labels',
          '-f',
          `name=${HOLD_LABEL}`,
          '-f',
          'color=b60205',
          '-f',
          'description=Kept out of every canon merge until this comes off',
        ])
      }
      await gh(root, [
        'api',
        '-X',
        'POST',
        onPull,
        '-f',
        `labels[]=${HOLD_LABEL}`,
      ])
    },
    removeLabel: async () => {
      await gh(root, ['api', '-X', 'DELETE', `${onPull}/${HOLD_LABEL}`])
    },
  }
}

async function runHold(
  number: string,
  opts: HoldCommandOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr hold')

  const parsed = parsePullNumber(number)
  if (parsed.kind === 'refused') return refusePull(parsed, emitJson, root)
  if (Bun.which('gh') === null) {
    return refusePull({ reason: 'gh-missing' }, emitJson, root)
  }

  const api = holdApi(root, number)
  const record = await (opts.off ? release : hold)(api, Number(number))

  if (!record.isOk) {
    if (record.reason === 'no-pull') {
      return refusePull({ reason: 'no-pull', number }, emitJson, root)
    }
    return refuseWith(
      record.reason,
      HOLD_REFUSALS[record.reason],
      emitJson,
      root,
      { isOk: false, number: record.number },
    )
  }

  logStep(record.reason)
  logInfo(
    record.reason === 'held'
      ? `#${number} ${record.isChanged ? 'is held' : 'was held already'}. Take it off with \`canon pr hold ${number} --off\``
      : `#${number} ${record.isChanged ? 'is no longer held' : 'was not held'}`,
  )
  outro()

  if (emitJson) {
    process.stdout.write(`${JSON.stringify({ root, ...record })}\n`)
  }
  return 0
}
