import { LIFT_REFUSALS } from '@/commands/pr/gates'
import type { ReleaseOutcome, UpgradeOutcome } from '@/pr/wave/release'
import type { WaveRow } from '@/pr/wave/when-ready'

/** What `canon pr merge --when-ready --json` prints. */
export interface WaveRecord {
  readonly root: string
  readonly reason: string
  readonly isOk: boolean
  /** The last step the run reached. */
  readonly stage: 'rows' | 'release' | 'upgrade'
  readonly rows: readonly WaveRow[]
  readonly release?: ReleaseOutcome
  readonly upgrade?: UpgradeOutcome
}

/** What a person does about a reason only a wave has. */
const WAVE_REASONS: Readonly<Record<string, string>> = {
  unread: 'Its state could not be read from GitHub.',
  'no-pull': 'No pull request is open on this branch yet.',
  'ambiguous-pull':
    'More than one pull request is open on this branch. Name the number instead.',
  'not-marked-ready':
    'Every gate reads clear and it is still a draft. Run `canon pr lift` on it.',
  'merge-unclear':
    'The merge gave no clear answer and the pull request still reads open. Read it on GitHub before merging again.',
  'release-named':
    'A release merges after the rows it holds, so leave it out of the list and add --release.',
  'pull-draft': 'It is still a draft.',
  'rate-limited': 'The GitHub quota is spent, so this waits for its reset.',
}

/** The line that says why a row is left, telling a canceled check from a failed one. */
export function rowMessage(
  row: WaveRow,
  mergeText: (reason: string) => string | undefined,
): string {
  if (row.message !== undefined) return row.message
  const reason = row.reason ?? ''
  const failed = row.failed ?? []
  if (reason === 'ci-failing' && failed.length > 0) {
    const named = (list: typeof failed) =>
      list.map((check) => check.name).join(', ')
    const canceled = failed.filter((check) => check.conclusion === 'cancelled')
    const broken = failed.filter((check) => check.conclusion !== 'cancelled')
    return [
      broken.length > 0 ? `Failed: ${named(broken)}.` : '',
      canceled.length > 0
        ? `Canceled before finishing, so rerun: ${named(canceled)}.`
        : '',
    ]
      .filter((part) => part !== '')
      .join(' ')
  }
  if (reason === 'ci-not-started' && failed.length > 0) {
    const names = failed.map((check) => check.name).join(', ')
    const said = [...new Set(failed.flatMap((check) => check.message ?? []))]
    return `GitHub never started: ${names}. It said: ${said.join(' ')}`
  }
  const liftText = Object.entries(LIFT_REFUSALS).find(
    ([code]) => code === reason,
  )?.[1]
  const text =
    WAVE_REASONS[reason] ??
    liftText ??
    mergeText(reason) ??
    `It answered \`${reason}\`, which this version does not know.`
  const named = text.replace('<number>', String(row.number ?? '<number>'))
  return row.next === undefined ? named : `${named} Run \`${row.next}\`.`
}

/** One line on where a row stands. */
export function rowLine(row: WaveRow, message: string): string {
  const label =
    row.number === undefined || String(row.number) === row.name
      ? row.number === undefined
        ? row.name
        : `#${row.number}`
      : `#${row.number} ${row.name}`
  if (row.state === 'already-merged') {
    return `${label} already merged ${row.mergedAt ?? 'on a date GitHub did not give'}`
  }
  if (row.state === 'merged') {
    const running =
      row.running === undefined
        ? ''
        : `, with ${row.running.join(', ')} still going`
    return `${label} merged as ${row.sha?.slice(0, 8) ?? 'an unread commit'}${running}`
  }
  return `${label} ${row.needsSomeone ? 'needs someone' : 'waits'}, ${row.reason}: ${message}`
}

/** The closing line, naming what is left for a person at whichever step the run ended. */
export function endLine(record: WaveRecord): string {
  const { release, upgrade } = record
  if (record.stage === 'rows') {
    const left = record.rows.filter((row) => row.state === 'left')
    if (record.reason === 'already-released') {
      return `Nothing was merged. ${record.rows.map((row) => `${row.name} matches #${row.number}, which a release shipped already`).join(', ')}. Name the new pull request by number once it opens.`
    }
    if (record.reason === 'unread') {
      return 'Nothing was merged, since the releases could not be read. Run the same command again.'
    }
    if (left.length > 0) {
      return `Stopped on ${record.reason} with ${left.map((row) => row.name).join(', ')} not merged. Run the same command again once it is fixed.`
    }
    return release?.reason === 'not-asked'
      ? `Every row merged. The release is still open: ${numbers(release.open)}.`
      : release?.reason === 'unread'
        ? 'Every row merged. Whether a release is open could not be read.'
        : 'Every row merged, and no release is open.'
  }
  if (record.stage === 'release') return releaseLine(release)
  if (upgrade === undefined || upgrade.isOk) {
    return `Every row and the release merged, and every canon here is on ${upgrade?.version}.`
  }
  return `The release merged, but the upgrade ended on ${upgrade.reason}${upgrade.version === undefined ? '' : ` for ${upgrade.version}`}. Not upgraded: ${upgrade.notUpgraded.join(', ')}.`
}

function releaseLine(release: ReleaseOutcome | undefined): string {
  const runs = release?.failedRuns?.join(', ')
  switch (release?.reason) {
    case 'merged':
      return `Every row merged, and the release #${release.number} after them.`
    case 'already-merged':
      return `Every row merged, and the release #${release.number} holding them had merged already.`
    case 'no-release':
      return `Every row merged. There was no release to merge${runs === undefined ? '' : `, and these runs on the last merge did not pass: ${runs}`}.`
    case 'several-releases':
      return `Every row merged. Several releases are open, so none was merged: ${numbers(release.open)}.`
    case 'release-behind':
      return `Every row merged. The release #${release.number} does not name the last merge, and these runs on it did not pass: ${runs}.`
    default:
      return `Every row merged. The release did not, ending on ${release?.reason}${release?.row?.reason === undefined ? '' : ` with ${release.row.reason}: ${release.row.message}`}.`
  }
}

function numbers(list: readonly number[] | undefined): string {
  return (list ?? []).map((number) => `#${number}`).join(', ')
}
