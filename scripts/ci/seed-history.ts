// Writes every stack's seed history index, which a registry install reads in place
// of git. The publish job runs it from a full-depth checkout, and it exits non-zero
// when any seed has no history, so a gap fails the job rather than shipping.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  readHistoryIndex,
  serializeHistory,
  SHIPPED_HISTORY_PATH,
} from '@/sync/history'

function main(root: string): void {
  const seeds = [
    ...new Bun.Glob('tooling/*/seeds/**/*').scanSync({
      cwd: root,
      onlyFiles: true,
      dot: true,
    }),
  ].sort()
  const seedDirs = new Set(seeds.map((path) => path.split('/', 3).join('/')))
  // A seed can have shipped as a config first, whose copies still sit in targets.
  const priorConfigs = seeds.map((path) => path.replace('/seeds/', '/configs/'))

  const index = readHistoryIndex(root, [...seedDirs, ...priorConfigs])
  const unread = seeds.filter((path) => index?.has(path) !== true)
  if (index === undefined || seeds.length === 0 || unread.length > 0) {
    console.error(
      `seed-history: no git history in ${root} for ${unread.join(', ') || 'any seed'}`,
    )
    process.exitCode = 1
    return
  }

  writeFileSync(join(root, SHIPPED_HISTORY_PATH), serializeHistory(index))

  let blobs = 0
  for (const history of index.values()) blobs += history.size
  console.error(
    `seed-history: wrote ${blobs} versions of ${index.size} paths to ${SHIPPED_HISTORY_PATH}`,
  )
}

if (import.meta.main) main(process.cwd())
