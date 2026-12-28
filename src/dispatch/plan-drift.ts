import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { $ } from 'bun'
import { TRUNK_REFS } from '@/git/base'
import { gitEnv } from '@/git/env'
import { covers, readDeclarations } from '@/tasks/reach'

/** Why a plan's files could not be compared, which never means unchanged. */
export type DriftUnread = 'no-plan' | 'no-commit' | 'git-failed'

export type PlanDrift =
  | {
      readonly kind: 'read'
      /** The plan's own entries that main changed, spelled and ordered as it lists them. */
      readonly changed: readonly string[]
    }
  | { readonly kind: 'unread'; readonly reason: DriftUnread }

export type DriftReader = (root: string, plan: string) => Promise<PlanDrift>

/** The stamp a plan's Constraints section opens on. */
const MEASURED_AGAINST = /^Measured against `([0-9a-f]{7,40})`/m

/**
 * Reads which of a plan's files main changed since the commit the plan was
 * measured against. It never fetches, so it sees main as this checkout last did.
 */
export const readPlanDrift: DriftReader = async (root, plan) => {
  const path = join(root, plan)
  if (!existsSync(path)) return { kind: 'unread', reason: 'no-plan' }

  const text = await readFile(path, 'utf8')
  const commit = MEASURED_AGAINST.exec(text)?.[1]
  if (commit === undefined) return { kind: 'unread', reason: 'no-commit' }

  const paths = await changedOnMain(root, commit)
  if (paths === undefined) return { kind: 'unread', reason: 'git-failed' }

  return {
    kind: 'read',
    changed: readDeclarations(text).filter((declared) =>
      paths.some((changed) => covers(declared, changed)),
    ),
  }
}

/**
 * Diffs from where `commit` left main, so a commit on a side branch adds none
 * of its own edits. A rename lists the old path too, the one the plan knows.
 */
async function changedOnMain(
  root: string,
  commit: string,
): Promise<string[] | undefined> {
  for (const trunk of TRUNK_REFS) {
    const range = `${commit}...${trunk}`
    const diff =
      await $`git -C ${root} diff --name-only --no-renames -z ${range} --`
        .env(gitEnv())
        .quiet()
        .nothrow()
    if (diff.exitCode === 0) return diff.text().split('\0').filter(Boolean)
  }

  return undefined
}
