import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitEnv } from '@/git/env'
import { scanPhaseLabels } from '@/labels/phase'
import { readReleaseTags, rewordAdvice } from '@/labels/release-tags'

const naming = (body: string, title = '') => ({ title, body, headRefName: '' })

describe('readReleaseTags', () => {
  let dir: string
  let origin: string
  let clone: string

  const git = (cwd: string, ...args: string[]) =>
    execa('git', ['-C', cwd, ...args], { env: gitEnv(), extendEnv: false })
  const commit = (cwd: string) =>
    git(
      cwd,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--allow-empty',
      '-m',
      'x',
    )

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'canon-release-tags-'))
    origin = join(dir, 'origin')
    clone = join(dir, 'clone')
    await execa('git', ['init', '-q', origin], {
      env: gitEnv(),
      extendEnv: false,
    })
    await commit(origin)
    await execa('git', ['clone', '-q', origin, clone], {
      env: gitEnv(),
      extendEnv: false,
    })
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('should find a local tag without the remote', async () => {
    await git(clone, 'tag', 'v1.2.3')
    await git(clone, 'remote', 'remove', 'origin')

    const reading = await readReleaseTags(clone, naming('Since `v1.2.3`.'))

    expect(reading).toEqual({ tags: new Set(['v1.2.3']), isUnread: false })
  })

  it('should ask the remote for a tag the checkout lacks', async () => {
    await git(origin, 'tag', 'v1.2.3')

    const reading = await readReleaseTags(clone, naming('Since v1.2.3.'))

    expect(reading).toEqual({ tags: new Set(['v1.2.3']), isUnread: false })
  })

  it('should leave out a version no tag carries, nor one a longer tag starts with', async () => {
    await git(origin, 'tag', 'v9.9.9-rc.1')

    const reading = await readReleaseTags(clone, naming('Since v9.9.9.'))

    expect(reading).toEqual({ tags: new Set(), isUnread: false })
  })

  it('should keep the local tags and say the rest went unread when the remote fails', async () => {
    await git(clone, 'tag', 'v1.2.3')
    await git(clone, 'remote', 'set-url', 'origin', join(dir, 'gone'))

    const reading = await readReleaseTags(clone, naming('v1.2.3 and v4.5.6'))

    expect(reading).toEqual({ tags: new Set(['v1.2.3']), isUnread: true })
  })

  it.each([
    ['no version', naming('Nothing here.')],
    ['a two-part label', naming('Under v59.7.')],
    ['a version the title names', naming('Since v1.2.3.', 'fix: undo v1.2.3')],
  ])('should run no git on text holding %s', async (_name, input) => {
    // A folder that does not exist fails any git call, which would read as unread.
    const reading = await readReleaseTags(join(dir, 'absent'), input)

    expect(reading).toEqual({ tags: new Set(), isUnread: false })
  })
})

describe('rewordAdvice', () => {
  it('should say nothing when no version was refused', () => {
    const scan = scanPhaseLabels(naming('See `.canon/plans/feature-x.md`.'))

    expect(rewordAdvice(scan, false)).toBeUndefined()
  })

  it.each([
    ['bare', 'Under v59.7.'],
    ['quoted', 'Under `v59.7`.'],
  ])('should tell how to reword a version refused %s', (_name, body) => {
    const advice = rewordAdvice(scanPhaseLabels(naming(body)), false)

    expect(advice).toContain('without its `v`')
    expect(advice).not.toContain('could not be read')
  })

  it('should say the tags went unread', () => {
    const scan = scanPhaseLabels(naming('Since v1.2.3.'))

    expect(rewordAdvice(scan, true)).toContain('could not be read')
  })
})
