import {
  type Check,
  EDIT_TOOLS,
  fieldsAt,
  note,
  PASS,
  textAt,
} from '@/hooks/check'

/** The board under either record root. The project root is read off the path, since a linked worktree edits the main root's board. */
const TASK_FILE = /^([\s\S]+)\/(\.canon|\.claude)\/tasks\/([\s\S]*\.md)$/

const UNRENDERED = /^(?:(?:backlog\/)?index\.md$|archive\/|declined\/)/

/** Regenerates the ignored index beside an edited task, on the board or in the backlog folder, which the whole-repository walk skips. */
export const recordsIndex: Check = async ({ canon, payload, project }) => {
  if (!EDIT_TOOLS.includes(textAt(payload, 'tool_name'))) return PASS
  const path = textAt(fieldsAt(payload, 'tool_input'), 'file_path')
  const [, root, base, rest] = TASK_FILE.exec(path) ?? []
  if (root === undefined || rest === undefined || UNRENDERED.test(rest)) {
    return PASS
  }
  const folder = rest.startsWith('backlog/') ? 'tasks/backlog' : 'tasks'
  const index = `${base}/${folder}/index.md`

  // Auto-stage would add record files to whatever commit is being assembled.
  const run = await canon(
    ['indexes', 'regen', '--no-stage', '--root', root, path],
    project,
  )
  if (run === undefined) {
    return note(
      'PostToolUse',
      `canon is not on PATH, so ${index} was not regenerated and is now stale. Install the toolkit CLI or run canon indexes regen by hand.`,
    )
  }
  if (run.exitCode === 0) return PASS

  const errors = run.output
    .split('\n')
    .filter((line) => line.startsWith('ERROR: '))
    .slice(0, 5)
    .join('\n')
  return note(
    'PostToolUse',
    `The tasks index regen failed, so ${index} is now stale. Fix the frontmatter and save again. ${errors || run.output}`,
  )
}
