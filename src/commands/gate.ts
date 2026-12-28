import type { Command } from 'commander'
import {
  type ChangedSet,
  cliRunner,
  collectChangedFiles,
  commandRunner,
  exitCodeFor,
  type GateContext,
  type StageResult,
  type Summary,
  runStages,
  summarize,
} from '@/gate/sequencer'
import { openPass, type Pass } from '@/gate/pass'
import { type Stage, stagesFor } from '@/gate/stages'
import { checkoutMismatchWarning, PROJECT_ROOT } from '@/roots/project'
import {
  intro,
  logError,
  logInfo,
  logStep,
  logWarn,
  outro,
  outroSuccess,
  palette,
  pipeOutput,
  plural,
} from '@/cli/ui'
import { repairBareFlag } from '@/worktrees/bare-flag'

interface RunCommandOptions {
  readonly all?: boolean
  readonly force?: boolean
  readonly nested?: boolean
  readonly json?: boolean
  readonly skip?: readonly string[]
}

export function register(program: Command): void {
  const gate = program
    .command('gate')
    .description('Run the merge gate this repository verifies a branch with')
    .helpOption('-h, --help', 'Show this help message')

  gate
    .command('run')
    .description(
      'Run every gating stage in order against the working directory, scoping shell, types, and tests to the changed set',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--all',
      'Run every stage instead of scoping shell, types, and tests to changed files',
    )
    .option('--force', 'Run again on content that already passed')
    .option(
      '--nested',
      'Suppress the outer frame when another script opened one',
    )
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--skip <stage...>',
      'Leave the named stage ids out, each recorded as skipped',
    )
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  every stage that ran reported, and none found a fact',
        '  1  a stage found a fact, or could not measure its input under CI',
        '',
        "The gate checks the directory it runs in. Canon's own checkout runs",
        'every stage, and any other project runs the stages that fit any',
        'project, so run it from the project root.',
        '',
        "Canon's own checkout remembers its last pass per worktree, so a second",
        'run of the same content against the same merge base runs no stage. The',
        'record then reads remembered: true with an empty stages list. An edit, a',
        'changed tool version, or --force runs the stages again. A run under CI,',
        '--all, --skip, or --nested neither reads nor keeps a pass.',
        '',
        'A failing stage does not halt the run, so one run reports every failing',
        'stage it can reach. A failure holds the Tests stage alone, recorded as',
        'skipped, since the suite is the slow stage and a broken tree proves',
        'nothing through it.',
        '',
        'A stage that cannot read its input reports rather than passing. On a',
        "contributor's machine that is a warning and the run still exits 0,",
        'because an absent tool there is somebody mid-setup. Under CI it',
        'refuses, because the same absence is a broken workflow step and a',
        'green run over a stage that measured nothing is the pass the gate',
        'exists to withhold.',
        '',
        'Examples:',
        '  canon gate run',
        '  canon gate run --all',
        '  canon gate run --force',
        '  canon gate run --json',
        '  canon gate run --all --skip tests',
        '',
      ].join('\n'),
    )
    .action(async (opts: RunCommandOptions) => {
      process.exitCode = await runGate(opts)
    })
}

export interface GatedProject {
  readonly root: string
  /** The checkout the stages were loaded from. */
  readonly install: string
  readonly stages: readonly Stage[]
  readonly ci: boolean
}

/** The directory typed in, so a target's verify runner gates the target. */
function typedProject(): GatedProject {
  const root = process.cwd()
  return {
    root,
    install: PROJECT_ROOT,
    stages: stagesFor(root),
    ci: process.env.CI === 'true',
  }
}

export async function runGate(
  opts: RunCommandOptions,
  project: GatedProject = typedProject(),
): Promise<number> {
  const { root, stages, ci } = project
  // Stages load from this install, so another canon checkout is warned.
  const mismatch = checkoutMismatchWarning(root)
  const emitJson = opts.json ?? false
  const nested = opts.nested ?? false
  const run = commandRunner(root)

  const unknown = (opts.skip ?? []).filter(
    (id) => !stages.some((stage) => stage.id === id),
  )
  if (unknown.length > 0) {
    logError(
      `Unknown stage ${unknown.join(', ')}. Valid ids: ${stages.map((stage) => stage.id).join(', ')}`,
    )
    return 1
  }

  if (!emitJson && !nested) intro('canon gate run')

  const repair = await repairBareFlag(root)
  if (repair.message !== null) logWarn(repair.message)

  const pass = remembers(opts, project)
    ? await openPass({ root, run, stagedPathspecs: driftPathspecs(stages) })
    : undefined

  const changed: ChangedSet = opts.all
    ? { scoped: false, files: [] }
    : await collectChangedFiles(run)
  if (!emitJson && changed.notice !== undefined) logWarn(changed.notice)
  if (mismatch !== undefined) logWarn(mismatch)

  if (!opts.force && changed.base !== undefined && pass?.holds(changed.base)) {
    return reportRemembered({ root, changed, emitJson })
  }
  pass?.drop()

  const ctx: GateContext = {
    root,
    ci,
    run,
    cli: cliRunner(root),
    skip: new Set(opts.skip),
    changed: changed.scoped ? changed.files : undefined,
    base: changed.scoped ? changed.base : undefined,
    onQueue: (label, holder) => {
      const text = `${label} is waiting for the suite pid ${holder.pid} runs at ${holder.root}`
      // stderr in both modes, so a JSON caller's stdout stays one record.
      if (emitJson) process.stderr.write(`${text}\n`)
      else logWarn(text)
    },
  }

  const results = await runStages(
    stages,
    ctx,
    emitJson ? undefined : (result) => report(result),
  )
  const summary = summarize(results)
  const code = exitCodeFor(results)
  const forgotten = await keepPass(pass, changed.base, summary)

  if (emitJson) {
    // Diagnostics reach stderr in every mode, beside the record.
    for (const failed of results) {
      if (failed.status === 'failed' && failed.failure !== undefined) {
        process.stderr.write(`${failed.label}: ${failed.failure}\n`)
      }
    }
    process.stdout.write(
      `${JSON.stringify(
        gateRecord({
          ok: code === 0,
          root,
          changed,
          remembered: false,
          summary,
          results,
        }),
      )}\n`,
    )
    return code
  }

  if (forgotten !== undefined) {
    logInfo(`This pass is not remembered, since ${forgotten}`)
  }

  if (!nested) close(summary, code)
  return code
}

/**
 * Whether a run may skip on an earlier pass and keep its own. Only a checkout
 * running its own stages may, since its key then holds their code. CI and
 * `--all` prove every stage, and `--skip` and `--nested` prove part of a run.
 */
function remembers(opts: RunCommandOptions, project: GatedProject): boolean {
  const isPartial = opts.nested === true || (opts.skip ?? []).length > 0
  return (
    !project.ci && !opts.all && !isPartial && project.install === project.root
  )
}

function driftPathspecs(stages: readonly Stage[]): readonly string[] {
  return stages.flatMap((stage) =>
    stage.checks.flatMap((check) =>
      check.kind === 'drift' ? [check.pathspec] : [],
    ),
  )
}

/** Keeps a clean run's pass, answering why where it passed and cannot be kept. */
async function keepPass(
  pass: Pass | undefined,
  base: string | undefined,
  summary: Summary,
): Promise<string | undefined> {
  if (pass === undefined || summary.failed > 0) return undefined
  if (base === undefined) return 'no merge base says what changed'
  if (summary.unmeasured > 0) return 'a stage measured nothing'
  return pass.keep(base)
}

interface RememberedRun {
  readonly root: string
  readonly changed: ChangedSet
  readonly emitJson: boolean
}

function reportRemembered({ root, changed, emitJson }: RememberedRun): number {
  if (emitJson) {
    const record = gateRecord({
      ok: true,
      root,
      changed,
      remembered: true,
      summary: summarize([]),
      results: [],
    })
    process.stdout.write(`${JSON.stringify(record)}\n`)
    return 0
  }
  logInfo('This content already passed, so no stage ran. Pass --force to rerun')
  outroSuccess('Verification already passed')
  return 0
}

/** Lines of a failed stage's output the record keeps, counted from the end. */
const OUTPUT_TAIL_LINES = 200

interface GateRecordInput {
  readonly ok: boolean
  readonly root: string
  readonly changed: {
    readonly scoped: boolean
    readonly files: readonly string[]
  }
  /** True where an earlier pass covered this content, so no stage ran. */
  readonly remembered: boolean
  readonly summary: Summary
  readonly results: readonly StageResult[]
}

/**
 * The `--json` record. A failed stage carries the tail of its output, so a
 * caller learns which test failed without a rerun or a parse of one runner.
 */
export function gateRecord(input: GateRecordInput) {
  const { ok, root, changed, remembered, summary, results } = input
  return {
    ok,
    root,
    scoped: changed.scoped,
    changed: changed.files.length,
    remembered,
    summary,
    ms: results.reduce((total, result) => total + result.ms, 0),
    stages: results.map(
      ({ id, label, status, failure, ms, queuedMs, emissions }) => ({
        id,
        label,
        status,
        failure,
        ms,
        queuedMs,
        output: status === 'failed' ? outputTail(emissions) : undefined,
      }),
    ),
  }
}

function outputTail(emissions: StageResult['emissions']): string {
  const lines = emissions
    .filter((emission) => emission.kind === 'output')
    .map((emission) => emission.text.trimEnd())
    .filter((text) => text !== '')
    .join('\n')
    .split('\n')
  return lines.slice(-OUTPUT_TAIL_LINES).join('\n')
}

function report(result: StageResult): void {
  logStep(result.label)
  for (const emission of result.emissions) {
    if (emission.kind === 'info') logInfo(emission.text)
    else if (emission.kind === 'warn') logWarn(emission.text)
    else pipeOutput(emission.text)
  }
  if (result.failure !== undefined) logError(result.failure)
}

/**
 * The closing verdict, naming what the run did not measure, since a green
 * line over a stage that looked at nothing is the silence the gate withholds.
 */
function close(summary: Summary, code: number): void {
  const { NC, RED, YELLOW } = palette(process.stderr)

  if (code !== 0) {
    outro()
    process.stderr.write(`${RED}✗ Verification failed${NC}\n\n`)
    return
  }

  if (summary.unmeasured > 0) {
    outro()
    process.stderr.write(
      `${YELLOW}! Verification passed, ${plural(summary.unmeasured, 'stage')} measured nothing${NC}\n\n`,
    )
    return
  }

  outroSuccess('Verification passed')
}
