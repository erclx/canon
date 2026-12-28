import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { execa } from 'execa'
import { gitEnv } from '@/git/env'
import { mainWorktreeRoot } from '@/git/worktree'
import { isOwnCheckout, PROJECT_ROOT } from '@/roots/project'
import { gitRunner } from '@/commands/pr/pull'

const TRUNK = 'main'

/** What the CLI runs from, being its source and what decides how that source resolves. */
const CODE_PATHS = ['src', 'package.json', 'bun.lock', 'tsconfig.json']

export type MainCode =
  /** This process may write the merge: another project, or main's code already. */
  | { readonly kind: 'running' }
  | { readonly kind: 'hand-over'; readonly cli: string }
  | {
      readonly kind: 'behind'
      /** The code files that differ from `origin/main`, empty when another cause refused. */
      readonly files: readonly string[]
      readonly message: string
    }

/**
 * Whose code may write a merge commit for the repository at `root`. In canon's
 * own checkout only main's does, since an installed release or a branch can
 * still carry the message rules a merged change replaced.
 */
export async function readMainCode(
  root: string,
  running: string = PROJECT_ROOT,
): Promise<MainCode> {
  const main = await mainWorktreeRoot(root)
  if (!isOwnCheckout(main)) return { kind: 'running' }

  const git = gitRunner(main)
  const behind = (
    message: string,
    files: readonly string[] = [],
  ): MainCode => ({
    kind: 'behind',
    files,
    message,
  })

  const branch = (await git(['branch', '--show-current']))?.trim()
  if (branch !== TRUNK) {
    return behind(
      `The checkout at ${main} is on ${branch || 'no branch'}, so its code is not main's. Run \`git -C ${main} switch ${TRUNK}\` and try again.`,
    )
  }
  if ((await git(['fetch', '-q', 'origin', TRUNK])) === undefined) {
    return behind(
      `origin/${TRUNK} could not be fetched from ${main}, so nothing says its code is current. Check the remote and try again.`,
    )
  }

  const [differing, edited] = await Promise.all([
    changedCode(git, `origin/${TRUNK}`),
    changedCode(git, 'HEAD'),
  ])
  if (differing === undefined || edited === undefined) {
    return behind(
      `The code at ${main} could not be compared with origin/${TRUNK}. Run \`git -C ${main} status\` to see why.`,
    )
  }
  if (edited.length > 0) {
    return behind(
      `The checkout at ${main} holds edited code. Commit it on a branch or restore it, then try again.`,
      edited,
    )
  }
  if (differing.length > 0) {
    return behind(
      `The code at ${main} differs from origin/${TRUNK}. Run \`git -C ${main} pull --ff-only\` and try again.`,
      differing,
    )
  }

  return realpathSync(main) === realpathSync(running)
    ? { kind: 'running' }
    : { kind: 'hand-over', cli: join(main, 'src', 'cli.ts') }
}

/** The code files the working tree holds differently from `ref`, undefined when git could not say. */
async function changedCode(
  git: ReturnType<typeof gitRunner>,
  ref: string,
): Promise<string[] | undefined> {
  const names = await git(['diff', '--name-only', ref, '--', ...CODE_PATHS])
  return names?.split('\n').filter((name) => name !== '')
}

/** Runs the same command through another CLI, whose output and exit code become this one's. */
export async function handOver(
  cli: string,
  args: readonly string[],
): Promise<number> {
  const result = await execa(process.execPath, [cli, ...args], {
    reject: false,
    stdio: 'inherit',
    env: gitEnv(),
    extendEnv: false,
  })
  return result.exitCode ?? 1
}
