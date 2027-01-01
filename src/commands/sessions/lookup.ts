import { existsSync } from 'node:fs'
import { listWorktrees } from '@/git/worktree'
import { type FindOutcome, findSession, type SessionRow } from '@/sessions/find'
import {
  callerIdentity,
  repositoryOf,
  resolveSessions,
} from '@/sessions/resolve'
import { projectsDir } from '@/sessions/transcript'

export type LookupOutcome =
  | Exclude<FindOutcome, { state: 'elsewhere' }>
  | {
      readonly state: 'refused'
      readonly reason: 'no-logs' | 'no-repository' | 'other-repository'
      readonly message: string
    }

/** Finds a session of the working directory's project by name or sessionId. */
export async function lookUpSession(name: string): Promise<LookupOutcome> {
  const projects = projectsDir()
  if (!existsSync(projects)) {
    return {
      state: 'refused',
      reason: 'no-logs',
      message: `No session logs at ${projects}, so nothing was searched.`,
    }
  }

  const cwd = process.cwd()
  const [repository, worktrees, roster] = await Promise.all([
    repositoryOf(cwd),
    listWorktrees(cwd),
    resolveSessions(),
  ])
  if (repository === null) {
    return {
      state: 'refused',
      reason: 'no-repository',
      message:
        'Not inside a git repository, so no session can be matched to this project.',
    }
  }

  const outcome = await findSession(name, {
    projects,
    repository,
    roots: worktrees.map((worktree) => worktree.path),
    roster,
    ownId: callerIdentity().sessionId,
  })
  return outcome.state === 'elsewhere'
    ? {
        state: 'refused',
        reason: 'other-repository',
        message: `The session ${name} launched in another project. Run this from there.`,
      }
    : outcome
}

export function rowLines(row: SessionRow): string {
  const facts = [row.lastAt, row.app, statusOf(row)]
  if (row.self) facts.push('this session')
  return [
    `${row.name ?? 'unnamed'}  ${row.sessionId}`,
    facts.join(', '),
    `opened with: ${row.firstWords ?? 'nothing readable'}`,
  ].join('\n')
}

function statusOf({ live }: SessionRow): string {
  if (live === null) return 'may still be running'
  return live ? 'running' : 'ended'
}
