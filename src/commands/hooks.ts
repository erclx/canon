import type { Command } from 'commander'
import { existsSync, readFileSync } from 'node:fs'
import { boardValidate } from '@/hooks/board-validate'
import {
  block,
  type Check,
  type CheckAnswer,
  PASS,
  runCanonOnPath,
  runCheck,
} from '@/hooks/check'
import {
  checkReply,
  parseStopPayload,
  readStopPayload,
  readTurnLines,
  type ReplyCheck,
  type RosterSession,
  type StopPayload,
  writtenPaths,
} from '@/hooks/reply-check'
import { judgePlanWrite, type PlanGuardVerdict } from '@/hooks/plan-guard'
import { checkStaged } from '@/hooks/pre-commit'
import { findMissingReplyLinks, formatMissing } from '@/hooks/reply-links'
import { readTranscriptLines } from '@/sessions/lines'
import { resolveSessions } from '@/sessions/resolve'
import {
  readMergedSubjects,
  runCanon,
  runPostMerge,
  STEP_VERBS,
} from '@/hooks/post-merge'
import { pullRequestOpened } from '@/hooks/pull-request-opened'
import { recordsIndex } from '@/hooks/records-index'
import { recordsPush } from '@/hooks/records-push'
import { reviewPostScan } from '@/hooks/review-post-scan'
import { scratchGuard } from '@/hooks/scratch-guard'
import { searchReminder } from '@/hooks/search-reminder'
import { standardsAudit } from '@/hooks/standards-audit'
import {
  currentWorktreeRoot,
  isLinkedWorktree,
  mainWorktreeRoot,
} from '@/git/worktree'

interface PostMergeOptions {
  readonly root?: string
}

interface PreCommitOptions {
  readonly json?: boolean
}

interface ReplyLinksOptions {
  readonly root?: string
  readonly json?: boolean
}

/**
 * The live roster by name and id alone. The branch each session holds is a git
 * read per row that this check never uses, so the locate step answers nothing.
 */
async function readLiveRoster(): Promise<RosterSession[] | undefined> {
  const report = await resolveSessions({
    locate: () =>
      Promise.resolve({
        branch: null,
        repository: null,
        unresolved: null,
        worktree: null,
      }),
  })
  if (report.kind === 'absent') return undefined
  return report.sessions.flatMap((session) =>
    session.sessionId === null
      ? []
      : [{ name: session.name, sessionId: session.sessionId }],
  )
}

/** Runs the reply checks on the turn a Stop payload closes, resolving links against `root`. */
async function checkStopPayload(
  payload: StopPayload,
  root: string,
): Promise<ReplyCheck> {
  const turn =
    payload.transcriptPath === undefined || payload.promptId === undefined
      ? undefined
      : readTurnLines(payload.transcriptPath, payload.promptId)
  const [worktree, isLinked] = await Promise.all([
    currentWorktreeRoot(payload.cwd),
    isLinkedWorktree(payload.cwd),
  ])
  return checkReply(payload.reply, {
    root,
    worktree,
    isLinked,
    written: turn === undefined ? [] : writtenPaths(turn),
    session: payload.sessionId,
    exists: existsSync,
    roster: readLiveRoster,
  })
}

/** Judges a plan write against the main worktree root its payload's directory belongs to. */
async function judgePlanPayload(payload: unknown): Promise<PlanGuardVerdict> {
  const named =
    typeof payload === 'object' &&
    payload !== null &&
    'cwd' in payload &&
    typeof payload.cwd === 'string'
      ? payload.cwd
      : ''
  const cwd = named || process.env.CLAUDE_PROJECT_DIR || process.cwd()
  return judgePlanWrite(payload, {
    cwd,
    now: () => new Date(),
    readTranscript: readTranscriptLines,
    root: await mainWorktreeRoot(cwd),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  })
}

const planGuard: Check = async ({ payload }) => {
  const verdict = await judgePlanPayload(payload)
  return verdict.code === 2 ? block(verdict.message ?? '') : PASS
}

const uncheckedReply = (why: string): CheckAnswer => ({
  kind: 'unjudged',
  reason: `Reply-check: the final reply was not checked. ${why}`,
})

const replyCheck: Check = async ({ payload }) => {
  const stop = readStopPayload(payload)
  if (stop.event !== 'Stop' || stop.active) return PASS
  if (stop.cwd === undefined || !existsSync(stop.cwd)) {
    return uncheckedReply(
      'The payload carried no working directory that exists.',
    )
  }

  const check = await checkStopPayload(stop, await mainWorktreeRoot(stop.cwd))
  if (!check.ok) return block(check.message ?? '')
  if (check.unchecked === undefined) return PASS
  return uncheckedReply(
    `The ${check.unchecked.join(', ')} check could not run. ${check.message ?? ''}`,
  )
}

/** Keyed by the project script each one replaces, which a decline names. */
const CHECKS: Readonly<Record<string, Check>> = {
  'board-validate': boardValidate,
  'plan-guard': planGuard,
  'pr-create-log': pullRequestOpened,
  'records-index': recordsIndex,
  'records-push': recordsPush,
  'reply-check': replyCheck,
  'review-post-scan': reviewPostScan,
  'scratch-guard': scratchGuard,
  'search-reminder': searchReminder,
  'standards-audit': standardsAudit,
}

function writeRecord(json: boolean | undefined, record: object): void {
  if (json) process.stdout.write(`${JSON.stringify(record)}\n`)
}

export function register(program: Command): void {
  const hooks = program
    .command('hooks')
    .description('Run the steps a git hook drives')
    .helpOption('-h, --help', 'Show this help message')

  hooks
    .command('post-merge')
    .description('Run the post-merge steps in order and report each in a line')
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--root <path>',
      'Main worktree root holding the board and the records',
    )
    .addHelpText(
      'after',
      [
        '',
        'Runs these steps in order, each a child call reading its --json record:',
        ...Object.values(STEP_VERBS).map((verb) => `  canon ${verb.join(' ')}`),
        '',
        'The archive and the member retirement run once per pull request',
        'number the merge brought in. Lines go to stderr, and an ordinary merge',
        'prints nothing.',
        '',
        'The member retirement and the reclaim run from the working directory',
        'with no root, so a pull inside a linked worktree never removes the',
        'worktree it stands in.',
        '',
        'Environment:',
        '  CANON_SKIP_RECLAIM=1        skip the member retirement and the reclaim',
        '  CANON_SKIP_UPGRADE=1        skip the CLI reinstall',
        '  CANON_SKIP_PLUGIN_UPDATE=1  skip the plugin update',
        '',
        'Exit codes:',
        '  0  always, since a hook failing aborts nothing useful',
        '',
        'Examples:',
        '  canon hooks post-merge',
        '  CANON_SKIP_UPGRADE=1 canon hooks post-merge --root "$root"',
        '',
      ].join('\n'),
    )
    .action(async (opts: PostMergeOptions) => {
      const cwd = process.cwd()
      await runPostMerge({
        root: opts.root ?? (await mainWorktreeRoot()),
        cwd,
        subjects: await readMergedSubjects(cwd),
        env: process.env,
        run: runCanon,
        write: (text) => process.stderr.write(text),
      })
      process.exitCode = 0
    })

  hooks
    .command('pre-commit')
    .description(
      'Refuse a commit that takes a staged rule or skill past a counted limit',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Write the result as a record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Reads the staged copy of each project rule and SKILL.md, whoever wrote',
        'it, and compares it with the HEAD copy:',
        '  rule   the shape limits canon gov audit counts',
        '  skill  a name matching its folder, and a description inside its limit',
        '',
        'A file already past a limit passes unless the commit adds a finding or',
        'raises a count. Rules under .claude/rules/canon/ are synced and never',
        'judged. A merge, rebase, cherry-pick, or revert in progress is skipped.',
        '',
        'The findings go to stderr, and a commit staging no rule or skill prints',
        'nothing. --json adds a record of "ok" and "refused", each entry holding',
        '"file", the owning "skill", and "findings", with "skipped" naming the',
        'operation on a skip. A failed read carries "reason" and no "ok".',
        '',
        'Exit codes:',
        '  0  nothing staged got worse, or the check was skipped',
        '  1  git could not read the staged files, so nothing was checked',
        '  2  the commit is refused',
        '',
        'Examples:',
        '  canon hooks pre-commit',
        '  canon hooks pre-commit --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: PreCommitOptions) => {
      const check = await checkStaged(process.cwd())
      writeRecord(opts.json, check)
      if (check.message !== undefined) {
        process.stderr.write(`${check.message}\n`)
      }
      if ('reason' in check) process.exitCode = 1
      else process.exitCode = check.ok ? 0 : 2
    })

  hooks
    .command('reply-links')
    .description(
      'Check that every markdown link in a reply on stdin names a file on disk',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--root <path>',
      'Root a relative link resolves against, default the main worktree root',
    )
    .option('--json', 'Write the findings as a record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Reads the reply from stdin and resolves each link target on disk.',
        'Placeholders, globs, URLs, anchors, and links inside code are skipped.',
        'A :42 or #L42 tail is stripped before the check.',
        '',
        'Missing paths go to stderr, and --json adds a record on stdout.',
        '',
        'Exit codes:',
        '  0  every link resolves, or the reply holds none',
        '  1  at least one link names nothing on disk, or stdin is a terminal',
        '',
        'Examples:',
        '  printf "%s" "$reply" | canon hooks reply-links',
        '  canon hooks reply-links --json < reply.md',
        '',
      ].join('\n'),
    )
    .action(async (opts: ReplyLinksOptions) => {
      if (process.stdin.isTTY) {
        process.stderr.write('Pipe the reply on stdin.\n')
        process.exitCode = 1
        return
      }

      const found = findMissingReplyLinks(
        readFileSync(0, 'utf8'),
        opts.root ?? (await mainWorktreeRoot()),
        existsSync,
      )
      if (opts.json) {
        process.stdout.write(
          `${JSON.stringify({
            message: found.length > 0 ? formatMissing(found) : undefined,
            missing: found,
            ok: found.length === 0,
          })}\n`,
        )
      }
      if (found.length > 0) process.stderr.write(`${formatMissing(found)}\n`)
      process.exitCode = found.length > 0 ? 1 : 0
    })

  hooks
    .command('reply-check')
    .description(
      'Check the final reply in a Stop payload on stdin for unnamed writes, missing links, bare session ids, and pasted launch prompts',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option(
      '--root <path>',
      'Root a relative link resolves against, default the main worktree root',
    )
    .option('--json', 'Write the result as a record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Reads a Claude Code Stop payload from stdin and runs four checks on its',
        'last_assistant_message:',
        '  unnamed-write  a path the turn wrote or edited, read from the transcript',
        '                 from the first line stamped with prompt_id, is absent',
        '                 from the reply. A path under .claude/worktrees/ must',
        '                 appear whole, and so must one in the linked worktree',
        '                 the payload cwd sits in, and two paths sharing a',
        '                 basename.',
        '                 Any other path passes on its basename. A path under',
        '                 a .canon/tmp/ folder is skipped, and so is one outside',
        '                 both the main worktree root and the working tree the',
        '                 payload cwd belongs to.',
        '  missing-link   a markdown link names nothing on disk, as reply-links',
        '                 checks it',
        '  bare-session   an 8-character id prefix of a live session appears',
        "                 without the session's name. The roster is read only",
        '                 when the reply holds such a token.',
        '  launch-prompt  a fenced block names a controller by its full session',
        '                 id, in a reply from a session the roster names',
        '                 orchestrator something. The payload session_id says',
        '                 which session replied, and without one this passes.',
        '',
        'A payload for another event, or with stop_hook_active true, passes',
        'without a check, so the block fires once.',
        '',
        'The record is { ok, findings, message }, with ok true when findings is',
        'empty. "unchecked" lists a check that could not run, being "sessions"',
        'or "launch-prompt" when the roster could not be read. A refusal carries',
        '"reason" and no "ok", being "tty" with no payload piped or "unparsed"',
        'when the payload is not a JSON object.',
        '',
        'Exit codes:',
        '  0  every check ran and found nothing',
        '  1  a finding, a check left unchecked, or a refusal',
        '',
        'Examples:',
        '  canon hooks reply-check --json < payload.json',
        '',
      ].join('\n'),
    )
    .action(async (opts: ReplyLinksOptions) => {
      if (process.stdin.isTTY) {
        const message = 'Pipe a Stop payload on stdin.'
        process.stderr.write(`${message}\n`)
        writeRecord(opts.json, { reason: 'tty', message })
        process.exitCode = 1
        return
      }

      const payload = parseStopPayload(readFileSync(0, 'utf8'))
      if (payload === undefined) {
        const message = 'The payload on stdin is not a JSON object.'
        process.stderr.write(`${message}\n`)
        writeRecord(opts.json, { reason: 'unparsed', message })
        process.exitCode = 1
        return
      }
      if (payload.event !== 'Stop' || payload.active) {
        writeRecord(opts.json, { ok: true, findings: [] })
        process.exitCode = 0
        return
      }

      const check = await checkStopPayload(
        payload,
        opts.root ?? (await mainWorktreeRoot()),
      )

      writeRecord(opts.json, check)
      if (check.message !== undefined) {
        process.stderr.write(`${check.message}\n`)
      }
      process.exitCode = check.ok && check.unchecked === undefined ? 0 : 1
    })

  hooks
    .command('plan-guard')
    .description(
      'Judge a PreToolUse payload on stdin that writes a plan under .canon/plans/',
    )
    .helpOption('-h, --help', 'Show this help message')
    .addHelpText(
      'after',
      [
        '',
        'Reads one Claude Code PreToolUse payload from stdin. A new plan passes',
        'only on an unspent canon:plan-change invocation in the transcript, or an',
        'auto-ship launch naming its path. An invocation naming new plans passes',
        'each plan it names and no other. One naming none passes one new plan, and',
        'so does one naming only plans already there, which it cites as context. A',
        'write onto a plan another session licensed passes once this session has',
        'read it since.',
        '',
        'Each decision is logged under .canon/tmp/hooks/plan-guard/ at the main',
        'worktree root, resolved from the payload cwd. A refusal waits one second',
        'and reads the transcript again before it stands.',
        '',
        'Exit codes:',
        '  0  the write passes, or the guard has nothing to read it by',
        '  1  stdin is a terminal or the payload did not parse',
        '  2  the write is refused, with the reason on stderr',
        '',
        'Examples:',
        '  printf "%s" "$payload" | canon hooks plan-guard',
        '',
      ].join('\n'),
    )
    .action(async () => {
      if (process.stdin.isTTY) {
        process.stderr.write(
          'Pipe a Claude Code PreToolUse payload on stdin.\n',
        )
        process.exitCode = 1
        return
      }

      let payload: unknown
      try {
        payload = JSON.parse(readFileSync(0, 'utf8'))
      } catch {
        process.stderr.write(
          'Plan guard: the payload did not parse, so the write was not judged.\n',
        )
        process.exitCode = 1
        return
      }

      const verdict = await judgePlanPayload(payload)
      if (verdict.message) process.stderr.write(`${verdict.message}\n`)
      process.exitCode = verdict.code
    })

  hooks
    .command('check')
    .description('Judge a Claude Code hook payload on stdin by one named check')
    .argument('<name>', `One of ${Object.keys(CHECKS).sort().join(', ')}`)
    .helpOption('-h, --help', 'Show this help message')
    .addHelpText(
      'after',
      [
        '',
        'The canon plugin runs each check through this verb. A name is the one',
        'the project script .claude/hooks/<name>.sh carries, and a check the',
        'project declined with `canon claude decline` gives no output.',
        '',
        'The answer follows the hook protocol. A note is one JSON object on',
        'stdout, and every other line goes to stderr. The project is',
        'CLAUDE_PROJECT_DIR, or the working directory without it.',
        '',
        'Exit codes:',
        '  0  the check passed, left a note, or was declined',
        '  1  nothing was judged, being an unknown name, a terminal on stdin, a',
        '     payload that did not parse, or an input the check could not read',
        '  2  the call is refused, with the reason on stderr',
        '',
        'Examples:',
        '  printf "%s" "$payload" | canon hooks check plan-guard',
        '',
      ].join('\n'),
    )
    .action(async (name: string) => {
      if (process.stdin.isTTY) {
        process.stderr.write('Pipe a Claude Code hook payload on stdin.\n')
        process.exitCode = 1
        return
      }

      const output = await runCheck(name, readFileSync(0, 'utf8'), {
        canon: runCanonOnPath,
        checks: CHECKS,
        project: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
      })
      process.stdout.write(output.stdout)
      process.stderr.write(output.stderr)
      process.exitCode = output.code
    })
}
