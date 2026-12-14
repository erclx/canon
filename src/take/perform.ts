import {
  type Box,
  FPS,
  type LogEvent,
  type Point,
  type SentPoint,
  along,
  travelMs,
} from '@/take/log'
import { type Chord, type Modifier, isModifier, parseKeys } from '@/take/keys'
import type { DragEnd, PointAim, TakeStep, Viewport } from '@/take/plan'

/**
 * Performs a beat's steps through a stage and logs what the edit needs. Each
 * route supplies only the stage, so a beat moves alike whichever route filmed it.
 */

const FRAME_MS = 1000 / FPS

/** The gap between keys, slow enough that a viewer reads each one land. */
const KEY_MS = 90

/** How long a scroll's wheel travel runs. */
const SCROLL_MS = 900

/** How long a drag holds still after its press, so the viewer sees the grab land. */
const GRAB_MS = 150

/**
 * Pacing settled by eye in groundwork track `210-film-craft-and-soundtrack`, so
 * the camera lands before a press, a result, or a field's first key changes.
 */
const REST_MS = 300
const RESULT_MS = 500

/**
 * A fill rests on its click for the ring's full run, steps off the field so
 * the typing stays readable, and settles before the first key, the timing the
 * operator picked in groundwork track `252-multi-action-camera`.
 */
const DWELL_MS = 450
const STEP_OFF_MS = 300
const SETTLE_MS = 150

/** Where a fill steps off to, from the field's bottom-right corner. */
const STEP_OFF = { x: -6, y: 14 } as const

/** The press a context menu opens on, which a page reads as `button` 2. */
const RIGHT = { button: 'right' } as const

export type PointerInput =
  | {
      readonly type: 'move'
      readonly x: number
      readonly y: number
      /** True while a drag holds the left button down. */
      readonly held?: true
      readonly modifiers?: readonly Modifier[]
    }
  | {
      readonly type: 'down' | 'up'
      readonly x: number
      readonly y: number
      /** Which press of a run this is, 2 being a double click's second. */
      readonly clickCount: number
      readonly modifiers?: readonly Modifier[]
      /** The right button for a context menu, absent for the left one. */
      readonly button?: 'right'
    }
  | {
      readonly type: 'wheel'
      readonly x: number
      readonly y: number
      readonly dy: number
    }

/** One key going down or coming up. */
export interface KeyInput {
  readonly type: 'down' | 'up'
  readonly key: string
  /** The modifiers held once this input lands, so a modifier's own down counts it. */
  readonly modifiers: readonly Modifier[]
}

export interface Stage {
  /** The window the page is open at, which a target's center must lie inside. */
  readonly viewport: Viewport
  /** Milliseconds on the clip's own clock. */
  now(): number
  /** Lets `ms` of clip time pass. */
  hold(ms: number): Promise<void>
  /** Sends one pointer input and lets one frame pass. */
  pointer(input: PointerInput): Promise<void>
  /** Types one character into the focused field and lets one frame pass. */
  key(text: string): Promise<void>
  /** Sends one key down or up and lets one frame pass. */
  press(input: KeyInput): Promise<void>
  /** Evaluates an expression in the page. */
  evaluate<T>(expression: string): Promise<T>
  /**
   * Waits for the page's next frame before a glide stamps a point, on a route
   * whose clock runs apart from the page's frames. A stage that steps those
   * frames itself leaves it out.
   */
  align?(): Promise<void>
}

/** A target the pointer cannot reach, which refuses rather than films a guess. */
export class TargetRefused extends Error {
  /** The page as it stood when the lookup failed, as a JPEG, when the route caught one. */
  still?: Buffer

  constructor(
    readonly target: string,
    message: string,
  ) {
    super(message)
  }
}

/** A target that resolved to nothing. */
export class TargetMissing extends TargetRefused {
  constructor(target: string) {
    super(target, `nothing on the page matches ${target}`)
  }
}

/**
 * A target matching more than one sized element, so a press on the first
 * could film the wrong one. A narrower selector names the one meant.
 */
export class TargetAmbiguous extends TargetRefused {
  constructor(
    target: string,
    readonly matches: number,
  ) {
    super(
      target,
      `${target} matches ${matches} elements on the page, so the step could press the wrong one. Narrow it to one`,
    )
  }
}

/**
 * A target whose center lies outside the window, so the pointer would aim at
 * a point the clip never shows, or for a scroll, a target with no part inside
 * it. A setup step brings it into view first.
 */
export class TargetOffscreen extends TargetRefused {
  constructor(
    target: string,
    readonly at: Point,
    viewport: Viewport,
  ) {
    super(
      target,
      `${target} is centered at (${Math.round(at.x)}, ${Math.round(at.y)}), outside the ${viewport.width}x${viewport.height} window, so a setup step must bring it into view first`,
    )
  }
}

/**
 * A target whose press point lands on an element that is neither it, inside
 * it, nor around it, so the press would reach the cover and film a press that
 * did nothing.
 */
export class TargetCovered extends TargetRefused {
  constructor(
    target: string,
    readonly cover: string,
    at: Point,
  ) {
    super(
      target,
      `${target} is covered by ${cover} at (${Math.round(at.x)}, ${Math.round(at.y)}), so the press would land on ${cover}. Give the step "through": true when that layer is meant to take the press`,
    )
  }
}

/** A point the plan aimed at that lies outside the window. */
export class PointOffscreen extends TargetOffscreen {
  constructor(at: Point, viewport: Viewport) {
    const point = `(${Math.round(at.x)}, ${Math.round(at.y)})`
    super(point, at, viewport)
    this.message = `the point ${point} lies outside the ${viewport.width}x${viewport.height} window, measured at the beat's own viewport, so the press would land where the clip never shows`
  }
}

export interface Performance {
  pointer: Point
  /** Omitted for setup steps, which run before the clip starts. */
  readonly log?: LogEvent[]
}

export async function performSteps(
  stage: Stage,
  steps: readonly TakeStep[],
  state: Performance,
): Promise<void> {
  for (const step of steps) {
    switch (step.kind) {
      case 'move': {
        const to =
          'target' in step
            ? center(await boxOf(stage, step.target))
            : { x: step.x, y: step.y }
        if (step.hold === undefined) {
          await moveTo(stage, state, to)
          break
        }
        const glide =
          (await moveTo(stage, state, to, { unlogged: true })) ??
          stillAt(stage, state.pointer)
        await stage.hold(step.hold)
        state.log?.push({ ...glide, hold: step.hold })
        break
      }
      case 'click':
      case 'dblclick':
      case 'contextmenu':
        await click(
          stage,
          state,
          await pressAim(
            stage,
            'target' in step ? step.target : step,
            step.through,
          ),
          step.modifiers ?? [],
          step.kind === 'dblclick' ? 2 : 1,
          step.kind === 'contextmenu' ? RIGHT : {},
        )
        await pause(stage, state, RESULT_MS)
        break
      case 'drag':
        await drag(
          stage,
          state,
          await pressAim(stage, step.from, step.through),
          await pressAim(stage, step.to, step.through),
          step.modifiers ?? [],
        )
        break
      case 'key': {
        const read = parseKeys(step.keys)
        if (read.kind === 'refused') throw new Error(read.detail)
        if (state.log) await stage.evaluate(FOCUS_MARK)
        const start = stage.now()
        await pressChord(stage, read.chord)
        const ms = stage.now() - start
        const focus = state.log
          ? await stage.evaluate<Box | null>(FOCUS_MOVED)
          : null
        state.log?.push({
          t: start,
          kind: 'key',
          keys: step.keys,
          ms,
          ...(focus ? { focus } : {}),
        })
        if (focus) await pause(stage, state, RESULT_MS)
        break
      }
      case 'fill': {
        const box = await boxOf(stage, step.target)
        const checks = step.through ? {} : { checks: step.target }
        await click(
          stage,
          state,
          { at: center(box), box, ...checks },
          [],
          1,
          {},
        )
        if (state.log) {
          await stage.hold(DWELL_MS)
          await moveTo(stage, state, stepOff(box, stage.viewport), {
            ms: STEP_OFF_MS,
          })
          await stage.hold(SETTLE_MS)
        }
        const start = stage.now()
        for (const character of step.text) {
          await stage.key(character)
          await stage.hold(KEY_MS - FRAME_MS)
        }
        state.log?.push({
          t: start,
          kind: 'type',
          at: state.pointer,
          box,
          chars: step.text.length,
          ms: stage.now() - start,
        })
        await pause(stage, state, RESULT_MS)
        break
      }
      case 'scroll': {
        const at = await scrollPoint(stage, step.target)
        await moveTo(stage, state, at)
        await pause(stage, state, REST_MS)
        const frames = Math.round(SCROLL_MS / FRAME_MS)
        const start = stage.now()
        let sent = 0
        await paced(stage, frames, async (frame) => {
          const want = along(
            { x: 0, y: 0 },
            { x: 0, y: step.dy },
            frame / frames,
          ).y
          await stage.pointer({ type: 'wheel', ...at, dy: want - sent })
          sent = want
        })
        state.log?.push({
          t: start,
          kind: 'scroll',
          at,
          dx: 0,
          dy: step.dy,
          ms: stage.now() - start,
        })
        break
      }
      case 'wait':
        await stage.hold(step.ms)
        break
    }
  }
}

type Glide = Extract<LogEvent, { kind: 'move' }>

/**
 * Glides the pointer to `to` and returns the glide, or undefined when the
 * pointer is already there. The glide is logged unless `unlogged`, which a
 * caller sets to log it with more fields itself.
 */
async function moveTo(
  stage: Stage,
  state: Performance,
  to: Point,
  options: {
    readonly held?: { readonly modifiers: readonly Modifier[] }
    readonly unlogged?: true
    /** A fixed length for a short step, over the pace `travelMs` sets. */
    readonly ms?: number
  } = {},
): Promise<Glide | undefined> {
  const from = state.pointer
  if (Math.hypot(to.x - from.x, to.y - from.y) < 1) return undefined
  const frames = Math.max(
    1,
    Math.round((options.ms ?? travelMs(from, to)) / FRAME_MS),
  )
  const pressed = options.held
    ? { held: true as const, ...withModifiers(options.held.modifiers) }
    : {}
  const start = stage.now()
  const points: SentPoint[] = []
  await paced(stage, frames, async (frame) => {
    state.pointer = along(from, to, frame / frames)
    await stage.align?.()
    points.push({ t: stage.now(), ...state.pointer })
    await stage.pointer({ type: 'move', ...state.pointer, ...pressed })
  })
  state.pointer = to
  const glide: Glide = {
    t: start,
    kind: 'move',
    from,
    to,
    ms: stage.now() - start,
    points,
  }
  if (!options.unlogged) state.log?.push(glide)
  return glide
}

/** A glide of no length, for a hold aimed where the pointer already rests. */
function stillAt(stage: Stage, at: Point): Glide {
  const t = stage.now()
  return { t, kind: 'move', from: at, to: at, ms: 0, points: [{ t, ...at }] }
}

/**
 * Sends a motion's inputs at the frame the stage's clock has reached, so a slow
 * page skips the points it is behind on and still ends near the planned length.
 */
async function paced(
  stage: Stage,
  frames: number,
  input: (frame: number) => Promise<void>,
): Promise<void> {
  const start = stage.now()
  for (let frame = 0; frame < frames;) {
    const reached = Math.round((stage.now() - start) / FRAME_MS)
    frame = Math.min(frames, Math.max(frame + 1, reached + 1))
    await input(frame)
  }
}

/**
 * Where a press lands, the box it lands on when a target named one, and the
 * target read for a cover, absent for a point aim or a step pressing through.
 */
interface Pressed {
  readonly at: Point
  readonly box?: Box
  readonly checks?: string
}

async function pressAim(
  stage: Stage,
  aim: DragEnd,
  through?: true,
): Promise<Pressed> {
  if (typeof aim !== 'string') return { at: pointIn(stage, aim) }
  const box = await boxOf(stage, aim)
  return { at: center(box), box, ...(through ? {} : { checks: aim }) }
}

/**
 * Read once the pointer rests, since the glide can reveal a cover and the rest
 * can let one close. A drop end reads then too, before the dragged element
 * follows the pointer over it.
 */
async function refuseCovered(stage: Stage, pressed: Pressed): Promise<void> {
  if (!pressed.checks) return
  const cover = await stage.evaluate<string | null>(
    coverExpression(pressed.checks, pressed.at),
  )
  if (cover) throw new TargetCovered(pressed.checks, cover, pressed.at)
}

function pointIn(stage: Stage, aim: PointAim): Point {
  const at = { x: aim.x, y: aim.y }
  if (!inWindow(at, stage.viewport)) {
    throw new PointOffscreen(at, stage.viewport)
  }
  return at
}

async function click(
  stage: Stage,
  state: Performance,
  pressed: Pressed,
  modifiers: readonly Modifier[],
  count: number,
  button: { readonly button?: 'right' },
): Promise<void> {
  const { at, box } = pressed
  await moveTo(stage, state, at)
  await pause(stage, state, REST_MS)
  await refuseCovered(stage, pressed)
  await holding(stage, modifiers, async () => {
    state.log?.push({
      t: stage.now(),
      kind: 'click',
      at,
      ...(box ? { box } : {}),
      ...withModifiers(modifiers),
      ...(count > 1 ? { count } : {}),
      ...button,
    })
    for (let clickCount = 1; clickCount <= count; clickCount += 1) {
      const press = {
        ...at,
        clickCount,
        ...withModifiers(modifiers),
        ...button,
      }
      await stage.pointer({ type: 'down', ...press })
      await stage.pointer({ type: 'up', ...press })
    }
  })
}

/**
 * Lets `ms` of clip time pass while a beat is filmed, and none in setup, which
 * no viewer sees.
 */
async function pause(
  stage: Stage,
  state: Performance,
  ms: number,
): Promise<void> {
  if (state.log) await stage.hold(ms)
}

/**
 * Holds after the press so the page reads a grab rather than a click. The drop
 * aim is read before the press, so a drop target the drag moves is hit where it stood.
 */
async function drag(
  stage: Stage,
  state: Performance,
  source: Pressed,
  target: Pressed,
  modifiers: readonly Modifier[],
): Promise<void> {
  const from = source.at
  const to = target.at
  await moveTo(stage, state, from)
  await pause(stage, state, REST_MS)
  await refuseCovered(stage, source)
  await refuseCovered(stage, target)
  await holding(stage, modifiers, async () => {
    const start = stage.now()
    const press = { clickCount: 1, ...withModifiers(modifiers) }
    await stage.pointer({ type: 'down', ...from, ...press })
    await stage.hold(GRAB_MS)
    await moveTo(stage, state, to, { held: { modifiers } })
    await stage.pointer({ type: 'up', ...to, ...press })
    state.log?.push({
      t: start,
      kind: 'drag',
      from,
      to,
      ...(source.box ? { box: source.box } : {}),
      ...(target.box ? { drop: target.box } : {}),
      ...withModifiers(modifiers),
      ms: stage.now() - start,
    })
  })
  await pause(stage, state, RESULT_MS)
}

/**
 * Presses each modifier in order, runs the inputs they hold, and releases them
 * in reverse, so a page reads every input between as modified on both routes.
 */
async function holding(
  stage: Stage,
  modifiers: readonly Modifier[],
  inputs: () => Promise<void>,
): Promise<void> {
  for (const [i, key] of modifiers.entries()) {
    await stage.press({
      type: 'down',
      key,
      modifiers: modifiers.slice(0, i + 1),
    })
  }
  await inputs()
  for (const [i, key] of [...modifiers.entries()].reverse()) {
    await stage.press({ type: 'up', key, modifiers: modifiers.slice(0, i) })
  }
}

/** Presses a chord's key inside its modifiers, counting a modifier key as held while down. */
async function pressChord(stage: Stage, chord: Chord): Promise<void> {
  const { key, modifiers } = chord
  await holding(stage, modifiers, async () => {
    const down = isModifier(key) ? [...modifiers, key] : modifiers
    await stage.press({ type: 'down', key, modifiers: down })
    await stage.press({ type: 'up', key, modifiers })
  })
}

function withModifiers(modifiers: readonly Modifier[]): {
  modifiers?: readonly Modifier[]
} {
  return modifiers.length > 0 ? { modifiers } : {}
}

function center(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/**
 * Just past a field's bottom-right corner, held inside the window so a field
 * against its edge still films the step rather than refusing as offscreen.
 */
function stepOff(box: Box, viewport: Viewport): Point {
  return {
    x: Math.min(
      Math.max(box.x + box.width + STEP_OFF.x, 0),
      viewport.width - 1,
    ),
    y: Math.min(
      Math.max(box.y + box.height + STEP_OFF.y, 0),
      viewport.height - 1,
    ),
  }
}

function inWindow(at: Point, viewport: Viewport): boolean {
  return (
    at.x >= 0 && at.x <= viewport.width && at.y >= 0 && at.y <= viewport.height
  )
}

async function foundBox(stage: Stage, target: string): Promise<Box> {
  const found = await stage.evaluate<Lookup>(boxExpression(target))
  if (!found) throw new TargetMissing(target)
  if ('matches' in found) throw new TargetAmbiguous(target, found.matches)
  return found
}

async function boxOf(stage: Stage, target: string): Promise<Box> {
  const box = await foundBox(stage, target)
  const at = center(box)
  if (!inWindow(at, stage.viewport)) {
    throw new TargetOffscreen(target, at, stage.viewport)
  }
  return box
}

/**
 * Aims a wheel at the target's center, or at the center of its visible part,
 * since a page-tall element such as `body` has a center no setup can reveal.
 */
async function scrollPoint(stage: Stage, target: string): Promise<Point> {
  const box = await foundBox(stage, target)
  const at = center(box)
  const { viewport } = stage
  if (inWindow(at, viewport)) return at
  const left = Math.max(box.x, 0)
  const right = Math.min(box.x + box.width, viewport.width)
  const top = Math.max(box.y, 0)
  const bottom = Math.min(box.y + box.height, viewport.height)
  if (right <= left || bottom <= top) {
    throw new TargetOffscreen(target, at, viewport)
  }
  return { x: (left + right) / 2, y: (top + bottom) / 2 }
}

/**
 * The element holding focus, followed into each open shadow root, since a
 * focused control inside a component leaves its host as the document's
 * active element.
 */
const ACTIVE = `(() => {
  let node = document.activeElement
  while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement
  return node
})()`

/** Where the page keeps the element focused before a key, for `FOCUS_MOVED` to compare. */
const FOCUS_KEY = `Symbol.for('canon.take.focus')`

/** Notes the element holding focus before a key is pressed. */
const FOCUS_MARK = `(() => {
  window[${FOCUS_KEY}] = ${ACTIVE}
  return null
})()`

/**
 * The box of the element a key moved focus to, or null when focus rests on
 * the page itself or on the element `FOCUS_MARK` noted, so a key that changes
 * no focus aims no camera.
 */
export const FOCUS_MOVED = `(() => {
  const node = ${ACTIVE}
  const before = window[${FOCUS_KEY}]
  delete window[${FOCUS_KEY}]
  if (!node || node === before || node === document.body || node === document.documentElement) return null
  const rect = node.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return null
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
})()`

/**
 * Every string the page shows or names now, for a push to scan: rendered text,
 * field values, and the label, title, alt, and placeholder attributes, across
 * open shadow roots and same-origin frames. Other frames and closed roots stay unread.
 */
const VISIBLE_STRINGS = `(() => {
  const seen = new Set()
  const keep = (value) => {
    for (const line of String(value ?? '').split('\\n')) {
      const text = line.trim()
      if (text) seen.add(text)
    }
  }
  const read = (root) => {
    for (const node of root.children) keep(node.innerText)
    for (const node of root.querySelectorAll('*')) {
      for (const name of ['aria-label', 'title', 'alt', 'placeholder']) keep(node.getAttribute(name))
      if (node.type !== 'password' && typeof node.value === 'string') keep(node.value)
      if (node instanceof SVGElement && node.children.length === 0) keep(node.textContent)
      if (node.shadowRoot) read(node.shadowRoot)
      if (node.tagName === 'IFRAME' || node.tagName === 'FRAME') read(frameDocument(node))
    }
  }
  const frameDocument = (frame) => {
    try {
      return frame.contentDocument ?? { children: [], querySelectorAll: () => [] }
    } catch {
      return { children: [], querySelectorAll: () => [] }
    }
  }
  read(document)
  return [...seen]
})()`

/**
 * Adds what the page shows now to `seen`. A route calls it at the clip's open
 * and close, since the reel holds on both and a step can replace either.
 */
export async function recordStrings(
  stage: Pick<Stage, 'evaluate'>,
  seen: Set<string>,
): Promise<void> {
  for (const text of await stage.evaluate<string[]>(VISIBLE_STRINGS)) {
    seen.add(text)
  }
}

/**
 * Counts sized matches across the document and each open shadow root, `text=`
 * counting innermost ones, since taking the first filmed the wrong row. A frame
 * and a closed root stay uncounted, and `within` reads through shadow hosts.
 */
const RESOLVER = `
  const within = (outer, inner) => {
    for (let node = inner; node; node = node.parentNode ?? node.host ?? null) {
      if (node === outer) return true
    }
    return false
  }
  const sized = (node) => {
    const rect = node.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }
  const find = (target) => {
    const roots = []
    const collect = (root) => {
      roots.push(root)
      for (const node of root.querySelectorAll('*')) {
        if (node.shadowRoot) collect(node.shadowRoot)
      }
    }
    collect(document)
    let candidates
    if (target.startsWith('text=')) {
      const want = target.slice(5).trim()
      const matches = roots.flatMap((root) =>
        [...root.querySelectorAll(root === document ? 'body *' : '*')].filter(
          (node) => node.textContent.trim() === want,
        ),
      )
      candidates = matches.filter((node) => !matches.some((other) => other !== node && within(node, other)))
    } else {
      candidates = roots.flatMap((root) => [...root.querySelectorAll(target)])
    }
    const found = candidates.filter(sized)
    return { element: found.length === 1 ? found[0] : null, matches: found.length }
  }`

/** What `boxExpression` reads back: the one match's box, a count past one, or nothing. */
type Lookup = Box | { readonly matches: number } | null

/** Finds a target's box in the page, so both routes resolve alike. */
export function boxExpression(target: string): string {
  return `(() => {
    ${RESOLVER}
    const { element, matches } = find(${JSON.stringify(target)})
    if (matches > 1) return { matches }
    if (!element) return null
    const rect = element.getBoundingClientRect()
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  })()`
}

/**
 * Names the element at `at` when it is neither the target, inside it, nor
 * around it, or null. Its tag and id or first class find it, where a full
 * selector runs long.
 */
export function coverExpression(target: string, at: Point): string {
  return `(() => {
    ${RESOLVER}
    const { element } = find(${JSON.stringify(target)})
    const x = ${at.x}
    const y = ${at.y}
    let hit = document.elementFromPoint(x, y)
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(x, y)
      if (!inner || inner === hit) break
      hit = inner
    }
    if (!element || !hit || within(element, hit) || within(hit, element)) return null
    const tag = hit.tagName.toLowerCase()
    if (hit.id) return tag + '#' + hit.id
    return hit.classList.length > 0 ? tag + '.' + hit.classList[0] : tag
  })()`
}
