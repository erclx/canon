import { resolve } from 'node:path'
import type { Command } from 'commander'
import { intro, logInfo, logStep, logWarn, outro, plural } from '@/cli/ui'
import {
  gh,
  parsePullNumber,
  POSITIVE_WHOLE,
  PULL_REFUSALS,
  type ReadOptions,
  readPull,
  refusePull,
  refuseWith,
} from '@/commands/pr/pull'
import { severityOf } from '@/pr/threads'

const RESOLVE_REFUSALS = {
  'gh-missing': PULL_REFUSALS['gh-missing'],
  'gh-failed':
    'The threads on this pull request could not be read whole, so none was resolved.',
  'bad-input': 'No thread was resolved.',
  'not-a-finding':
    'A thread named here was opened by a person or another account, so none was resolved. A reviewer resolves the findings it opened and no other.',
  'resolve-failed':
    'GitHub did not resolve every thread. Run the verb again, since a thread already resolved is left as it is.',
} as const

export function registerResolve(pr: Command): void {
  pr.command('resolve')
    .description('Resolve the review threads a reviewer confirmed as fixed')
    .argument('<number>', 'Pull request the threads sit on')
    .argument(
      '<comment-id...>',
      'The comment that opened each thread, as `canon pr thread --threads` lists it',
    )
    .helpOption('-h, --help', 'Show this help message')
    .option('--root <path>', 'Repository to read, defaulting to the cwd')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Takes only a thread this account opened on a finding, being one whose first',
        'comment opens on a severity. Every id is checked before the first write, so',
        'one wrong id resolves nothing. The read and the write are GraphQL calls,',
        'since REST has neither.',
        '',
        'Record: number, reason, resolved, already, the last two being comment ids.',
        'A thread that was already resolved counts as done.',
        '',
        'Refusals, read off `reason`:',
        '  bad-input       a malformed number or id, or an id that opened no thread',
        '                  on this pull request, with those ids in `comments`',
        '  not-a-finding   a person or another account opened a thread named here,',
        '                  with those ids in `comments`',
        '  no-pull         no pull request carries the number',
        '  gh-missing      `gh` is not on the path',
        '  gh-failed       the pull request or a page of threads could not be read',
        '  rate-limited    GitHub refused a read for a spent quota, named with',
        '                  `bucket` and `resetAt`, so wait for the reset',
        '  resolve-failed  a write failed, with `resolved` and `left`',
        '',
        'Exit codes:',
        '  0  every thread named is resolved',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon pr resolve 1341 4818273689 --json',
        '',
      ].join('\n'),
    )
    .action(async (number: string, ids: string[], opts: ReadOptions) => {
      process.exitCode = await runResolve(number, ids, opts)
    })
}

/** What only GraphQL says about a thread, keyed by the comment that opened it. */
export interface ThreadState {
  readonly node: string
  readonly comment: number
  readonly isResolved: boolean
  /** Whether this account opened it on a finding, rather than a person or a bot. */
  readonly isOwnFinding: boolean
}

const THREADS_QUERY = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { id isResolved comments(first: 1) { nodes { databaseId body viewerDidAuthor } } }
      }
    }
  }
}`

const RESOLVE_MUTATION =
  'mutation($id: ID!) { resolveReviewThread(input: {threadId: $id}) { thread { isResolved } } }'

interface ThreadsPage {
  readonly data?: {
    readonly repository?: {
      readonly pullRequest?: {
        readonly reviewThreads: {
          readonly pageInfo: {
            readonly hasNextPage: boolean
            readonly endCursor: string | null
          }
          readonly nodes: readonly {
            readonly id: string
            readonly isResolved: boolean
            readonly comments: {
              readonly nodes: readonly {
                readonly databaseId: number
                readonly body: string
                readonly viewerDidAuthor: boolean
              }[]
            }
          }[]
        }
      } | null
    }
  }
}

/** Every thread on a pull request, or undefined when any page went unread. */
export async function readThreadStates(
  root: string,
  number: string,
): Promise<readonly ThreadState[] | undefined> {
  const states: ThreadState[] = []
  let after: string | null = null
  do {
    const stdout = await gh(root, [
      'api',
      'graphql',
      '-F',
      'owner={owner}',
      '-F',
      'name={repo}',
      '-F',
      `number=${number}`,
      ...(after === null ? [] : ['-f', `after=${after}`]),
      '-f',
      `query=${THREADS_QUERY}`,
    ])
    const page = stdout === null ? undefined : parseThreads(stdout)
    if (page === undefined) return undefined
    for (const { id, isResolved, comments } of page.nodes) {
      const [opener] = comments.nodes
      if (opener === undefined) continue
      states.push({
        node: id,
        comment: opener.databaseId,
        isResolved,
        isOwnFinding:
          opener.viewerDidAuthor && severityOf(opener.body) !== undefined,
      })
    }
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
  } while (after !== null)
  return states
}

function parseThreads(stdout: string) {
  try {
    const page = JSON.parse(stdout) as ThreadsPage
    return page.data?.repository?.pullRequest?.reviewThreads
  } catch {
    return undefined
  }
}

/** Resolves one thread, reading the flag back since a mutation can answer with errors and no change. */
async function resolveThread(root: string, node: string): Promise<boolean> {
  const stdout = await gh(root, [
    'api',
    'graphql',
    '-f',
    `id=${node}`,
    '-f',
    `query=${RESOLVE_MUTATION}`,
  ])
  if (stdout === null) return false
  try {
    const { data } = JSON.parse(stdout) as {
      data?: { resolveReviewThread?: { thread?: { isResolved?: boolean } } }
    }
    return data?.resolveReviewThread?.thread?.isResolved === true
  } catch {
    return false
  }
}

async function runResolve(
  number: string,
  ids: readonly string[],
  opts: ReadOptions,
): Promise<number> {
  const root = resolve(opts.root ?? process.cwd())
  const emitJson = opts.json ?? false

  intro('canon pr resolve')

  const parsed = parsePullNumber(number)
  if (parsed.kind === 'refused') return refusePull(parsed, emitJson, root)

  const refuse = (
    reason: keyof typeof RESOLVE_REFUSALS,
    extra: Record<string, unknown> = {},
    lead = '',
  ): number =>
    refuseWith(reason, `${lead}${RESOLVE_REFUSALS[reason]}`, emitJson, root, {
      number: Number(number),
      ...extra,
    })

  const malformed = ids.find((id) => !POSITIVE_WHOLE.test(id))
  if (malformed !== undefined) {
    return refuse(
      'bad-input',
      { input: malformed },
      `${JSON.stringify(malformed)} is not a comment id, which is a positive whole number. `,
    )
  }
  if (Bun.which('gh') === null) return refuse('gh-missing')

  const pull = await readPull(root, number)
  if (pull.kind === 'refused') {
    return pull.reason === 'no-pull'
      ? refusePull(pull, emitJson, root)
      : refuse('gh-failed')
  }
  const states = await readThreadStates(root, number)
  if (states === undefined) return refuse('gh-failed')

  const comments = [...new Set(ids.map(Number))]
  const byComment = new Map(states.map((state) => [state.comment, state]))
  const missing = comments.filter((id) => !byComment.has(id))
  if (missing.length > 0) {
    return refuse(
      'bad-input',
      { comments: missing },
      `No thread on pull request #${number} opens on comment ${missing.join(', ')}. `,
    )
  }
  const named = comments.flatMap((id) => byComment.get(id) ?? [])
  const others = named.filter(({ isOwnFinding }) => !isOwnFinding)
  if (others.length > 0) {
    return refuse('not-a-finding', {
      comments: others.map(({ comment }) => comment),
    })
  }

  const already = named.filter(({ isResolved }) => isResolved)
  const open = named.filter(({ isResolved }) => !isResolved)
  const done: number[] = []
  for (const { node, comment } of open) {
    if (!(await resolveThread(root, node))) {
      const left = open.slice(done.length).map((thread) => thread.comment)
      logWarn(`${plural(left.length, 'thread')} left open: ${left.join(', ')}`)
      return refuse('resolve-failed', { resolved: done, left })
    }
    done.push(comment)
  }

  logStep('Resolved')
  logInfo(
    `${plural(done.length, 'thread')} on #${number}, and ${already.length} already resolved`,
  )
  outro()
  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({
        root,
        number: Number(number),
        reason: 'resolved',
        resolved: done,
        already: already.map(({ comment }) => comment),
      })}\n`,
    )
  }
  return 0
}
