import { setTimeout as sleep } from 'node:timers/promises'

/**
 * What git prints when another process is part way through adding or removing a worktree, read in the C locale.
 * Its exit code is the same for every failure, so the text is the only way to tell this one apart. A full disk prints the
 * last two as well, which delays its report and never hides it.
 */
const RACE_MESSAGES = [
  /failed to read \S*worktrees\/[^/\s]+\/commondir: (?:Success|Undefined error: 0)/,
  /worktrees\/[^/\s']+\/[^\s']+(?:'(?: for writing)?)?: No such file or directory/,
  /not a git repository: .*\/worktrees\/[^/\n]+$/m,
  /update_ref failed for ref 'HEAD'/,
  /Could not write new index file/,
]

/** Waits before each further attempt, growing so that several racing sessions fall out of step. */
const RACE_WAITS_MS = [25, 50, 75, 100]

/**
 * Runs `attempt` again, once per wait, while it fails on a message that a concurrent worktree change causes.
 * Any other failure comes back from the first attempt, and a race that outlasts the waits comes back as git's last failure.
 */
export async function pastCheckoutRace<
  T extends { readonly ok: boolean; readonly stderr: string },
>(
  attempt: () => Promise<T>,
  waitsMs: readonly number[] = RACE_WAITS_MS,
): Promise<T> {
  let run = await attempt()
  for (const wait of waitsMs) {
    const { ok, stderr } = run
    if (ok || !RACE_MESSAGES.some((message) => message.test(stderr))) return run
    await sleep(wait)
    run = await attempt()
  }
  return run
}
