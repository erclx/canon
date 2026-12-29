import { execaSync } from 'execa'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { gitEnv } from '@/git/env'

const TEST_FILE = /(?<!\.e2e)\.test\.tsx?$/

/** A path up to its file name's first dot past a leading one, which a test shares with its source. */
function subject(path: string): string {
  const dot = path.indexOf('.', path.lastIndexOf('/') + 2)
  return dot === -1 ? path : path.slice(0, dot)
}

/**
 * The test files under `root` that changed or share a changed file's folder and
 * name, sorted. Imports are not followed, since a shared module's imports reach
 * most of the suite, which CI runs whole.
 */
export function tiedTests(
  changed: readonly string[],
  root: string,
): readonly string[] {
  const subjects = new Set(changed.map(subject))
  const listing = execaSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, env: gitEnv(), extendEnv: false },
  ).stdout
  return [...new Set(listing.split('\0'))]
    .filter(
      (path) =>
        TEST_FILE.test(path) &&
        subjects.has(subject(path)) &&
        existsSync(join(root, path)),
    )
    .sort()
}
