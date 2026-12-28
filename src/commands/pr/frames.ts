import type { Command } from 'commander'
import { homedir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { DEFAULT_REEL_WIDTH } from '@/pr/evidence'
import { REEL_MAX_BYTES } from '@/take/reel'
import {
  dropFramesWithLegacy,
  FRAMES_BRANCH,
  type FramesApi,
  type FramesRefusal,
  type FrameTheme,
  frameLink,
  isFrameHead,
  isFramePass,
  isFrameTheme,
  LEGACY_FRAMES_BRANCH,
  type LocalHit,
  type LocalKind,
  type LocalMachine,
  pruneFramesWithLegacy,
  pushFrame,
  readFrame,
  readReel,
  type ReelScan,
  scanReel,
  referenceSlug,
  type TreeEntry,
} from '@/pr/frames'
import { intro, logInfo, logStep, outro, plural } from '@/cli/ui'
import {
  GH_TIMEOUT_MS,
  POSITIVE_WHOLE,
  ReadOptions,
  readIdentity,
  readRepoName,
  refuseWith,
} from '@/commands/pr/pull'

interface FramesOptions extends ReadOptions {
  readonly add?: string
  readonly box?: string
  readonly reference?: string
  readonly head?: string
  readonly pass?: string
  readonly theme?: string
  readonly reel?: string
  readonly width?: string
  readonly drop?: boolean
  readonly prune?: string
}

type FramesCommandRefusal =
  | FramesRefusal
  | 'bad-mode'
  | 'no-number'
  | 'bad-box'
  | 'bad-reference'
  | 'bad-head'
  | 'bad-pass'
  | 'bad-scope'
  | 'bad-theme'
  | 'bad-width'
  | 'bad-days'
  | 'unreadable-frame'
  | 'unreadable-reel'
  | 'reel-too-large'
  | 'reel-unscanned'
  | 'reel-local-text'
  | 'read-only'
  | 'gh-missing'
  | 'gh-failed'
  | 'no-object-head'

const FRAMES_REFUSALS: Record<FramesCommandRefusal, string> = {
  'bad-mode':
    'Pass exactly one of --add, --reel, --drop, or --prune. --prune reads every pull request on the branch, so it takes no number.',
  'no-number':
    '--add, --reel, and --drop write for one pull request, so name its number.',
  'bad-box':
    '--add takes --box <n>, a positive whole number naming the checklist box, or --reference, as <page>/<frame>, never both. --reel takes neither, since a reel films every box at its width.',
  'bad-reference':
    '--reference takes <page>/<frame>, the board frame the capture shows, each half opening on a letter or digit and holding only letters, digits, dots, underscores, and dashes, with no `--` in either, so the capture files under a name that reads back as the frame.',
  'bad-head':
    '--head takes a commit sha, 7 to 40 lowercase hex characters. A branch name or a path would file the frame under a folder that names no commit.',
  'bad-pass':
    '--add and --reel take --pass <stamp>, the instant the pass started in compact UTC such as 20261002T154450Z, so a second pass never replaces an earlier one.',
  'bad-scope':
    '--drop takes --head <sha> to drop only the frames driven at that head, and --pass <stamp> with it to drop only that pass, a compact UTC stamp such as 20261002T154450Z. A --pass with no --head names no folder, so nothing is dropped.',
  'bad-width':
    '--width takes the positive whole number of pixels the reel was filmed at, such as 390 or 1280, so two reels of one pass land apart and the comment embeds each at its own size. It goes with --reel alone, which reads 1280 without it.',
  'bad-theme':
    '--theme takes dark or light and goes with --add --box, so a second shot of one box never replaces the first.',
  'bad-days': '--prune takes a positive whole number of days.',
  'unreadable-frame':
    'The file named by --add is missing, empty, or not a PNG, so it would embed as a broken image. Nothing is pushed.',
  'unreadable-reel':
    'The file named by --reel is missing, empty, or not a WebP, so it would not play in the comment. Nothing is pushed.',
  'reel-too-large': `The file named by --reel is past ${REEL_MAX_BYTES / 1_000_000} MB, the most GitHub renders as an image in a comment. Film fewer or shorter beats. Nothing is pushed.`,
  'reel-unscanned':
    'No strings file sits beside the file named by --reel, or it is not one `canon take --reel` wrote, so nothing read what the reel shows. Film the reel again with this canon, which writes <reel>.strings.json beside it. No flag skips the scan. Nothing is pushed.',
  'reel-local-text':
    'The reel shows text naming this machine, which a public pull request would publish. For a home or jobs folder, film it again from a neutral root, a copy of the project outside the home folder with the app pointed there. The public owner/name of the repository passes once GitHub reports it, and the user name anywhere else does not. For a user name the page shows outside any path, a new root changes nothing, so film from an account whose name the app does not show. No flag skips the scan. Nothing is pushed.',
  'read-only': `GitHub refused the write to ${FRAMES_BRANCH}. The token cannot write this repository, which is what a fork pull request's workflow token gets, so describe the frame in words instead.`,
  'gh-missing':
    'gh is not on the path, so the branch could not be read or written.',
  'gh-failed':
    'gh could not answer for this repository or pull request, so no link could be built.',
  'no-object-head':
    'The pull request object reported no head commit and no --head was passed, so the frame has no head to file under.',
  'unreadable-tip': `The ${FRAMES_BRANCH} branch could not be read, so nothing was written. A missing branch is not this, since an add creates it.`,
  'push-failed': `A write to ${FRAMES_BRANCH} failed partway. The ref did not move, so the branch is as it was.`,
  'ref-conflict': `Another writer kept moving ${FRAMES_BRANCH} through every attempt, so the add gave up. Re-run it.`,
}

export function registerFrames(pr: Command): void {
  pr.command('frames')
    .description(
      `Push a UI review frame to the never-merged ${FRAMES_BRANCH} branch and return its embed link, or drop frames from it`,
    )
    .argument(
      '[number]',
      'Pull request the frame belongs to, for --add and --drop',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to answer for, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .option('--add <file>', 'Push this PNG as a frame')
    .option('--box <n>', 'The checklist box the frame shows, with --add')
    .option(
      '--reference <address>',
      'The design reference the capture shows, as <page>/<frame>, with --add in place of --box',
    )
    .option(
      '--head <sha>',
      "The head the frame was driven at, with --add, defaulting to the pull request's, or the one head --drop removes",
    )
    .option(
      '--pass <stamp>',
      'The instant the pass started, in compact UTC such as 20261002T154450Z, with --add, or the one pass --drop removes with --head',
    )
    .option(
      '--theme <theme>',
      'The theme the frame was shot at, dark or light, with --add, keeping two shots of one box apart',
    )
    .option(
      '--reel <file>',
      "Push this animated WebP as one of the pass's reels, in place of --add",
    )
    .option(
      '--width <n>',
      'The viewport width the reel was filmed at, with --reel, defaulting to 1280',
    )
    .option(
      '--drop',
      "Rewrite the branch without this pull request's frames, or with --head and --pass without one head's or one pass's",
    )
    .option(
      '--prune <days>',
      'Drop the frames of every pull request closed more than this many days ago',
    )
    .addHelpText(
      'after',
      [
        '',
        `An add writes only refs/heads/${FRAMES_BRANCH}, through the GitHub git data API,`,
        'so nothing is checked out and no other branch is touched. A frame lands',
        'at pr-<number>/<short-head>/<pass>/box-<n>.png, or box-<n>-<theme>.png',
        'with --theme, or ref-<page>--<frame>.png for a design reference capture',
        'passed as --reference <page>/<frame> in place of --box, and `link` names',
        `that path on ${FRAMES_BRANCH}, so it survives a rewrite that drops other`,
        'pull requests and resolves until its own pull request is dropped. The',
        'pass segment keeps a second pass at one head and box from replacing an',
        'image an earlier comment shows. The first --add creates the branch.',
        '',
        `--reel <file> pushes one animated WebP of at most ${REEL_MAX_BYTES / 1_000_000} MB to`,
        'pr-<number>/<short-head>/<pass>/reel-<width>.webp beside the box frames,',
        'taking --pass and --head the way --add does and --width <n>, the viewport',
        'width it was filmed at and 1280 when left off, so a pass holds one reel',
        'per width. The record carries `reel: true` and `width` in place of a',
        'box, and `canon pr evidence` reads the width back off the link. A drop',
        'or a prune clears it with the rest of the folder.',
        '',
        'Before the push, --reel scans <file>.strings.json, the text `canon take',
        "--reel` recorded off each beat or `canon pr prove` took from its clip's",
        "text file, for this machine's home folder, user name, and jobs folder,",
        'each read from the machine at that moment. A',
        'match refuses as reel-local-text, with `hits` naming each beat and the',
        'kind it showed and never the text. A reel with no strings file, or one',
        'no take wrote, refuses as reel-unscanned, with `strings` reading',
        'missing or malformed. No flag skips the scan. Film from a neutral root',
        'instead, a copy of the project outside the home folder.',
        '',
        "The repository's own owner/name passes, bare, as @owner/name, or on",
        'github.com, since the pull request already shows it. GitHub is asked for',
        'it only after a user-name hit, and a failed read keeps the refusal. The',
        'owner alone, another repository, and a longer path still refuse, and so',
        'does the address in a beat showing a folder that ends in a slash, or',
        'one whose path ends at home or Users, such as /mnt/c/Users. Any other',
        'user-name hit outside a path, as an account named admin meets on a page',
        'reading Admin, clears only from an account whose name the app does not',
        'show.',
        '',
        'The scan reads the text each beat showed at its open and its close,',
        'across open shadow roots and same-origin frames. Text shown only',
        'mid-beat, drawn on a canvas, inside a cross-origin frame, or inside a',
        'closed shadow root escapes it. An --add is not scanned.',
        '',
        '--drop and --prune write one root commit and force-move the ref,',
        'since a delete commit would keep every image reachable through history.',
        'A rewrite that empties the branch deletes it. --prune keeps a pull',
        'request still open, reopened, closed exactly the given days ago, or one',
        'whose state could not be read, listing that last kind under `unread`.',
        '',
        '--drop --head <sha> removes only the frames driven at that head, and',
        '--drop --head <sha> --pass <stamp> only that pass, keeping every other',
        "frame of the pull request, so one bad reel goes without the pass's",
        'siblings. The record carries `paths`, the folders removed, and `removed`',
        'lists the pull request only when its last frame went. A head or a pass',
        'the branch does not hold removes nothing and rewrites nothing, with',
        '`paths` empty. A --pass without a --head refuses as bad-scope.',
        '',
        `Both also drain the ${LEGACY_FRAMES_BRANCH} branch a rename left behind,`,
        'removing only, and carry `legacy: true` when it changed. --prune empties',
        'it as its pull requests expire, and --drop clears one pull request at',
        'once. An add never writes it.',
        '',
        'Read `reason` on the JSON record:',
        '  ok                an add pushed, or a drop or prune finished',
        '  bad-mode          not exactly one of --add, --reel, --drop, --prune',
        '  no-number         --add, --reel, or --drop named no pull request',
        '  bad-box           --add with both --box and --reference, or neither, or --reel with either',
        '  bad-reference     --reference is not <page>/<frame> in the safe name form',
        '  bad-head          --head is not 7 to 40 lowercase hex characters',
        '  bad-pass          --add or --reel without a compact UTC --pass stamp',
        '  bad-scope         --drop with a --pass and no --head, or a --pass that is no compact UTC stamp',
        '  bad-theme         --theme is not dark or light, or no --add, or rides a --reference',
        '  bad-width         --width is not a positive whole number, or rides no --reel',
        '  bad-days          --prune without a positive number of days',
        '  unreadable-frame  the --add file is missing, empty, or not a PNG',
        '  unreadable-reel   the --reel file is missing, empty, or not a WebP',
        `  reel-too-large    the --reel file is past ${REEL_MAX_BYTES / 1_000_000} MB`,
        '  reel-unscanned    the --reel file has no strings file beside it, or one no take wrote',
        '  reel-local-text   the reel shows the home folder, the user name, or the jobs folder',
        '  read-only         GitHub refused the write, as on a fork token',
        '  unreadable-tip    the branch could not be read',
        '  push-failed       a write failed and the ref did not move',
        '  ref-conflict      another writer kept moving the ref',
        '  no-object-head    no head to file the frame under',
        '  gh-missing        gh is not on the path',
        '  gh-failed         gh could not answer for the repository',
        '',
        'Exit codes:',
        '  0  pushed, or a drop or prune finished, including one removing nothing',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr frames 1341 --add frames/3.png --box 3 --pass 20261002T154450Z --json',
        '  canon pr frames 1341 --reel reel.webp --width 390 --pass 20261002T154450Z --json',
        '  canon pr frames 1341 --drop --json',
        '  canon pr frames 1341 --drop --head abc1234 --pass 20261002T154450Z --json',
        '  canon pr frames --prune 30 --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string | undefined, opts: FramesOptions) => {
      process.exitCode = await runFrames(number, opts)
    })
}

const LOCAL_KINDS: Record<LocalKind, string> = {
  'home-folder': 'the home folder',
  'user-name': 'the user name',
  'jobs-folder': 'the jobs folder',
}

/** Which kind each beat showed, in words. It names no matched text, since the line can be posted. */
function describeHits(hits: readonly LocalHit[]): string {
  return hits
    .map((hit) => `${LOCAL_KINDS[hit.kind]} in beat ${hit.beat}`)
    .join(', ')
}

/**
 * This machine's own names, the terms a reel's strings are scanned for. The
 * jobs folder is the parent of a background session's scratch when one is set.
 */
function localMachine(env: NodeJS.ProcessEnv): LocalMachine {
  const home = homedir()
  let user = env.USER ?? env.LOGNAME ?? ''
  try {
    user = userInfo().username
  } catch {
    // An account with no passwd entry leaves the environment's name standing.
  }
  const jobs = env.CLAUDE_JOB_DIR
    ? dirname(resolve(env.CLAUDE_JOB_DIR))
    : join(home, '.claude', 'jobs')
  return { home, user, jobs }
}

/**
 * Scans a reel, and asks GitHub for the repository's address only when the user
 * name showed, so a clean reel and a folder refusal still answer offline. An
 * address nothing could read keeps the refusal.
 */
async function scanForPush(path: string, root: string): Promise<ReelScan> {
  const machine = localMachine(process.env)
  const scan = scanReel(path, machine)
  if (
    scan.kind !== 'local-text' ||
    !scan.hits.some((hit) => hit.kind === 'user-name')
  ) {
    return scan
  }
  const repo = await readRepoName(root)
  return repo === undefined ? scan : scanReel(path, machine, repo)
}

/** One `gh api` call, keeping the HTTP status of a failure so a refused write can be told from a missing ref. */
type ApiCall =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly status: number | undefined }

type ApiCaller = (
  method: string,
  path: string,
  body?: unknown,
) => Promise<ApiCall>

/**
 * Runs `gh api` against the repository's own path, recording every write
 * GitHub answered 403 or 404, which is how a token without write access
 * reads, so a failed push can be reported as read-only rather than broken.
 */
function ghApiRunner(root: string): {
  readonly call: ApiCaller
  readonly refusedWrites: number[]
} {
  const refusedWrites: number[] = []
  const call: ApiCaller = async (method, path, body) => {
    const args = ['api', '-X', method, `repos/{owner}/{repo}/${path}`]
    if (body !== undefined) args.push('--input', '-')
    const result = await execa('gh', args, {
      cwd: root,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
      reject: false,
      ...(body !== undefined && { input: JSON.stringify(body) }),
    })
    if (result.exitCode !== 0) {
      const status = /HTTP (\d{3})/.exec(String(result.stderr))?.[1]
      const code = status === undefined ? undefined : Number(status)
      if (method !== 'GET' && (code === 403 || code === 404)) {
        refusedWrites.push(code)
      }
      return { ok: false, status: code }
    }
    const text = String(result.stdout).trim()
    try {
      return { ok: true, data: text === '' ? null : JSON.parse(text) }
    } catch {
      return { ok: false, status: undefined }
    }
  }
  return { call, refusedWrites }
}

function shaOf(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || !('sha' in data)) {
    return undefined
  }
  return typeof data.sha === 'string' ? data.sha : undefined
}

function isTreeEntry(value: unknown): value is TreeEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  return (
    typeof entry.path === 'string' &&
    typeof entry.mode === 'string' &&
    (entry.type === 'blob' || entry.type === 'tree') &&
    typeof entry.sha === 'string'
  )
}

/**
 * The git data API behind `canon pr frames`. A 422 on a ref write is GitHub
 * refusing a non-fast-forward move or a create or update on a ref that already
 * exists or no longer does, which is another writer's doing and worth a re-read.
 */
function ghFramesApi(call: ApiCaller, branch: string): FramesApi {
  const ref = `git/refs/heads/${branch}`
  const refWrite = (result: ApiCall) =>
    result.ok ? 'ok' : result.status === 422 ? 'conflict' : 'failed'
  return {
    async readTip() {
      const head = await call('GET', `git/ref/heads/${branch}`)
      if (!head.ok) {
        return head.status === 404
          ? { kind: 'missing' }
          : { kind: 'unreadable' }
      }
      const commit = (head.data as { object?: { sha?: unknown } } | null)
        ?.object?.sha
      if (typeof commit !== 'string') return { kind: 'unreadable' }
      const read = await call('GET', `git/commits/${commit}`)
      const tree = read.ok
        ? (read.data as { tree?: { sha?: unknown } } | null)?.tree?.sha
        : undefined
      return typeof tree === 'string'
        ? { kind: 'found', commit, tree }
        : { kind: 'unreadable' }
    },
    async listTree(tree) {
      const read = await call('GET', `git/trees/${tree}`)
      if (!read.ok) return undefined
      const entries = (read.data as { tree?: unknown } | null)?.tree
      return Array.isArray(entries) && entries.every(isTreeEntry)
        ? entries
        : undefined
    },
    async createBlob(base64) {
      const made = await call('POST', 'git/blobs', {
        content: base64,
        encoding: 'base64',
      })
      return made.ok ? shaOf(made.data) : undefined
    },
    async createTree(entries, base) {
      const made = await call('POST', 'git/trees', {
        tree: entries.map(({ path, mode, type, sha }) => ({
          path,
          mode,
          type,
          sha,
        })),
        ...(base !== undefined && { base_tree: base }),
      })
      return made.ok ? shaOf(made.data) : undefined
    },
    async createCommit(message, tree, parents) {
      const made = await call('POST', 'git/commits', {
        message,
        tree,
        parents,
      })
      return made.ok ? shaOf(made.data) : undefined
    },
    async createRef(commit) {
      return refWrite(
        await call('POST', 'git/refs', {
          ref: `refs/heads/${branch}`,
          sha: commit,
        }),
      )
    },
    async moveRef(commit, force) {
      return refWrite(await call('PATCH', ref, { sha: commit, force }))
    },
    async deleteRef() {
      const gone = await call('DELETE', ref)
      return gone.ok || gone.status === 422
    },
    async readPull(number) {
      const read = await call('GET', `pulls/${number}`)
      if (!read.ok) return undefined
      const row = read.data as { state?: unknown; closed_at?: unknown } | null
      if (row?.state !== 'open' && row?.state !== 'closed') return undefined
      return {
        state: row.state,
        ...(typeof row.closed_at === 'string' && { closedAt: row.closed_at }),
      }
    },
  }
}

/** Validates the mode and its arguments before anything reads the network. */
function framesArgumentRefusal(
  number: string | undefined,
  opts: FramesOptions,
): FramesCommandRefusal | undefined {
  const modes = [
    opts.add !== undefined,
    opts.reel !== undefined,
    opts.drop === true,
    opts.prune !== undefined,
  ]
  if (modes.filter(Boolean).length !== 1) return 'bad-mode'
  if (opts.prune !== undefined) {
    if (number !== undefined) return 'bad-mode'
    return POSITIVE_WHOLE.test(opts.prune) ? undefined : 'bad-days'
  }
  if (number === undefined || !POSITIVE_WHOLE.test(number)) return 'no-number'
  if (
    opts.reel !== undefined &&
    (opts.box !== undefined || opts.reference !== undefined)
  ) {
    return 'bad-box'
  }
  if (
    opts.add !== undefined &&
    (opts.box === undefined) === (opts.reference === undefined)
  ) {
    return 'bad-box'
  }
  if (opts.add !== undefined && opts.box !== undefined) {
    if (!POSITIVE_WHOLE.test(opts.box)) return 'bad-box'
  }
  if (opts.reference !== undefined) {
    if (opts.add === undefined || referenceSlug(opts.reference) === undefined) {
      return 'bad-reference'
    }
  }
  if (
    opts.width !== undefined &&
    (opts.reel === undefined || !POSITIVE_WHOLE.test(opts.width))
  ) {
    return 'bad-width'
  }
  if (opts.head !== undefined && !isFrameHead(opts.head)) return 'bad-head'
  if (
    opts.drop === true &&
    opts.pass !== undefined &&
    (opts.head === undefined || !isFramePass(opts.pass))
  ) {
    return 'bad-scope'
  }
  if (
    (opts.add !== undefined || opts.reel !== undefined) &&
    (opts.pass === undefined || !isFramePass(opts.pass))
  ) {
    return 'bad-pass'
  }
  if (
    opts.theme !== undefined &&
    (opts.add === undefined ||
      opts.reference !== undefined ||
      !isFrameTheme(opts.theme))
  ) {
    return 'bad-theme'
  }
  return undefined
}

async function runFrames(
  number: string | undefined,
  opts: FramesOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false
  const refuseFrames = (reason: FramesCommandRefusal) =>
    refuseWith(reason, FRAMES_REFUSALS[reason], emitJson, root)

  intro('canon pr frames')

  const invalid = framesArgumentRefusal(number, opts)
  if (invalid !== undefined) return refuseFrames(invalid)

  const bytes =
    opts.add === undefined ? undefined : await readFrame(resolve(opts.add))
  if (opts.add !== undefined && bytes === undefined) {
    return refuseFrames('unreadable-frame')
  }
  const reel =
    opts.reel === undefined ? undefined : await readReel(resolve(opts.reel))
  if (reel?.kind === 'unreadable') return refuseFrames('unreadable-reel')
  if (reel?.kind === 'too-large') return refuseFrames('reel-too-large')
  if (opts.reel !== undefined) {
    const scan = await scanForPush(resolve(opts.reel), root)
    if (scan.kind === 'unscanned') {
      return refuseWith(
        'reel-unscanned',
        FRAMES_REFUSALS['reel-unscanned'],
        emitJson,
        root,
        { strings: scan.strings },
      )
    }
    if (scan.kind === 'local-text') {
      return refuseWith(
        'reel-local-text',
        `${FRAMES_REFUSALS['reel-local-text']} It shows ${describeHits(scan.hits)}.`,
        emitJson,
        root,
        { hits: scan.hits },
      )
    }
  }

  if (Bun.which('gh') === null) return refuseFrames('gh-missing')
  const runner = ghApiRunner(root)
  const api = ghFramesApi(runner.call, FRAMES_BRANCH)
  const legacyApi = ghFramesApi(runner.call, LEGACY_FRAMES_BRANCH)
  const refuseWrite = (reason: FramesRefusal) =>
    refuseFrames(
      reason === 'push-failed' && runner.refusedWrites.length > 0
        ? 'read-only'
        : reason,
    )

  const finish = (
    record: Record<string, unknown>,
    lines: readonly string[],
  ): number => {
    logStep('Frames')
    for (const line of lines) logInfo(line)
    outro()
    if (emitJson) {
      process.stdout.write(
        `${JSON.stringify({ root, reason: 'ok', ...record })}\n`,
      )
    }
    return 0
  }

  if (opts.prune !== undefined) {
    const days = Number(opts.prune)
    const result = await pruneFramesWithLegacy(api, legacyApi, days, new Date())
    if (result.kind === 'refused') return refuseWrite(result.reason)
    const { kind: _kind, ...rest } = result
    return finish({ days, ...rest }, [
      `removed ${plural(result.removed.length, 'pull request')}`,
      ...(result.unread.length > 0
        ? [`kept ${result.unread.map((n) => `#${n}`).join(', ')} unread`]
        : []),
    ])
  }

  const pull = Number(number)
  if (opts.drop === true) {
    const scope =
      opts.head === undefined
        ? undefined
        : {
            head: opts.head,
            ...(opts.pass !== undefined && { pass: opts.pass }),
          }
    const result = await dropFramesWithLegacy(api, legacyApi, [pull], scope)
    if (result.kind === 'refused') return refuseWrite(result.reason)
    const { kind: _kind, ...rest } = result
    if (scope !== undefined) {
      const paths = result.paths ?? []
      return finish({ number: pull, ...scope, ...rest }, [
        paths.length === 0
          ? `#${pull} holds no such frames on ${FRAMES_BRANCH}, so nothing was rewritten`
          : `dropped ${paths.join(', ')}`,
      ])
    }
    return finish({ number: pull, ...rest }, [
      result.removed.length === 0
        ? `#${pull} holds no frames on ${FRAMES_BRANCH}`
        : `dropped the frames of #${pull}`,
    ])
  }

  const repo = await readRepoName(root)
  if (repo === undefined) return refuseFrames('gh-failed')

  let head = opts.head
  if (head === undefined) {
    const identity = await readIdentity(root, String(pull))
    if (identity.kind === 'refused') return refuseFrames('gh-failed')
    head = identity.identity.head
  }
  if (head === undefined || head === '') return refuseFrames('no-object-head')
  if (!isFrameHead(head)) return refuseFrames('bad-head')

  const box = opts.box === undefined ? undefined : Number(opts.box)
  const reference = opts.reference
  const pass = opts.pass ?? ''
  const theme = opts.theme as FrameTheme | undefined
  const reelWidth =
    opts.width === undefined ? DEFAULT_REEL_WIDTH : Number(opts.width)
  const result = await pushFrame(api, {
    number: pull,
    head,
    pass,
    box,
    reference,
    theme,
    ...(reel !== undefined && { reelWidth }),
    bytes: reel?.bytes ?? bytes ?? new Uint8Array(),
  })
  if (result.kind === 'refused') return refuseWrite(result.reason)
  const link = frameLink(repo, result.path)
  return finish(
    {
      number: pull,
      ...(reel !== undefined
        ? { reel: true, width: reelWidth }
        : box === undefined
          ? { reference }
          : { box }),
      ...(theme === undefined ? {} : { theme }),
      head,
      pass,
      path: result.path,
      commit: result.commit,
      link,
      created: result.created,
    },
    [link],
  )
}
