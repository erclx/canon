import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { mainWorktreeRoot } from '@/git/worktree'
import { isOwnCheckout, isWithinOwnCheckout } from '@/roots/project'
import { recordDir } from '@/roots/record'
import { isScratchPath, scratchRoots, stateDir } from '@/targets/registry'

const VERSION = 1

function checkoutRecordPath(): string {
  return join(stateDir(), 'checkout.json')
}

function holdsBoard(root: string): boolean {
  return isOwnCheckout(root) && existsSync(recordDir(root, 'tasks'))
}

function storedPath(record: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(record, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return undefined
    return 'path' in parsed && typeof parsed.path === 'string'
      ? parsed.path
      : undefined
  } catch {
    return undefined
  }
}

/**
 * The toolkit checkout on this machine whose board takes feedback, or undefined.
 * The record outlives a checkout that moved or lost its board, so the folder is
 * tested on every read.
 */
export function readCheckout(
  record: string = checkoutRecordPath(),
): string | undefined {
  const root = storedPath(record)
  return root !== undefined && holdsBoard(root) ? root : undefined
}

/**
 * Records the main checkout when `cwd` sits in this package's own repository and
 * that checkout holds a board. A failed write is dropped, since the board command
 * that triggered it has its own work to report.
 */
export async function noteCheckout(
  cwd: string,
  record: string = checkoutRecordPath(),
  scratch: readonly string[] = scratchRoots(),
): Promise<void> {
  if (!isWithinOwnCheckout(cwd)) return

  const root = await mainWorktreeRoot(cwd)
  if (!holdsBoard(root) || isScratchPath(root, scratch)) return
  if (storedPath(record) === root) return

  const temp = `${record}.${process.pid}.tmp`
  try {
    mkdirSync(dirname(record), { recursive: true })
    writeFileSync(
      temp,
      `${JSON.stringify({ version: VERSION, path: root }, null, 2)}\n`,
    )
    renameSync(temp, record)
  } catch {
    return
  }
}
