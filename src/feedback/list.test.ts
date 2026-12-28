import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { feedbackRoute, listFlagProblem, listRecord } from '@/feedback/list'
import { PROJECT_ROOT } from '@/roots/project'

function issue(number: number) {
  return {
    number,
    title: `report ${number}`,
    url: `https://github.com/erclx/canon/issues/${number}`,
  }
}

describe('listRecord', () => {
  it('should carry ok and the issues on a read', () => {
    const record = listRecord({ ok: true, issues: [issue(3210)] }, 'board')

    expect(record).toEqual({
      ok: true,
      route: 'board',
      issues: [issue(3210)],
    })
  })

  it('should carry an empty issues array on an empty queue', () => {
    expect(listRecord({ ok: true, issues: [] }, 'issues')).toEqual({
      ok: true,
      route: 'issues',
      issues: [],
    })
  })

  it('should carry ok false, the reason, and a message on a refused read', () => {
    const record = listRecord(
      { ok: false, reason: 'command-failed', detail: 'HTTP 401' },
      'board',
    )

    expect(record).toMatchObject({
      ok: false,
      route: 'board',
      reason: 'command-failed',
    })
    expect(record.ok === false && record.message).toContain('HTTP 401')
  })

  it('should keep the gh detail out of the record as its own field', () => {
    const record = listRecord({ ok: false, reason: 'missing-binary' }, 'issues')

    expect(Object.keys(record).sort()).toEqual([
      'message',
      'ok',
      'reason',
      'route',
    ])
  })
})

describe('feedbackRoute', () => {
  it('should read board inside the toolkit, whatever checkout is named', () => {
    expect(feedbackRoute(PROJECT_ROOT, '/canon')).toBe('board')
  })

  it('should read checkout in another project once the caller names one', () => {
    expect(feedbackRoute(tmpdir(), '/canon')).toBe('checkout')
  })

  it('should read issues in another project with no checkout named', () => {
    expect(feedbackRoute(tmpdir(), undefined)).toBe('issues')
  })
})

describe('listRecord on the checkout route', () => {
  it('should carry the checkout folder in board on a read', () => {
    const record = listRecord({ ok: true, issues: [] }, 'checkout', '/canon')

    expect(record).toEqual({
      ok: true,
      route: 'checkout',
      board: '/canon',
      issues: [],
    })
  })

  it('should carry the checkout folder in board on a refused read', () => {
    const record = listRecord(
      { ok: false, reason: 'missing-binary' },
      'checkout',
      '/canon',
    )

    expect(record).toMatchObject({ ok: false, board: '/canon' })
  })

  it('should leave board out on the board route', () => {
    const record = listRecord({ ok: true, issues: [] }, 'board', '/canon')

    expect(record).not.toHaveProperty('board')
  })
})

describe('listFlagProblem', () => {
  it('should refuse --list beside --on', () => {
    expect(listFlagProblem({ list: true, on: '2801' })).toContain('--on')
  })

  it('should refuse --json without --list', () => {
    expect(listFlagProblem({ json: true })).toContain('--list')
  })

  it('should accept --list with --json', () => {
    expect(listFlagProblem({ list: true, json: true })).toBeUndefined()
  })

  it('should refuse --board beside --on, which always posts publicly', () => {
    expect(listFlagProblem({ board: true, on: '2801' })).toContain('--on')
  })

  it('should refuse --board beside --github', () => {
    expect(listFlagProblem({ board: true, github: true })).toContain('--github')
  })

  it('should accept --list with --board', () => {
    expect(listFlagProblem({ list: true, board: true })).toBeUndefined()
  })

  it('should accept a filing run with neither flag', () => {
    expect(listFlagProblem({ on: '2801' })).toBeUndefined()
  })
})
