import { stripVTControlCharacters } from 'node:util'
import { execa } from 'execa'
import {
  projectRoster,
  type RosterReader,
  type RosterSession,
} from '@/dispatch/roster'
import { readSessions } from '@/tasks/archive'

export interface LaunchOutput {
  readonly stdout: string
  readonly stderr: string
}

export interface BackgroundDeps {
  /** Runs `claude` with these arguments and never throws. */
  readonly launch: (args: readonly string[]) => Promise<LaunchOutput>
  readonly roster: RosterReader
  readonly sleep: (ms: number) => Promise<void>
}

export interface BackgroundSession {
  readonly name: string
  readonly model: string
  readonly effort: string
  readonly prompt: string
}

export type BackgroundLaunch =
  | {
      readonly ok: true
      /** The 8-character id the launch printed. */
      readonly id: string
    }
  | { readonly ok: false; readonly message: string }

/** A background launch returns once the session is handed over. */
const LAUNCH_TIMEOUT_MS = 60_000

export function backgroundDeps(root: string): BackgroundDeps {
  return {
    launch: async (args) => {
      const run = await execa('claude', args, {
        cwd: root,
        reject: false,
        stdin: 'ignore',
        timeout: LAUNCH_TIMEOUT_MS,
      })
      return {
        stdout: run.stdout ?? '',
        stderr: run.stderr || (run.failed ? (run.shortMessage ?? '') : ''),
      }
    },
    roster: projectRoster(root),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  }
}

/** The id leads the first line, ahead of a name that could hold hex of its own. */
function printedId(stdout: string): string | undefined {
  return /\b[0-9a-f]{8}\b/.exec(stripVTControlCharacters(stdout))?.[0]
}

/** Starts one session with the question tool off, which no message can answer. */
export async function launchBackground(
  { name, model, effort, prompt }: BackgroundSession,
  launch: BackgroundDeps['launch'],
): Promise<BackgroundLaunch> {
  const printed = await launch([
    '--bg',
    '--model',
    model,
    '--effort',
    effort,
    '--disallowedTools',
    'AskUserQuestion',
    '-n',
    name,
    prompt,
  ])
  const id = printedId(printed.stdout)
  if (id !== undefined) return { ok: true, id }

  return {
    ok: false,
    message: `claude printed no session id${printed.stderr ? ` (${printed.stderr.trim()})` : ''}. Check canon sessions list for ${name} before starting it again.`,
  }
}

/** One the roster names, or one a task recorded under that name before a rename. */
export function liveSession(
  name: string,
  live: readonly RosterSession[],
  taskTexts: readonly string[],
): RosterSession | undefined {
  const recorded = new Set(
    taskTexts
      .flatMap(readSessions)
      .filter((entry) => entry.name === name)
      .map((entry) => entry.sessionId),
  )

  return live.find(
    (session) => session.name === name || recorded.has(session.sessionId),
  )
}
