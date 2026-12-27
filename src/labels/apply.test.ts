import { describe, expect, it } from 'vitest'
import { diffLabels } from '@/labels/apply'

describe('diffLabels', () => {
  it('should owe each earned label the pull request lacks', () => {
    const diff = diffLabels(['cli', 'docs'], [], ['cli', 'docs'])

    expect(diff.owed).toEqual(['cli', 'docs'])
    expect(diff.toAdd).toEqual(['cli', 'docs'])
  })

  it('should not count a label already on the pull request as owed', () => {
    const diff = diffLabels(['cli', 'docs'], ['cli'], ['cli', 'docs'])

    expect(diff.owed).toEqual(['docs'])
    expect(diff.toAdd).toEqual(['docs'])
  })

  it('should report a label the remote lacks and never offer it to add', () => {
    const diff = diffLabels(['cli', 'ghost'], [], ['cli'])

    expect(diff.missingOnRemote).toEqual(['ghost'])
    expect(diff.toAdd).toEqual(['cli'])
  })

  it('should leave a label the map does not earn out of every list', () => {
    const diff = diffLabels(['cli'], ['cli', 'by-hand'], ['cli', 'by-hand'])

    expect(diff).toEqual({
      owed: [],
      toAdd: [],
      toRemove: [],
      missingOnRemote: [],
    })
  })

  it('should match a label differing only in case on the remote and the pull request', () => {
    expect(diffLabels(['docs'], [], ['Docs']).toAdd).toEqual(['docs'])
    expect(diffLabels(['docs'], ['Docs'], ['Docs']).owed).toEqual([])
  })

  it('should owe nothing when the set earns nothing', () => {
    const diff = diffLabels([], ['cli'], ['cli'])

    expect(diff.owed).toEqual([])
  })

  describe('for a graded label', () => {
    const remote = ['size: S', 'size: L', 'risk: low', 'risk: high', 'cli']

    it('should replace an older label of the same family', () => {
      const diff = diffLabels(['size: L'], ['size: S', 'cli'], remote)

      expect(diff.toAdd).toEqual(['size: L'])
      expect(diff.toRemove).toEqual([
        { label: 'size: S', replacedBy: 'size: L' },
      ])
    })

    it('should leave the other family alone', () => {
      const diff = diffLabels(['size: L'], ['size: S', 'risk: low'], remote)

      expect(diff.toRemove.map((each) => each.label)).toEqual(['size: S'])
    })

    it('should remove nothing when the change earns no graded label', () => {
      expect(diffLabels(['cli'], ['size: S'], remote).toRemove).toEqual([])
    })

    it('should keep the old label when the remote lacks the new one', () => {
      const diff = diffLabels(['size: M'], ['size: S'], remote)

      expect(diff.missingOnRemote).toEqual(['size: M'])
      expect(diff.toRemove).toEqual([])
    })

    it('should remove a second label beside one already right', () => {
      const diff = diffLabels(
        ['risk: high'],
        ['risk: high', 'Risk: Low'],
        remote,
      )

      expect(diff.owed).toEqual([])
      expect(diff.toRemove).toEqual([
        { label: 'Risk: Low', replacedBy: 'risk: high' },
      ])
    })
  })
})
