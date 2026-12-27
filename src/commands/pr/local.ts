import type { Command } from 'commander'
import { resolve } from 'node:path'
import { machineListenerReader } from '@/listeners/machine'
import { findEvidenceCommentId } from '@/pr/evidence'
import { type HealthDeclaration, readHealthPaths } from '@/pr/health'
import {
  dropAddressLine,
  maskLocalAddress,
  findLocalServer,
  type LocalRefusal,
  type LocalRunner,
  type ScanScope,
} from '@/pr/local'
import { findPreviewCommentId } from '@/pr/preview-comment'
import { type RestReview } from '@/pr/rest'
import { intro, logInfo, logStep, logWarn, outro } from '@/cli/ui'
import {
  loadPreviewConfig,
  type PreviewConfig,
  type PreviewConfigRead,
  readWorktreeOffset,
} from '@/pr/drive-copy'
import { choosePreview, readBranchPaths } from '@/pr/preview-target'
import {
  PULL_REFUSALS,
  ReadOptions,
  gh,
  listComments,
  listReviews,
  refuseWith,
  refusePull,
  resolvePullNumber,
  resolveWorktreeRoot,
} from '@/commands/pr/pull'

interface LocalOptions extends ReadOptions {
  readonly remove?: boolean
  readonly target?: string
}

/**
 * How long the probe waits on a listener before reading it as not a server.
 * A dev server such as astro's takes up to about 6 seconds on a cold render of /.
 */
const LOCAL_PROBE_TIMEOUT_MS = 10_000

const LOCAL_REFUSALS: Record<
  LocalRefusal | 'invalid-config' | 'gh-failed' | 'unknown-target',
  string
> = {
  'no-server': `Nothing listening inside this worktree served an HTML page within ${LOCAL_PROBE_TIMEOUT_MS / 1000} seconds. Start the dev server here and re-run to get a link.`,
  unhealthy:
    'A page answered inside this worktree, but a health path it declares failed. Start what the page reaches and re-run to get a link.',
  'invalid-config':
    'The [health] table of canon/config/app.toml, or canon/config/local.toml before it, cannot be read, so no health path was checked and no link is given. Fix or delete it and re-run. paths takes paths starting with /, and page-only takes folders relative to the repository.',
  'no-listener-reader':
    'This machine offers neither lsof nor /proc, so no listening socket could be read. Nothing is posted.',
  'unknown-target':
    'The project declares no preview by that name, so no server was looked for.',
  'gh-failed':
    'gh could not read, edit, or delete a marked comment on this pull request.',
}

export function registerLocal(pr: Command): void {
  pr.command('local')
    .description(
      "Find the server this worktree is running and report its localhost address, or delete the pull request's Preview comment",
    )
    .argument('[number]', 'Pull request to edit on --remove')
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Worktree to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .option(
      '--remove',
      'Delete the Preview comment, clear the address line of an older evidence comment, and mask local addresses in UI reviews',
    )
    .option(
      '--target <name>',
      'App whose server to find, defaulting to the first the branch changes',
    )
    .addHelpText(
      'after',
      [
        '',
        'Reads every TCP socket in LISTEN, keeps those whose owning process runs',
        "inside this worktree's toplevel, and requests / on each. The lowest",
        'port serving an HTML page is reported, which skips a test runner or a',
        'reload socket answering in the same tree. Every port is requested at',
        `once, and each request waits ${LOCAL_PROBE_TIMEOUT_MS / 1000} seconds for an answer.`,
        '',
        'A project that declares `port` under [preview] in canon/config/app.toml',
        'is read there first: the declared port plus the offset',
        'scripts/worktree-port.sh prints for this worktree, or 0 with no helper.',
        'When a listener inside this worktree holds that port, it alone is',
        'requested, and it answers for the worktree, health paths included. The',
        'scan runs only when the port serves no page or nothing here listens on',
        'it, and `source` on the record reads `declared` or `scan`. A [preview]',
        'table or helper that refuses warns on stderr and leaves the scan to',
        'answer.',
        '',
        'A project can declare paths the page must also serve, under [health]',
        'in canon/config/app.toml as paths = ["/api/health"]. Each is requested',
        "on the page's own port, redirects followed, and only a final 2xx",
        'passes. A page failing one is skipped for the next page port, and the',
        "refusal names the lowest page port's first failing path. An absent",
        'table or an empty list checks the page alone. A project that has not',
        'run canon migrate app-config is read from canon/config/preview.json',
        'and canon/config/local.toml, where paths is spelled health.',
        '',
        'A page served by a static server answers none of those paths, so',
        'page-only = ["web"] lists repository-relative folders whose',
        'listeners skip them and are found on the page probe alone. The match',
        "reads the listener's working directory on whole path segments, so web",
        'does not cover webapp, and a server started from the root with a',
        'working-directory flag still takes the health check.',
        '',
        'A process in a sibling worktree, in the main checkout seen from a',
        'linked worktree, or in a linked worktree seen from the main checkout',
        'is never reported, since its server shows another branch. Sockets are',
        'read through /proc where it exists, or through lsof on a machine',
        'without it.',
        '',
        'A project declaring [preview.targets.<name>] is read for one app: the',
        "first the branch's changed paths touch, the main app ahead of the rest,",
        'or the one --target names, with `main` naming the flat table. A',
        "target's own `port` and `health` are used in place of the flat port and",
        'the [health] table, and its scan reads only listeners running under its',
        '`root`. The main app scans only listeners outside every target, except',
        'on a branch that changed nothing, whose scan reads them all. The',
        'record adds `target`, null when no declared preview covers the change,',
        'and `targets`, every app the branch changes, so ask again with --target',
        'for each of the others. --remove reads no target.',
        '',
        '--remove deletes the comment carrying the pr-preview marker, which holds',
        'the hosted and local links. An evidence comment posted before that',
        'comment existed carries them on an address line instead, and that line is',
        'dropped with no note in its place. The verb writes itself so a close',
        'workflow with no session can call it, and the hosted link goes too',
        "because the same close deletes the branch's preview deployments.",
        '',
        'It also rewrites the loopback address on the Driven at line of every',
        'review carrying the review-ui marker to "a local preview", keeping',
        'the head and the renderer. A hosted address and a code review are',
        'left alone, and `reviews` on the JSON record counts the rewrites.',
        '',
        'Read `reason` on the JSON record:',
        '  ok                  a page answered, with its address in `url` and',
        '                      `source` naming how its port was found',
        '  no-server           nothing inside this worktree served a page',
        '  no-listener-reader  neither lsof nor /proc is available',
        '  unhealthy           a page answered but a declared health path did',
        '                      not, with `port`, `path`, and `status`, which',
        '                      is null on a timeout',
        '  invalid-config      the [health] table is not valid TOML, paths is',
        '                      not a list of paths starting with /, or',
        '                      page-only is not a list of relative folders',
        '  unknown-target      --target names no declared preview, with every',
        '                      name there is in `declared`',
        '  removed             --remove deleted the Preview comment, dropped the',
        '                      line, or both',
        '  no-comment          --remove found neither marked comment, a no-op',
        '  no-line             --remove found an evidence comment holding no',
        '                      address line and no Preview comment, a no-op',
        '',
        'Refusals, read off `reason`:',
        '  gh-missing  `--remove` needs `gh` and it is not on the path',
        '  gh-failed   `--remove` could not read the thread, delete or',
        '              edit a comment, or edit a review, after trying them all',
        '',
        'Exit codes:',
        '  0  a server was found, or --remove finished, including a no-op',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr local --json',
        '  canon pr local --target web --json',
        '  canon pr local 1341 --remove --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string | undefined, opts: LocalOptions) => {
      process.exitCode =
        opts.remove === true
          ? await runLocalRemove(number, opts)
          : await runLocal(opts)
    })
}

/** The listener reads come from the machine, and the HTML probe from here. */
function machineLocalRunner(): LocalRunner {
  return {
    ...machineListenerReader(),
    // An HTML page rather than any answer, since a test runner's server would give a bare 404.
    async probe(port, settled) {
      try {
        const response = await fetch(`http://localhost:${port}/`, {
          signal: AbortSignal.any([
            AbortSignal.timeout(LOCAL_PROBE_TIMEOUT_MS),
            settled,
          ]),
        })
        await response.body?.cancel()
        return (response.headers.get('content-type') ?? '').includes(
          'text/html',
        )
      } catch {
        return false
      }
    },
    // The final status after redirects, so a login bounce ending on a 3xx or 4xx fails.
    async check(port, path) {
      try {
        const response = await fetch(`http://localhost:${port}${path}`, {
          signal: AbortSignal.timeout(LOCAL_PROBE_TIMEOUT_MS),
        })
        await response.body?.cancel()
        return response.status
      } catch {
        return null
      }
    },
  }
}

async function runLocal(opts: LocalOptions): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr local')

  const worktree = await resolveWorktreeRoot(root)
  const search = await resolveSearch(worktree, opts.target)
  if (search.kind === 'refused') {
    return refuseWith(
      search.reason,
      search.message,
      emitJson,
      root,
      search.extra,
    )
  }
  const { fields, health } = search
  if (health.kind === 'invalid') {
    return refuseWith(
      'invalid-config',
      `${health.reason}. ${LOCAL_REFUSALS['invalid-config']}`,
      emitJson,
      root,
    )
  }

  const result = await findLocalServer(
    worktree,
    machineLocalRunner(),
    health.kind === 'paths' ? health.paths : [],
    health.pageOnly,
    search.port,
    search.scope,
  )
  if (result.kind === 'refused' && result.reason === 'unhealthy') {
    const { port, path, status } = result
    const answer =
      status === null
        ? `gave no answer within ${LOCAL_PROBE_TIMEOUT_MS / 1000} seconds`
        : `answered ${status}`
    return refuseWith(
      'unhealthy',
      `${LOCAL_REFUSALS.unhealthy} ${path} on http://localhost:${port} ${answer}.`,
      emitJson,
      root,
      { ...fields, port, path, status },
    )
  }
  if (result.kind === 'refused') {
    return refuseWith(
      result.reason,
      LOCAL_REFUSALS[result.reason],
      emitJson,
      root,
      fields,
    )
  }

  logStep('Local preview')
  logInfo(result.url)
  outro()

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ root, reason: 'ok', ...fields, url: result.url, port: result.port, source: result.declared === true ? 'declared' : 'scan' })}\n`,
    )
  }
  return 0
}

type LocalSearch =
  | {
      readonly kind: 'search'
      readonly health: HealthDeclaration
      readonly port: number | undefined
      readonly scope: ScanScope
      /** The target fields a record carries, empty where the project declares none. */
      readonly fields: Record<string, unknown>
    }
  | {
      readonly kind: 'refused'
      readonly reason: 'invalid-config' | 'unknown-target'
      readonly message: string
      readonly extra?: Record<string, unknown>
    }

/**
 * Which app's server to look for, with its port, its health paths, and the
 * folder its scan reads. A `[preview]` table that refuses leaves the whole scan
 * to answer, except under a named target, which it leaves unresolved.
 */
async function resolveSearch(
  worktree: string,
  named: string | undefined,
): Promise<LocalSearch> {
  const read = loadPreviewConfig(worktree)
  if (read.kind === 'refused' && named !== undefined) {
    return { kind: 'refused', reason: 'invalid-config', message: read.detail }
  }
  if (read.kind === 'refused') {
    logWarn(`${read.detail} Scanning every listener instead.`)
  }
  if (
    read.kind === 'refused' ||
    (read.kind === 'absent' && named === undefined)
  ) {
    return {
      kind: 'search',
      health: readHealthPaths(worktree),
      port: undefined,
      scope: {},
      fields: {},
    }
  }

  const choice =
    read.kind === 'absent'
      ? { kind: 'unknown-target' as const, declared: [] }
      : await choosePreview(read, named, () =>
          readBranchPaths(worktree, logWarn),
        )
  if (choice.kind === 'unknown-target') {
    const { declared } = choice
    const names = declared.length === 0 ? 'none' : declared.join(', ')
    return {
      kind: 'refused',
      reason: 'unknown-target',
      message: `${LOCAL_REFUSALS['unknown-target']} Declared: ${names}.`,
      extra: { declared },
    }
  }
  const chosen = choice.kind === 'chosen' ? choice : undefined
  const app = chosen?.app
  return {
    kind: 'search',
    health:
      app === undefined
        ? readHealthPaths(worktree)
        : { kind: 'paths', paths: app.health, pageOnly: [] },
    port:
      chosen === undefined
        ? undefined
        : await readDeclaredPort(worktree, chosen.config),
    scope:
      app !== undefined
        ? { within: app.root }
        : chosen === undefined || chosen.isStandIn
          ? {}
          : { outside: targetRoots(read) },
    fields: choice.kind === 'unread' ? {} : { ...choice.fields },
  }
}

function targetRoots(read: PreviewConfigRead): readonly string[] {
  return 'targets' in read
    ? (read.targets ?? []).map((target) => target.root)
    : []
}

/**
 * The port the chosen preview declares plus this worktree's offset, or
 * undefined when none is declared. A helper that refuses warns and leaves the
 * scan to answer, since the port only narrows where the scan looks.
 */
async function readDeclaredPort(
  worktree: string,
  config: PreviewConfig,
): Promise<number | undefined> {
  if (config.port === undefined) return undefined
  const offset = await readWorktreeOffset(worktree)
  if (offset.kind === 'refused') {
    logWarn(`${offset.detail} Scanning every listener instead.`)
    return undefined
  }
  return config.port + offset.value
}

/**
 * Deletes the Preview comment, drops an older address line, and masks the loopback address
 * on every UI review. The verb writes here rather than handing a body back,
 * because its caller is a close workflow with no session to post one.
 */
async function runLocalRemove(
  number: string | undefined,
  opts: LocalOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr local --remove')

  if (Bun.which('gh') === null) {
    return refuseWith('gh-missing', PULL_REFUSALS['gh-missing'], emitJson, root)
  }

  const resolved = await resolvePullNumber(root, number)
  if (resolved.kind === 'refused') {
    return resolved.reason === 'gh-failed'
      ? refuseWith('gh-failed', LOCAL_REFUSALS['gh-failed'], emitJson, root)
      : refusePull(resolved, emitJson, root)
  }
  const [comments, reviews] = await Promise.all([
    listComments(root, resolved.number),
    listReviews(root, resolved.number),
  ])
  if (comments === undefined && reviews.kind === 'refused') {
    return refuseWith('gh-failed', LOCAL_REFUSALS['gh-failed'], emitJson, root)
  }

  // A refused read on one side still lets the other side's edits land, counted as a failure.
  const [links, masked] = await Promise.all([
    comments === undefined
      ? Promise.resolve<LinkRemoval>({ kind: 'failed' })
      : removeLinks(root, comments),
    reviews.kind === 'refused'
      ? Promise.resolve({ rewritten: 0, failed: true })
      : maskUiReviews(root, resolved.number, reviews.rows),
  ])
  if (links.kind === 'failed' || masked.failed) {
    return refuseWith(
      'gh-failed',
      LOCAL_REFUSALS['gh-failed'],
      emitJson,
      root,
      {
        reviews: masked.rewritten,
      },
    )
  }

  logStep(links.reason === 'removed' ? 'Removed' : 'Skipped')
  logInfo(links.message)
  logInfo(`${masked.rewritten} UI review addresses masked`)
  outro()
  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ root, reason: links.reason, reviews: masked.rewritten })}\n`,
    )
  }
  return 0
}

type LinkRemoval =
  | {
      readonly kind: 'done'
      readonly reason: 'removed' | 'no-comment' | 'no-line'
      readonly message: string
    }
  | { readonly kind: 'failed' }

/** Takes the links off both places one can sit, trying the second even when the first fails. */
async function removeLinks(
  root: string,
  comments: readonly { url?: string; body: string }[],
): Promise<LinkRemoval> {
  const previewId = findPreviewCommentId(comments)
  if (previewId === undefined) return removeEvidenceAddress(root, comments)
  const [deleted, evidence] = await Promise.all([
    gh(root, [
      'api',
      '-X',
      'DELETE',
      `repos/{owner}/{repo}/issues/comments/${previewId}`,
    ]),
    removeEvidenceAddress(root, comments),
  ])
  return deleted === null || evidence.kind === 'failed'
    ? { kind: 'failed' }
    : {
        kind: 'done',
        reason: 'removed',
        message: `Preview comment ${previewId} deleted`,
      }
}

async function removeEvidenceAddress(
  root: string,
  comments: readonly { url?: string; body: string }[],
): Promise<LinkRemoval> {
  const commentId = findEvidenceCommentId(comments)
  const marked = comments.find((comment) =>
    comment.url?.endsWith(`#issuecomment-${commentId}`),
  )
  if (commentId === undefined || marked === undefined) {
    return {
      kind: 'done',
      reason: 'no-comment',
      message: 'No comment carries the evidence marker.',
    }
  }

  const dropped = dropAddressLine(marked.body)
  if (dropped === undefined) {
    return {
      kind: 'done',
      reason: 'no-line',
      message: 'The evidence comment carries no address line.',
    }
  }

  const patched = await gh(root, [
    'api',
    '-X',
    'PATCH',
    `repos/{owner}/{repo}/issues/comments/${commentId}`,
    '-f',
    `body=${dropped}`,
  ])
  return patched === null
    ? { kind: 'failed' }
    : { kind: 'done', reason: 'removed', message: `comment ${commentId}` }
}

const UI_REVIEW_MARKER = '<!-- review-ui: head='

/**
 * Masks the loopback address on each review `review-ui` posted, selected by its
 * marker so a code review quoting a local URL is never edited. Every update is
 * tried before a refusal is reported, so one refusal leaves the rest masked.
 */
async function maskUiReviews(
  root: string,
  number: string,
  reviews: readonly RestReview[],
): Promise<{ readonly rewritten: number; readonly failed: boolean }> {
  const updates = reviews.flatMap((review) => {
    const body = review.body ?? ''
    if (review.id === undefined || !body.includes(UI_REVIEW_MARKER)) return []
    const masked = maskLocalAddress(body)
    if (masked === undefined) return []
    return [
      gh(root, [
        'api',
        '-X',
        'PUT',
        `repos/{owner}/{repo}/pulls/${number}/reviews/${review.id}`,
        '-f',
        `body=${masked}`,
      ]),
    ]
  })
  const results = await Promise.all(updates)
  const rewritten = results.filter((stdout) => stdout !== null).length
  return { rewritten, failed: rewritten < results.length }
}
