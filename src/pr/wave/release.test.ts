import { describe, expect, it } from 'vitest'
import type { CanonInstall, InstallUpgrade } from '@/version/installs'
import {
  lastMergeOf,
  leaveRelease,
  mergeRelease,
  type ReleaseApi,
  type ReleasePull,
  type TrunkRun,
  upgradeAll,
  type UpgradeApi,
} from '@/pr/wave/release'

const MINUTE = 60_000
const START = Date.parse('2026-12-28T10:00:00Z')
const LAST = { number: 40, sha: 'last' }

const release = (number: number, body: string): ReleasePull => ({
  number,
  title: 'chore(main): release 5.1.0',
  body,
})
const NAMES_LAST = '* a change ([#40](https://github.com/o/r/issues/40))'
const NAMES_OTHER = '* a change ([#4](https://github.com/o/r/issues/4))'

const ENDED: TrunkRun[] = [
  { name: 'Release', status: 'completed', conclusion: 'success' },
]
const GOING: TrunkRun[] = [{ name: 'Release', status: 'in_progress' }]

interface World {
  open: (minute: number) => ReleasePull[]
  merged?: ReleasePull[]
  runs?: (minute: number) => TrunkRun[] | undefined
  /** Whether the release's checks pass, given the clock in minutes since the start. */
  isGreen?: (minute: number) => boolean
}

function start(world: World) {
  let now = START
  const minutes = () => (now - START) / MINUTE
  const merges: number[] = []
  const api: ReleaseApi = {
    readReleases: async () => ({
      open: world.open(minutes()),
      merged: world.merged ?? [],
    }),
    readTrunkRuns: async () => (world.runs ?? (() => ENDED))(minutes()),
    readPull: async (name) => ({
      kind: 'read',
      pull: {
        number: Number(name),
        title: 'chore(main): release 5.1.0',
        state: 'open',
        bot: 'release-please',
      },
    }),
    readLift: async () => ({
      reason: 'review-missing',
      gates: [
        { gate: 'standing', isOk: true },
        (world.isGreen ?? (() => true))(minutes())
          ? { gate: 'ci', isOk: true }
          : { gate: 'ci', isOk: false, reason: 'ci-pending' },
      ],
    }),
    merge: async (number) => {
      merges.push(number)
      return { reason: 'merged', sha: 'released' }
    },
    report: () => {},
    readQuotaShare: async () => 1,
    sleep: async (ms) => {
      now += ms
    },
    now: () => now,
  }
  return { api, merges, minutes }
}

const HOUR = START + 60 * MINUTE

describe('mergeRelease', () => {
  it('should merge a release naming the last merge with its runs still going', async () => {
    const { api, merges } = start({
      open: () => [release(50, NAMES_LAST)],
      runs: () => GOING,
    })

    expect(await mergeRelease(api, LAST, HOUR)).toMatchObject({
      reason: 'merged',
      isOk: true,
      number: 50,
      sha: 'released',
    })
    expect(merges).toEqual([50])
  })

  it('should wait for the bot to add the last merge', async () => {
    const { api, minutes } = start({
      open: (minute) => [release(50, minute < 5 ? NAMES_OTHER : NAMES_LAST)],
      runs: () => GOING,
    })

    expect((await mergeRelease(api, LAST, HOUR)).reason).toBe('merged')
    expect(minutes()).toBeGreaterThanOrEqual(5)
  })

  it('should go on without the last merge once its runs on main have ended', async () => {
    const { api, minutes } = start({
      open: () => [release(50, NAMES_OTHER)],
      runs: (minute) => (minute < 5 ? GOING : ENDED),
    })

    expect((await mergeRelease(api, LAST, HOUR)).reason).toBe('merged')
    expect(minutes()).toBeGreaterThanOrEqual(5)
  })

  it('should stop when a run on the last merge failed and the release omits it', async () => {
    const { api, merges } = start({
      open: () => [release(50, NAMES_OTHER)],
      runs: () => [
        { name: 'Release', status: 'completed', conclusion: 'failure' },
      ],
    })

    expect(await mergeRelease(api, LAST, HOUR)).toMatchObject({
      reason: 'release-behind',
      isOk: false,
      failedRuns: ['Release'],
    })
    expect(merges).toEqual([])
  })

  it("should wait for the release's own checks", async () => {
    const { api, minutes } = start({
      open: () => [release(50, NAMES_LAST)],
      isGreen: (minute) => minute >= 5,
    })

    expect((await mergeRelease(api, LAST, HOUR)).reason).toBe('merged')
    expect(minutes()).toBeGreaterThanOrEqual(5)
  })

  it('should succeed with no release in a project whose pushes start no run', async () => {
    const { api, minutes } = start({ open: () => [], runs: () => [] })

    expect(await mergeRelease(api, LAST, HOUR)).toEqual({
      reason: 'no-release',
      isOk: true,
    })
    expect(minutes()).toBeGreaterThanOrEqual(2)
  })

  it('should give the bot until its run ends to open the release', async () => {
    const { api } = start({
      open: (minute) => (minute < 3 ? [] : [release(50, NAMES_LAST)]),
      runs: (minute) => (minute < 3 ? GOING : ENDED),
    })

    expect((await mergeRelease(api, LAST, HOUR)).reason).toBe('merged')
  })

  it('should name several open releases and merge none', async () => {
    const { api, merges } = start({
      open: () => [release(50, NAMES_LAST), release(51, NAMES_LAST)],
    })

    expect(await mergeRelease(api, LAST, HOUR)).toMatchObject({
      reason: 'several-releases',
      isOk: false,
      open: [50, 51],
    })
    expect(merges).toEqual([])
  })

  it('should merge no newer release once one already shipped the last merge', async () => {
    const { api, merges } = start({
      open: () => [release(52, NAMES_OTHER)],
      merged: [{ ...release(50, NAMES_LAST), sha: 'shipped' }],
    })

    expect(await mergeRelease(api, LAST, HOUR)).toMatchObject({
      reason: 'already-merged',
      isOk: true,
      number: 50,
      sha: 'shipped',
    })
    expect(merges).toEqual([])
  })

  it('should end at the deadline when the runs never end', async () => {
    const { api, merges } = start({
      open: () => [release(50, NAMES_OTHER)],
      runs: () => GOING,
    })

    expect(await mergeRelease(api, LAST, HOUR)).toMatchObject({
      reason: 'timeout',
      isOk: false,
    })
    expect(merges).toEqual([])
  })
})

describe('leaveRelease', () => {
  it('should name the open release nobody asked to merge', async () => {
    const { api } = start({ open: () => [release(50, NAMES_LAST)] })

    expect(await leaveRelease(api)).toEqual({
      reason: 'not-asked',
      isOk: true,
      open: [50],
    })
  })
})

describe('lastMergeOf', () => {
  it('should take the newest merge, whatever the order of the rows', () => {
    expect(
      lastMergeOf([
        {
          name: 'a',
          number: 2,
          state: 'merged',
          mergedAt: '2026-12-28T11:00:00Z',
          sha: 'b',
        },
        {
          name: 'b',
          number: 1,
          state: 'already-merged',
          mergedAt: '2026-12-28T09:00:00Z',
          sha: 'a',
        },
      ]),
    ).toEqual({ number: 2, sha: 'b' })
  })
})

describe('upgradeAll', () => {
  const BUN: CanonInstall = { path: '/b/canon', manager: 'bun' }
  const NPM: CanonInstall = { path: '/n/canon', manager: 'npm' }

  function machine(world: {
    servedAt?: number
    installs?: InstallUpgrade[]
    media?: boolean
  }) {
    let now = START
    let upgrades = 0
    const api: UpgradeApi = {
      isServed: async () => now - START >= (world.servedAt ?? 0) * MINUTE,
      listInstalls: () => [BUN, NPM],
      upgradeInstalls: async () => {
        upgrades += 1
        return (
          world.installs ?? [
            { ...BUN, isCurrent: true, message: '' },
            { ...NPM, isCurrent: true, message: '' },
          ]
        )
      },
      upgradePlugins: async () => [
        { id: 'canon@canon', isCurrent: true, message: '' },
        {
          id: 'canon-media@canon',
          isCurrent: world.media ?? true,
          message: '',
        },
      ],
      sleep: async (ms) => {
        now += ms
      },
      now: () => now,
    }
    return {
      api,
      upgrades: () => upgrades,
      minutes: () => (now - START) / MINUTE,
    }
  }

  it('should upgrade everything once the registry serves the version', async () => {
    const { api, minutes } = machine({ servedAt: 3 })

    expect(await upgradeAll(api, '5.1.0')).toMatchObject({
      reason: 'upgraded',
      isOk: true,
      version: '5.1.0',
      notUpgraded: [],
    })
    expect(minutes()).toBe(3)
  })

  it('should stop after 20 minutes unserved and name all it left', async () => {
    const { api, upgrades, minutes } = machine({ servedAt: 60 })

    expect(await upgradeAll(api, '5.1.0')).toMatchObject({
      reason: 'not-served',
      isOk: false,
      version: '5.1.0',
      notUpgraded: ['/b/canon', '/n/canon', 'the Claude plugins'],
    })
    expect(upgrades()).toBe(0)
    expect(minutes()).toBe(20)
  })

  it('should name the install and the plugin that stayed behind', async () => {
    const { api } = machine({
      installs: [
        { ...BUN, isCurrent: true, message: '' },
        { ...NPM, isCurrent: false, message: 'EACCES' },
      ],
      media: false,
    })

    expect(await upgradeAll(api, '5.1.0')).toMatchObject({
      reason: 'incomplete',
      isOk: false,
      notUpgraded: ['/n/canon', 'canon-media@canon'],
    })
  })
})
