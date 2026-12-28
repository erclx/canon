import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Command } from 'commander'
import { INSTALL_BROWSER, isEngineMissing } from '@/browser/engine'
import type { DriverRefusal } from '@/driver/drive'
import { AXE_GATE_RULES } from '@/driver/probes/axe'
import { describeViewport } from '@/driver/probes/viewport'
import { PROBE_NAMES, readDriverPlan, type ProbeName } from '@/driver/steps'
import type { PlanRefusal } from '@/driver/steps'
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
 * Holds wiring only. Every browser reference sits behind `loadDriver`, because
 * `src/cli.ts` imports this module at startup and resolving the engine there
 * would put a browser launch in front of every other command.
 */
type Driver = typeof import('@/driver/drive')

interface RunOptions {
  readonly json?: boolean
}

/**
 * Spelled here rather than through `plural`, which appends a bare `s` and gets
 * the plural of this noun wrong.
 */
function passes(count: number): string {
  return `${count} ${count === 1 ? 'pass' : 'passes'}`
}

/** What a reader does about each way the run document produced no drive. */
const PLAN_REFUSALS: Record<PlanRefusal, string> = {
  'unreadable-plan':
    'The run file is not valid JSON, so no step could be read.',
  'no-steps': 'The run names no step, so there is nothing to drive.',
  'no-probes': 'The run names no probe, so every step would measure nothing.',
  'unknown-probe': 'The run names a probe this build does not ship.',
  'bad-step': 'A step is missing something the driver needs to perform it.',
  'no-viewport': 'The run declares no viewport to render at.',
  'no-width': 'The run declares no viewport width.',
  'bad-widths': 'The run names a range of widths this command cannot step.',
  'no-heights':
    'The run names no viewport height, and this command defaults none.',
}

const DRIVE_REFUSALS: Record<DriverRefusal, string> = {
  'browser-missing': 'The browser binary is not installed in this project.',
  'sandbox-blocked':
    'The browser could not start its sandbox, as under the AppArmor user namespace restriction or when run as root.',
  'axe-missing':
    'The axe engine did not resolve from canon, so no page was read with it.',
  'server-unreachable': 'Nothing answered at the URL, so no state was reached.',
  'wrong-status':
    'The page answered with a status the run did not allow, so nothing was measured.',
  'drive-failed': 'The drive failed against a reachable page.',
}

const PROBE_NOTES: Record<ProbeName, string> = {
  focus: 'keyboard focus that changes nothing visible, read after a Tab press',
  details:
    'a details panel off the viewport or a row under the tap minimum, read open',
  'diagram-geometry':
    'an SVG label outside its frame, covered by a fill, or on another label',
  'diagram-strokes': 'an SVG label a stroke crosses, in either paint order',
  axe: 'axe-core on WCAG 2.2 A and AA, frames excluded, run only when named',
  layout:
    'uneven padding or gaps, overlap, a cut control, a control or text off the right edge, or text past its own painted box, run only when named',
}

export function register(program: Command): void {
  program
    .command('drive')
    .description(
      'Walk a page through named interactions and measure each state',
    )
    .argument('<url>', 'Address to drive')
    .argument(
      '<run>',
      'JSON file naming the viewports, the probes, and the steps',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'A render answers about a page as it loads. Every defect that exists',
        'only after a menu opens, an answer is chosen, or the page scrolls is',
        'invisible to one, which is the axis this adds. Probes run after each',
        'step and never on arrival, so a run reaches the load state by opening',
        'with a wait step of its own. Write one wherever canon capture does not',
        'run, since nothing else there measures the page as it first painted.',
        '',
        'The run file carries the viewport, the default probe list, and the',
        'steps. A step names its own probes to override the default, and a run',
        'naming no list gets every probe but axe and layout. Viewport heights',
        'are never defaulted: the heights a defect hides at are a property of',
        'the layout rather than of this command.',
        '',
        'widths takes a range in place of width, and finds what breaks only',
        'between the widths a design was drawn at. It loads the page once per',
        'height and scheme, then resizes it from from to to by step, the last',
        'width always read. Each step runs once at the first width, and its',
        'probes at every width after it. A finding held across neighboring widths',
        'is reported once, its viewport reading 910-1050x900 and its measured',
        'text the first and last reading. The pass carries widths, the count read.',
        'A page that lays itself out from a delayed resize handler can be read',
        'before it settles.',
        '',
        '  "viewport": {',
        '    "widths": { "from": 320, "to": 1920, "step": 10 },',
        '    "heights": [900]',
        '  }',
        '',
        'colorScheme takes light, dark, or a list of both, and drives every',
        'viewport once per scheme through an emulated prefers-color-scheme. A run',
        'naming none renders the page default alone, and its passes and findings',
        'carry no colorScheme. A swept pass carries colorScheme and background,',
        'the painted background read after the step. Two schemes reading the',
        'same background mean the page themes by something other than the media',
        'query, so the second scheme was not driven.',
        '',
        'A page answering 400 or above is refused as wrong-status, with the',
        'status in httpStatus, since an error page measures as clean.',
        'expectStatus names the one status the page must answer with, such as',
        "404 for the app's own not found screen, and any other answer is then",
        'refused. The check reads the final answer on arrival alone, after any',
        'redirect, so a missing page the server answers with 200, as many',
        'single-page apps do, is still measured.',
        '',
        '  {',
        '    "viewport": { "width": 1440, "heights": [900, 1200, 1500] },',
        '    "colorScheme": ["light", "dark"],',
        '    "probes": ["focus", "details"],',
        '    "steps": [',
        '      { "name": "open the menu", "kind": "click", "target": "#menu" },',
        '      { "name": "reach the diagram", "kind": "scroll", "target": "figure",',
        '        "probes": ["diagram-geometry", "diagram-strokes"] }',
        '    ]',
        '  }',
        '',
        'It reports findings and never gates. Every probe here carries a class',
        'of false finding a throwaway version already produced, so a run that',
        'ends the build on its own reading is a claim this catalog has not',
        'earned. Branch on the JSON record instead.',
        '',
        'Needs a reachable page and a browser binary. Install the browser with:',
        `  ${INSTALL_BROWSER}`,
        '',
        'Probes:',
        ...PROBE_NAMES.map(
          (name) => `  ${name.padEnd(18)}${PROBE_NOTES[name]}`,
        ),
        '',
        'An axe finding carries rule, outcome, and gate. outcome is violation or',
        'incomplete, the second being axe declining to decide. gate is true for',
        'a violation of one of these rules, which a UI review holds open on:',
        ...wrapRules(AXE_GATE_RULES),
        '',
        'Reasons:',
        '  no-run-file         nothing readable at the run path',
        '  unreadable-plan     the run file is not valid JSON, or colorScheme names',
        '                      something other than light, dark, or a list of both,',
        '                      or expectStatus is not a whole number from 100 to 599',
        '  no-steps            the run names no step',
        '  no-probes           the run names an empty probe list',
        '  unknown-probe       the run names a probe this build does not ship',
        '  bad-step            a step is missing what the driver needs to perform it',
        '  no-viewport         the run declares no viewport',
        '  no-width            the viewport has no width to wrap at',
        '  bad-widths          the range is not whole numbers for from, to, and step,',
        '                      runs backward, or sits beside a width',
        '  no-heights          the viewport names no height, which is never defaulted',
        '  engine-missing      the browser engine is not installed in this project',
        '  browser-missing     the engine is installed and its browser binary is not',
        '  sandbox-blocked     the browser found no usable sandbox, as under AppArmor',
        '                      or as root, carrying fix when that setting reads 1',
        '  axe-missing         the run names axe and its engine did not resolve',
        '  server-unreachable  nothing answered at the URL, so no state was reached',
        '  wrong-status        the page answered 400 or above, or not the status',
        '                      expectStatus names, carrying httpStatus',
        '  drive-failed        the drive failed against a reachable page',
        '',
        'Step kinds:',
        '  click <target>   press the first element the selector matches',
        '  scroll <target>  bring the first match into view',
        '  fill <target>    type text into the first match',
        '  tab [count]      advance keyboard focus',
        '  wait <ms>        hold, for a state the page reaches on its own',
        '',
        'Exit codes:',
        '  0  the drive completed, with its findings reported',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon drive http://localhost:4173 run.json',
        '  canon drive http://localhost:4173 run.json --json',
        '',
      ].join('\n'),
    )
    .action(async (url: string, run: string, opts: RunOptions) => {
      process.exitCode = await runDriver(url, run, opts)
    })
}

/** Lays the gate list out at the help text's width. */
function wrapRules(rules: readonly string[]): string[] {
  const lines: string[] = []
  let line = ' '
  for (const rule of rules) {
    if (line.length + rule.length + 1 > 74) {
      lines.push(line)
      line = ' '
    }
    line += ` ${rule}`
  }
  lines.push(line)
  return lines
}

async function runDriver(
  url: string,
  runPath: string,
  opts: RunOptions,
): Promise<number> {
  const emitJson = opts.json ?? false
  const path = resolve(runPath)

  intro(`canon drive ${url}`)

  let source: string
  try {
    source = readFileSync(path, 'utf8')
  } catch (error) {
    return refuse(
      emitJson,
      url,
      'no-run-file',
      `No run file at ${path}. ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  const read = readDriverPlan(source)
  if (read.kind === 'refused') {
    return refuse(
      emitJson,
      url,
      read.reason,
      `${PLAN_REFUSALS[read.reason]} ${read.detail}`,
    )
  }

  const { plan } = read

  logStep('Scope')
  logInfo(
    `${plural(plan.steps.length, 'step')} at ${plan.viewports.map(describeViewport).join(', ')}${plan.colorSchemes ? ` in ${plan.colorSchemes.join(' and ')}` : ''}, measuring ${plan.probes.join(', ')}`,
  )

  const driver = await loadDriver()
  if (!driver) {
    logStep('Browser')
    logError('the browser engine is not installed in this project')
    logWarn(`Install it with: ${INSTALL_BROWSER}`)
    outro()
    emit(emitJson, {
      url,
      run: path,
      reason: 'engine-missing',
      install: INSTALL_BROWSER,
    })
    return 1
  }

  const result = await driver.drive({ url, plan })

  if (result.status === 'failed') {
    logStep('Refused')
    logWarn(DRIVE_REFUSALS[result.reason])
    if (result.reason === 'server-unreachable') {
      logWarn(`Start whatever serves ${url}, then run this again.`)
    }
    if (result.reason === 'browser-missing') {
      logWarn(`Install the browser binary with: ${INSTALL_BROWSER}`)
    }
    if (result.reason === 'wrong-status') {
      logWarn(
        'Where that answer is meant, name it as expectStatus in the run file.',
      )
    }
    if (result.fix) logWarn(`Allow it for this boot with: ${result.fix}`)
    logWarn(result.message.split('\n')[0] ?? '')
    outro()
    emit(emitJson, {
      url,
      run: path,
      reason: result.reason,
      message: result.message,
      ...(result.reason === 'browser-missing'
        ? { install: INSTALL_BROWSER }
        : {}),
      ...(result.fix ? { fix: result.fix } : {}),
      ...(result.httpStatus === undefined
        ? {}
        : { httpStatus: result.httpStatus }),
    })
    return 1
  }

  logStep('Passes')
  for (const pass of result.passes) {
    logInfo(
      `${pass.viewport}${pass.widths ? ` at ${plural(pass.widths, 'width')}` : ''}${pass.colorScheme ? ` ${pass.colorScheme}` : ''}  ${pass.step}  ${plural(pass.probes, 'probe')}  ${plural(pass.findings, 'finding')}${pass.background ? `  on ${pass.background}` : ''}`,
    )
  }

  logStep('Findings')
  if (result.findings.length === 0) {
    logInfo(
      `nothing across ${passes(result.passes.length)}, which is a reading rather than a pass mark`,
    )
  } else {
    logInfo(
      `${plural(result.findings.length, 'finding')} across ${passes(result.passes.length)}`,
    )
    for (const finding of result.findings) {
      logInfo(`  ${finding.probe}  ${finding.selector}`)
      logInfo(`      ${finding.detail}`)
      logInfo(
        `      after ${finding.step} at ${finding.viewport}${finding.colorScheme ? ` in ${finding.colorScheme}` : ''}`,
      )
      logInfo(`      ${finding.measured}`)
    }
  }
  outro()

  emit(emitJson, {
    url,
    run: path,
    viewports: plan.viewports,
    ...(plan.colorSchemes ? { colorSchemes: plan.colorSchemes } : {}),
    passes: result.passes,
    findings: result.findings,
    durationMs: result.durationMs,
  })
  return 0
}

/**
 * Frames a refusal on stderr and puts the record on stdout, so an operator
 * reading the terminal sees the reason rather than a command that appeared to
 * do nothing.
 */
function refuse(
  emitJson: boolean,
  url: string,
  reason: string,
  message: string,
): number {
  logStep('Refused')
  logWarn(message)
  outro()
  emit(emitJson, { url, reason, message })
  return 1
}

async function loadDriver(): Promise<Driver | undefined> {
  try {
    return await import('@/driver/drive')
  } catch (error) {
    if (isEngineMissing(error)) return undefined
    throw error
  }
}

function emit(json: boolean, record: unknown): void {
  if (json) process.stdout.write(`${JSON.stringify(record)}\n`)
}
