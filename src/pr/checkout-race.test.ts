import { describe, expect, it } from 'vitest'
import { pastCheckoutRace } from '@/pr/checkout-race'

const READY = { ok: true, stderr: '' }

/** Plays `runs` in order, repeating the last, and counts how many were taken. */
function scripted(...runs: { ok: boolean; stderr: string }[]) {
  let calls = 0
  return {
    attempt: async () => runs[Math.min(calls++, runs.length - 1)] ?? READY,
    calls: () => calls,
  }
}

const lost = (stderr: string) => ({ ok: false, stderr })

describe('pastCheckoutRace', () => {
  it.each([
    'fatal: failed to read .git/worktrees/canon-pass-a/commondir: Success',
    'fatal: failed to read /r/my repo/.git/worktrees/canon-pass-a/commondir: Success',
    'fatal: failed to read .git/worktrees/canon-pass-a/commondir: No such file or directory',
    'fatal: failed to read /r/.git/worktrees/canon-pass-a/commondir: Undefined error: 0',
    "fatal: could not open '.git/worktrees/canon-pass-a/locked' for writing: No such file or directory",
    "fatal: could not open '.git/worktrees/canon-pass-a/HEAD' for writing: No such file or directory",
    'fatal: not a git repository: /r/.git/worktrees/canon-pass-a',
    "fatal: Unable to create '/r/.git/worktrees/canon-pass-a/index.lock': No such file or directory",
    'fatal: Could not write new index file.',
    "fatal: update_ref failed for ref 'HEAD': couldn't set 'HEAD'",
    "error: update_ref failed for ref 'HEAD': cannot lock ref 'HEAD': unable to resolve reference 'HEAD'",
  ])('should run again after %s', async (stderr) => {
    const git = scripted(lost(stderr), READY)

    const run = await pastCheckoutRace(git.attempt, [0])

    expect(run).toEqual(READY)
    expect(git.calls()).toBe(2)
  })

  it.each([
    "fatal: could not create directory of '.git/worktrees/canon-pass-a': Permission denied",
    "fatal: could not open '.git/worktrees/canon-pass-a/locked' for writing: No space left on device",
    'fatal: failed to read .git/worktrees/canon-pass-a/commondir: Permission denied',
    'fatal: not a git repository (or any of the parent directories): .git',
    'fatal: invalid reference: deadbeef',
    'fatal: bad object deadbeef',
    '',
  ])('should report at once on %j', async (stderr) => {
    const git = scripted(lost(stderr), READY)

    const run = await pastCheckoutRace(git.attempt, [0])

    expect(run).toEqual(lost(stderr))
    expect(git.calls()).toBe(1)
  })

  it('should give back the last failure once the waits run out', async () => {
    const race = (id: string) =>
      lost(`fatal: failed to read .git/worktrees/${id}/commondir: Success`)
    const git = scripted(race('a'), race('b'), race('c'), READY)

    const run = await pastCheckoutRace(git.attempt, [0, 0])

    expect(run).toEqual(race('c'))
  })
})
