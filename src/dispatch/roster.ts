import { repositoryOf, resolveSessions } from '@/sessions/resolve'

/** What a dispatch command reads off a live session. */
export interface RosterSession {
  readonly sessionId: string
  readonly name: string
  readonly branch: string | null
}

/** Null when the live sessions could not be read, which is not an empty list. */
export type RosterReader = () => Promise<readonly RosterSession[] | null>

/** Reads the live sessions of the project at `root`, worktrees included. */
export function projectRoster(root: string): RosterReader {
  return async () => {
    const [repository, report] = await Promise.all([
      repositoryOf(root),
      resolveSessions(),
    ])
    if (report.kind === 'absent' || repository === null) return null

    return report.sessions.flatMap((session) =>
      session.repository === repository && session.sessionId !== null
        ? [
            {
              sessionId: session.sessionId,
              name: session.name,
              branch: session.branch,
            },
          ]
        : [],
    )
  }
}
