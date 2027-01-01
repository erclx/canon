import { readFileSync } from 'node:fs'
import type { Command } from 'commander'
import { intro, logInfo, logStep, logWarn, outro, pipeOutput } from '@/cli/ui'
import { lookUpSession, rowLines } from '@/commands/sessions/lookup'
import type { SessionRow } from '@/sessions/find'
import {
  checkRequest,
  launchReopen,
  planReopen,
  readClosedLog,
  reopenEffects,
  type ReopenPlan,
  savedSessions,
  settleClosed,
} from '@/sessions/reopen'

interface ReopenCommandOptions {
  readonly model?: string
  readonly effort?: string
  readonly talk?: boolean
  readonly dryRun?: boolean
  readonly json?: boolean
}

export function registerReopen(sessions: Command): void {
  sessions
    .command('reopen')
    .description(
      'Bring a closed session of this project back in the background, under the id it had',
    )
    .helpOption('-h, --help', 'Show this help message')
    .argument('<name>', 'The session name, or its sessionId')
    .argument(
      '<instructions>',
      'What to tell the session first, or - to read it from stdin',
    )
    .option('--model <model>', 'The model for a removed session, over its log')
    .option(
      '--effort <effort>',
      'The effort for a removed session, over its log',
    )
    .option('--talk', 'Leave the question tool on for a removed session')
    .option('--dry-run', 'Report the way back and start nothing')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'A stopped session, which claude agents still lists, comes back with the',
        'settings Claude Code saved, so it takes no --model, --effort, or --talk.',
        'A removed one comes back at the model and effort of its last reply, under',
        'its last name, with the question tool off unless that name ends in -talk.',
        '',
        'Pass instructions that open on a dash through stdin.',
        '',
        'States, read off "state":',
        '  reopened      the same session runs again, under "sessionId"',
        '  would-reopen  a dry run, with what claude would take in "args"',
        '  refused       nothing started, with the reason in the record',
        '  failed        claude ran and the session did not come back',
        '',
        'A record past the search carries "sessionId", "name", "closed" (stopped',
        'or removed), "folder", and "args". Under "not-found" and "several",',
        '"sessions" lists the sessions to pick from.',
        '',
        'Refusal reasons: "bad-input", "no-logs", "no-repository",',
        '"other-repository", "not-found", "several", "live" (still running),',
        '"maybe-live" (the roster cannot say), "desktop", "folder-gone",',
        '"no-list" (claude agents could not be read), "keeps-settings" (an option',
        'on a stopped session), and "no-settings" (the log names no model or',
        'effort, so pass both).',
        'Failure reasons: "launch-failed" (claude named no session it started) and',
        '"copy-started" (another id came back, with "copy.closed" saying whether',
        'that copy was closed).',
        '',
        'Exit codes:',
        '  0  reopened, or a dry run that would',
        '  1  refused or failed, with the reason on stderr and in the record',
        '',
        'Examples:',
        '  canon sessions reopen planner-parser "Plan the next row"',
        '  canon sessions reopen reviewer-parser - --json < .canon/tmp/parser/brief.md',
        '  canon sessions reopen planner-parser "Plan the next row" --dry-run',
        '',
      ].join('\n'),
    )
    .action(
      async (
        name: string,
        instructions: string,
        opts: ReopenCommandOptions,
      ) => {
        process.exitCode = await runReopen(name, textFrom(instructions), opts)
      },
    )
}

/** A `-` with a terminal on stdin reads as no words rather than waiting. */
function textFrom(argument: string): string {
  if (argument !== '-') return argument
  return process.stdin.isTTY ? '' : readFileSync(0, 'utf8')
}

interface Unopened {
  readonly state: 'refused' | 'failed'
  readonly reason: string
  readonly message: string
  readonly sessions?: readonly SessionRow[]
}

function writeRecord(json: boolean | undefined, record: object): void {
  if (json) process.stdout.write(`${JSON.stringify(record)}\n`)
}

function reportUnopened(
  json: boolean | undefined,
  unopened: Unopened,
  facts: object = {},
): number {
  const { state, message, sessions = [] } = unopened
  logStep(state === 'refused' ? 'Refused' : 'Failed')
  logWarn(message)
  if (sessions.length > 0) pipeOutput(sessions.map(rowLines).join('\n\n'))
  outro()
  writeRecord(json, { ok: false, ...facts, ...unopened })
  return 1
}

async function runReopen(
  name: string,
  instructions: string,
  opts: ReopenCommandOptions,
): Promise<number> {
  intro('canon sessions reopen')
  const { model, effort, talk } = opts
  const request = { instructions, model, effort, talk }
  const bad = checkRequest(name, request)
  if (bad) return reportUnopened(opts.json, bad)

  const outcome = await lookUpSession(name)
  if (outcome.state === 'refused') return reportUnopened(opts.json, outcome)
  const settled = settleClosed(name, outcome)
  if (settled.state === 'refused') return reportUnopened(opts.json, settled)

  const effects = reopenEffects()
  const plan = planReopen(
    settled.session,
    readClosedLog(settled.transcript),
    await savedSessions(effects),
    request,
  )
  if (plan.state === 'refused') return reportUnopened(opts.json, plan)

  const facts = factsOf(plan)
  if (opts.dryRun) {
    reportPlan('Would reopen', plan)
    logInfo(`From ${plan.folder}, this would run:`)
    pipeOutput(['claude', ...plan.args].map(quoted).join(' '))
    outro()
    writeRecord(opts.json, { ok: true, state: 'would-reopen', ...facts })
    return 0
  }

  const result = await launchReopen(plan, effects)
  if (result.state === 'failed') {
    return reportUnopened(opts.json, result, facts)
  }
  reportPlan('Reopened', plan)
  outro()
  writeRecord(opts.json, { ok: true, state: 'reopened', ...facts })
  return 0
}

function factsOf({ sessionId, name, closed, folder, args }: ReopenPlan) {
  return { sessionId, name, closed, folder, args }
}

function reportPlan(step: string, { sessionId, name, closed }: ReopenPlan) {
  logStep(step)
  logInfo(`${name ?? 'unnamed'}  ${sessionId}, which had been ${closed}`)
}

function quoted(word: string): string {
  return /^[\w./:-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`
}
