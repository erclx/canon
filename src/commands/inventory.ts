import { join, relative, resolve } from 'node:path'
import { type Command, Option } from 'commander'
import { INSTALL_BROWSER, isEngineMissing } from '@/browser/engine'
import {
  CONFIG_REL,
  type ConfigRefusal,
  readInventoryConfig,
  routeUrl,
} from '@/inventory/config'
import { DESIGN_DOCUMENT } from '@/design/regen'
import { resolveFrames } from '@/inventory/frames'
import {
  abbreviate,
  groupByTreatment,
  type Reading,
  type TreatmentGroup,
} from '@/inventory/group'
import {
  isValueSubject,
  readScale,
  recordProperties,
  type Scale,
  stylesheetScale,
  type ValueSubject,
} from '@/inventory/scale'
import { type StyleNote, styleNotes } from '@/inventory/style-notes'
import {
  findSubject,
  FRAME_SUBJECTS,
  type Subject,
  SUBJECTS,
} from '@/inventory/subjects'
import type { PropertyGaps } from '@/inventory/properties'
import type { TargetReading, WalkRefusal } from '@/inventory/walk'
import {
  intro,
  logError,
  logInfo,
  logStep,
  logWarn,
  outro,
  plural,
} from '@/cli/ui'

/**
 * Holds wiring only. Every browser reference sits behind `loadWalker`, because
 * `src/cli.ts` imports this module at startup and resolving the engine there
 * would put a browser launch in front of every other command.
 */
type Walker = typeof import('@/inventory/walk')

interface RunOptions {
  readonly root?: string
  readonly baseUrl?: string
  readonly frames?: readonly string[]
  readonly json?: boolean
}

/** What a reader does about each way the config produced no walk. */
const CONFIG_REFUSALS: Record<ConfigRefusal, string> = {
  'no-config': `No ${CONFIG_REL} here, so no routes and no element query are declared.`,
  'unreadable-config': `${CONFIG_REL} is not valid TOML, so no route could be read.`,
  'no-routes': `${CONFIG_REL} carries no route under routes, so there is nothing to walk.`,
  'no-base-url': `${CONFIG_REL} carries no base-url, so no route resolves to an address.`,
  'no-subjects': `${CONFIG_REL} declares no subject, and the element query comes from this project rather than from the toolkit.`,
}

const WALK_REFUSALS: Record<WalkRefusal, string> = {
  'browser-missing': 'The browser binary is not installed in this project.',
  'sandbox-blocked':
    'The browser could not start its sandbox, as under the AppArmor user namespace restriction or when run as root.',
  'server-unreachable':
    'Nothing answered at the base URL, so no route was read.',
  'frames-missing': 'The server holds no frame at that address.',
  'walk-failed': 'The walk failed against a running server.',
}

/** The two refusals that read differently where the walk opened frames. */
const FRAME_WALK_REFUSALS: Partial<Record<WalkRefusal, string>> = {
  'server-unreachable':
    'Nothing answered at the frame address, so start the board, then run this again.',
  'walk-failed': 'The walk failed while reading the frames.',
}

export function register(program: Command): void {
  const inventory = program
    .command('inventory')
    .description(
      'Report one computed property across every route or board frame of a project',
    )
    .helpOption('-h, --help', 'Show this help message')

  inventory
    .command('run', { isDefault: true })
    .description(
      'Walk every route or frame and group its elements by the answer each gives',
    )
    .argument('[subject]', 'Treatment to read, defaulting to focus', 'focus')
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Project to read, defaulting to the cwd')
    .option('--base-url <url>', 'Address to walk, overriding the config')
    .addOption(
      new Option(
        '--frames <file...>',
        'Board frames to read light and dark in place of the routes, each a served address or an HTML file',
      ).conflicts('baseUrl'),
    )
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        `Reads ${CONFIG_REL} for the base URL, the routes, and the element query`,
        'each subject runs over, so what gets walked comes from the project',
        'rather than from the toolkit.',
        '',
        'With --frames it reads each frame in both themes instead, needing no',
        `${CONFIG_REL}, for every subject but focus. Name a frame by the`,
        'address its board serves, <url>/frames/<project>/<page>/<frame>.html,',
        'since a file opens without the sheets the board gives it. A frame whose',
        'name ends in -<px> is read at that width, and any other at 1280. Each',
        `value listing closes on a line comparing its distinct values with what`,
        `${DESIGN_DOCUMENT} carries. Where it leaves the values to a stylesheet,`,
        'color, radius, and shadow compare with what the page computed for the',
        'properties it names. A read sees one state, so a :hover value is never',
        'counted.',
        '',
        'A frame using a custom property nothing defines gets a warning, and its',
        'total is unreliable, since the browser filled the value in. The record',
        'lists those names in undefined, and in unreadable each stylesheet of',
        'another origin, whose rules the page cannot read.',
        '',
        'text-style compares with no record. It closes on notes, being two sizes',
        'within 1px, a fractional size, one heading level drawn two ways at one',
        'width, and more than two link styles outside the header and footer. Each',
        'frame is compared with itself alone. The record lists them in notes, and',
        'none sets the exit.',
        '',
        'It reports a listing and never a verdict. The value is seeing how many',
        'different answers one site gives, and a gate collapses that to one bit.',
        '',
        'A route walk needs a running server. Both need a browser binary. Install the browser with:',
        `  ${INSTALL_BROWSER}`,
        '',
        'The browser runs sandboxed. Where it cannot start the sandbox, as under',
        'AppArmor or as root, the walk refuses as sandbox-blocked, carrying fix when',
        'that setting reads 1.',
        '',
        'Subjects:',
        ...SUBJECTS.map((subject) => `  ${subject.name}  ${subject.summary}`),
        '',
        'Exit codes:',
        '  0  the walk read at least one element and reported its rows',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon inventory focus',
        '  canon inventory focus --json',
        '  canon inventory focus --base-url http://localhost:3000',
        '  canon inventory color --frames http://127.0.0.1:4173/frames/<project>/<page>/<frame>.html',
        '',
      ].join('\n'),
    )
    .action(async (subject: string, opts: RunOptions) => {
      process.exitCode = await runInventory(subject, opts)
    })
}

async function runInventory(
  subjectName: string,
  opts: RunOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro(`canon inventory ${subjectName}`)

  const subject = findSubject(subjectName)
  if (!subject) {
    const known = SUBJECTS.map((entry) => entry.name).join(', ')
    return refuse(
      emitJson,
      root,
      'unknown-subject',
      `No reader named ${subjectName}. This build ships: ${known}.`,
    )
  }

  if (opts.frames) return runFrames(subject, opts.frames, root, emitJson)

  const read = readInventoryConfig(root)
  if (read.kind === 'refused') {
    return refuse(emitJson, root, read.reason, CONFIG_REFUSALS[read.reason])
  }

  const declared = read.config.subjects.find(
    (entry) => entry.name === subjectName,
  )
  if (!declared) {
    const named = read.config.subjects.map((entry) => entry.name).join(', ')
    return refuse(
      emitJson,
      root,
      'undeclared-subject',
      `${CONFIG_REL} declares no query for ${subjectName}. It declares: ${named}.`,
    )
  }

  const baseUrl = opts.baseUrl ?? read.config.baseUrl

  logStep('Scope')
  logInfo(
    `${plural(read.config.routes.length, 'route')} from ${baseUrl}, matching ${declared.query}`,
  )

  const walker = await loadWalker()
  if (!walker) {
    logStep('Browser')
    logError('the browser engine is not installed in this project')
    logWarn(`Install it with: ${INSTALL_BROWSER}`)
    outro()
    emit(emitJson, {
      root,
      subject: subjectName,
      reason: 'engine-missing',
      install: INSTALL_BROWSER,
    })
    return 1
  }

  const result = await walker.walk({
    targets: read.config.routes.map((route) => ({
      label: route,
      url: routeUrl(baseUrl, route),
    })),
    subject,
    query: declared.query,
    frames: false,
  })

  if (result.status === 'failed') {
    logStep('Refused')
    logWarn(WALK_REFUSALS[result.reason])
    if (result.reason === 'server-unreachable') {
      logWarn(`Start the project at ${baseUrl}, then run this again.`)
    }
    if (result.reason === 'browser-missing') {
      logWarn(`Install the browser binary with: ${INSTALL_BROWSER}`)
    }
    if (result.fix) logWarn(`Allow it for this boot with: ${result.fix}`)
    logWarn(result.message.split('\n')[0] ?? '')
    outro()
    emit(emitJson, {
      root,
      subject: subjectName,
      baseUrl,
      reason: result.reason,
      message: result.message,
      ...(result.reason === 'browser-missing'
        ? { install: INSTALL_BROWSER }
        : {}),
      ...(result.fix ? { fix: result.fix } : {}),
    })
    return 1
  }

  const groups = groupByTreatment(result.readings)

  logStep('Routes')
  for (const target of result.targets) {
    logInfo(`${target.location}  ${plural(target.elements, 'element')}`)
  }

  // A walk matching nothing refuses, since no rows would read as a consistent site.
  if (groups.length === 0) {
    return refuse(
      emitJson,
      root,
      'no-elements',
      `No element matched ${declared.query} on any of the ${plural(result.targets.length, 'route')} walked.`,
    )
  }

  printTreatments(groups, result.readings.length)
  const notes =
    subjectName === 'text-style'
      ? notesOf(result.readings, result.targets)
      : undefined
  if (notes) printNotes(notes)
  outro()

  emit(emitJson, {
    root,
    subject: subjectName,
    baseUrl,
    routes: result.targets.map(({ location, elements }) => ({
      route: location,
      elements,
    })),
    elements: result.readings.length,
    treatments: groups.map(({ treatment, count, locations, samples }) => ({
      treatment,
      count,
      routes: locations,
      samples,
    })),
    ...(notes ? { notes } : {}),
    durationMs: result.durationMs,
  })
  return 0
}

/**
 * Reads board frame files rather than a served project's routes, so a plan can
 * count a picked round's values before anything is built. It reads no config,
 * since a frame's every element is the subject and the file list is the scope.
 */
async function runFrames(
  subject: Subject,
  paths: readonly string[],
  root: string,
  emitJson: boolean,
): Promise<number> {
  const name = subject.name
  if (!FRAME_SUBJECTS.includes(name)) {
    return refuse(
      emitJson,
      root,
      'frames-need-value-subject',
      `${subject.name} reads the elements a project's ${CONFIG_REL} names, so it cannot run over frames. Run one of these: ${FRAME_SUBJECTS.join(', ')}.`,
    )
  }

  const resolved = resolveFrames(paths, process.cwd())
  if (resolved.kind === 'missing') {
    return refuse(
      emitJson,
      root,
      'frames-missing',
      `No file at ${resolved.paths.join(', ')}, so no frame was read.`,
    )
  }

  const document = join(root, DESIGN_DOCUMENT)

  logStep('Scope')
  logInfo(
    `${plural(resolved.frames.length, 'frame')}, each read light and dark`,
  )

  const walker = await loadWalker()
  if (!walker) {
    logStep('Browser')
    logError('the browser engine is not installed in this project')
    logWarn(`Install it with: ${INSTALL_BROWSER}`)
    outro()
    emit(emitJson, {
      root,
      subject: subject.name,
      reason: 'engine-missing',
      install: INSTALL_BROWSER,
    })
    return 1
  }

  const result = await walker.walk({
    targets: resolved.frames,
    subject,
    query: '',
    frames: true,
    named: isValueSubject(name) ? recordProperties(document, name) : [],
  })

  if (result.status === 'failed') {
    logStep('Refused')
    logWarn(FRAME_WALK_REFUSALS[result.reason] ?? WALK_REFUSALS[result.reason])
    if (result.reason === 'browser-missing') {
      logWarn(`Install the browser binary with: ${INSTALL_BROWSER}`)
    }
    if (result.fix) logWarn(`Allow it for this boot with: ${result.fix}`)
    logWarn(result.message.split('\n')[0] ?? '')
    outro()
    emit(emitJson, {
      root,
      subject: subject.name,
      reason: result.reason,
      message: result.message,
      ...(result.reason === 'browser-missing'
        ? { install: INSTALL_BROWSER }
        : {}),
      ...(result.fix ? { fix: result.fix } : {}),
    })
    return 1
  }

  const groups = groupByTreatment(result.readings)

  logStep('Frames')
  for (const target of result.targets) {
    logInfo(
      `${target.location}  ${plural(target.elements, 'element')} at ${target.width}px`,
    )
  }

  if (groups.length === 0) {
    return refuse(
      emitJson,
      root,
      'no-elements',
      `No ${subject.name} value was read on any of the ${plural(result.targets.length, 'frame')} read.`,
    )
  }

  printTreatments(groups, result.readings.length)
  const scale = isValueSubject(name)
    ? compareScale(
        relative(root, document),
        name,
        groups,
        recordScale(document, name, result.computed),
      )
    : undefined
  if (scale) logInfo(scale.line)
  const notes =
    name === 'text-style' ? notesOf(result.readings, result.targets) : undefined
  if (notes) printNotes(notes)
  warnOfGaps(result)
  outro()

  emit(emitJson, {
    root,
    subject: subject.name,
    frames: result.targets.map(({ location, elements, width }) => ({
      frame: location,
      elements,
      width,
    })),
    elements: result.readings.length,
    treatments: groups.map(({ treatment, count, locations, samples }) => ({
      treatment,
      count,
      frames: locations,
      samples,
    })),
    ...(scale ? { scale: scale.record } : {}),
    ...(notes ? { notes } : {}),
    undefined: result.undefined,
    unreadable: result.unreadable,
    durationMs: result.durationMs,
  })
  return 0
}

function printTreatments(
  groups: readonly TreatmentGroup[],
  elements: number,
): void {
  logStep('Treatments')
  logInfo(
    `${plural(groups.length, 'answer')} across ${plural(elements, 'element')}`,
  )
  for (const group of groups) {
    logInfo(`  ${group.count}x  ${group.treatment}`)
    logInfo(
      `      ${abbreviate(group.samples, group.count)} on ${abbreviate(group.locations, group.locations.length)}`,
    )
  }
}

function notesOf(
  readings: readonly Reading[],
  targets: readonly TargetReading[],
): StyleNote[] {
  const pages = new Map(targets.map((target) => [target.location, target]))
  return styleNotes(
    readings.flatMap(({ location, selector, style }) => {
      const page = pages.get(location)
      if (!style || !page) return []
      return [{ location: page.label, width: page.width, selector, ...style }]
    }),
  )
}

const NOTE_TEXT: Record<StyleNote['kind'], string> = {
  'near-sizes': 'two sizes within 1px',
  'fractional-size': 'a fractional size',
  'heading-mismatch': 'one heading level drawn more than one way',
  'link-styles': 'more than two link styles outside the header and footer',
}

function printNotes(notes: readonly StyleNote[]): void {
  logStep('Notes')
  if (notes.length === 0) logInfo('no near match')
  for (const note of notes) {
    const role = note.role ? `${note.role}, ` : ''
    logInfo(`${NOTE_TEXT[note.kind]}: ${role}${note.values.join(', ')}`)
    logInfo(
      `    ${note.samples.join(', ')} on ${note.location} at ${note.width}px`,
    )
  }
}

/** Says what makes the total above unreliable, since a missing color still counts as a value. */
function warnOfGaps(gaps: PropertyGaps): void {
  if (gaps.undefined.length > 0) {
    logWarn(
      `Nothing defines ${gaps.undefined.join(', ')}, so the values above include the browser's own and the total is unreliable. Name each frame by the address its board serves.`,
    )
  }
  if (gaps.unreadable.length > 0) {
    logWarn(
      `The page cannot read ${gaps.unreadable.join(', ')}, so a name used there and defined nowhere goes unreported.`,
    )
  }
}

/** The record's own values where it holds any, and otherwise what its properties computed to. */
function recordScale(
  document: string,
  subject: ValueSubject,
  computed: readonly string[],
): Scale {
  const scale = readScale(document, subject)
  return scale.kind === 'no-values' ? stylesheetScale(subject, computed) : scale
}

/**
 * The total line and its record. A record giving nothing to compare against says
 * the comparison is missing rather than reporting every value as off the record.
 */
function compareScale(
  record: string,
  subject: ValueSubject,
  groups: readonly TreatmentGroup[],
  scale: Scale,
): { line: string; record: Record<string, unknown> } {
  const distinct = groups.length
  const total = `${plural(distinct, 'distinct value')}`

  if (scale.kind === 'no-record') {
    return {
      line: `${total}, and no ${record} to compare against`,
      record: { kind: scale.kind, record, distinct },
    }
  }
  if (scale.kind === 'no-values') {
    return {
      line: `${total}, and ${record} carries no ${subject} value and names no property these frames define, so nothing was compared`,
      record: { kind: scale.kind, record, distinct },
    }
  }
  const offRecord = groups
    .map((group) => group.treatment)
    .filter((value) => !scale.values.includes(value))
  const source =
    scale.kind === 'stylesheet' ? `the stylesheet behind ${record}` : record
  return {
    line: `${total} against ${scale.values.length} in ${source}, ${offRecord.length} off the record`,
    record: {
      kind: scale.kind,
      record,
      distinct,
      carried: scale.values.length,
      offRecord,
    },
  }
}

/**
 * Frames a refusal on stderr and puts the record on stdout, so an operator
 * reading the terminal sees the reason rather than a command that appeared to
 * do nothing.
 */
function refuse(
  emitJson: boolean,
  root: string,
  reason: string,
  message: string,
): number {
  logStep('Refused')
  logWarn(message)
  outro()
  emit(emitJson, { root, reason, message })
  return 1
}

async function loadWalker(): Promise<Walker | undefined> {
  try {
    return await import('@/inventory/walk')
  } catch (error) {
    if (isEngineMissing(error)) return undefined
    throw error
  }
}

function emit(json: boolean, record: unknown): void {
  if (json) process.stdout.write(`${JSON.stringify(record)}\n`)
}
