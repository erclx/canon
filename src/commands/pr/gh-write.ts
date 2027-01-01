import { execa } from 'execa'
import { GH_TIMEOUT_MS } from '@/commands/pr/pull'
import { gitEnv } from '@/git/env'
import type { WriteOutcome } from '@/pr/post'

type GhFailure = Exclude<WriteOutcome, { kind: 'sent' }>

type GhAnswer =
  | { readonly kind: 'answered'; readonly row: Record<string, unknown> }
  | GhFailure

/** The `errors` GitHub put in a refusal's body, which gh prints on stdout and leaves out of stderr. */
function githubErrors(stdout: string): string {
  try {
    const { errors } = JSON.parse(stdout) as { errors?: unknown }
    return errors === undefined ? '' : ` ${JSON.stringify(errors)}`
  } catch {
    return ''
  }
}

/** One `gh api` call, telling GitHub's refusal from no answer, since only the first proves nothing landed. */
async function runGh(
  root: string,
  args: readonly string[],
  fields?: Record<string, unknown>,
): Promise<{ readonly kind: 'ran'; readonly stdout: string } | GhFailure> {
  const result = await execa(
    'gh',
    ['api', ...args, ...(fields === undefined ? [] : ['--input', '-'])],
    {
      cwd: root,
      timeout: GH_TIMEOUT_MS,
      env: gitEnv(),
      extendEnv: false,
      reject: false,
      ...(fields !== undefined && { input: JSON.stringify(fields) }),
    },
  )
  const stdout = String(result.stdout ?? '')
  if (!result.failed) return { kind: 'ran', stdout }

  const stderr = String(result.stderr ?? '').trim()
  if (result.code === 'ENOENT') {
    return { kind: 'refused', detail: 'gh is not on the path.' }
  }
  if (result.timedOut) {
    return {
      kind: 'unconfirmed',
      detail: `gh gave no answer in ${GH_TIMEOUT_MS / 1000} seconds.`,
    }
  }
  const status = Number(/\(HTTP (\d{3})\)/.exec(stderr)?.[1])
  const isClientError = status >= 400 && status < 500
  if (isClientError) {
    return {
      kind: 'refused',
      status,
      detail: `${stderr}${githubErrors(stdout)}`,
    }
  }
  // gh exits 4 when it holds no login, before it sends anything.
  if (result.exitCode === 4) return { kind: 'refused', detail: stderr }
  return { kind: 'unconfirmed', detail: stderr }
}

/** One `gh api` call answering with a record, its JSON fields sent on stdin so no shell or flag reads the text. */
export async function callGh(
  root: string,
  args: readonly string[],
  fields?: Record<string, unknown>,
): Promise<GhAnswer> {
  const result = await runGh(root, args, fields)
  if (result.kind !== 'ran') return result
  try {
    const row: unknown = JSON.parse(result.stdout)
    if (typeof row === 'object' && row !== null) {
      return { kind: 'answered', row: row as Record<string, unknown> }
    }
  } catch {
    // Falls through, since text that is not JSON says nothing about the write.
  }
  return { kind: 'unconfirmed', detail: 'gh answered with no record.' }
}

/** One write, sent once and answered with the id and address of what it left up. */
export async function sendGh(
  root: string,
  method: 'POST' | 'PUT' | 'PATCH',
  path: string,
  fields: Record<string, unknown>,
): Promise<WriteOutcome> {
  const answer = await callGh(root, ['-X', method, path], fields)
  if (answer.kind !== 'answered') return answer
  const { id, html_url: url } = answer.row
  return typeof id === 'number' && typeof url === 'string'
    ? { kind: 'sent', posted: { id, url } }
    : { kind: 'unconfirmed', detail: 'gh answered with no id.' }
}

/** One delete, which GitHub answers with no body. */
export async function deleteGh(
  root: string,
  path: string,
): Promise<{ readonly kind: 'deleted' } | GhFailure> {
  const result = await runGh(root, ['-X', 'DELETE', path])
  return result.kind === 'ran' ? { kind: 'deleted' } : result
}
