import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import {
  type PhaseScanInput,
  type PhaseScanResult,
  releaseCandidates,
} from '@/labels/phase'

export interface ReleaseTagsReading {
  /** The versions the text names that a tag carries exactly. */
  readonly tags: ReadonlySet<string>
  /** Whether a version is left that the remote never answered for. */
  readonly isUnread: boolean
}

const REMOTE_TIMEOUT_MS = 10_000

const TAG_REF = 'refs/tags/'

/** A quoted version the board check refused, told apart from a record path. */
const QUOTED_VERSION = /^v\d/

/** One git read, null when it failed, never stopping to ask for a credential. */
async function git(
  root: string,
  args: readonly string[],
): Promise<string | null> {
  const result = await execa('git', ['-C', root, ...args], {
    env: { ...gitEnv(), GIT_TERMINAL_PROMPT: '0' },
    extendEnv: false,
    reject: false,
    stdin: 'ignore',
    timeout: REMOTE_TIMEOUT_MS,
  })
  return result.exitCode === 0 ? result.stdout : null
}

/**
 * Finds which versions in a text are real releases. The local tags answer first
 * and the remote answers for the rest, since a shallow checkout holds no tags.
 * Text naming no such version runs no git.
 */
export async function readReleaseTags(
  root: string,
  input: PhaseScanInput,
): Promise<ReleaseTagsReading> {
  const wanted = releaseCandidates(input)
  if (wanted.length === 0) return { tags: new Set(), isUnread: false }

  const local = (await git(root, ['tag', '--list', ...wanted])) ?? ''
  const tags = new Set(local.split('\n').filter((tag) => wanted.includes(tag)))
  const rest = wanted.filter((version) => !tags.has(version))
  if (rest.length === 0) return { tags, isUnread: false }

  const remote = await git(root, [
    'ls-remote',
    '--tags',
    'origin',
    ...rest.map((version) => `${TAG_REF}${version}`),
  ])
  if (remote === null) return { tags, isUnread: true }

  const refs = remote.split('\n').map((line) => line.split('\t')[1])
  for (const version of rest) {
    if (refs.includes(`${TAG_REF}${version}`)) tags.add(version)
  }
  return { tags, isUnread: false }
}

/** Says how to reword a refused version, or nothing when the scan refused none. */
export function rewordAdvice(
  scan: Pick<PhaseScanResult, 'phaseLabels' | 'boardReferences'>,
  isUnread: boolean,
): string | undefined {
  const hasVersion =
    scan.phaseLabels.length > 0 ||
    scan.boardReferences.some((reference) => QUOTED_VERSION.test(reference))
  if (!hasVersion) return undefined

  const advice =
    "A version passes only outside a title, and only when this repository has a release tag of that exact name. Name the change rather than an internal label, and write another project's release without its `v`."
  return isUnread
    ? `${advice} The release tags could not be read from origin, so a real release may be refused here.`
    : advice
}
