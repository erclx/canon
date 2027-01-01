import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import type { Command } from 'commander'
import { checkClaim, type ClaimReport } from '@/sessions/claim'
import {
  callerIdentity,
  confidenceOf,
  repositoryOf,
  type ResolvedSession,
  resolveSessions,
  type SelfReport,
  type SessionReport,
  selfOf,
  sessionOf,
} from '@/sessions/resolve'
import { contextTokens, runsAt, type RunsAt } from '@/sessions/context'
import { nearestExisting } from '@/sessions/find'
import {
  launchCwd,
  type OperatorTurn,
  readSaid,
  type SaidUnread,
} from '@/sessions/said'
import { readStop, type StopReading, stopFromTail } from '@/sessions/stop'
import { readSessionTail } from '@/sessions/tail'
import { locateTranscript } from '@/sessions/transcript'
import { machineListenerReader } from '@/listeners/machine'
import { type StopReport, stopListeners } from '@/listeners/stop'
import {
  clientEffects,
  idleThresholdMs,
  planFinishedReap,
  planTaskReap,
  type ReapPlan,
  type ReapRow,
  readTaskSessions,
  reapTargets,
  type RosterRow,
} from '@/sessions/reap'
import {
  type Behind,
  exportSession,
  importSession,
} from '@/sessions/transfer/bundle'
import {
  intro,
  logInfo,
  logStep,
  logWarn,
  outro,
  pipeOutput,
  plural,
} from '@/cli/ui'
import { listWorktrees, mainWorktreeRoot } from '@/git/worktree'
import { gitTrunkReader } from '@/tasks/trunk'
import { registerRead } from '@/commands/sessions/read'
import { registerReopen } from '@/commands/sessions/reopen'
import { openPullOf } from '@/commands/pr/list'
import { gh, readPages, waitSleep } from '@/commands/pr/pull'
import { listPrompts } from '@/dispatch/prompts'
import { baseBranch, mainRootOf, readBaseRef } from '@/pr/poll/run'
import {
  INTERVAL_S,
  pullLines,
  queuedWorkers,
  type QueuedWorker,
  type Read,
  runWatch,
  STALL_THRESHOLD_S,
  type WatchReads,
  type Worker,
  workersOf,
} from '@/sessions/watch'

interface ListCommandOptions {
  readonly json?: boolean
  readonly branch?: string
  readonly repository?: string
  readonly self?: boolean
  readonly session?: string
  readonly stopped?: boolean
}

interface SaidCommandOptions {
  readonly json?: boolean
}

type ListedSession = ResolvedSession &
  StopReading &
  RunsAt & { readonly contextTokens: number | null }

const REASONS: Record<string, string> = {
  'not-a-repository': 'working outside any git repository',
  'detached-head': 'detached HEAD, so the worktree holds no branch name',
  'git-unavailable': 'git is not on the path, so nothing could be read',
}

export function register(program: Command): void {
  const sessions = program
    .command('sessions')
    .description(
      'Resolve live peer sessions to the worktree and branch each holds',
    )
    .helpOption('-h, --help', 'Show this help message')

  sessions
    .command('list')
    .description(
      'Report every live session with its working directory and branch',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--branch <name>',
      'Report only the sessions holding this branch in this repository',
    )
    .option(
      '--repository <path>',
      'Answer about this project rather than the working one',
    )
    .option(
      '--self',
      "Report the caller's own row, and refuse where the roster holds none",
    )
    .option(
      '--session <id>',
      'Report the row carrying this full sessionId, and refuse where none does',
    )
    .option('--stopped', 'Report only the sessions a usage limit stopped')
    .addHelpText(
      'after',
      [
        '',
        'Refusals, read off `reason`:',
        '  no-registry       no session registry exists, so nothing was read and',
        '                    the roster is not empty',
        '  no-repository     `--branch` resolved no repository. Run inside one or',
        '                    pass `--repository`',
        '  no-self-identity  `--self` found nothing to name this session with',
        '  no-self-row       `--self` found no roster row for this session',
        '  no-session-row    `--session` matched no live row by its full id',
        '',
        'Exit codes:',
        '  0  the roster was read',
        '  1  refused, with the reason on stderr',
        '',
        '--branch scopes the match to one repository, since a branch name',
        'identifies a branch there and nothing across a machine. That is the',
        'repository the command runs in unless --repository names another.',
        'A bare run reports every repository and carries the repository field,',
        'so a caller filtering by hand has something that identifies one.',
        '',
        '--repository moves every reading to the project at that path, the',
        'session match and the worktree and ref reads alike. The roster is',
        'machine-wide already, so this is what lets a dispatcher in one project',
        'see a branch a live session holds in another rather than reading it as',
        'unclaimed and sending a second session onto it.',
        '',
        'With --branch, the JSON also carries "worktree" (the path of any',
        'worktree already checked out to it, or null), "refs" (the refs that',
        'already name it, local head and origin remote-tracking alike), and',
        '"claimed" (true when a worktree, a live session, or an existing ref',
        'holds it). A dispatcher reads "claimed" rather than composing the',
        'three fields itself, since each alone misses a real claim: a worktree',
        'can outlive the session that made it, a session can hold a branch',
        'before a worktree exists for it, and a branch behind a merged pull',
        'request has neither while still being taken.',
        '',
        '"sessionsReadable" is false when the session roster could not be read',
        'and "refsReadable" is false when the ref read failed. Either one',
        'leaves "claimed" covering the readings around it alone. Treat that',
        'case as unverified rather than as a clean "false".',
        '',
        'The ref read sees the remote at whatever the last fetch left, so a',
        'branch pushed from another machine since then reads absent here.',
        '',
        'The match can return more than one session. Read the count rather than',
        'the first row, since two sessions can hold one branch.',
        '',
        "--self narrows the report to the caller's own row, which is what a",
        'dispatcher reads to learn the sessionId it carries into a launch. It',
        'joins on CLAUDE_CODE_SESSION_ID first, falls back to CLAUDE_PID, and',
        'falls back again to the pid the messaging socket path spells. It never',
        'reads CLAUDE_CODE_HOST_SESSION_ID, which holds a value from another',
        'namespace that matches no row.',
        '',
        'It refuses with reason "no-self-identity" when the environment states',
        'none of the three, and "no-self-row" when it states one and no live',
        'row carries it. The second is the ordinary answer for a session',
        'driving from Remote Control, which is addressable on the message',
        'channel and holds no local process record for the roster to report.',
        '',
        '--session narrows the report to the row carrying that sessionId, which',
        'is what a sender reads to turn an id into a name. The id is matched',
        'whole, so a prefix is refused with reason "no-session-row" rather than',
        'matched to the nearest row. That refusal carries "foreignDead", since a',
        'count above zero means the session may be live and unread here. Every',
        'other field reads the roster as a bare run does, and --branch, --self,',
        'and --stopped narrow beside it.',
        '',
        'Each session writes its own working directory beside its own name, so a',
        'name from a session listing joins to a branch by an exact match rather',
        'than by ordering the roster on start time.',
        '',
        'The confidence field says how the liveness of a row was decided.',
        '"confirmed" matched the running process against the start time the',
        'record stamped, and reads "via": "pid". "unverified" means only that the',
        'pid answers, which cannot rule out a pid handed to an unrelated',
        'process, so a roster reported that way is a candidate list rather than',
        'an identity. Where the start time cannot be read, a row whose messaging',
        'socket accepts a connection is confirmed instead and reads "via":',
        '"listener". The probe connects and closes without writing. Each row',
        'carries its own "confidence", and the top-level field is the weakest of',
        'the rows listed, so --branch is not weakened by a row it dropped.',
        '',
        'A reader in another pid namespace, such as a sandboxed shell, cannot',
        'see the pid of a record stamped elsewhere. That row is judged on its',
        'messaging socket instead: it stays on the roster as "unverified" with',
        '"via": "socket", since a crashed session leaves its socket behind. A',
        'foreign record whose socket accepts a connection is confirmed as',
        '"listener". One whose socket is gone is left off the roster and',
        'counted in "foreignDead", so an empty roster beside a count above zero',
        'is one this reader could not check, not one whose sessions ended.',
        'A foreign record is out of that count when it carries the machine id',
        'of this reader and every stamp on it predates the last boot, since no',
        'process outlives a reboot.',
        '',
        'The JSON record also carries "statusUpdatedAt" (the stamp the client',
        'wrote beside "status", or null where its record carries none) and',
        '"statusDwellMs" (the elapsed milliseconds since that stamp, falling',
        'back to the coarser "updatedAt" where the narrower one is absent,',
        'computed at read time and clamped at zero against clock skew). The',
        'framed listing renders the same dwell beside the status, at the',
        'coarsest unit that keeps it a whole number.',
        '',
        'Each row also carries "stopped" and "stopResets", read from the tail of',
        'the session transcript. "stopped" is "usage-limit" when the last',
        'assistant entry is a limit stop, passing over a synthetic entry with no',
        'error, such as the one a client restart writes. "stopResets" holds the',
        'text the client wrote after "resets", or null when it wrote none.',
        '"stopped" is "unknown" when the transcript could not be read or a',
        'limit-worded entry has another shape, so the row may be stopped, and',
        'null otherwise. A "busy" row reads',
        'null, since a turn is running.',
        '',
        'Each row also carries "contextTokens", the tokens its last assistant',
        'turn held in context, read from the same tail. It sums the input,',
        'cache read, and cache creation counts of the last entry a model wrote,',
        'passing over a subagent entry, a synthetic one, and an API error. A',
        'compaction no turn has followed reads the tokens it kept. It is null',
        'when the transcript could not be read, holds no such entry in its last',
        '1 MiB, or the entry lacks a count, and a "busy" row carries a count',
        'too. The framed listing does not print it.',
        '',
        'Each row also carries "model" and "effort", what the last reply a model',
        'wrote ran at, read from the same tail past the same entries and past a',
        'compaction. A change made partway shows from the next reply. Claude Code',
        'documents neither field, so each is null when that reply lacks it, and',
        'both are null before the first reply or when the transcript could not be',
        'read. The framed listing prints each on the row when it is known.',
        '',
        '--stopped keeps the "usage-limit" rows after --branch, --self,',
        'and --session apply.',
        'It drops "unknown" rows, and "stopsUnread" counts them before it does,',
        'so a count above zero means a row here may be stopped and is not listed.',
        '"foreignDead" above zero leaves the same doubt about a session this',
        'reader could not check, and an empty result says so on stderr.',
        'An empty result exits 0. "claimed" still reads the whole roster.',
        '',
        'Examples:',
        '  canon sessions list',
        '  canon sessions list --json',
        '  canon sessions list --branch feat/parser --json',
        '  canon sessions list --branch chore/agents --repository ../birch --json',
        '  canon sessions list --self --json',
        '  canon sessions list --session <sessionId> --json',
        '  canon sessions list --stopped --json',
        '',
      ].join('\n'),
    )
    .action(async (opts: ListCommandOptions) => {
      process.exitCode = await runList(opts)
    })

  sessions
    .command('watch')
    .description(
      'Print worker, pull request, and hand-launch transitions as they happen',
    )
    .helpOption('-h, --help', 'Show this help message')
    .addHelpText(
      'after',
      [
        '',
        `Passes every ${INTERVAL_S} seconds until killed, reading the open pull`,
        'requests, the session roster, and the hand-launch queue in this',
        'process, and prints one line per transition. It writes nothing.',
        '',
        'Lines, each opening on a token the orchestrator routes on:',
        '  PR-OPEN #<n> <branch> <title>         a pull request opened',
        '  WORKER <name> <branch> <status> <ms>  a worker changed status',
        '  WORKER-GONE <name>                    a worker left the roster',
        `  WORKER-STOPPED <name> <branch> <s>s   a worker waited past ${STALL_THRESHOLD_S}s`,
        '  WORKER-UNMEASURABLE <name> <branch>   a waiting worker carries no dwell',
        '  LAUNCHED <label> -> <name> [<id>]     a queued worker row took a session',
        '',
        'A WORKER line separates its four fields after the token with tabs,',
        'since a session name can carry spaces. Every other line uses spaces.',
        '',
        'The first pass prints nothing, since it sets the baseline. A failed',
        'read prints a `watch:` line and keeps the last good reading, so the',
        'loop never exits on one. A worker is any session in this repository',
        'holding a branch other than the base branch.',
        '',
        'It never exits on its own, so run it in the background.',
        '',
        'Exit codes:',
        '  1  not inside a git repository, so nothing is watched',
        '',
        'Examples:',
        '  canon sessions watch',
        '',
      ].join('\n'),
    )
    .action(async () => {
      process.exitCode = await runWatchCommand()
    })

  sessions
    .command('said')
    .description(
      "Find the operator's own words in a session's log, with what each turn answered",
    )
    .helpOption('-h, --help', 'Show this help message')
    .argument('<id>', 'The sessionId whose log to read, live or ended')
    .argument(
      '<words>',
      'The words to find, quoted as one argument, or - to read them on stdin',
    )
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Reads a turn the operator typed, a message they sent mid-turn, and an',
        'answer they picked. It matches the words as an exact quote, ignoring',
        'case and spacing, and never inside a longer word, a pasted block, or',
        'a shell command the operator ran.',
        "A session's first human turn is skipped, since a launch writes it.",
        '',
        'Pass - and a quoted heredoc for words another session relayed, since a',
        'shell expands a backtick or a $ inside double quotes.',
        '',
        'States, read off "state":',
        '  matched  "turns" holds each turn and "later" every turn after the newest',
        "           one that is or may be the operator's, both newest first",
        '  none     the log was read, and no operator turn holds the words',
        '  unread   the log settles nothing, so never read it as "none", and take the',
        '           next step "message" ends on',
        '  refused  nothing was read, with the reason in the record',
        '',
        'Each turn carries "at", "route" (typed, mid-turn, or picked, and in',
        '"later" also unknown, where the log names no sender), "text"',
        '(the whole turn), and "answered" (what the operator was replying to,',
        'or null where the log cannot say).',
        '',
        'Unread reasons: "read-failed", "no-mark" (no entry says a person sent',
        'it), "unmarked" (the newest entry holding the words does not say who',
        'sent it), "slash-command" (the newest is a command, whose arguments may',
        'be a brief), and "broken-entry" (an entry did not parse).',
        'Refusal reasons: "not-found", "bad-input" (no words), "no-repository"',
        '(one side resolves none), and "other-repository" (the session',
        'launched in another project).',
        '',
        'Exit codes:',
        '  0  the log was read, whether or not a turn matched',
        '  1  unread or refused, with the reason on stderr and in the record',
        '',
        'Examples:',
        '  canon sessions said <id> "ship the parser row"',
        '  canon sessions said <id> "ship the parser row" --json',
        "  canon sessions said <id> - --json <<'WORDS'",
        '  ship the parser row',
        '  WORDS',
        '',
      ].join('\n'),
    )
    .action(async (id: string, words: string, opts: SaidCommandOptions) => {
      process.exitCode = await runSaid(id, words, opts)
    })

  registerRead(sessions)
  registerReopen(sessions)

  sessions
    .command('export')
    .description(
      'Pack a session transcript, its side folder, and a manifest into one local bundle',
    )
    .helpOption('-h, --help', 'Show this help message')
    .argument('<id>', 'The sessionId to export')
    .option(
      '--out <path>',
      'Write the bundle here rather than under .canon/tmp/session-export/',
    )
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  the bundle was written',
        '  1  refused, with the reason on stderr and in the record',
        '',
        'The bundle is a gzip tarball on local disk and is never uploaded. It',
        'holds whatever tool output passed through the session, so treat it as',
        'private. Export runs no skill: write and push a handoff first where one',
        'is wanted, and the manifest reports whether one was found and pushed.',
        '',
        'Refusal reasons: "not-found" (no transcript carries the id) and',
        '"no-archive" (this Bun has no Bun.Archive).',
        '',
        'Examples:',
        '  canon sessions export <id>',
        '  canon sessions export <id> --out ~/session.tar.gz --json',
        '',
      ].join('\n'),
    )
    .action(async (id: string, opts: ExportCommandOptions) => {
      process.exitCode = await runExport(id, opts)
    })

  sessions
    .command('import')
    .description(
      'Place an exported session under this machine so claude can resume it',
    )
    .helpOption('-h, --help', 'Show this help message')
    .argument('<bundle>', 'The bundle an export wrote')
    .option(
      '--root <path>',
      'The repository to resume in. Defaults to the main worktree',
    )
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Exit codes:',
        '  0  the session was placed, with any lag reported in "behind"',
        '  1  refused, with the reason on stderr and in the record',
        '',
        'Refusal reasons: "not-a-bundle", "other-repository" (the origin',
        'differs), "exists" (the transcript or side folder is already there),',
        '"live-here" (the id is live on this machine), "write-failed" (a',
        'write failed partway), and "no-archive". A failure partway removes',
        'every file this run placed, and names any it could not remove.',
        '',
        '"behind" lists "repository-behind" when this checkout lacks the',
        'exported HEAD, and "records-behind" when the records history lacks',
        'the exported records commit, which canon records pull brings.',
        '',
        'Examples:',
        '  canon sessions import session.tar.gz',
        '  canon sessions import session.tar.gz --root ~/repos/canon --json',
        '',
      ].join('\n'),
    )
    .action(async (bundle: string, opts: ImportCommandOptions) => {
      process.exitCode = await runImport(bundle, opts)
    })

  sessions
    .command('reap')
    .description(
      'Stop the background sessions a task recorded, or every finished one, once their work ends',
    )
    .helpOption('-h, --help', 'Show this help message')
    .argument('[task]', 'The task stem whose Sessions: line names the targets')
    .option(
      '--finished',
      'Reap every finished background session in this repository instead',
    )
    .option(
      '--remove',
      'Remove each session and its worktree rather than stop it',
    )
    .option('--dry-run', 'Report what would be reaped and run nothing')
    .option('--write', 'Act on the --finished form, which refuses without it')
    .option(
      '--keep <sessionId>',
      'Leave this session alone (repeatable)',
      (value: string, previous: string[]) => [...previous, value],
      [] as string[],
    )
    .option(
      '--idle-minutes <n>',
      "How long a status must hold: a live task's held shell (default: 65), or with --finished an idle session no task records (default: 60)",
    )
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        "The task form reads one task's Sessions: line, live or archived, and",
        'matches each entry to the roster by its full sessionId. No name or',
        'prefix ever selects a session. Run it after a merge or a landed plan.',
        'A session on a live task holding a background shell past',
        '--idle-minutes reads as finished, and 0 turns that reading off.',
        '',
        'The --finished form reads every background session in this repository',
        'and takes one recorded on archived or declined tasks alone, or one no',
        'task records that has sat idle past --idle-minutes. It refuses without',
        '--write or --dry-run, since it reaches sessions nobody named.',
        '',
        'Each act passes the client the short id `claude agents` lists beside',
        'the sessionId, read at reap time, since its stop and rm refuse the',
        'full one. A target the client does not list is never acted on.',
        '',
        'Every reap also ends the listeners, such as a preview server, inside',
        "each reaped session's linked worktree under .claude/worktrees/. A stop",
        'ends them once the roster drops the session, and --remove ends them',
        'ahead of the removal. The main checkout, a sibling worktree, and a',
        'worktree another live session still holds are never signaled. The',
        'record\'s "listeners" names each path, pid, and port ended, reads',
        '"unread" where the machine cannot list sockets, and is null where no',
        'target had a worktree to end. The worktree and its branch stay.',
        '',
        'Skips, read off each row\'s "reason":',
        '  caller       the session running this command',
        '  kept         named by --keep, such as a planner held for reuse',
        '  interactive  not a background session, so a person is in it',
        '  controller   an orchestrator, the controller of its wave',
        '  talk         a name carrying -talk, which waits on the operator',
        '  busy         a status other than idle or waiting, named in "detail".',
        '               A held background shell counts as finished only on',
        "               archived or declined work, for a planned task's planner,",
        '               or past --idle-minutes on the live task named',
        '  usage-limit  stopped at a usage limit, which the operator resumes',
        '  open-task    a live task also records it, named in "detail"',
        '  recent       --finished only: no task records it and it has not sat',
        '               idle past the threshold, or its dwell is unmeasured',
        '',
        'Stops of a session its status alone read as unfinished, read off the',
        'same "reason":',
        "  merged       the task's recorded pull request landed on the trunk this",
        '               clone holds, so any status is taken, a busy reviewer',
        '               included',
        '  planned      a planner- session holding no branch, on a task whose',
        '               Plan: line links a plan, taken on a held shell',
        '  shell-dwell  a held shell on the live task named, with a dwell past',
        '               --idle-minutes, so a command it still waits on ends.',
        '               Time the machine slept counts toward that dwell',
        '',
        'Outcomes, read off each row\'s "outcome":',
        '  stopped, removed            the client ran and the roster dropped it',
        '  would-stop, would-remove    --dry-run, so nothing ran',
        '  skipped                     left alone, with a reason',
        '  gone                        recorded, and no longer on the roster',
        '  failed                      still on the roster after the client ran,',
        '                              with its output in "detail", or one the',
        '                              client does not list, with nothing run',
        '',
        "Each outcome is read off the roster after the client's stop or rm",
        "rather than off its exit, since the client's own report is unreliable.",
        '',
        'Refusals, read off `reason`: "no-registry", "no-task", "no-repository",',
        '"needs-write", and "bad-input".',
        '',
        'Exit codes:',
        '  0  the reap ran and no row failed',
        '  1  refused, or a row reads failed',
        '',
        'Examples:',
        '  canon sessions reap parser-rewrite --json',
        '  canon sessions reap parser-rewrite --dry-run',
        '  canon sessions reap --finished --dry-run --json',
        '  canon sessions reap --finished --remove --write --json',
        '',
      ].join('\n'),
    )
    .action(async (task: string | undefined, opts: ReapCommandOptions) => {
      process.exitCode = await runReap(task, opts)
    })
}

interface ReapCommandOptions {
  readonly finished?: boolean
  readonly remove?: boolean
  readonly dryRun?: boolean
  readonly write?: boolean
  readonly keep: string[]
  readonly idleMinutes?: string
  readonly json?: boolean
}

type ReapRefusal =
  | 'no-registry'
  | 'no-task'
  | 'no-repository'
  | 'needs-write'
  | 'bad-input'

function refuseReap(
  json: boolean | undefined,
  reason: ReapRefusal,
  message: string,
): number {
  intro('canon sessions reap')
  logStep('Refused')
  logWarn(message)
  outro()
  writeRecord(json, { ok: false, reason, message, sessions: [] })
  return 1
}

async function liveIds(): Promise<ReadonlySet<string>> {
  const report = await resolveSessions()
  if (report.kind === 'absent') return new Set()
  return new Set(
    report.sessions.flatMap((session) =>
      session.sessionId === null ? [] : [session.sessionId],
    ),
  )
}

async function runReap(
  task: string | undefined,
  opts: ReapCommandOptions,
): Promise<number> {
  const idleMinutes =
    opts.idleMinutes === undefined ? undefined : Number(opts.idleMinutes)
  if ((task === undefined) === !opts.finished) {
    return refuseReap(
      opts.json,
      'bad-input',
      'Name a task stem or pass --finished, and not both.',
    )
  }
  if (
    idleMinutes !== undefined &&
    (!Number.isFinite(idleMinutes) || idleMinutes < 0)
  ) {
    return refuseReap(
      opts.json,
      'bad-input',
      `--idle-minutes takes a number of minutes, and ${opts.idleMinutes} is not one.`,
    )
  }
  if (opts.finished && !opts.write && !opts.dryRun) {
    return refuseReap(
      opts.json,
      'needs-write',
      'The --finished form reaches sessions no task named, so it acts only under --write. Pass --dry-run to read the list first.',
    )
  }

  const report = await resolveSessions()
  if (report.kind === 'absent') {
    return refuseReap(
      opts.json,
      'no-registry',
      `No session registry at ${report.dir}. Nothing was read, so nothing was reaped.`,
    )
  }

  const root = await mainWorktreeRoot()
  const named = task === undefined ? null : basename(task).replace(/\.md$/, '')
  const tasks = await readTaskSessions(
    root,
    named === null ? undefined : { stem: named, trunk: gitTrunkReader(root) },
  )
  const own = selfOf(report.sessions, callerIdentity())
  const guards = {
    self:
      own.kind === 'unresolved'
        ? own.identity.sessionId
        : own.session.sessionId,
    keep: opts.keep,
  }
  const roster: RosterRow[] = report.sessions.map((session) => ({
    ...session,
    stopped: session.kind === 'bg' ? readStop(session).stopped : null,
  }))

  let plan: ReapPlan
  let stem: string | null = null
  if (task !== undefined) {
    stem = basename(task).replace(/\.md$/, '')
    const found = tasks.find((entry) => entry.stem === stem)
    if (found === undefined) {
      return refuseReap(
        opts.json,
        'no-task',
        `No task ${stem} on the board, in the archive, or among the declined at ${root}.`,
      )
    }
    plan = planTaskReap(
      found,
      roster,
      tasks,
      guards,
      idleThresholdMs('task', idleMinutes),
    )
  } else {
    const repository = await repositoryOf(process.cwd())
    if (repository === null) {
      return refuseReap(
        opts.json,
        'no-repository',
        `--finished is scoped to one repository, and none resolved at ${process.cwd()}.`,
      )
    }
    plan = planFinishedReap(
      roster,
      tasks,
      guards,
      repository,
      idleThresholdMs('finished', idleMinutes),
    )
  }

  const reader = machineListenerReader()
  const acted = await reapTargets(
    plan.targets,
    roster,
    opts.remove === true,
    opts.dryRun === true,
    {
      ...clientEffects(),
      live: liveIds,
      pause: (ms) => new Promise((done) => setTimeout(done, ms)),
      stop: (paths, dryRun) => stopListeners(paths, { reader, dryRun }),
    },
  )
  const rows: readonly ReapRow[] = [...acted.sessions, ...plan.settled]

  intro('canon sessions reap')
  logStep(stem === null ? 'Finished sessions' : `Task ${stem}`)
  if (rows.length === 0) logInfo('No session to reap.')
  for (const row of rows) {
    const why = row.reason
      ? ` (${row.reason}${row.detail ? `: ${row.detail}` : ''})`
      : ''
    const line = `${row.name}  ${row.outcome}${why}`
    if (row.outcome === 'failed') logWarn(`${line}: ${row.detail ?? ''}`)
    else logInfo(line)
  }
  if (acted.listeners !== null) {
    reportListeners(acted.listeners, opts.dryRun === true)
  }
  outro()

  const failed = rows.some((row) => row.outcome === 'failed')
  writeRecord(opts.json, {
    ok: !failed,
    form: stem === null ? 'finished' : 'task',
    task: stem,
    action: opts.remove ? 'remove' : 'stop',
    dryRun: opts.dryRun === true,
    sessions: rows,
    listeners: acted.listeners,
  })
  return failed ? 1 : 0
}

function reportListeners(report: StopReport, dryRun: boolean): void {
  logStep('Listeners')
  if (report.kind === 'unread') {
    logWarn(
      'This machine offers neither lsof nor /proc, so no listener was read and none was ended.',
    )
    return
  }
  if (report.stopped.length === 0) logInfo('No listener in a reaped worktree.')
  const verb = dryRun ? 'Would end' : 'Ended'
  for (const { path, pids, ports } of report.stopped) {
    logInfo(
      `${verb} pid ${pids.join(', ')} on port ${ports.join(', ')} in ${path}`,
    )
  }
}

interface ExportCommandOptions {
  readonly out?: string
  readonly json?: boolean
}

interface ImportCommandOptions {
  readonly root?: string
  readonly json?: boolean
}

/**
 * Whether a session id is live in the local roster. An unreadable roster
 * answers false, since the roster is advisory here and the manifest says so.
 */
async function isLiveHere(id: string): Promise<boolean> {
  const report = await resolveSessions()
  return (
    report.kind === 'resolved' &&
    report.sessions.some((session) => session.sessionId === id)
  )
}

function writeRecord(json: boolean | undefined, record: object): void {
  if (json) process.stdout.write(`${JSON.stringify(record)}\n`)
}

/** Each ends on the next step, since a session reads it to know what to do. */
const UNREAD_MESSAGES: Record<SaidUnread, string> = {
  'read-failed': 'The log could not be opened. Ask the operator once.',
  'no-mark':
    'No entry in the log says a person sent it, so its format may have changed. Ask the operator once.',
  unmarked:
    'The newest entry holding the words does not say who sent it, so its format may have changed. Ask the operator once.',
  'slash-command':
    'The newest entry holding the words is a slash command, whose arguments may be a brief another session wrote. Ask the operator once.',
  'broken-entry':
    'An entry in the log did not parse and may hold the words. A live session is often mid-write, so run it again. If it reads the same, ask the operator once.',
}

type SaidPlace =
  | { readonly ok: true; readonly transcript: string }
  | { readonly ok: false; readonly reason: string; readonly message: string }

/** Finds the log, and refuses one whose session launched in another project. */
async function placeSaid(id: string, words: string): Promise<SaidPlace> {
  if (words.trim() === '') {
    return {
      ok: false,
      reason: 'bad-input',
      message:
        'No words to find. Quote what the operator typed, or pass - and pipe it on stdin.',
    }
  }

  const located = locateTranscript(id)
  if (located === null) {
    return {
      ok: false,
      reason: 'not-found',
      message: `No log on this machine carries the session ${id}.`,
    }
  }

  const { transcript } = located
  const cwd = launchCwd(transcript)
  const [here, there] = await Promise.all([
    repositoryOf(process.cwd()),
    cwd === null ? null : repositoryOf(nearestExisting(cwd)),
  ])
  if (here === null || there === null) {
    return {
      ok: false,
      reason: 'no-repository',
      message:
        here === null
          ? 'Not inside a git repository, so the session cannot be matched to this project.'
          : `The session launched in ${cwd ?? 'a directory its log does not name'}, which resolves to no repository here.`,
    }
  }
  if (here !== there) {
    return {
      ok: false,
      reason: 'other-repository',
      message: `The session launched in ${there}, and this is ${here}. A go in one project never approves work in another.`,
    }
  }
  return { ok: true, transcript }
}

/** A `-` with a terminal on stdin reads as no words rather than waiting. */
function saidWords(argument: string): string {
  if (argument !== '-') return argument
  return process.stdin.isTTY ? '' : readFileSync(0, 'utf8')
}

async function runSaid(
  id: string,
  argument: string,
  opts: SaidCommandOptions,
): Promise<number> {
  const words = saidWords(argument)
  intro('canon sessions said')

  const place = await placeSaid(id, words)
  if (!place.ok) {
    logStep('Refused')
    logWarn(place.message)
    outro()
    writeRecord(opts.json, {
      ...place,
      sessionId: id,
      state: 'refused',
      turns: [],
      later: [],
    })
    return 1
  }

  const reading = readSaid(place.transcript, words)
  if (reading.state === 'unread') {
    const message = UNREAD_MESSAGES[reading.reason]
    logStep('Unread')
    logWarn(`This does not say the operator never said the words. ${message}`)
    outro()
    writeRecord(opts.json, {
      ok: false,
      sessionId: id,
      state: reading.state,
      reason: reading.reason,
      message,
      turns: [],
      later: [],
    })
    return 1
  }

  const { turns, later } =
    reading.state === 'matched' ? reading : { turns: [], later: [] }
  logStep('Turns')
  if (turns.length === 0) {
    logInfo('No turn the operator sent holds these words.')
  } else {
    logInfo(`${plural(turns.length, 'turn')}, newest first`)
    pipeOutput(turns.map(saidLines).join('\n\n'))
  }
  if (later.length > 0) {
    logStep('Sent after the newest one')
    pipeOutput(later.map(saidLines).join('\n\n'))
  }
  outro()
  writeRecord(opts.json, {
    ok: true,
    sessionId: id,
    state: reading.state,
    turns,
    later,
  })
  return 0
}

function saidLines(turn: OperatorTurn): string {
  return [
    `${turn.at ?? 'time unknown'}  ${turn.route}`,
    `said: ${turn.text}`,
    `answering: ${turn.answered ?? 'unknown'}`,
  ].join('\n')
}

async function runExport(
  id: string,
  opts: ExportCommandOptions,
): Promise<number> {
  const outcome = await exportSession({
    id,
    out: opts.out ? resolve(opts.out) : undefined,
    isLive: isLiveHere,
  })

  intro('canon sessions export')

  if (!outcome.ok) {
    logStep('Refused')
    logWarn(outcome.message)
    outro()
    writeRecord(opts.json, { ...outcome, sessionId: id })
    return 1
  }

  const { manifest } = outcome
  logStep('Bundle')
  logInfo(`Wrote ${outcome.path}`)
  logInfo(`${plural(outcome.files.length, 'side file')} beside the transcript`)

  if (manifest.live) {
    logWarn(
      'The session is live, so the copy stops at its last whole line and resuming elsewhere forks it.',
    )
  }

  logStep('Handoff')
  if (manifest.handoff === null) {
    logInfo(
      'No compact note since the session began, so resume the transcript.',
    )
  } else if (manifest.handoffCommitted) {
    logInfo(`${manifest.handoff} is in the records history. Prefer it.`)
  } else {
    logWarn(
      `${manifest.handoff} is not in the records history yet. Run canon records push so the other machine can pull it.`,
    )
  }
  outro()

  writeRecord(opts.json, {
    ok: true,
    path: outcome.path,
    sessionId: id,
    files: outcome.files,
    manifest,
  })
  return 0
}

const BEHIND_REMEDIES: Record<Behind, string> = {
  'repository-behind':
    'This checkout lacks the exported HEAD. Fetch and check out the branch before resuming.',
  'records-behind':
    'The records history lacks the exported commit. Run canon records pull to bring the handoff.',
}

async function runImport(
  bundle: string,
  opts: ImportCommandOptions,
): Promise<number> {
  const root = opts.root ? resolve(opts.root) : await mainWorktreeRoot()
  const outcome = await importSession({
    bundle: resolve(bundle),
    root,
    isLive: isLiveHere,
  })

  intro('canon sessions import')

  if (!outcome.ok) {
    logStep('Refused')
    logWarn(outcome.message)
    outro()
    writeRecord(opts.json, outcome)
    return 1
  }

  logStep('Placed')
  logInfo(outcome.transcript)
  logInfo(
    `Folder ${outcome.folder}, derived from ${root}. --continue looks there, and --resume finds the id in any folder.`,
  )
  for (const lag of outcome.behind) logWarn(BEHIND_REMEDIES[lag])

  logStep('Resume')
  logInfo(
    outcome.manifest.recommend === 'handoff'
      ? `Recommended: the handoff at ${outcome.manifest.handoff}, since the transcript carries the source machine's absolute paths.`
      : 'Recommended: the transcript, since no handoff was written since the session began.',
  )
  for (const route of outcome.routes) logInfo(route)
  outro()

  writeRecord(opts.json, {
    ok: true,
    sessionId: outcome.manifest.sessionId,
    folder: outcome.folder,
    transcript: outcome.transcript,
    files: outcome.files,
    behind: outcome.behind,
    routes: outcome.routes,
    manifest: outcome.manifest,
  })
  return 0
}

async function runList(opts: ListCommandOptions): Promise<number> {
  const report = await resolveSessions()

  if (report.kind === 'absent') {
    intro('canon sessions list')
    logStep('Refused')
    logWarn(
      `No session registry at ${report.dir}. Nothing was read, so this is not a machine with no sessions.`,
    )
    outro()

    if (opts.json) {
      process.stdout.write(
        `${JSON.stringify({ dir: report.dir, reason: 'no-registry', sessions: [] })}\n`,
      )
    }

    return 1
  }

  // Join the caller ahead of any scope, or a branch filter reads it as rowless.
  const own = opts.self ? selfOf(report.sessions, callerIdentity()) : null

  if (own?.kind === 'unresolved') {
    intro('canon sessions list')
    logStep('Refused')
    logWarn(selfRefusal(own))
    outro()

    if (opts.json) {
      process.stdout.write(
        `${JSON.stringify({
          dir: report.dir,
          reason:
            own.reason === 'no-identity' ? 'no-self-identity' : 'no-self-row',
          sessions: [],
        })}\n`,
      )
    }

    return 1
  }

  const callers = own === null ? report.sessions : [own.session]
  const named =
    opts.session === undefined ? null : sessionOf(callers, opts.session)

  if (named === undefined) {
    intro('canon sessions list')
    logStep('Refused')
    logWarn(
      `No live row here carries the session id '${opts.session}'. The match takes the full id, never a prefix, and a session that has ended or drives through Remote Control has no row.`,
    )
    if (report.foreignDead > 0) {
      logWarn(
        `${report.foreignDead} records from another pid namespace have no answering socket, so the session may be live and unread here.`,
      )
    }
    outro()

    if (opts.json) {
      process.stdout.write(
        `${JSON.stringify({
          dir: report.dir,
          reason: 'no-session-row',
          foreignDead: report.foreignDead,
          sessions: [],
        })}\n`,
      )
    }

    return 1
  }

  const pool = named === null ? callers : [named]
  const subject =
    own !== null ? 'This session' : named !== null ? 'That session' : null

  // A branch is unique per repository and the roster is machine-wide.
  const at = opts.repository ? resolve(opts.repository) : process.cwd()
  const repository = opts.branch ? await repositoryOf(at) : null

  if (opts.branch && repository === null) {
    intro('canon sessions list')
    logStep('Refused')
    logWarn(
      `--branch scopes the match to one repository, and none resolved at ${at}. Run it inside one, name another with --repository, or read the whole roster and filter on the repository field.`,
    )
    outro()

    if (opts.json) {
      process.stdout.write(
        `${JSON.stringify({ dir: report.dir, reason: 'no-repository', sessions: [] })}\n`,
      )
    }

    return 1
  }

  const shown = opts.branch
    ? pool.filter(
        (session) =>
          session.branch === opts.branch && session.repository === repository,
      )
    : pool

  const doubt =
    opts.branch && repository !== null
      ? doubtIn(report, [
          dirname(repository),
          ...(await listWorktrees(at)).map((entry) => entry.path),
        ])
      : report.foreignDead
  const claimed =
    opts.branch && repository !== null
      ? { ...report, foreignDead: doubt }
      : report

  const claim = opts.branch
    ? await checkClaim(opts.branch, { cwd: at, resolve: async () => claimed })
    : null

  const read: readonly ListedSession[] = shown.map((session) => {
    const tail = readSessionTail(session.sessionId)
    return {
      ...session,
      ...stopFromTail(session, tail),
      contextTokens: contextTokens(tail),
      ...runsAt(tail),
    }
  })
  const stopsUnread = read.filter(
    (session) => session.stopped === 'unknown',
  ).length
  const listed = opts.stopped
    ? read.filter((session) => session.stopped === 'usage-limit')
    : read

  intro('canon sessions list')
  reportConfidence(listed, report)
  reportSessions(
    listed,
    opts.branch,
    repository,
    subject,
    opts.branch ? doubt : report.foreignDead,
    opts.stopped ? stopsUnread : null,
  )
  if (opts.stopped && stopsUnread > 0) {
    logWarn(
      `${plural(stopsUnread, 'row')} could not be read and may be stopped, so this list can be short.`,
    )
  }
  if (opts.stopped && subject === null && report.foreignDead > 0) {
    logWarn(
      `${report.foreignDead} records from another pid namespace have no answering socket, so a stopped session may be missing from this list.`,
    )
  }
  if (claim) reportClaim(claim)
  outro()

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({
        dir: report.dir,
        // Over the rows shown, so an unrelated row --branch dropped cannot weaken it.
        confidence:
          opts.branch && listed.length === 0 && doubt > 0
            ? 'unverified'
            : confidenceOf(listed),
        foreignDead: report.foreignDead,
        stopsUnread,
        branch: opts.branch ?? null,
        repository,
        worktree: claim?.worktree ?? null,
        refs: claim?.refs ?? null,
        claimed: claim?.claimed ?? null,
        sessionsReadable: claim?.sessionsReadable ?? null,
        refsReadable: claim?.refsReadable ?? null,
        sessions: listed,
      })}\n`,
    )
  }

  return 0
}

/**
 * Separates a client that states no identity from a roster holding no row for
 * one it does state, since the two send a reader to different places.
 */
function selfRefusal(own: Extract<SelfReport, { kind: 'unresolved' }>): string {
  if (own.reason === 'no-identity') {
    return 'Nothing in the environment identifies this session, so --self has nothing to match against. A client setting none of CLAUDE_CODE_SESSION_ID, CLAUDE_PID, or CLAUDE_CODE_MESSAGING_SOCKET cannot be located on the roster at all.'
  }

  const held =
    own.identity.sessionId ??
    (own.identity.pid === null ? 'nothing' : `pid ${own.identity.pid}`)

  return `The environment identifies this session as ${held}, and no live row carries it. The roster holds local process records alone, so a session driving through Remote Control never appears here, and a record whose session has ended is dropped ahead of the match.`
}

/**
 * States how liveness was decided on every run, since a confirmed identity is
 * addressed directly and a pid that merely answered opens by asking to be
 * corrected, and a roster reader has no other way to tell them apart.
 */
function reportConfidence(
  shown: readonly ResolvedSession[],
  report: Extract<SessionReport, { kind: 'resolved' }>,
): void {
  logStep('Liveness')

  // An empty roster decided nothing, so it is stated rather than confirmed.
  if (shown.length === 0) {
    logInfo(
      report.foreignDead > 0 || report.sessions.length > 0
        ? 'No row to decide.'
        : 'No row to decide. Every record belongs to a session that has ended.',
    )
    return
  }

  if (confidenceOf(shown) === 'confirmed') {
    const listened = shown.filter(
      (session) => session.via === 'listener',
    ).length
    logInfo(
      listened === 0
        ? 'Every row matched a running process against the start time its record stamped.'
        : `Every row is confirmed, ${listened} of them because their messaging socket accepted a connection and the rest by start time.`,
    )
    return
  }

  if (shown.some((session) => session.via === 'socket')) {
    logWarn(
      'This reader sits in another pid namespace than some records, so those rows rest on a messaging socket existing alone. A crashed session leaves its socket behind, so treat the mapping as inferred and open by asking to be corrected.',
    )
    return
  }

  logWarn(
    'Start times could not be read, so rows rest on a pid answering alone. Treat the mapping as inferred and open by asking to be corrected.',
  )
}

/**
 * A dead foreign record could have held the branch only where its cwd sits
 * under the repository's root or one of its worktrees, which may live outside
 * that root. A report built without the records leaves every one in doubt.
 */
function doubtIn(
  report: Extract<SessionReport, { kind: 'resolved' }>,
  roots: readonly string[],
): number {
  if (report.foreign === undefined) return report.foreignDead
  return report.foreign.filter((record) =>
    roots.some(
      (root) => record.cwd === root || record.cwd.startsWith(`${root}/`),
    ),
  ).length
}

function reportSessions(
  sessions: readonly ListedSession[],
  branch: string | undefined,
  repository: string | null,
  subject: string | null,
  foreignDead: number,
  stopsUnread: number | null,
): void {
  logStep('Sessions')

  if (branch) {
    logInfo(
      `Scoped to ${repository}, since a branch name identifies one there.`,
    )
  }

  // Under --self or --session an empty result says nothing about the wider roster.
  if (sessions.length === 0) {
    if (stopsUnread !== null) {
      logInfo(noneStopped(branch, subject, foreignDead, stopsUnread))
      return
    }

    if (branch) {
      logInfo(
        subject !== null
          ? `${subject} does not hold ${branch}.`
          : `No live session in this repository holds ${branch}.`,
      )
      if (subject === null && foreignDead > 0) {
        logWarn(
          `${foreignDead} records from another pid namespace sit in this repository and no socket answers for them, so a session holding ${branch} may be missing. Treat it as unverified rather than clear.`,
        )
      }
      return
    }

    logInfo(
      foreignDead > 0
        ? `No live session could be confirmed. ${foreignDead} of the records come from another pid namespace and no socket answers for them, so this reader could not check whether they ended.`
        : 'No live session. Every record in the registry belongs to a session that has ended.',
    )
    return
  }

  // One row is a dispatch target, and several are candidates to tell apart.
  if (branch && sessions.length > 1) {
    logWarn(
      `${sessions.length} sessions hold ${branch}. Confirm which one before addressing it.`,
    )
  }

  logInfo(plural(sessions.length, 'live session'))
  pipeOutput(
    sessions
      .map((session) => {
        const held =
          session.branch ??
          `unresolved: ${REASONS[session.unresolved ?? ''] ?? 'unknown'}`
        const dwell = formatDwell(session.statusDwellMs)
        const status = dwell ? `${session.status} ${dwell}` : session.status
        return [
          [session.name, status, held, ...runsAtParts(session)].join('  '),
          `  ${session.cwd}`,
          ...stopLine(session),
        ].join('\n')
      })
      .join('\n'),
  )
}

/**
 * Words an empty `--stopped` result by what was read, since "no session is
 * stopped" is a claim about the machine that a row this run could not read, or
 * a record it could not check, leaves open.
 */
function noneStopped(
  branch: string | undefined,
  subject: string | null,
  foreignDead: number,
  stopsUnread: number,
): string {
  if (stopsUnread > 0 || (subject === null && foreignDead > 0)) {
    return 'No session this reader could check is stopped.'
  }
  if (subject !== null) return `${subject} is not stopped.`
  return branch
    ? `No session holding ${branch} is stopped.`
    : 'No session is stopped.'
}

function runsAtParts({ model, effort }: RunsAt): string[] {
  return [
    ...(model === null ? [] : [model]),
    ...(effort === null ? [] : [`effort ${effort}`]),
  ]
}

function stopLine(session: StopReading): string[] {
  if (session.stopped === null) return []
  const resets = session.stopResets ? `, resets ${session.stopResets}` : ''
  return [`  stopped: ${session.stopped}${resets}`]
}

/**
 * Renders the dwell at the coarsest whole unit, an age at a glance rather than
 * a millisecond count. An absent dwell renders as nothing, leaving the bare
 * status line.
 */
function formatDwell(ms: number | null): string {
  if (ms === null) return ''
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  return `${hours}h`
}

function reportClaim(claim: ClaimReport): void {
  logStep('Claim')

  if (claim.worktree) {
    logInfo(`Worktree: ${claim.worktree}`)
  }

  if (claim.refs.length > 0) {
    logInfo(`Refs: ${claim.refs.join(', ')}`)
  }

  logInfo(claim.claimed ? 'Claimed.' : 'Unclaimed.')

  if (!claim.sessionsReadable) {
    logWarn(
      'The session roster could not be read, so this leaves the session half out. Treat it as unverified rather than clear.',
    )
  }

  if (claim.foreignDead > 0) {
    logWarn(
      `${claim.foreignDead} records from another pid namespace have no answering socket, so a session holding this branch may be missing. Treat it as unverified rather than clear.`,
    )
  }

  if (!claim.refsReadable) {
    logWarn(
      'The ref read failed, so this cannot say whether the branch already exists. Treat it as unverified rather than clear.',
    )
  }
}

/** A read that throws answers failed, so one bad pass never ends the loop. */
async function guarded<T>(read: () => Promise<Read<T>>): Promise<Read<T>> {
  try {
    return await read()
  } catch {
    return { isOk: false }
  }
}

async function runWatchCommand(): Promise<number> {
  const cwd = process.cwd()
  const [root, repository] = await Promise.all([
    mainRootOf(cwd),
    repositoryOf(cwd),
  ])
  if (root === null || repository === null) {
    process.stderr.write('watch: not a git repository, so nothing is watched\n')
    return 1
  }

  const base = baseBranch(
    await readBaseRef(cwd, {
      readDefaultBranch: async () =>
        (
          (await gh(cwd, [
            'api',
            'repos/{owner}/{repo}',
            '--jq',
            '.default_branch',
          ])) ?? ''
        ).trim(),
    }),
  )

  const reads: WatchReads = {
    pulls: () =>
      guarded<string[]>(async () => {
        const read = await readPages(
          root,
          'repos/{owner}/{repo}/pulls?state=open',
        )
        if (read.kind === 'refused') return { isOk: false }
        const pulls = read.rows
          .flatMap((row) => openPullOf(row) ?? [])
          .toSorted((a, b) => a.number - b.number)
        return { isOk: true, value: pullLines(pulls) }
      }),
    workers: () =>
      guarded<Worker[]>(async () => {
        const report = await resolveSessions()
        if (report.kind === 'absent') return { isOk: false }
        return {
          isOk: true,
          value: workersOf(report.sessions, repository, base),
        }
      }),
    queue: () =>
      guarded<QueuedWorker[]>(async () => {
        const listed = await listPrompts(root)
        if (!listed.ok) return { isOk: false }
        return { isOk: true, value: queuedWorkers(listed.prompts) }
      }),
  }

  await runWatch(reads, {
    out: (line) => process.stdout.write(`${line}\n`),
    sleep: waitSleep,
  })
  return 0
}
