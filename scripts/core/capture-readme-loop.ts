/**
 * Films the README's agent-view loop off the session-list card route, once per
 * theme, and writes assets/loops/readme.gif and readme-light.gif. Each take
 * parks the pointer in a corner first, since the view holds its loop while a
 * pointer sits on it. A take whose session counts never change is refused, so
 * a held loop cannot be committed again. Both GIFs land only once both pass.
 */
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The loop as the README shows it: 960 wide, 20 fps, 14.5 s. */
const SECONDS = 14.5
const VIEWPORT = '960x664'
const GIF_FILTER =
  'fps=20,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle'

/** The header line naming the counts, in the 960-wide GIF. */
const COUNTS_WIDTH = 480
const COUNTS_HEIGHT = 40
const COUNTS_CROP = `crop=${COUNTS_WIDTH}:${COUNTS_HEIGHT}:40:100`

/**
 * A transition is a sampled frame whose counts line differs from the one before
 * it in more than `CHANGED_PIXELS` pixels by more than `PIXEL_DELTA` levels, which
 * a digit changing clears and the palette's dither never does. A held loop reads
 * none, and the engine's 2.6 s tick reads several in 14.5 s.
 */
const SAMPLE_FPS = 4
const PIXEL_DELTA = 80
const CHANGED_PIXELS = 20
const MIN_TRANSITIONS = 2

const PLAN = {
  beats: [
    {
      name: 'loop',
      steps: [
        { kind: 'move', x: 4, y: 4 },
        { kind: 'wait', ms: (SECONDS + 1) * 1000 },
      ],
    },
  ],
}

const THEMES = [
  { query: '', loop: 'readme.gif' },
  { query: '?theme=light', loop: 'readme-light.gif' },
] as const

const root = new URL('../..', import.meta.url).pathname
const loopDir = join(root, 'assets', 'loops')
const port = 4421 + (Number(process.env.WORKTREE_PORT_OFFSET) || 0)
const base = `http://localhost:${port}`

function fail(message: string): never {
  console.error(`capture-readme-loop: ${message}`)
  process.exit(1)
}

function run(cmd: string[]): Uint8Array {
  const result = Bun.spawnSync(cmd, { cwd: root, stderr: 'inherit' })
  if (result.exitCode !== 0) {
    fail(`${cmd.slice(0, 3).join(' ')} exited ${result.exitCode}`)
  }
  return result.stdout
}

async function answers(): Promise<boolean> {
  try {
    return (await fetch(`${base}/session-list`)).ok
  } catch {
    return false
  }
}

/** Reuses a card server already answering, else starts one and returns it. */
async function serve(): Promise<Bun.Subprocess | null> {
  if (await answers()) return null
  const server = Bun.spawn(['bun', 'run', 'web:card'], {
    cwd: root,
    stdout: 'ignore',
    stderr: 'ignore',
  })
  for (let i = 0; i < 120; i++) {
    if (await answers()) return server
    await Bun.sleep(500)
  }
  server.kill()
  fail(`the card server never answered on ${base}`)
}

interface TakeLog {
  events: { kind: string; t: number; ms?: number }[]
}

/** When the corner move ends, in seconds, so the cut opens with no hover. */
function settledAt(log: TakeLog): number {
  const move = log.events.find((event) => event.kind === 'move')
  if (!move) fail('the take logged no corner move')
  return (move.t + (move.ms ?? 0)) / 1000 + 0.1
}

function transitions(ffmpeg: string, gif: string): number {
  const frames = run([
    ffmpeg,
    '-loglevel',
    'error',
    '-i',
    gif,
    '-vf',
    `fps=${SAMPLE_FPS},${COUNTS_CROP},format=gray`,
    '-f',
    'rawvideo',
    '-',
  ])
  const size = COUNTS_WIDTH * COUNTS_HEIGHT
  const count = Math.floor(frames.length / size)
  if (count < 2) fail(`could not read the counts line of ${gif}`)
  let found = 0
  for (let k = 1; k < count; k++) {
    let changed = 0
    for (let i = 0; i < size; i++) {
      const now = frames[k * size + i] ?? 0
      const before = frames[(k - 1) * size + i] ?? 0
      if (Math.abs(now - before) > PIXEL_DELTA) changed++
    }
    if (changed > CHANGED_PIXELS) found++
  }
  return found
}

if (process.argv.length > 2) {
  fail(`unknown argument ${process.argv[2]}`)
}

const ffmpeg = Bun.which('ffmpeg')
if (!ffmpeg) {
  fail('ffmpeg is not on PATH, and each GIF is encoded with it.')
}

const work = mkdtempSync(join(tmpdir(), 'readme-loop-'))
const planFile = join(work, 'plan.json')
writeFileSync(planFile, JSON.stringify(PLAN))

const server = await serve()
try {
  const written: { gif: string; loop: string }[] = []
  for (const { query, loop } of THEMES) {
    const out = join(work, loop.replace('.gif', ''))
    console.log(`capture-readme-loop: filming ${loop}`)
    run([
      'bun',
      'src/cli.ts',
      'take',
      `${base}/session-list${query}`,
      planFile,
      '--out',
      out,
      '--viewport',
      VIEWPORT,
    ])
    const beat = join(out, '01-loop')
    const log = (await Bun.file(join(beat, 'log.json')).json()) as TakeLog
    const gif = join(work, loop)
    run([
      ffmpeg,
      '-y',
      '-loglevel',
      'error',
      '-ss',
      String(settledAt(log)),
      '-t',
      String(SECONDS),
      '-i',
      join(beat, 'clip.mp4'),
      '-vf',
      GIF_FILTER,
      '-loop',
      '0',
      gif,
    ])
    const found = transitions(ffmpeg, gif)
    if (found < MIN_TRANSITIONS) {
      fail(
        `${loop}: the session counts changed ${found} times, under ${MIN_TRANSITIONS}, so the loop was held. Keep the pointer and focus off the view and re-run.`,
      )
    }
    console.log(`capture-readme-loop: ${loop} counts changed ${found} times`)
    written.push({ gif, loop })
  }
  for (const { gif, loop } of written) copyFileSync(gif, join(loopDir, loop))
  console.log(
    `capture-readme-loop: wrote ${written.map(({ loop }) => `assets/loops/${loop}`).join(', ')}`,
  )
} finally {
  server?.kill()
  rmSync(work, { recursive: true, force: true })
}
