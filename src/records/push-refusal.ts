import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** A backup refused this long has stopped, rather than missed one session. */
export const OVERDUE_MS = 3 * 24 * 60 * 60 * 1000

/** Sits inside the records history, which no push carries, beside the push lock. */
export const REFUSAL_MARKER = 'canon-push-refused'

export interface RefusalAge {
  /** When the first refusal of the current run of refusals happened, as ISO 8601. */
  readonly refusedSince: string
  readonly overdue: boolean
}

export function refusalAge(since: Date, now: Date): RefusalAge {
  return {
    refusedSince: since.toISOString(),
    overdue: now.getTime() - since.getTime() >= OVERDUE_MS,
  }
}

/**
 * Keeps the first refusal's time, so the age measures the whole run of
 * refusals. A marker that does not parse or lies in the future reads as absent
 * and is rewritten. A failed write answers no age rather than failing the push.
 */
export async function recordRefusal(
  gitDir: string,
  now: Date,
): Promise<RefusalAge | undefined> {
  const marker = join(gitDir, REFUSAL_MARKER)
  const kept = await readSince(marker, now)
  if (kept) return refusalAge(kept, now)

  try {
    await writeFile(marker, `${now.toISOString()}\n`)
  } catch {
    return undefined
  }
  return refusalAge(now, now)
}

/** Clears the marker after a push that landed. A failed removal leaves the push standing. */
export async function clearRefusal(gitDir: string): Promise<void> {
  await rm(join(gitDir, REFUSAL_MARKER), { force: true }).catch(() => undefined)
}

async function readSince(path: string, now: Date): Promise<Date | undefined> {
  const text = await readFile(path, 'utf8').catch(() => undefined)
  if (text === undefined) return undefined

  const since = new Date(text.trim())
  const time = since.getTime()
  if (Number.isNaN(time) || time > now.getTime()) return undefined
  return since
}
