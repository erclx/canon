import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  gh,
  isNotFound,
  parsePullNumber,
  pullRefusalMessage,
  waitSleep,
} from '@/commands/pr/pull'

describe('parsePullNumber', () => {
  it.each(['3348]', '33x8', '0', '007', '-1', '#12', '', ' 12', '1.5'])(
    'should refuse %j as bad-input',
    (input) => {
      expect(parsePullNumber(input)).toEqual({
        kind: 'refused',
        reason: 'bad-input',
        number: input,
      })
    },
  )

  it('should accept a positive integer', () => {
    expect(parsePullNumber('3348')).toEqual({ kind: 'found', number: '3348' })
  })
})

describe('isNotFound', () => {
  it('should read the 404 gh prints on stderr', () => {
    expect(isNotFound('gh: Not Found (HTTP 404)')).toBe(true)
  })

  it('should not read another status as not found', () => {
    expect(isNotFound('gh: API rate limit exceeded (HTTP 403)')).toBe(false)
    expect(isNotFound('')).toBe(false)
  })
})

describe('pullRefusalMessage', () => {
  it('should name the number a no-pull refusal carries', () => {
    expect(
      pullRefusalMessage({ reason: 'no-pull', number: '999999' }),
    ).toContain('#999999')
  })

  it('should quote the malformed number a bad-input refusal carries', () => {
    expect(
      pullRefusalMessage({ reason: 'bad-input', number: '3348]' }),
    ).toContain('3348]')
  })

  it('should keep the shared message for every other reason', () => {
    expect(pullRefusalMessage({ reason: 'gh-failed' })).toBe(
      'gh could not answer for this branch. Name the pull request number instead.',
    )
  })
})

describe('gh', () => {
  const saved = { ...process.env }
  let root: string
  let log: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canon-gh-'))
    const bin = join(root, 'bin')
    mkdirSync(bin)
    copyFileSync(
      join(import.meta.dirname, 'fixtures/fake-gh.sh'),
      join(bin, 'gh'),
    )
    chmodSync(join(bin, 'gh'), 0o755)
    log = join(root, 'calls')
    process.env.PATH = [bin, saved.PATH].join(delimiter)
    process.env.XDG_CACHE_HOME = join(root, 'cache')
    process.env.FAKE_GH_LOG = log
    process.env.FAKE_GH_BODY = '{"state":"open"}'
    delete process.env.CANON_GH_ETAGS
  })

  afterEach(() => {
    process.env = { ...saved }
    rmSync(root, { recursive: true, force: true })
  })

  const calls = () => readFileSync(log, 'utf8').trim().split('\n')

  it('should call gh once for an identical GET read twice in one process', async () => {
    await gh(root, ['api', 'repos/o/r/pulls/1'])
    await gh(root, ['api', 'repos/o/r/pulls/1'])

    expect(calls()).toHaveLength(1)
  })

  it('should call gh again for an identical GET after a wait sleeps', async () => {
    await gh(root, ['api', 'repos/o/r/pulls/4'])
    await waitSleep(0)
    await gh(root, ['api', 'repos/o/r/pulls/4'])

    expect(calls()).toHaveLength(2)
  })

  it('should never reuse the answer to a write', async () => {
    const write = ['api', '-X', 'POST', 'repos/o/r/issues/2/comments']

    await gh(root, [...write, '-f', 'body=hi'])
    await gh(root, [...write, '-f', 'body=hi'])

    expect(calls()).toHaveLength(2)
  })

  it('should read a 304 exit as the stored body rather than a failure', async () => {
    await gh(root, ['api', 'repos/o/r/pulls/3'])
    await gh(root, ['api', '-X', 'POST', 'repos/o/r/issues/3/comments'])

    const body = await gh(root, ['api', 'repos/o/r/pulls/3'])

    expect(calls()[2]).toContain('If-None-Match: "e1"')
    expect(body).toBe('{"state":"open"}')
  })
})
