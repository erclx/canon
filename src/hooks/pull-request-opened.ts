import { type Check, fieldsAt, note, PASS, textAt } from '@/hooks/check'

const PULL_URL = /https:\/\/github\.com\/\S+\/pull\/[0-9]+/g

/**
 * Reminds a worker of the announcement it owes after a pull request opens. `gh pr create` names itself
 * in the command, and `git-pr` prints `opened=true` only where it opened one rather than edited it.
 */
export const pullRequestOpened: Check = async ({ canon, payload, project }) => {
  const command = textAt(fieldsAt(payload, 'tool_input'), 'command')
  const stdout = textAt(fieldsAt(payload, 'tool_response'), 'stdout')
  const isHandOpened = command.includes('gh pr create')
  if (!isHandOpened && !stdout.split('\n').includes('opened=true')) return PASS

  // A failed or refused creation prints no URL.
  const url = stdout.match(PULL_URL)?.at(-1)
  if (url === undefined) return PASS

  let text = `Pull request ${url} just opened. If this session holds a worker's channel obligation, announce it to the controller now, per role-worker.`
  // A pull request opened by hand skipped `git-pr`, so nothing has labelled it.
  if (isHandOpened) {
    const help = await canon(['labels', 'apply', '--help'], project)
    if (help?.exitCode === 0) {
      const number = url.slice(url.lastIndexOf('/') + 1)
      text += ` Run canon labels apply ${number} to label it.`
    }
  }
  return note('PostToolUse', text)
}
