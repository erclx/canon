import { describe, expect, it } from 'vitest'
import { decideVersion } from '@/init/version'
import type { SkewReport } from '@/version/skew'

const BASE = { name: '@erclx/canon', installed: '5.9.0' }

const BEHIND: SkewReport = { ...BASE, state: 'behind', latest: '5.10.0' }
const CURRENT: SkewReport = { ...BASE, state: 'current', latest: '5.9.0' }
const UNKNOWN: SkewReport = {
  ...BASE,
  state: 'unknown',
  reason: 'Registry lookup failed: timed out',
}

describe('decideVersion', () => {
  it('should stop an installed command that is behind the newest release', () => {
    expect(
      decideVersion({ skew: BEHIND, allowBehind: false, isManaged: true }),
    ).toBe('stop')
  })

  it('should warn and go on when the operator allowed an old command', () => {
    expect(
      decideVersion({ skew: BEHIND, allowBehind: true, isManaged: true }),
    ).toBe('warn')
  })

  it('should warn and go on when no package manager owns the old command', () => {
    expect(
      decideVersion({ skew: BEHIND, allowBehind: false, isManaged: false }),
    ).toBe('warn')
  })

  it('should warn and go on when the newest release could not be read', () => {
    expect(
      decideVersion({ skew: UNKNOWN, allowBehind: false, isManaged: true }),
    ).toBe('warn')
  })

  it('should go on when the command is the newest release', () => {
    expect(
      decideVersion({ skew: CURRENT, allowBehind: false, isManaged: true }),
    ).toBe('go')
  })
})
