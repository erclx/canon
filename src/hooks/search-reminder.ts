import { type Check, isFirstInSession, note, PASS, textAt } from '@/hooks/check'

/** Names the search skill once a session, and stays quiet with no session id, which would silence every later one. */
export const searchReminder: Check = async ({ payload, project }) => {
  if (textAt(payload, 'tool_name') !== 'WebSearch') return PASS
  const session = textAt(payload, 'session_id')
  if (session === '') return PASS
  if (!isFirstInSession(project, 'search-reminder', session)) return PASS

  return note(
    'PreToolUse',
    'The canon:search-craft skill carries the step before a web search, being the field and the sources it trusts, and it has not loaded in this session.',
  )
}
