import type { Page } from 'playwright-core'
import type { Finding } from '@/driver/steps'

/**
 * Reports uneven padding, uneven row gaps, overlapping controls, a control cut at
 * the bottom, a control or text off the right edge, and text past its own box. It reads the space a
 * stylesheet sets, since a stretched card or a pushed item is space nobody chose.
 */

/** The difference between two spaces a person starts to see. */
const UNEVEN_PX = 4

/** What the bottom may carry over the top, since equal padding reads bottom-heavy. */
const OPTICAL_BOTTOM_PX = 8

/** The overlap two bordered neighbors share by design. */
const OVERLAP_PX = 2

/** How much larger a control is than one deliberately placed inside it, as a remove button on a chip. */
const HOST_RATIO = 4

const CONTROLS = [
  'a[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'summary',
  ...['button', 'link', 'menuitem', 'tab', 'switch', 'checkbox', 'radio'].map(
    (role) => `[role="${role}"]`,
  ),
].join(', ')

interface Box {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** The space inside each edge of a container that paints one. */
interface Surface extends Box {
  readonly selector: string
}

interface Row {
  readonly selector: string
  readonly gaps: readonly number[]
}

interface Control {
  readonly selector: string
  /** What its clipping ancestors leave on screen, one box a line for a wrapped link. */
  readonly boxes: readonly Box[]
  /** Its label, absent on a control holding none. */
  readonly content?: Box
  readonly kind: 'field' | 'range' | 'inline' | 'other'
  /** The painted, positioned surface it sits on, so a menu hides what is behind it. */
  readonly layer: number
  /** Every control it is nested in, as indexes into the same list. */
  readonly hosts: readonly number[]
  readonly cut: number
}

/** A control, or an element with its own text, that runs past the right edge. */
interface RunOff {
  readonly selector: string
  readonly past: number
  /** `scrolls` where the page moves sideways to it, `parked` where its whole container waits out of view. */
  readonly state: 'cut' | 'scrolls' | 'parked'
}

/** A painted box whose own words run past an edge that neither cuts nor scrolls them. */
interface Spill {
  readonly selector: string
  readonly edge: 'right' | 'bottom'
  readonly past: number
  /** The element holding the words that reach furthest. */
  readonly words: string
}

interface Layout {
  readonly surfaces: readonly Surface[]
  readonly rows: readonly Row[]
  readonly controls: readonly Control[]
  readonly runOffs: readonly RunOff[]
  readonly spills: readonly Spill[]
}

export async function probeLayout(page: Page): Promise<Finding[]> {
  const layout = await page.evaluate(readLayout, CONTROLS)

  return grouped([
    ...layout.surfaces.flatMap(judgeSurface),
    ...layout.rows.flatMap(judgeRow),
    ...judgeOverlaps(layout.controls),
    ...layout.controls.flatMap(judgeCut),
    ...layout.runOffs.map(judgeRunOff),
    ...layout.spills.map(judgeSpill),
  ])
}

function px(value: number): string {
  return `${Math.round(value)}px`
}

function finding(selector: string, detail: string, measured: string): Finding {
  return { probe: 'layout', selector, detail, measured }
}

function judgeSurface(side: Surface): Finding[] {
  const found: Finding[] = []
  // A side at zero is flush on purpose, as a picture filling the top of a card.
  const across = Math.min(side.left, side.right) >= 1
  const down = Math.min(side.top, side.bottom) >= 1

  if (across && Math.abs(side.left - side.right) > UNEVEN_PX) {
    found.push(
      finding(
        side.selector,
        'has uneven space inside its left and right edges',
        `left ${px(side.left)}, right ${px(side.right)}`,
      ),
    )
  }

  const extra = side.bottom - side.top
  if (down && (extra > OPTICAL_BOTTOM_PX || -extra > UNEVEN_PX)) {
    found.push(
      finding(
        side.selector,
        'has uneven space inside its top and bottom edges',
        `top ${px(side.top)}, bottom ${px(side.bottom)}`,
      ),
    )
  }
  return found
}

function judgeRow(row: Row): Finding[] {
  if (Math.max(...row.gaps) - Math.min(...row.gaps) <= UNEVEN_PX) return []
  return [
    finding(
      row.selector,
      'has uneven gaps between neighbors in one row',
      `gaps left to right of ${row.gaps.map(px).join(', ')}`,
    ),
  ]
}

function judgeCut(control: Control): Finding[] {
  if (control.cut === 0) return []
  return [
    finding(
      control.selector,
      'is cut at the bottom, where nothing scrolls to show the rest',
      `${px(control.cut)} of it is past the edge`,
    ),
  ]
}

const RUN_OFF: Record<RunOff['state'], string> = {
  cut: 'is cut at the right, where nothing scrolls to show the rest',
  scrolls: 'runs off the right edge, so the page scrolls sideways',
  parked: 'waits whole past the right edge, where nothing scrolls to it',
}

function judgeRunOff(runOff: RunOff): Finding {
  return finding(
    runOff.selector,
    RUN_OFF[runOff.state],
    `${px(runOff.past)} of it is past the edge`,
  )
}

function judgeSpill(spill: Spill): Finding {
  return finding(
    spill.selector,
    `holds text that runs past its own ${spill.edge} edge`,
    spill.words === spill.selector
      ? `${px(spill.past)} past it`
      : `${px(spill.past)} past it, from ${spill.words}`,
  )
}

/** Walks the controls from left to right, so a page of them is not compared pair by pair. */
function judgeOverlaps(controls: readonly Control[]): Finding[] {
  const order = controls
    .map((control, index) => ({
      control,
      index,
      left: Math.min(...control.boxes.map((box) => box.left)),
      right: Math.max(...control.boxes.map((box) => box.right)),
    }))
    .sort((a, b) => a.left - b.left)

  const found: Finding[] = []
  for (const [at, first] of order.entries()) {
    for (let next = at + 1; next < order.length; next += 1) {
      const second = order[next]
      if (!second || second.left >= first.right) break
      const nested =
        first.control.hosts.includes(second.index) ||
        second.control.hosts.includes(first.index)
      const shared = nested
        ? undefined
        : collision(first.control, second.control)
      if (!shared) continue

      // Document order names the later control, which paints over the earlier one.
      const [under, over] =
        first.index < second.index
          ? [first.control, second.control]
          : [second.control, first.control]
      found.push(
        finding(
          over.selector,
          `overlaps ${under.selector}`,
          `they share ${Math.round(shared.width)}x${Math.round(shared.height)}px`,
        ),
      )
    }
  }
  return found
}

interface Size {
  readonly width: number
  readonly height: number
}

/** What two controls share where they collide, and nothing where they do not or are meant to. */
function collision(a: Control, b: Control): Size | undefined {
  if (a.layer !== b.layer) return undefined
  // Two links in one paragraph share a line box, and two stacked sliders make one range.
  if (a.kind === b.kind && (a.kind === 'inline' || a.kind === 'range')) {
    return undefined
  }

  for (const boxA of a.boxes) {
    for (const boxB of b.boxes) {
      const collides =
        area(boxA) < area(boxB) ? sitsOn(boxA, boxB, b) : sitsOn(boxB, boxA, a)
      if (collides) return intersection(boxA, boxB)
    }
  }
  return undefined
}

/** Whether the smaller box covers part of a control rather than being placed inside it. */
function sitsOn(small: Box, large: Box, host: Control): boolean {
  const shared = intersection(small, large)
  if (Math.min(shared.width, shared.height) <= OVERLAP_PX) return false

  const inside = shared.width * shared.height >= area(small) - 1
  if (!inside) return true
  if (host.kind === 'field') return false
  if (area(large) < area(small) * HOST_RATIO) return true

  // A host leaves room for the control inside it, so covering its label is still a fault.
  if (!host.content) return false
  const covered = intersection(small, host.content)
  return Math.min(covered.width, covered.height) > OVERLAP_PX
}

function area(box: Box): number {
  return (box.right - box.left) * (box.bottom - box.top)
}

function intersection(a: Box, b: Box): Size {
  return {
    width: Math.min(a.right, b.right) - Math.max(a.left, b.left),
    height: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
  }
}

/** Folds the repeats of one container into one finding carrying their count. */
function grouped(findings: readonly Finding[]): Finding[] {
  const groups = new Map<string, { first: Finding; count: number }>()
  for (const entry of findings) {
    const key = `${entry.selector}\n${entry.detail}\n${entry.measured}`
    const group = groups.get(key)
    if (group) group.count += 1
    else groups.set(key, { first: entry, count: 1 })
  }
  return [...groups.values()].map(({ first, count }) =>
    count === 1
      ? first
      : { ...first, measured: `${first.measured}, on ${count} alike` },
  )
}

/** Serialized to source and run in the page, so every helper is declared inside it. */
function readLayout(controlQuery: string): Layout {
  type Side = 'Top' | 'Right' | 'Bottom' | 'Left'

  const styles = new Map<Element, CSSStyleDeclaration>()
  const styleOf = (element: Element): CSSStyleDeclaration => {
    const known = styles.get(element)
    if (known) return known
    const read = getComputedStyle(element)
    styles.set(element, read)
    return read
  }

  const describe = (element: Element): string => {
    const tag = element.tagName.toLowerCase()
    if (element.id) return `${tag}#${element.id}`
    const className = element.getAttribute('class')?.trim().split(/\s+/)[0]
    return className ? `${tag}.${className}` : tag
  }

  const isPast = (element: Element, size: number): boolean => {
    const rect = element.getBoundingClientRect()
    if (rect.width <= size || rect.height <= size) return false
    return element.checkVisibility({
      opacityProperty: true,
      visibilityProperty: true,
    })
  }
  // One pixel is how a page hides text from sight and keeps it for a screen reader.
  const visible = (element: Element): boolean => isPast(element, 1)

  const clear = (color: string): boolean =>
    color === 'transparent' || /[,/]\s*0\)$/.test(color)

  // Every element's backdrop, filled parent first, so a fill matching what is behind it is not an edge.
  const backdrops = new Map<Element, string>()
  const surfaces = new Set<Element>()
  // An element painting anything of its own, which a one-sided border is enough for.
  const painted = new Set<Element>()
  const body = document.body
  const rootFill = [body, document.documentElement]
    .map((element) => styleOf(element).backgroundColor)
    .find((color) => !clear(color))
  backdrops.set(body, rootFill ?? 'rgb(255, 255, 255)')

  const elements = Array.from(body.querySelectorAll('*')).filter(
    (element): element is HTMLElement => element instanceof HTMLElement,
  )
  for (const element of elements) {
    const style = styleOf(element)
    const behind =
      backdrops.get(element.parentElement ?? body) ?? 'rgb(255, 255, 255)'
    const fill = style.backgroundColor
    const filled = !clear(fill) && fill !== behind
    backdrops.set(element, clear(fill) ? behind : fill)

    const borders = (['Top', 'Right', 'Bottom', 'Left'] as const).filter(
      (side) => parseFloat(style[`border${side}Width`]) > 0,
    ).length
    const covered =
      filled || style.backgroundImage !== 'none' || style.boxShadow !== 'none'
    if (covered || borders === 4) surfaces.add(element)
    if (covered || borders > 0) painted.add(element)
  }

  const ownText = (element: Element): boolean =>
    Array.from(element.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    )

  const inFlow = (element: Element): boolean => {
    const { position, float } = styleOf(element)
    return position !== 'absolute' && position !== 'fixed' && float === 'none'
  }

  /** The children laid out in this element, reading through `display: contents`. */
  const childrenOf = (element: Element): Element[] =>
    Array.from(element.children).flatMap((child) => {
      if (styleOf(child).display === 'contents') return childrenOf(child)
      return inFlow(child) ? [child] : []
    })

  /** `auto` reads as zero, since the space it takes is left over rather than set. */
  const marginOf = (element: Element, side: Side): number => {
    const used = parseFloat(styleOf(element)[`margin${side}`])
    if (!used) return 0
    const set = element.computedStyleMap().get(`margin-${side.toLowerCase()}`)
    return String(set) === 'auto' ? 0 : used
  }

  const paddingOf = (element: Element, side: Side): number => {
    const style = styleOf(element)
    const marked =
      element.matches('ul, ol') &&
      style.listStyleType !== 'none' &&
      (side === 'Left' || side === 'Right')
    return marked ? 0 : parseFloat(style[`padding${side}`])
  }

  /** The set space between an element's edge and the first thing drawn inside it. */
  const spaceInside = (element: Element, side: Side): number => {
    const padding = paddingOf(element, side)
    if (ownText(element)) return padding
    const children = childrenOf(element).filter(visible)
    if (children.length === 0) return padding

    const beyond = (child: Element): number => {
      const margin = marginOf(child, side)
      const drawn =
        surfaces.has(child) ||
        child.matches(controlQuery) ||
        parseFloat(styleOf(child)[`border${side}Width`]) > 0
      if (drawn) return margin
      const inner = spaceInside(child, side)
      // A block's vertical margin collapses through a wrapper that has no padding of its own.
      const collapses =
        (side === 'Top' || side === 'Bottom') && paddingOf(child, side) === 0
      return collapses ? Math.max(margin, inner) : margin + inner
    }

    if (side === 'Left' || side === 'Right') {
      return padding + Math.min(...children.map(beyond))
    }
    const reach = (child: Element): number => {
      const rect = child.getBoundingClientRect()
      return side === 'Top' ? -rect.top : rect.bottom
    }
    const outermost = children.reduce((best, child) =>
      reach(child) > reach(best) ? child : best,
    )
    return padding + beyond(outermost)
  }

  const readSurfaces = (): Surface[] =>
    elements
      .filter(
        (element) =>
          surfaces.has(element) &&
          styleOf(element).display !== 'inline' &&
          // A control balances its own icon and arrow, and `pre` keeps its text's own spacing.
          !element.closest(`${controlQuery}, pre`) &&
          (ownText(element) || childrenOf(element).some(visible)) &&
          visible(element),
      )
      .map((element) => ({
        selector: describe(element),
        top: spaceInside(element, 'Top'),
        right: spaceInside(element, 'Right'),
        bottom: spaceInside(element, 'Bottom'),
        left: spaceInside(element, 'Left'),
      }))

  interface Item {
    readonly element: Element
    readonly rect: DOMRect
    readonly spacer: boolean
  }

  /** The items sharing one line, found by overlap so a wrapped or mirrored row reads as it paints. */
  const linesOf = (items: readonly Item[]): Item[][] => {
    const lines: Item[][] = []
    const downward = [...items].sort((a, b) => a.rect.top - b.rect.top)
    for (const item of downward) {
      const first = lines.at(-1)?.[0]
      const shared = first
        ? Math.min(first.rect.bottom, item.rect.bottom) - item.rect.top
        : 0
      const least = first ? Math.min(first.rect.height, item.rect.height) : 0
      if (first && shared >= least / 2) lines.at(-1)?.push(item)
      else lines.push([item])
    }
    return lines.map((line) => line.sort((a, b) => a.rect.left - b.rect.left))
  }

  const pushedApart = (left: Item, right: Item): boolean => {
    if (left.spacer || right.spacer) return true
    const auto = (element: Element, side: 'left' | 'right') =>
      String(element.computedStyleMap().get(`margin-${side}`)) === 'auto'
    return auto(left.element, 'right') || auto(right.element, 'left')
  }

  const readRows = (): Row[] =>
    [body, ...elements].flatMap((element) => {
      const { display } = styleOf(element)
      // A grid sets one gap and its tracks set the rest, so a wide one there is the column's width.
      if (/grid|table|^inline$/.test(display) || ownText(element)) return []

      const items = childrenOf(element).flatMap((child): Item[] => {
        const rect = child.getBoundingClientRect()
        const empty =
          child.childNodes.length === 0 &&
          child.matches('div, span') &&
          !painted.has(child)
        const spacer = empty && parseFloat(styleOf(child).flexGrow) > 0
        // A painted divider is a neighbor at any width, or the gaps on both its sides read as one.
        const shown = isPast(child, painted.has(child) ? 0 : 1)
        if (!spacer && (empty || !shown)) return []
        return [{ element: child, rect, spacer }]
      })
      if (items.length < 3) return []
      // A run of text wrapping over two lines has a box no neighbor sits beside.
      if (items.some((item) => item.element.getClientRects().length > 1)) {
        return []
      }

      return linesOf(items).flatMap((line) => {
        const gaps = line.slice(1).flatMap((right, index) => {
          const left = line[index]
          if (!left || pushedApart(left, right)) return []
          return [right.rect.left - left.rect.right]
        })
        return gaps.length > 1 ? [{ selector: describe(element), gaps }] : []
      })
    })

  const root = document.documentElement
  const shut = (value: string): boolean => /hidden|clip/.test(value)
  // The viewport takes the body's overflow when the root sets none.
  const bodyIsViewport = styleOf(root).overflowY === 'visible'
  const locked = shut(styleOf(bodyIsViewport ? body : root).overflowY)
  const lockedAcross = [root, ...(bodyIsViewport ? [body] : [])].some(
    (element) => shut(styleOf(element).overflowX),
  )
  const modal = Array.from(
    document.querySelectorAll('dialog[open], [aria-modal="true"]'),
  ).filter(visible)

  // An open dialog locks the page behind it, and what the window cuts there is not in use.
  const inUse = (element: Element): boolean =>
    modal.length === 0 || modal.some((dialog) => dialog.contains(element))

  /** The ancestors whose overflow can hold an element, nearest first, and whether it is fixed to the window. */
  const holdersOf = (
    element: Element,
  ): { holders: Element[]; fixed: boolean } => {
    const holders: Element[] = []
    let { position } = styleOf(element)
    for (
      let parent = element.parentElement;
      parent && parent !== root && position !== 'fixed';
      parent = parent.parentElement
    ) {
      const style = styleOf(parent)
      // An absolute box is clipped only from its containing block outward.
      if (position === 'absolute' && style.position === 'static') continue
      position = style.position
      if (parent === body && bodyIsViewport) continue
      if (style.display !== 'inline') holders.push(parent)
    }
    return { holders, fixed: position === 'fixed' }
  }

  /** What the ancestors leave of a control, and how far its bottom sits past one that never scrolls. */
  const clip = (element: Element): { boxes: Box[]; cut: number } => {
    const rect = element.getBoundingClientRect()
    let [left, top, right, bottom] = [-Infinity, -Infinity, Infinity, Infinity]
    let scrolled = 0
    let cut = 0
    const { holders, fixed } = holdersOf(element)

    const past = (edge: number): void => {
      const over = rect.bottom - scrolled - edge
      if (over > 1 && rect.top - scrolled < edge - 1) cut = Math.max(cut, over)
    }

    for (const parent of holders) {
      const style = styleOf(parent)
      if (style.overflowY === 'visible') continue

      const edge = parent.getBoundingClientRect()
      const floor = edge.bottom - parseFloat(style.borderBottomWidth)
      left = Math.max(left, edge.left)
      right = Math.min(right, edge.right)
      top = Math.max(top, edge.top)
      bottom = Math.min(bottom, floor)

      if (shut(style.overflowY)) past(floor)
      else
        scrolled += parent.scrollHeight - parent.clientHeight - parent.scrollTop
    }

    if (fixed || (locked && inUse(element))) past(window.innerHeight)

    // A link wrapped over two lines has a bounding box covering words it does not hold.
    const inline = styleOf(element).display === 'inline'
    const boxes = (inline ? Array.from(element.getClientRects()) : [rect]).map(
      (line) => ({
        left: Math.max(left, line.left),
        top: Math.max(top, line.top),
        right: Math.min(right, line.right),
        bottom: Math.min(bottom, line.bottom),
      }),
    )
    return { boxes, cut }
  }

  /** The boxes of an element's own words, without the spaces that pad a line of them. */
  const wordsOf = (element: Element): DOMRect[] => {
    const range = document.createRange()
    return Array.from(element.childNodes).flatMap((node) => {
      if (node.nodeType !== Node.TEXT_NODE) return []
      const lines = (node.textContent ?? '').matchAll(/\S(?:.*\S)?/g)
      return Array.from(lines).flatMap((line) => {
        range.setStart(node, line.index)
        range.setEnd(node, line.index + line[0].length)
        return Array.from(range.getClientRects())
      })
    })
  }

  /** How far the drawn right edge of a control or of an element's own words reaches. */
  const reachOf = (element: Element): number =>
    element.matches(controlQuery)
      ? element.getBoundingClientRect().right
      : Math.max(-Infinity, ...wordsOf(element).map((line) => line.right))

  /** Whether a wrapper one pixel wide holds the element, which keeps it for a screen reader alone. */
  const unseen = (element: Element): boolean => {
    for (
      let parent = element.parentElement;
      parent && parent !== body;
      parent = parent.parentElement
    ) {
      const { width, height } = parent.getBoundingClientRect()
      const clips = shut(styleOf(parent).overflowX)
      if (clips && width <= 1 && height <= 1) return true
    }
    return false
  }

  /** Whether a positioned container holding the element sits whole past the edge, as a closed drawer does. */
  const parked = (element: Element, edge: number): boolean => {
    for (
      let parent = element.parentElement;
      parent && parent !== body;
      parent = parent.parentElement
    ) {
      const lifted = /fixed|absolute/.test(styleOf(parent).position)
      if (lifted && parent.getBoundingClientRect().left >= edge - 1) return true
    }
    return false
  }

  const runOffOf = (element: Element): RunOff[] => {
    const { holders, fixed } = holdersOf(element)
    let reach = reachOf(element)
    let past = 0
    let cut = false
    let waits = false

    const stopAt = (edge: number): void => {
      if (reach - edge <= 1) return
      past = Math.max(past, reach - edge)
      waits ||= parked(element, edge)
      reach = edge
    }

    // An element can cut its own words, where a control is measured by its box.
    const cutsItself =
      !element.matches(controlQuery) && styleOf(element).display !== 'inline'
    for (const parent of cutsItself ? [element, ...holders] : holders) {
      const { overflowX, textOverflow, borderRightWidth, webkitLineClamp } =
        styleOf(parent)
      if (overflowX === 'visible') continue
      const edge =
        parent.getBoundingClientRect().right - parseFloat(borderRightWidth)
      if (!shut(overflowX)) {
        reach -= parent.scrollWidth - parent.clientWidth - parent.scrollLeft
      } else if (textOverflow === 'clip' && webkitLineClamp === 'none') {
        stopAt(edge)
        cut ||= past > 0
      } else {
        reach = Math.min(reach, edge)
      }
    }

    if (fixed || inUse(element)) {
      if (!fixed) reach += window.scrollX
      stopAt(root.clientWidth)
    }
    if (past === 0) return []
    const scrolls = !cut && !fixed && !lockedAcross
    const state = scrolls ? 'scrolls' : waits ? 'parked' : 'cut'
    return [{ selector: describe(element), past, state }]
  }

  const readRunOffs = (): RunOff[] =>
    elements
      .filter(
        (element) =>
          (element.matches(controlQuery) ||
            (ownText(element) && !element.closest(controlQuery))) &&
          !element.closest('[aria-hidden="true"], [inert]') &&
          visible(element) &&
          !unseen(element),
      )
      .flatMap(runOffOf)

  interface Overshoot {
    readonly box: Element
    readonly edge: Spill['edge']
    readonly past: number
  }

  /** The nearest painted box an element's words run past, once for each edge. */
  const overshootsOf = (element: Element): Overshoot[] => {
    const lines = wordsOf(element)
    if (lines.length === 0) return []
    const tall = Math.max(...lines.map((line) => line.height))
    // A line's own box stands taller than its letters, so a quarter of a line is left for the space under them.
    const open = new Map<Spill['edge'], { reach: number; slack: number }>([
      ['right', { reach: Math.max(...lines.map((l) => l.right)), slack: 1 }],
      [
        'bottom',
        { reach: Math.max(...lines.map((l) => l.bottom)), slack: tall / 4 },
      ],
    ])

    const found: Overshoot[] = []
    for (
      let box: Element | null = element;
      box && box !== body && open.size > 0;
      box = box.parentElement
    ) {
      const style = styleOf(box)
      if (style.display !== 'inline') {
        if (style.overflowX !== 'visible') open.delete('right')
        if (style.overflowY !== 'visible') open.delete('bottom')

        const rect = box.getBoundingClientRect()
        // A box well short of one line is a rule or a dot the words sit on, not one that holds them.
        const holds = surfaces.has(box) && rect.height > tall * 0.75
        for (const [edge, { reach, slack }] of holds ? [...open] : []) {
          const past = reach - rect[edge]
          if (past <= slack) continue
          found.push({ box, edge, past })
          open.delete(edge)
        }
      }

      if (/fixed|absolute/.test(style.position)) break
      // A negative margin pushes the element out of its parent on purpose.
      for (const [edge, entry] of open) {
        const margin = edge === 'right' ? style.marginRight : style.marginBottom
        entry.reach += Math.min(0, parseFloat(margin) || 0)
      }
    }
    return found
  }

  const readSpills = (): Spill[] => {
    const worst = new Map<string, Overshoot & { words: Element }>()
    const boxes = new Map<Element, number>()
    for (const words of elements) {
      if (!ownText(words) || !visible(words)) continue
      for (const over of overshootsOf(words)) {
        const id = boxes.get(over.box) ?? boxes.size
        boxes.set(over.box, id)
        const key = `${id} ${over.edge}`
        const known = worst.get(key)
        if (!known || over.past > known.past) worst.set(key, { ...over, words })
      }
    }
    return [...worst.values()].map(({ box, edge, past, words }) => ({
      selector: describe(box),
      edge,
      past,
      words: describe(words),
    }))
  }

  const layers = new Map<Element, number>()
  const layerOf = (control: Element): number => {
    let backed = false
    for (
      let element = control.parentElement;
      element && element !== body;
      element = element.parentElement
    ) {
      backed ||= surfaces.has(element)
      const lifted = /fixed|absolute|sticky/.test(styleOf(element).position)
      if (!backed || !lifted) continue
      const layer = layers.get(element) ?? layers.size + 1
      layers.set(element, layer)
      return layer
    }
    return 0
  }

  const kindOf = (element: Element): Control['kind'] => {
    if (element.matches('input[type="range"]')) return 'range'
    if (element.matches('input, select, textarea')) return 'field'
    return styleOf(element).display === 'inline' ? 'inline' : 'other'
  }

  const labelOf = (element: Element): { content?: Box } => {
    if (element.childNodes.length === 0) return {}
    const range = document.createRange()
    range.selectNodeContents(element)
    const { left, top, right, bottom, width } = range.getBoundingClientRect()
    return width > 0 ? { content: { left, top, right, bottom } } : {}
  }

  const readControls = (): Control[] => {
    const shown = Array.from(body.querySelectorAll(controlQuery)).filter(
      visible,
    )
    const indexes = new Map(shown.map((element, index) => [element, index]))
    const hostsOf = (element: Element): number[] => {
      const host = element.parentElement?.closest(controlQuery)
      if (!host) return []
      const index = indexes.get(host)
      return [...(index === undefined ? [] : [index]), ...hostsOf(host)]
    }

    return shown.map((element) => ({
      selector: describe(element),
      ...clip(element),
      ...labelOf(element),
      kind: kindOf(element),
      layer: layerOf(element),
      hosts: hostsOf(element),
    }))
  }

  return {
    surfaces: readSurfaces(),
    rows: readRows(),
    controls: readControls(),
    runOffs: readRunOffs(),
    spills: readSpills(),
  }
}
