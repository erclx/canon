import type { Browser, Locator, Page } from '@playwright/test'
import { chromium } from '@playwright/test'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { mkdir } from 'fs/promises'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

import {
  isAnswering,
  prepareServers,
  readPreviewWrites,
  type ServerEnv,
} from './capture-servers'
import { acquireSlots, type Slot, SLOTS_DIR } from './capture-slots'
import type {
  CaptureCase,
  CaptureModule,
  CaptureSection,
  Viewport,
} from './capture-types'
import {
  captureAll,
  type CaptureResult,
  serveCaptures,
  spawnWorker,
  WORKER_FLAG,
  workerCount,
} from './capture-workers'

/**
 * The three `evidence` widths are the narrow end of the phone, tablet, and
 * desktop classes the board draws at. 1536 sweeps alone, so a range past 1280 is still looked at.
 */
const VIEWPORTS: readonly Viewport[] = [
  { name: '390', width: 390, height: 800, evidence: true },
  { name: '768', width: 768, height: 800, evidence: true },
  { name: '1280', width: 1280, height: 800, evidence: true },
  { name: '1536', width: 1536, height: 800, evidence: false },
]

/**
 * The WCAG Reflow floor. Every case is loaded here and fails the run on a
 * sideways scroll or a clipped control, and no frame is written, since nothing
 * fails on a picture. A case defers it by naming `320` in `excludeViewports`.
 */
const REFLOW_FLOOR = { name: '320', width: 320, height: 800 } as const

const DEVICE_CLASSES = ['phone', 'tablet', 'desktop'] as const

type DeviceClass = (typeof DEVICE_CLASSES)[number]

/** `app.toml` first, then the file the table lived in before a project ran `canon migrate app-config`. */
const DEVICE_CONFIGS = [
  'canon/config/app.toml',
  'canon/config/device-classes.toml',
] as const

interface DeviceConfig {
  readonly default: readonly DeviceClass[]
  readonly scopes: ReadonlyMap<string, readonly DeviceClass[]>
  /** The file the table was read from, or `app.toml` when no file holds one. */
  readonly source: string
}

/**
 * The `[device-classes]` table of the first file holding one, all three classes when none does. Other tables may sit
 * beside it. The grammar is the design record standard's, and anything it refuses exits 1 rather than dropping a class.
 */
function readDeviceConfig(): DeviceConfig {
  let source: string = DEVICE_CONFIGS[0]
  const none = (): DeviceConfig => ({
    default: DEVICE_CLASSES,
    scopes: new Map(),
    source,
  })
  const refuse = (field: string, detail: string): never => {
    console.error(
      `${field === '' ? source : `${field} in ${source}`} ${detail}.`,
    )
    process.exit(1)
  }
  // Read off the global rather than imported, so a target without Bun's types still typechecks the harness.
  const toml = (
    globalThis as unknown as {
      Bun?: { TOML: { parse: (text: string) => unknown } }
    }
  ).Bun?.TOML

  let found: unknown
  for (const candidate of DEVICE_CONFIGS) {
    if (!existsSync(candidate)) continue
    source = candidate
    if (toml === undefined) return refuse('', 'is read under Bun alone')
    let parsed: unknown
    try {
      parsed = toml.parse(readFileSync(candidate, 'utf8'))
    } catch {
      return refuse('', 'is not valid TOML')
    }
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'device-classes' in parsed
    ) {
      found = (parsed as Record<string, unknown>)['device-classes']
      break
    }
  }
  if (found === undefined) {
    source = DEVICE_CONFIGS[0]
    return none()
  }

  const table = (value: unknown, field: string): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : refuse(field, 'is not a table')
  const keys = (
    value: Record<string, unknown>,
    known: readonly string[],
    field: string,
  ): void => {
    const unknown = Object.keys(value).find((key) => !known.includes(key))
    if (unknown !== undefined) {
      refuse(
        field === '' ? unknown : `${field}.${unknown}`,
        `is no key. It takes ${known.join(', ')}`,
      )
    }
  }
  const names = (value: unknown, field: string): string[] =>
    value === undefined
      ? []
      : Array.isArray(value) &&
          value.every((entry) => typeof entry === 'string' && entry !== '')
        ? value
        : refuse(field, 'is not a list of names')
  const classes = (value: unknown, field: string): DeviceClass[] => {
    if (value === undefined) refuse(field, 'is missing')
    const read = names(value, field).map((name) => name.toLowerCase())
    if (read.length === 0) refuse(field, 'names no device class')
    const unknown = read.find(
      (name) => !(DEVICE_CLASSES as readonly string[]).includes(name),
    )
    if (unknown !== undefined) {
      refuse(field, `names '${unknown}'. It takes phone, tablet, or desktop`)
    }
    return DEVICE_CLASSES.filter((deviceClass) => read.includes(deviceClass))
  }
  const why = (value: unknown, field: string): void => {
    if (typeof value !== 'string' || value.trim() === '') {
      refuse(field, 'is missing, and every declared set of classes says why')
    }
  }

  const root = table(found, 'device-classes')
  keys(root, ['default', 'why', 'scopes'], 'device-classes')
  let fallback: readonly DeviceClass[] = DEVICE_CLASSES
  if (root.default !== undefined) {
    fallback = classes(root.default, 'device-classes.default')
    why(root.why, 'device-classes.why')
  }
  const scopes = new Map<string, readonly DeviceClass[]>()
  const declared =
    root.scopes === undefined ? {} : table(root.scopes, 'device-classes.scopes')
  for (const [name, value] of Object.entries(declared)) {
    const field = `device-classes.scopes.${name}`
    const scope = table(value, field)
    keys(scope, ['groups', 'paths', 'classes', 'why'], field)
    const reach = [
      ...names(scope.groups, `${field}.groups`),
      ...names(scope.paths, `${field}.paths`),
    ]
    if (reach.length === 0) {
      refuse(field, 'names no groups or paths, so no change can reach it')
    }
    scopes.set(name, classes(scope.classes, `${field}.classes`))
    why(scope.why, `${field}.why`)
  }
  return { default: fallback, scopes, source }
}

/** The class a width falls in, at the Material 3 window boundaries of 600 and 840. */
function deviceClassOf(width: number): DeviceClass {
  if (width < 600) return 'phone'
  if (width < 840) return 'tablet'
  return 'desktop'
}

const DEVICE_CONFIG_READ = readDeviceConfig()

const printFlag = process.argv.find(
  (arg) =>
    arg === '--print-device-classes' ||
    arg.startsWith('--print-device-classes='),
)
if (printFlag !== undefined) {
  const scope = printFlag.split('=')[1]
  const classes =
    scope === undefined
      ? DEVICE_CONFIG_READ.default
      : DEVICE_CONFIG_READ.scopes.get(scope)
  if (classes === undefined) {
    console.error(
      `No scope '${scope}' under device-classes in ${DEVICE_CONFIG_READ.source}.`,
    )
    process.exit(1)
  }
  console.log(classes.join(','))
  process.exit(0)
}

/** The widths a case captures for its classes, and the 320 check only while they hold phone. */
function supportedRuns(classes: readonly DeviceClass[]) {
  return [
    ...(classes.includes('phone')
      ? [{ kind: 'reflow' as const, viewport: REFLOW_FLOOR }]
      : []),
    ...VIEWPORTS.filter((viewport) =>
      classes.includes(deviceClassOf(viewport.width)),
    ).map((viewport) => ({ kind: 'frame' as const, viewport })),
  ]
}

const CASES_FILE = 'e2e/capture/cases.ts'
const CASES_DIR = 'e2e/capture/cases'

/** The evidence root a project holding the folder alone writes under, the seed's own value. */
const DEFAULT_EVIDENCE_ROOT = 'e2e/evidence'

/**
 * The single file first, then each per-feature file in name order, so parallel
 * branches each add a file rather than all appending to one.
 */
const caseFiles: string[] = [
  ...(existsSync(CASES_FILE) ? [CASES_FILE] : []),
  ...(existsSync(CASES_DIR)
    ? readdirSync(CASES_DIR)
        .filter((name) => name.endsWith('.ts'))
        .sort()
        .map((name) => `${CASES_DIR}/${name}`)
    : []),
]

if (caseFiles.length === 0) {
  console.error(
    `Neither ${CASES_FILE} nor a ${CASES_DIR}/*.ts file exists. Run canon tooling sync to seed one.`,
  )
  process.exit(1)
}

/** A case beside the file that declared it, so a collision can name both. */
interface SourcedCase {
  readonly captureCase: CaptureCase
  readonly file: string
}

const modules = await Promise.all(
  caseFiles.map(
    async (file) =>
      [
        file,
        (await import(
          pathToFileURL(path.resolve(file)).href
        )) as Partial<CaptureModule>,
      ] as const,
  ),
)

const SOURCED: SourcedCase[] = []
for (const [file, module] of modules) {
  if (!Array.isArray(module.CASES)) {
    console.error(`${file} exports no CASES array.`)
    process.exit(1)
  }
  for (const captureCase of module.CASES) SOURCED.push({ captureCase, file })
}

const EVIDENCE_ROOT =
  modules.find(([file]) => file === CASES_FILE)?.[1].EVIDENCE_ROOT ??
  DEFAULT_EVIDENCE_ROOT

// A caller such as the README script reads the resolved root here rather
// than parsing the case files itself, and nothing is captured.
if (process.argv.includes('--print-evidence-root')) {
  console.log(EVIDENCE_ROOT)
  process.exit(0)
}

/**
 * One case at one width, which is the unit a filter selects and a context is
 * built for. A `frame` run writes images and a `reflow` run only checks.
 */
interface CaptureRun {
  readonly captureCase: CaptureCase
  readonly kind: 'frame' | 'reflow'
  readonly viewport: Pick<Viewport, 'name' | 'width' | 'height'> &
    Partial<Pick<Viewport, 'evidence'>>
  readonly label: string
  readonly file: string
}

const VIEWPORT_NAMES = new Set([
  ...VIEWPORTS.map((viewport) => viewport.name),
  REFLOW_FLOOR.name,
])

const isWorker = process.argv.includes(WORKER_FLAG)

for (const { captureCase, file } of SOURCED) {
  for (const name of captureCase.excludeViewports ?? []) {
    if (!VIEWPORT_NAMES.has(name) && !isWorker) {
      console.warn(
        `${file}: case ${captureCase.section}/${captureCase.theme} excludes '${name}', which no viewport carries. Ignored.`,
      )
    }
  }
}

const unscoped = SOURCED.filter(
  ({ captureCase }) =>
    captureCase.deviceScope !== undefined &&
    !DEVICE_CONFIG_READ.scopes.has(captureCase.deviceScope),
)
if (unscoped.length > 0) {
  console.error(
    `Cases name a deviceScope ${DEVICE_CONFIG_READ.source} does not declare:`,
  )
  for (const { captureCase, file } of unscoped) {
    console.error(
      `  ${file}: ${captureCase.section}/${captureCase.theme} names '${captureCase.deviceScope}'`,
    )
  }
  process.exit(1)
}

const classesOf = (captureCase: CaptureCase): readonly DeviceClass[] =>
  (captureCase.deviceScope === undefined
    ? undefined
    : DEVICE_CONFIG_READ.scopes.get(captureCase.deviceScope)) ??
  DEVICE_CONFIG_READ.default

const ALL_RUNS: readonly CaptureRun[] = SOURCED.flatMap(
  ({ captureCase, file }) =>
    supportedRuns(classesOf(captureCase))
      .filter(
        ({ viewport }) =>
          !captureCase.excludeViewports?.includes(viewport.name),
      )
      .map(({ kind, viewport }) => ({
        captureCase,
        kind,
        viewport,
        file,
        label: `${captureCase.section}/${viewport.name}--${captureCase.theme}`,
      })),
)

// Two runs sharing a label write one output file, and the later would
// overwrite the earlier with no sign.
const firstFileByLabel = new Map<string, string>()
const collisions: string[] = []
for (const { label, file } of ALL_RUNS) {
  const first = firstFileByLabel.get(label)
  if (first === undefined) firstFileByLabel.set(label, file)
  else collisions.push(`  ${label}: ${first} and ${file}`)
}

if (collisions.length > 0) {
  console.error(
    `Two cases write the same output file. Give one a distinct section or theme:\n${collisions.join('\n')}`,
  )
  process.exit(1)
}

const args = process.argv.slice(2)
const checkConsoleClean = args.includes('--check-console-clean')
const requireBaseUrl = args.includes('--require-base-url')

if (requireBaseUrl && !process.env.SCREENSHOT_BASE_URL) {
  console.error('SCREENSHOT_BASE_URL is required with --require-base-url')
  process.exit(1)
}

const BASE_URL = process.env.SCREENSHOT_BASE_URL ?? 'http://localhost:4173'

let hostname: string
try {
  hostname = new URL(BASE_URL).hostname
} catch {
  console.error(`SCREENSHOT_BASE_URL is not a valid URL: ${BASE_URL}`)
  process.exit(1)
}

const OUT_DIR = path.join('screenshots', hostname)

const SCREENSHOT_FILTER = process.env.SCREENSHOT_FILTER?.trim() ?? ''

const filterTerms = SCREENSHOT_FILTER.split(',')
  .map((term) => term.trim())
  .filter(Boolean)

const RUNS =
  filterTerms.length > 0
    ? ALL_RUNS.filter((run) =>
        filterTerms.some((term) => run.label.includes(term)),
      )
    : ALL_RUNS

if (filterTerms.length > 0 && RUNS.length === 0) {
  console.error(
    `No cases matched SCREENSHOT_FILTER=${SCREENSHOT_FILTER}. Available labels:\n${ALL_RUNS.map(
      (run) => `  ${run.label}`,
    ).join('\n')}`,
  )
  process.exit(1)
}

/** Every wait on a lazy load is bounded explicitly. */
const SETTLE_TIMEOUT = 15_000

/** Marks the chrome a section frame drops, set on the page and read by the screenshot's own stylesheet. */
const FLOATING_ATTRIBUTE = 'data-capture-floating'

/**
 * Scrolls each section into view once before the settle, since an observed
 * figure or a lazy frame stays at its start state until scrolled past and a
 * full-page capture scrolls nothing.
 */
async function settle(
  page: Page,
  label: string,
  sections: readonly CaptureSection[],
): Promise<CaptureSection[]> {
  const present: CaptureSection[] = []
  for (const section of sections) {
    const element = page.locator(section.selector)
    // Counted first, since scrolling to a selector matching nothing costs a timeout.
    if ((await element.count()) === 0) {
      console.warn(
        `${label}: no element matches ${section.selector}, named as section "${section.name}". Skipped.`,
      )
      continue
    }
    present.push(section)
    await element.scrollIntoViewIfNeeded()
  }
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  // Not `networkidle`, which never re-arms for a load a scroll triggered.
  await page.waitForFunction(
    () => {
      if (document.readyState !== 'complete') return false
      for (const image of document.images) if (!image.complete) return false
      for (const frame of document.querySelectorAll('iframe')) {
        try {
          const inner = frame.contentDocument
          if (inner === null) continue
          if (inner.readyState !== 'complete') return false
          // A frame's fonts load after its `readyState`, outside the outer document's.
          if (inner.fonts.status !== 'loaded') return false
        } catch {
          // Cross-origin, so there is nothing to read or wait on.
        }
      }
      return true
    },
    undefined,
    { timeout: SETTLE_TIMEOUT },
  )
  return present
}

/**
 * Marks floating chrome, which rides a tall section's scroll over the frame.
 * An attribute rather than a style, so the screenshot's own rule acts on it
 * and nothing is left to restore. The whole-page frame is shot before this.
 */
async function markFloatingChrome(page: Page) {
  await page.evaluate((attribute) => {
    for (const node of document.querySelectorAll('body *')) {
      const { position } = getComputedStyle(node)
      if (position === 'sticky' || position === 'fixed') {
        node.setAttribute(attribute, '')
      }
    }
  }, FLOATING_ATTRIBUTE)
}

/**
 * Whether an opaque element covers this one at a corner, edge midpoint, or the
 * center, since a mask drawn there lands across the cover. A point off-window
 * reads uncovered.
 */
async function isCovered(element: Locator): Promise<boolean> {
  return element.evaluate((target: HTMLElement | SVGElement) => {
    const box = target.getBoundingClientRect()
    const inset = Math.min(1, box.width / 2, box.height / 2)
    const lefts = [
      box.left + inset,
      box.left + box.width / 2,
      box.right - inset,
    ]
    const tops = [box.top + inset, box.top + box.height / 2, box.bottom - inset]
    const points = lefts.flatMap((x) => tops.map((y) => ({ x, y })))
    const isOpaque = (node: Element) => {
      const style = getComputedStyle(node)
      if (style.visibility === 'hidden') return false
      const alpha = style.backgroundColor.match(/[\d.]+/g)?.[3]
      const solid =
        style.backgroundColor !== 'transparent' &&
        (alpha === undefined || Number(alpha) === 1)
      if (!solid && !(node instanceof HTMLImageElement)) return false
      for (let at: Element | null = node; at !== null; at = at.parentElement) {
        if (Number(getComputedStyle(at).opacity) < 1) return false
      }
      return true
    }
    const { pointerEvents } = target.style
    const priority = target.style.getPropertyPriority('pointer-events')
    target.style.setProperty('pointer-events', 'auto', 'important')
    try {
      return points.some(({ x, y }) => {
        if (
          x < 0 ||
          y < 0 ||
          x >= window.innerWidth ||
          y >= window.innerHeight
        ) {
          return false
        }
        for (const hit of document.elementsFromPoint(x, y)) {
          if (target === hit || target.contains(hit) || hit.contains(target)) {
            return false
          }
          if (isOpaque(hit)) return true
        }
        return false
      })
    } finally {
      target.style.setProperty('pointer-events', pointerEvents, priority)
    }
  })
}

/**
 * Turns mask selectors into locators, reporting and dropping one that matches
 * nothing or sits covered, the cover read once for every frame.
 */
async function resolveMask(
  page: Page,
  label: string,
  selectors: readonly string[],
): Promise<Locator[]> {
  const mask: Locator[] = []
  for (const selector of selectors) {
    const element = page.locator(selector)
    const count = await element.count()
    if (count === 0) {
      console.warn(
        `${label}: no element matches ${selector}, named as a mask. Skipped.`,
      )
      continue
    }
    const matches = Array.from({ length: count }, (_, index) =>
      element.nth(index),
    )
    const covered = await Promise.all(matches.map(isCovered))
    const shown = matches.filter((_, index) => !covered[index])
    const skipped = count - shown.length
    if (skipped > 0) {
      console.warn(
        `${label}: ${skipped} of ${count} elements matching ${selector}, named as a mask, are covered by another element. Skipped.`,
      )
    }
    if (skipped === 0) mask.push(element)
    else mask.push(...shown)
  }
  return mask
}

/** How many clipped controls one run names before it stops listing them. */
const CLIPPED_LISTED = 5

/**
 * Content wider than the viewport, and each visible control partly past its edge or clipping its label.
 * A control wholly off the page is hidden on purpose, such as a skip link, and a 1px box is a screen-reader label.
 */
async function readReflow(page: Page): Promise<string[]> {
  return page.evaluate((listed) => {
    const root = document.documentElement
    const problems: string[] = []
    if (root.scrollWidth > root.clientWidth) {
      problems.push(
        `the page scrolls sideways, ${root.scrollWidth}px of content in a ${root.clientWidth}px viewport`,
      )
    }
    const scrollsSideways = (node: Element): boolean => {
      for (let at = node.parentElement; at !== null; at = at.parentElement) {
        if (at === document.body) return false
        const { overflowX } = getComputedStyle(at)
        if (overflowX === 'auto' || overflowX === 'scroll') return true
      }
      return false
    }
    const describe = (node: Element): string => {
      const text = (node.textContent ?? '').trim().slice(0, 40)
      const id = node.id === '' ? '' : `#${node.id}`
      return `${node.tagName.toLowerCase()}${id}${text === '' ? '' : ` "${text}"`}`
    }
    const clipped: string[] = []
    const controls = document.querySelectorAll(
      'a[href], button, input, select, textarea, summary, [role="button"], [role="link"]',
    )
    for (const control of controls) {
      const box = control.getBoundingClientRect()
      const style = getComputedStyle(control)
      if (box.width <= 1 || box.height <= 1) continue
      if (style.visibility === 'hidden') continue
      if (box.right <= 0 || box.left >= root.clientWidth) continue
      const pastEdge =
        (box.left < 0 || box.right > root.clientWidth) &&
        !scrollsSideways(control)
      const clipsLabel =
        style.overflowX !== 'visible' &&
        control.scrollWidth > control.clientWidth + 1
      if (pastEdge) clipped.push(`${describe(control)} runs past the edge`)
      else if (clipsLabel) clipped.push(`${describe(control)} clips its label`)
    }
    problems.push(...clipped.slice(0, listed))
    if (clipped.length > listed) {
      problems.push(`${clipped.length - listed} more clipped controls`)
    }
    return problems
  }, CLIPPED_LISTED)
}

async function shoot(
  page: Page,
  dir: string,
  file: string,
  mask: Locator[],
  selector?: string,
) {
  await mkdir(dir, { recursive: true })
  const target = path.join(dir, file)
  if (selector === undefined) {
    await page.screenshot({ path: target, fullPage: true, mask })
  } else {
    // Floating chrome already holds its space, so making it static moves no box.
    await page.locator(selector).screenshot({
      path: target,
      mask,
      style: `[${FLOATING_ATTRIBUTE}] { position: static !important; }`,
    })
  }
  console.log(`captured ${target}`)
}

/** Takes one run in a context of its own, writing its frames or checking its reflow. */
async function capture(
  browser: Browser,
  { captureCase, kind, viewport, label }: CaptureRun,
): Promise<CaptureResult> {
  const consoleErrors: string[] = []
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    // A page honoring the preference lands its own motion at the end state,
    // which is what a still frame has to show. Playwright reads it as a
    // context option, so it reaches no page written beside `viewport` above.
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()

  if (checkConsoleClean) {
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
  }

  if (captureCase.setup) await captureCase.setup(page)

  await page.goto(`${BASE_URL}${captureCase.route}`)
  await page.waitForLoadState('networkidle')

  const sections = await settle(page, label, captureCase.sections ?? [])

  if (kind === 'reflow') {
    const reflow = await readReflow(page)
    console.log(`checked ${label}`)
    await context.close()
    return { reflow, consoleErrors }
  }

  const mask = await resolveMask(page, label, captureCase.mask ?? [])

  const sweepDir = path.join(OUT_DIR, captureCase.section)
  const evidenceDir = path.join(EVIDENCE_ROOT, captureCase.section)
  const file = `${viewport.name}--${captureCase.theme}.png`
  const writesEvidence = captureCase.evidence && viewport.evidence

  await shoot(page, sweepDir, file, mask)
  if (writesEvidence) await shoot(page, evidenceDir, file, mask)

  if (sections.length > 0) await markFloatingChrome(page)

  for (const { name, selector } of sections) {
    await shoot(page, path.join(sweepDir, name), file, mask, selector)
    if (writesEvidence) {
      await shoot(page, path.join(evidenceDir, name), file, mask, selector)
    }
  }

  await context.close()
  return { reflow: [], consoleErrors }
}

/** `SCREENSHOT_WORKERS`, or undefined when unset. */
function readAskedWorkers(): number | undefined {
  const asked = process.env.SCREENSHOT_WORKERS?.trim()
  if (!asked) return undefined
  if (!/^[1-9]\d*$/.test(asked)) {
    console.error(`SCREENSHOT_WORKERS is not a whole number from 1: ${asked}`)
    process.exit(1)
  }
  return Number(asked)
}

/** The run's slots, held until it exits. A folder nothing can write gives one worker and no limit. */
async function holdSlots(wanted: number): Promise<readonly Slot[]> {
  try {
    const slots = await acquireSlots(SLOTS_DIR, wanted, {
      onWait: () =>
        console.warn(
          `Other captures on this machine hold every slot in ${SLOTS_DIR}. Waiting for one.`,
        ),
    })
    process.on('exit', () => {
      for (const slot of slots) slot.release()
    })
    return slots
  } catch (error) {
    console.warn(
      `No capture slot could be taken in ${SLOTS_DIR}, so one worker runs: ${String(error)}`,
    )
    return [{ index: 0, release: () => {} }]
  }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Splits the runs over the workers this project and machine allow, and returns each label's result. */
async function captureRuns(
  runs: readonly CaptureRun[],
): Promise<ReadonlyMap<string, CaptureResult>> {
  const asked = readAskedWorkers()
  if (runs.length === 0) return new Map()

  const read = readPreviewWrites(process.cwd())
  if (read.kind === 'refused') {
    console.warn(
      `[preview] under canon/config ${read.detail}, so one worker runs.`,
    )
  }
  const serversDir = process.env.CAPTURE_SERVERS_DIR
  // A server that saves files is copied only where `preview-server.sh` built it and ends the copies.
  const canSplit =
    read.kind === 'none' || (read.kind === 'read' && serversDir !== undefined)
  // A live site is never loaded by several workers at once.
  const isOwnServer = LOOPBACK.has(hostname) && !requireBaseUrl

  const slots = await holdSlots(
    workerCount(runs.length, canSplit && isOwnServer ? asked : 1),
  )
  const [, ...extra] = slots.map((slot) => slot.index)
  const servers: (() => Promise<ServerEnv | undefined>)[] = [
    async () => ({}),
    ...(read.kind === 'read' && serversDir !== undefined && extra.length > 0
      ? prepareServers({
          dir: serversDir,
          baseUrl: BASE_URL,
          preview: read.preview,
          slots: extra,
        })
      : extra.map(() => async () => ({}))),
  ]

  const script = fileURLToPath(import.meta.url)
  const starts = servers.map((serve) => {
    let served: Promise<ServerEnv | undefined> | undefined
    return async (isRestart: boolean) => {
      served ??= serve()
      const env = await served
      if (env === undefined) return undefined
      const url = env.SCREENSHOT_BASE_URL ?? BASE_URL
      if (isRestart && !(await isAnswering(url))) return undefined
      return spawnWorker(script, args, env)
    }
  })
  return captureAll(
    runs.map((run) => run.label),
    starts,
  )
}

if (isWorker) {
  const browser = await chromium.launch()
  const runByLabel = new Map(ALL_RUNS.map((run) => [run.label, run]))
  serveCaptures(async (label) => {
    const run = runByLabel.get(label)
    if (run === undefined) throw new Error(`no case carries ${label}`)
    return capture(browser, run)
  })
} else {
  const runs = RUNS.filter(
    ({ captureCase }) => !(captureCase.evidence && requireBaseUrl),
  )
  if (requireBaseUrl && runs.length === 0) {
    console.error(
      'every CASES entry is flagged evidence: true, so --require-base-url skipped all of them and checked nothing',
    )
    process.exit(1)
  }
  report(runs, await captureRuns(runs))
}

/** Prints what the workers found in case order, whichever finished first, and sets the exit code. */
function report(
  runs: readonly CaptureRun[],
  results: ReadonlyMap<string, CaptureResult>,
): void {
  const list = (read: (result: CaptureResult) => readonly string[]): string[] =>
    runs.flatMap(({ label }) => {
      const result = results.get(label)
      return result === undefined
        ? []
        : read(result).map((line) => `  ${label}: ${line}`)
    })

  const failed = list(({ error }) => (error === undefined ? [] : [error]))
  if (failed.length > 0) {
    console.error(
      `${failed.length} of ${runs.length} captures failed:\n${failed.join('\n')}`,
    )
    process.exitCode = 1
  }

  const reflow = list((result) => result.reflow)
  if (reflow.length > 0) {
    console.error(
      `${reflow.length} reflow failures at ${REFLOW_FLOOR.width}px, the WCAG Reflow floor. Fix the layout, or name '${REFLOW_FLOOR.name}' in the case's excludeViewports to defer it:\n${reflow.join('\n')}`,
    )
    process.exitCode = 1
  }

  const consoleErrors = list((result) => result.consoleErrors)
  if (consoleErrors.length > 0) {
    console.error(`console errors detected:\n${consoleErrors.join('\n')}`)
    process.exitCode = 1
  }
}
