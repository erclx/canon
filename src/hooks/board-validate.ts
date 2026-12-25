import {
  type Check,
  EDIT_TOOLS,
  fieldsAt,
  isFields,
  parseFields,
  note,
  PASS,
  textAt,
} from '@/hooks/check'

/** The ordering file under either record root, the project root read off the path as `records-index` reads it. */
const ORDERING_FILE = /^([\s\S]+)\/(?:\.canon|\.claude)\/tasks\/priority\.md$/

const FINDINGS_SHOWN = 10

/** Reports what `canon tasks validate` finds after an edit to the board's ordering file, and never blocks. */
export const boardValidate: Check = async ({ canon, payload, project }) => {
  if (!EDIT_TOOLS.includes(textAt(payload, 'tool_name'))) return PASS
  const path = textAt(fieldsAt(payload, 'tool_input'), 'file_path')
  const root = ORDERING_FILE.exec(path)?.[1]
  if (root === undefined) return PASS

  const run = await canon(
    ['tasks', 'validate', '--json', '--root', root],
    project,
  )
  if (run === undefined) {
    return note(
      'PostToolUse',
      'canon is not on PATH, so the board edit was not validated. Run canon tasks validate by hand.',
    )
  }

  // Exit 2 carries findings, so the record decides rather than the exit code.
  const record = parseFields(run.stdout) ?? {}
  if (record.ok === false) {
    const why = textAt(record, 'message') || textAt(record, 'reason')
    return note(
      'PostToolUse',
      `canon tasks validate refused the board after this edit: ${why}`,
    )
  }
  if (record.ok !== true) {
    return note(
      'PostToolUse',
      'canon tasks validate wrote no record after this edit, so the board was not validated.',
    )
  }

  const findings = Array.isArray(record.findings)
    ? record.findings.filter(isFields)
    : []
  if (findings.length === 0) return PASS
  const lines = findings
    .slice(0, FINDINGS_SHOWN)
    .map(
      (finding) =>
        `- ${textAt(finding, 'kind')}: ${textAt(finding, 'subject')} ${textAt(finding, 'message')}`,
    )
  return note(
    'PostToolUse',
    [
      'The board edit left findings. Rewrite the rows through canon tasks place, promote, move, block, or launch, which derive every cell but Waiting on and Launch.',
      ...lines,
    ].join('\n'),
  )
}
