// Writes the seed history index a registry install reads in place of git, every
// published version of each seed mapped to its commit. The publish job runs it
// from a full-depth checkout ahead of npm publish. Exits non-zero on no entry, so
// a shallow or empty read fails the job rather than shipping a package with none.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  readHistoryIndex,
  serializeHistory,
  SHIPPED_HISTORY_PATH,
} from '@/sync/history'

const SEEDS_DIR = 'tooling/claude/seeds'

function main(root: string): void {
  const index = readHistoryIndex(root, [SEEDS_DIR])
  if (index === undefined || index.size === 0) {
    console.error(`seed-history: no git history under ${SEEDS_DIR} in ${root}`)
    process.exitCode = 1
    return
  }

  writeFileSync(join(root, SHIPPED_HISTORY_PATH), serializeHistory(index))

  let blobs = 0
  for (const history of index.values()) blobs += history.size
  console.error(
    `seed-history: wrote ${blobs} versions of ${index.size} seeds to ${SHIPPED_HISTORY_PATH}`,
  )
}

if (import.meta.main) main(process.cwd())
