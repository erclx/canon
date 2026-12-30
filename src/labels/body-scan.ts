import { isPost, type PostDensityFinding, postDensity } from '@/labels/density'
import {
  type PhaseScanInput,
  type PhaseScanResult,
  scanPhaseLabels,
} from '@/labels/phase'
import { BAN_SETS } from '@/markdown/bans'
import { type BanFinding, bodyLines, scanBans } from '@/markdown/scan'

/** A banned character, named by the text that holds it. */
export interface PlacedBan extends BanFinding {
  readonly where: 'title' | 'body'
}

export interface BodyScan {
  readonly labels: PhaseScanResult
  readonly bans: readonly PlacedBan[]
  /** Each banned character once, in the order the text first carries it. */
  readonly bannedCharacters: readonly string[]
  /** Whether the body opens on a heading a canon post takes. */
  readonly isPost: boolean
  /** The post's density, empty when the body is no post. It never fails a scan. */
  readonly postDensity: readonly PostDensityFinding[]
  /** Whether a remote reader can use every line, which density does not decide. */
  readonly isPublishable: boolean
}

/**
 * The checks any text published to a pull request takes, whether it is graded
 * by `canon labels scan` or sent by `canon pr post`. An empty title adds nothing,
 * and `releaseTags` clears a real release the way `scanPhaseLabels` reads it.
 */
export function scanBody(
  input: PhaseScanInput,
  releaseTags?: ReadonlySet<string>,
): BodyScan {
  const labels = scanPhaseLabels(input, releaseTags)
  const bans: PlacedBan[] = [
    ...scanBans(
      [{ number: 1, text: input.title, fenced: false }],
      BAN_SETS,
    ).map((finding) => ({ ...finding, where: 'title' as const })),
    ...scanBans(bodyLines(input.body), BAN_SETS).map((finding) => ({
      ...finding,
      where: 'body' as const,
    })),
  ]

  return {
    labels,
    bans,
    bannedCharacters: [...new Set(bans.map((finding) => finding.term))],
    isPost: isPost(input.body),
    postDensity: postDensity(input.body),
    isPublishable:
      bans.length === 0 &&
      labels.phaseLabels.length === 0 &&
      labels.boardReferences.length === 0 &&
      labels.sessionLinks.length === 0,
  }
}
