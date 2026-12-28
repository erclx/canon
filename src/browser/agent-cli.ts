/**
 * The pinned agent browser CLI every skill driving a page reaches through
 * `canon browser`. `open` is forced onto the bundled Chromium and refuses rather
 * than downloading when it is absent, since a reviewer installing mid-pass spends its budget.
 */

import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { planSwipe } from '@/browser/swipe'

const PACKAGE = '@playwright/cli'

export const AGENT_CLI = `${PACKAGE}@0.1.22`

/**
 * The Chromium revision that CLI version requires. It moves with the pin, and
 * it is separate from the revision `INSTALL_BROWSER` fetches for the engine.
 */
export const CHROMIUM_REVISION = '1247'

export const INSTALL_AGENT_BROWSER = 'canon browser install-browser chromium'

export type AgentCall =
  | { readonly kind: 'run'; readonly args: readonly string[] }
  | { readonly kind: 'refused'; readonly message: string }

/**
 * Rewrites the caller's words into the child's, reading the revision only for
 * `open` and expanding `swipe`, which the pinned CLI lacks, into `run-code`. A
 * later pin shipping its own `swipe` is shadowed here, so moving the pin checks for one.
 */
export function planAgentCall(
  args: readonly string[],
  hasRevision: () => boolean,
): AgentCall {
  const verbAt = args.findIndex((arg) => !arg.startsWith('-'))
  if (verbAt !== -1 && args[verbAt] === 'swipe') {
    const swipe = planSwipe(args.slice(verbAt + 1))
    if (swipe.kind === 'refused') return swipe
    return {
      kind: 'run',
      args: [...args.slice(0, verbAt), 'run-code', swipe.code],
    }
  }
  if (verbAt === -1 || args[verbAt] !== 'open') return { kind: 'run', args }

  if (!hasRevision()) {
    return {
      kind: 'refused',
      message: `Chromium revision ${CHROMIUM_REVISION} is not installed. Run once, outside the pass: ${INSTALL_AGENT_BROWSER}`,
    }
  }

  const namesBrowser = args.some(
    (arg) => arg === '--browser' || arg.startsWith('--browser='),
  )
  if (namesBrowser) return { kind: 'run', args }

  return {
    kind: 'run',
    args: [
      ...args.slice(0, verbAt + 1),
      '--browser=chromium',
      ...args.slice(verbAt + 1),
    ],
  }
}

/**
 * The tool's own command file in the nearest package folder above `from`, or
 * undefined when none holds it. It reads the folders rather than resolving the
 * name, since Bun's resolver downloads the latest version of an absent package.
 */
export function agentCliFile(from = import.meta.url): string | undefined {
  const folders = createRequire(from).resolve.paths(PACKAGE) ?? []
  return folders
    .map((folder) => join(folder, PACKAGE, 'playwright-cli.js'))
    .find((file) => existsSync(file))
}

/** Where Playwright keeps downloaded browsers, by its own lookup order. */
export function browsersRoot(
  env: Readonly<Record<string, string | undefined>>,
  platform: string,
  home: string,
): string {
  const override = env.PLAYWRIGHT_BROWSERS_PATH
  if (override !== undefined && override !== '') return override
  if (platform === 'darwin') return `${home}/Library/Caches/ms-playwright`
  return `${home}/.cache/ms-playwright`
}
