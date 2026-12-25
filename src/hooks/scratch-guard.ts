import {
  type Check,
  fieldsAt,
  isFirstInSession,
  note,
  PASS,
  textAt,
} from '@/hooks/check'

const SYSTEM_TEMP = [
  '/tmp/',
  '\\tmp\\',
  '/Temp/',
  '\\Temp\\',
  '/var/folders/',
] as const

/** A background session's own temp folder, matched by shape since the environment may not carry its path. */
const JOB_TEMP = /\/\.claude\/jobs\/[\s\S]*\/tmp\//

/** The project root is stripped first, so a project under a temp folder never matches on its own path. */
function isSystemTemp(path: string, project: string): boolean {
  if (path.includes('/.canon/tmp/') || JOB_TEMP.test(path)) return false
  const matched = path.startsWith(`${project}/`)
    ? path.slice(project.length)
    : path
  return SYSTEM_TEMP.some((folder) => matched.includes(folder))
}

/** Names the project's scratch folder once a session, on a write aimed at system temp. */
export const scratchGuard: Check = async ({ payload, project }) => {
  if (!['Write', 'Edit'].includes(textAt(payload, 'tool_name'))) return PASS
  const path = textAt(fieldsAt(payload, 'tool_input'), 'file_path')
  if (!isSystemTemp(path, project)) return PASS
  const session = textAt(payload, 'session_id') || 'none'
  if (!isFirstInSession(project, 'scratch-guard', session)) return PASS

  return note(
    'PreToolUse',
    "This write targets system temp. The project's scratch folder is .canon/tmp/<slug>/ at the project root, per the Scratch rule (scratch.md, under canon/ in the installed governance rules).",
  )
}
