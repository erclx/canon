import { statSync } from 'node:fs'
import {
  type Check,
  type Fields,
  fieldsAt,
  isFields,
  note,
  parseFields,
  PASS,
  textAt,
} from '@/hooks/check'

/** Session record folders, which hold prose nobody publishes. */
const UNPUBLISHED = [
  '.claude/review/', // canon-keep-record-root
  '.claude/plans/', // canon-keep-record-root
  '.canon/tmp/',
  '.canon/review/',
  '.canon/plans/',
]

const isFile = (path: string): boolean =>
  statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** Every text this write put in the file, which a colon finding has to come from. */
function writtenText(input: Fields): string {
  const edits = Array.isArray(input.edits) ? input.edits.filter(isFields) : []
  return [
    textAt(input, 'new_string'),
    textAt(input, 'content'),
    ...edits.map((edit) => textAt(edit, 'new_string')),
  ].join('\n')
}

/** One finding class across every audited entry, a line per finding. */
function linesOf(
  record: Fields,
  key: string,
  format: (finding: Fields) => string,
): string {
  const entries = Array.isArray(record.entries)
    ? record.entries.filter(isFields)
    : []
  return entries
    .flatMap((entry) => {
      const findings = entry[key]
      return Array.isArray(findings) ? findings.filter(isFields) : []
    })
    .map(format)
    .filter((line) => line !== '')
    .join('\n')
}

const at = (finding: Fields): string =>
  `:${finding.line}:${Number(finding.column) + 1}`

const gating = (finding: Fields): string => (finding.gating ? '  gating' : '')

function densityLine(finding: Fields): string {
  const limit = finding.limit ?? null
  const what =
    finding.kind === 'table-then-list'
      ? 'a list follows the table with no lead sentence'
      : limit === null
        ? 'opens with neither a paragraph nor a table'
        : `${finding.value} past ${limit}`
  return `:${finding.line}  ${finding.kind}  ${what}${gating(finding)}`
}

/** The message for each finding class the record holds, in the order the write hears them. */
function sections(record: Fields, file: string, written: string): string[] {
  const classes: readonly (readonly [string, string])[] = [
    [
      linesOf(record, 'bans', (ban) => `${at(ban)}  ${ban.kind}  ${ban.term}`),
      `markdown.md violations in ${file}. Split the sentence or rewrite it. A colon or a comma standing where the em dash was is the same sentence. A code span is the answer only where the token is genuinely an identifier under discussion.`,
    ],
    [
      linesOf(
        record,
        'headingCase',
        (heading) => `:${heading.line}  ${heading.text}`,
      ),
      `headings in ${file} are not sentence case. Lowercase every word after the first unless it is a proper noun, and leave a proper noun as it is.`,
    ],
    [
      // A colon counts only where its lead word appears in this write's text.
      linesOf(record, 'colons', (colon) => {
        const lead = textAt(colon, 'lead')
        return lead !== '' && written.includes(`${lead}:`)
          ? `${at(colon)}  ${colon.text}`
          : ''
      }),
      `this write added a colon in the middle of a sentence in ${file}. A colon belongs after a label or at the end of a line introducing a list. Split the sentence or rewrite it.`,
    ],
    [
      linesOf(record, 'density', densityLine),
      `${file} breaks the markdown density limits, being a 350-character paragraph, 2 paragraphs in a row, a 200-character bullet, 5 plain bullets in a row, no H4, and a paragraph or table opening every H3, a 120-character table cell, and no list directly after a table. Split each block at its seam rather than trimming words to pass. A finding marked gating fails the push.`,
    ],
    [
      linesOf(
        record,
        'tables',
        (table) =>
          `:${table.line}  ${table.kind}  ${table.value} past ${table.limit}`,
      ),
      `${file} breaks the markdown table limits that report, being 8 body rows and a code span holding a run past 30 characters. These never fail a push. Split a long table into groups each under a lead sentence, and move a wide token out of the table.`,
    ],
    [
      linesOf(
        record,
        'referenceShape',
        (shape) =>
          `:${shape.line}  ${shape.kind}  ${shape.text}${gating(shape)}`,
      ),
      `${file} is marked kind: reference and breaks its shape, being an opening, then Output, Refusals, and See also, each at most once and in that order, no H3, and no flag table. Point at the command's own --help for flags. A finding marked gating fails the push.`,
    ],
  ]
  return classes.flatMap(([lines, message]) =>
    lines === '' ? [] : [`Standards-audit: ${message}\n${lines}`],
  )
}

/** Hands back what `canon markdown audit` finds in a markdown file after an edit, and never blocks. */
export const standardsAudit: Check = async ({ canon, payload, project }) => {
  const input = fieldsAt(payload, 'tool_input')
  const file = (
    textAt(input, 'file_path') ||
    textAt(fieldsAt(payload, 'tool_response'), 'filePath')
  ).replaceAll('\\', '/')
  if (!file.endsWith('.md')) return PASS
  if (UNPUBLISHED.some((folder) => file.includes(folder))) return PASS
  if (!isFile(file)) return PASS

  const messages: string[] = []
  const run = await canon(['markdown', 'audit', file, '--json'], project)
  const record = parseFields(run?.stdout ?? '')
  if (run === undefined) {
    messages.push(
      `Standards-audit: nothing checked in ${file}. Found no \`canon\` binary on PATH. Install one with \`bun add -g @erclx/canon\`.`,
    )
  } else if (record === undefined) {
    messages.push(
      `Standards-audit: nothing checked in ${file}. \`canon markdown audit\` returned no record, which it does when it declines to measure. It needs a git repository to build its corpus.`,
    )
  } else {
    // An empty ban set measures nothing, so it is read beside the findings.
    const empty = fieldsAt(record, 'bans').emptySets
    if (Array.isArray(empty) && empty.length > 0) {
      messages.push(
        `Standards-audit: the shipped ban set is empty for ${empty.join(', ')}, so ${file} was checked against a narrowed set. Reinstall the toolkit with \`bun add -g @erclx/canon\`.`,
      )
    }
    messages.push(...sections(record, file, writtenText(input)))
  }
  if (messages.length === 0) return PASS
  return note('PostToolUse', messages.join('\n'))
}
