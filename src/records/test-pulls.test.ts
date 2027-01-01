import { describe, expect, it } from 'vitest'
import { checkTestPulls } from '@/records/test-pulls'
import { checkPlan } from '@/records/validate'

describe('checkTestPulls', () => {
  it.each([
    'Open one throwaway pull request for each kind of change and read its checks',
    'Open a test pull request that edits a doc',
    'Open a temporary pull request and close it',
    'Open two dummy pull requests and compare their runs',
    'Open a throwaway draft pull request and read its checks',
    'Drive the arm against a scratch pull request',
    'Open a sandbox pull request and read its checks',
  ])('should report a proof step naming one: %s', (step) => {
    const findings = checkTestPulls([`- ${step}`])

    expect(findings).toMatchObject([
      { kind: 'verification-test-pull', subject: expect.any(String) },
    ])
  })

  it.each([
    'Open a throwaway PR',
    'Open two test PRs',
    'Open a Test pr',
    'Open a THROWAWAY Pull Request',
  ])('should report the short form in any case: %s', (step) => {
    const findings = checkTestPulls([`- ${step}`])

    expect(findings).toHaveLength(1)
  })

  it.each([
    'Open a test pull request in a private scratch repository',
    'In a scratch repo, open one throwaway PR for each kind of change',
  ])('should pass a step in a scratch repository: %s', (step) => {
    const findings = checkTestPulls([`- ${step}`])

    expect(findings).toEqual([])
  })

  it.each([
    "Read the slow job's run on this plan's own pull request: `gh pr checks`",
    'The unit tests on a pull request stay required: `bun run test src/pr`',
    'A throwaway branch runs the jobs: `gh run list --branch proof/compare`',
    'The latest pull request reads green: `gh pr checks`',
    'The body rules hold: `bun run test pr-body`',
    'The pull request page renders: `npm test pull-request`',
  ])('should pass a step opening no test pull request: %s', (step) => {
    const findings = checkTestPulls([`- ${step}`])

    expect(findings).toEqual([])
  })

  it('should report a step naming a scratch repository only in its command', () => {
    const findings = checkTestPulls([
      '- Open a test pull request: `git grep "scratch repository"`',
    ])

    expect(findings).toHaveLength(1)
  })

  it('should report only the steps that name one', () => {
    const findings = checkTestPulls([
      '- Open a test pull request in a scratch repository',
      '- Open a test pull request here',
    ])

    expect(findings).toMatchObject([
      { subject: '- Open a test pull request here' },
    ])
  })

  it('should name the order that proves the change instead', () => {
    const [found] = checkTestPulls(['- Open a test pull request'])

    expect(found.message).toMatch(
      /unit test.*own pull request.*throwaway branch.*scratch repository/,
    )
  })
})

describe('checkPlan', () => {
  function testPulls(section: string, ...lines: string[]) {
    const body = ['# Feature: A', '', `## ${section}`, '', ...lines, '']

    return checkPlan('feature-a-b.md', body.join('\n')).filter(
      (found) => found.kind === 'verification-test-pull',
    )
  }

  it('should report a step under Verification wrapped across lines', () => {
    const findings = testPulls(
      'Verification',
      '- Open one throwaway',
      '  pull request for each kind of change',
    )

    expect(findings).toHaveLength(1)
  })

  it('should ignore one named outside Verification', () => {
    const findings = testPulls(
      'Risks',
      '- A test pull request stays in the history',
    )

    expect(findings).toEqual([])
  })
})
