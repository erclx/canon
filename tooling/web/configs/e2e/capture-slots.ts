import { spawnSync } from 'child_process'
import {
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'fs'
import { homedir } from 'os'
import path from 'path'

/** How many capture workers one machine runs at once, over every session on it. */
export const CAPTURE_SLOTS = 8

/**
 * One folder per user, off `HOME` rather than a state or temp variable, since a
 * project may point either at a throwaway folder and would then share no limit.
 */
export const SLOTS_DIR =
  process.env.SCREENSHOT_SLOTS_DIR ??
  path.join(homedir(), '.cache', 'canon', 'capture-slots')

export interface Slot {
  readonly index: number
  readonly release: () => void
}

interface Holder {
  readonly pid: number
  /** Tells the holder from a later process handed the same pid. */
  readonly started: string
}

/** When a process started, in a form equal across reads, and empty once it is gone. */
function startedAt(pid: number): string {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    // The command name may hold spaces, so the fields are counted from its closing bracket.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    return fields[19] ?? ''
  } catch {
    // No process filesystem, as on macOS, or no such process, which `ps` answers with nothing.
    const read = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8',
      env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
    })
    return (read.stdout ?? '').trim()
  }
}

function isHeld(text: string): boolean {
  try {
    const { pid, started } = JSON.parse(text) as Partial<Holder>
    // An unreadable start time never holds a slot, since nothing could ever free it.
    return typeof pid === 'number' && !!started && startedAt(pid) === started
  } catch {
    return false
  }
}

function readText(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

function isCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException).code === code
}

/** Links a written file into place, which refuses a taken name, so no reader meets a half-written holder. */
function publish(file: string, text: string): boolean {
  const staged = `${file}.${process.pid}.tmp`
  writeFileSync(staged, text)
  try {
    linkSync(staged, file)
    return true
  } catch (error) {
    if (isCode(error, 'EEXIST')) return false
    throw error
  } finally {
    rmSync(staged, { force: true })
  }
}

/** Moves a dead holder's file aside, putting it back when another run took the slot in between. */
function displace(file: string, judged: string): void {
  const aside = `${file}.${process.pid}.stale`
  try {
    renameSync(file, aside)
  } catch (error) {
    if (isCode(error, 'ENOENT')) return
    throw error
  }
  try {
    if (readText(aside) !== judged) linkSync(aside, file)
  } catch (error) {
    if (!isCode(error, 'EEXIST')) throw error
  } finally {
    rmSync(aside, { force: true })
  }
}

/** Up to `wanted` free slots, a dead holder's included, and none when every holder lives. */
export function takeFreeSlots(dir: string, wanted: number): Slot[] {
  mkdirSync(dir, { recursive: true })
  const holder: Holder = { pid: process.pid, started: startedAt(process.pid) }
  const text = JSON.stringify(holder)
  const slots: Slot[] = []
  for (let index = 0; index < CAPTURE_SLOTS; index++) {
    if (slots.length >= wanted) break
    const file = path.join(dir, `${index}.lock`)
    let taken = publish(file, text)
    if (!taken) {
      const judged = readText(file)
      if (judged !== undefined && isHeld(judged)) continue
      if (judged !== undefined) displace(file, judged)
      taken = publish(file, text)
    }
    if (!taken) continue
    slots.push({
      index,
      release: () => {
        if (readText(file) === text) rmSync(file, { force: true })
      },
    })
  }
  return slots
}

const POLL_MS = 500

export interface AcquireOptions {
  /** Called once, when every slot is held, so a wait is never silent. */
  readonly onWait?: () => void
  readonly sleep?: (ms: number) => Promise<void>
}

/** At least one slot and at most `wanted`, waiting while live runs hold them all. */
export async function acquireSlots(
  dir: string,
  wanted: number,
  options: AcquireOptions = {},
): Promise<Slot[]> {
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  let slots = takeFreeSlots(dir, wanted)
  if (slots.length === 0) options.onWait?.()
  while (slots.length === 0) {
    await sleep(POLL_MS)
    slots = takeFreeSlots(dir, wanted)
  }
  return slots
}
