import { stripVTControlCharacters } from 'node:util'

export interface ClientResult {
  readonly exitCode: number
  readonly output: string
}

export type ClientRun = ClientResult & { readonly stdout: string }

export interface ClientRunOptions {
  /** The directory to run in, this process's own by default. */
  readonly cwd?: string
  /** Ends the client after this long, which no limit does by default. */
  readonly timeoutMs?: number
}

/** Runs the client and never throws, so one that cannot start exits 127. */
export async function runClient(
  binary: string,
  args: readonly string[],
  { cwd, timeoutMs }: ClientRunOptions = {},
): Promise<ClientRun> {
  try {
    const proc = Bun.spawn([binary, ...args], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      cwd,
      timeout: timeoutMs,
    })
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    return { exitCode, output: `${stdout}${stderr}`, stdout }
  } catch (error) {
    return { exitCode: 127, output: String(error), stdout: '' }
  }
}

/**
 * The id of the session a background launch started, which only the
 * `backgrounded` line states. Any other id is one a message names, such as an
 * error about the session asked for or a note on the original of a copy.
 */
export function printedId(stdout: string): string | undefined {
  const text = stripVTControlCharacters(stdout)
  return /^backgrounded\W+([0-9a-f]{8})\b/m.exec(text)?.[1]
}
