import { palette } from '@/cli/ui'

const HELP_WIDTH = 80
const SIGNATURE_WIDTH = 19
const SANDBOX_SIGNATURE_WIDTH = 26
const ROW_INDENT = '│    '.length

type CommandRow = [signature: string, description: string]
type HelpStream = { isTTY?: boolean }

// Mirrors the README's domain table. A command needs a row here, or
// help-option.test.ts fails, and a `canon <verb>` line in claude/skills/canon-cli
// or a TOOLKIT_ONLY name, or canon-cli-skill.test.ts fails.
export const COMMAND_GROUPS: { title: string; rows: CommandRow[] }[] = [
  {
    title: 'Project',
    rows: [
      ['init [path]', 'Bootstrap a project with toolkit domains'],
      ['sync [path]', 'Sync all installed domains in a project'],
      ['upgrade', 'Reinstall the CLI with the manager that installed it'],
      ['migrate [cmd]', 'Move a project off a retired name or layout'],
      ['changelog', 'Read the releases between a stamp and this binary'],
      ['targets [cmd]', 'Projects this toolkit installed into'],
    ],
  },
  {
    title: 'Domains',
    rows: [
      ['gov [cmd]', 'Governance rules'],
      ['tooling [cmd]', 'Tooling stacks'],
      ['claude [cmd]', 'Claude workflow'],
      ['indexes [cmd]', 'Regenerate index.md files'],
      ['docs [cmd|topic]', 'Emit toolkit reference docs'],
    ],
  },
  {
    title: 'Author and render',
    rows: [
      ['design [cmd]', 'Design system'],
      ['capture [source]', 'Render HTML capture sources to PNG'],
      ['serve [dir]', 'Serve a directory on localhost, print the link'],
      ['prototype [cmd]', 'Publish a board prototype with its version bar'],
      ['inventory [subj]', 'Report one computed value across routes or frames'],
      ['drive <url> <run>', 'Walk a page through interactions, measure each'],
      ['browser [args]', 'Drive the pinned agent browser CLI'],
      ['take <url> <plan>', 'Film a web app with a click log and camera track'],
      ['transcripts <url>', 'Fetch a YouTube transcript with frontmatter'],
    ],
  },
  {
    title: 'Session and ship',
    rows: [
      ['sandbox [cat:cmd]', 'Provision and run sandbox scenarios'],
      ['tasks [cmd]', 'Task board'],
      ['dispatch [cmd]', 'Hand-launch prompts queue'],
      ['intake [cmd]', 'Intake folders under .canon/intake/'],
      ['records [cmd]', 'Session records'],
      ['sessions [cmd]', 'Resolve live sessions to worktree and branch'],
      ['worktrees [cmd]', 'Reclaim worktrees whose branches merged'],
      ['hooks [cmd]', 'Run the steps a git hook drives'],
      ['pr [cmd]', 'Read a pull request'],
      ['upstream [cmd]', 'Read Claude Code releases'],
      ['feedback', 'File toolkit feedback as a GitHub issue'],
    ],
  },
  {
    title: 'Repo reports',
    rows: [
      ['audits [cmd]', 'Run every health check as one set'],
      ['gate [cmd]', 'Run the merge gate stage by stage'],
      ['secrets [cmd]', 'Scan the shipped tree for credentials'],
      ['deps [cmd]', 'Read the dependency set for advisories'],
      ['labels [cmd]', 'Read a changed set against the label map'],
      ['comments [cmd]', 'Measure comment density and trend'],
      ['code [cmd]', 'Report source against the code standards'],
      ['context [cmd]', 'Report context folder health'],
      ['markdown [cmd]', 'Report markdown against the shipped bans'],
      ['census [path]', 'Report file count, extensions, and line totals'],
      ['history [path]', 'Report weekly delivery trend from git'],
    ],
  },
]

const SANDBOX_ROWS: CommandRow[] = [
  ['canon sandbox', 'Interactive scenario picker'],
  ['canon sandbox git:commit', 'Run specific scenario'],
  ['canon sandbox reset', 'Reset sandbox to baseline'],
  ['canon sandbox clean', 'Wipe the sandbox'],
]

const EXAMPLES = [
  'canon sync ../my-app',
  'canon sandbox git:commit',
  'canon gov install node',
  'canon gov sync ../my-app',
  'canon gov restated --json',
  'canon markdown audit docs/',
  'canon init ../my-app',
  'canon tooling sync base',
  'canon claude init',
  'canon indexes regen',
  'canon indexes regen --dry-run --json',
  'canon docs list --json',
  'canon docs agents',
  'canon capture web/public/previews/design-tokens/index.html --selector body --out assets/evidence',
  'canon prototype publish .canon/board/<project>/assets/prototype --what "<change>" --who "the operator" --look same',
  'canon inventory color --frames http://127.0.0.1:4173/frames/<project>/<page>/<frame>.html --json',
  'canon drive http://localhost:4173 run.json --json',
  'canon take http://localhost:4173 plan.json --out takes --json',
  'pbpaste | canon feedback',
  'canon transcripts https://youtu.be/VIDEO_ID',
  'canon tasks --help --all',
  'canon tasks archive --pull-request 673 --json',
  'canon intake list toolkit-overview --unread --json',
  'canon comments scan src --json',
  'canon context audit --json',
  'canon markdown audit .claude/rules --json',
  'canon records validate plans',
  'canon records size --json',
  'canon records push --json',
  'canon sessions list --json',
  'canon worktrees list --json',
  'canon worktrees reclaim --dry-run',
  'canon hooks post-merge',
  'canon secrets scan --json',
  'canon deps audit --json',
  'canon labels audit --json',
  'canon census --json',
  'canon history --weeks 26 --json',
  'canon audits run --json',
  'canon gate run --all',
  'canon upgrade --json',
  'canon upstream fetch --since 2.1.256 --json',
]

// The frame follows stdout's TTY state rather than `palette`, whose blank
// palette keeps every glyph so the stderr frames a captured run quotes stay
// framed. A glyph is rendering rather than color, so NO_COLOR keeps it.
function isFramed(stream: HelpStream): boolean {
  return stream.isTTY === true
}

function gutter(stream: HelpStream): string {
  if (!isFramed(stream)) return ''
  const { GREY, NC } = palette(stream)
  return `${GREY}│${NC}`
}

// A row past the width is cut rather than wrapped, since a wrapped row breaks
// the alignment the grouping exists to buy. The cut is computed from the framed
// prefix in both forms, so a pipe carries the same text as a terminal.
export function commandRow(
  signature: string,
  description: string,
  stream: HelpStream,
): string {
  const { GREY, NC } = palette(stream)
  const room = HELP_WIDTH - ROW_INDENT - SIGNATURE_WIDTH - '# '.length
  const text =
    description.length > room
      ? `${description.slice(0, room - 1)}…`
      : description
  return `${gutter(stream)}    ${signature.padEnd(SIGNATURE_WIDTH)}${GREY}# ${text}${NC}`
}

export function renderHelp(stream: HelpStream): string {
  const { GREY, NC, WHITE } = palette(stream)
  const bar = gutter(stream)
  const usage = `${WHITE}Usage:${NC} canon [command]`
  const lines = [
    ...(isFramed(stream)
      ? [`${GREY}┌${NC}`, `${GREY}├${NC} ${usage}`]
      : [usage]),
    bar,
    `${bar}  ${WHITE}Commands:${NC}`,
    ...COMMAND_GROUPS.flatMap((group) => [
      bar,
      `${bar}  ${WHITE}${group.title}${NC}`,
      ...group.rows.map(([signature, description]) =>
        commandRow(signature, description, stream),
      ),
    ]),
    bar,
    `${bar}  ${WHITE}Sandbox:${NC}`,
    ...SANDBOX_ROWS.map(
      ([signature, description]) =>
        `${bar}    ${signature.padEnd(SANDBOX_SIGNATURE_WIDTH)}${GREY}# ${description}${NC}`,
    ),
    bar,
    `${bar}  ${WHITE}Examples:${NC}`,
    ...EXAMPLES.map((example) => `${bar}    ${example}`),
    ...(isFramed(stream) ? [`${GREY}└${NC}`] : []),
  ]
  return lines.join('\n')
}
