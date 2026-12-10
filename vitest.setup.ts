import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'

/**
 * Redirects this machine's toolkit state for the whole run, since `putDomain`
 * records every stamped target into the machine-level registry and a stamp test
 * would leave fixture paths in the runner's state folder.
 */
const STATE = mkdtempSync(join(tmpdir(), 'canon-test-state-'))

process.env.CANON_STATE_DIR = STATE

/**
 * Sends every gh read plain, since the fake gh a spawn test puts on the path
 * prints no headers, and a stored read would land in the runner's own cache.
 */
process.env.CANON_GH_ETAGS = 'off'

afterAll(() => {
  rmSync(STATE, { recursive: true, force: true })
})
