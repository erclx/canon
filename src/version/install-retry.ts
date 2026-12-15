/** The waits between tries, since npm can list a release about a minute before its tarball answers. */
const RETRY_WAITS_MS = [15_000, 30_000, 45_000]

/** The longest one run waits between tries, which a caller bounding the verb adds to its own limit. */
export const RETRY_WINDOW_MS = RETRY_WAITS_MS.reduce((sum, ms) => sum + ms, 0)

export interface InstallResult {
  /** Undefined when the manager never ran or a signal ended it. */
  readonly exitCode: number | undefined
  readonly tries: number
}

/**
 * Runs the install until it exits zero or the waits run out. The manager's output goes to the
 * terminal unread, so any failed exit retries, and only a version the registry listed can be
 * one it has yet to serve. A manager that never exited says nothing about the registry.
 */
export async function installWithRetry(install: {
  readonly isListed: boolean
  readonly run: () => Promise<number | undefined>
  readonly wait: (ms: number) => Promise<void>
  readonly notify: (line: string) => void
}): Promise<InstallResult> {
  const waits = install.isListed ? RETRY_WAITS_MS : []
  let exitCode = await install.run()
  let tries = 1

  for (const ms of waits) {
    if (exitCode === 0 || exitCode === undefined) break
    install.notify(
      `Install try ${tries} of ${waits.length + 1} exited ${exitCode}. npm may not serve the release yet, so trying again in ${ms / 1000} seconds.`,
    )
    await install.wait(ms)
    exitCode = await install.run()
    tries += 1
  }

  return { exitCode, tries }
}

/** The retry notice a stderr line carries past its mark, or undefined for any other output. */
export function readRetryNotice(line: string): string | undefined {
  return /Install try \d+ of \d+ exited .*/.exec(line)?.[0]
}
