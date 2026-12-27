import type { SkewReport } from '@/version/skew'

export type VersionDecision = 'go' | 'warn' | 'stop'

export interface VersionReading {
  readonly skew: SkewReport
  readonly allowBehind: boolean
  /** Whether a package manager owns the install, which is where `canon upgrade` works. */
  readonly isManaged: boolean
}

/**
 * Whether `canon init` may write. An old command installs files a newer release retired, and
 * setup runs once, so nothing corrects them later. An unread registry only warns, since a stop
 * there would leave an offline machine with no setup.
 */
export function decideVersion(reading: VersionReading): VersionDecision {
  const { skew, allowBehind, isManaged } = reading

  if (skew.state === 'current') return 'go'
  if (skew.state === 'behind' && isManaged && !allowBehind) return 'stop'
  return 'warn'
}
