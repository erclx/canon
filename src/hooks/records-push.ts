import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { type Check, parseFields, PASS, textAt } from '@/hooks/check'

const WORKTREES = '/.claude/worktrees/'

/** The main root a linked worktree sits under, since no push reads a worktree's own records. */
function mainRoot(project: string): string {
  const at = project.lastIndexOf(WORKTREES)
  return at === -1 ? project : project.slice(0, at)
}

/** Backs the records up when a session ends, in a project whose one-time setup gave them a history. */
export const recordsPush: Check = async ({ canon, payload, project }) => {
  if (textAt(payload, 'hook_event_name') !== 'SessionEnd') return PASS
  const main = mainRoot(project)
  const hasHistory = ['.canon', '.claude'].some((base) =>
    existsSync(join(main, base, '.records.git')),
  )
  if (!hasHistory) return PASS

  const run = await canon(
    ['records', 'push', '--root', main, '--json'],
    project,
  )
  if (run === undefined) {
    return {
      kind: 'logged',
      line: 'Records push: found no `canon` binary on PATH.',
    }
  }
  const record = parseFields(run.stdout)
  if (record?.ok !== false) return PASS
  return {
    kind: 'logged',
    line: `Records push: not backed up (${textAt(record, 'reason') || 'unknown'}). Run canon records push to retry.`,
  }
}
