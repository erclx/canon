/**
 * Every string on the page, each quoting `README.md` or marked as a paraphrase,
 * which `readmeCitations` checks. The page writes the name as Canon where the
 * README writes canon, so a sentence carrying it is marked and quotes the rest.
 */

const REPO = 'https://github.com/erclx/canon'
const NPM = 'https://www.npmjs.com/package/@erclx/canon'
const DOCS = `${REPO}/tree/main/docs`
/**
 * The origin `.github/workflows/deploy-site.yml` publishes to, which the card's
 * image URL and `astro.config.mjs` read. No README sentence states it.
 */
const ORIGIN = 'https://canon.erclx.com'

/** The README's second sentence, also the `description` in `package.json` and both manifests, kept equal by `positioning.test.ts`. */
// README.md: canon-allow-readme-paraphrase: the sentence opens on "It is" there and stands alone here. "Claude Code plugin and CLI that runs an agent's work from plan to merge, and sets up every repo the same way."
const TAGLINE =
  "A Claude Code plugin and CLI that runs an agent's work from plan to merge, and sets up every repo the same way."

export const site = {
  /** The name the social card and its alt text draw, so a change re-captures the card. */
  name: 'Canon',
  /**
   * The host, which `og:site_name` reads. LinkedIn prints it under the share
   * title, which already reads `title`, so the name there would show twice.
   */
  label: new URL(ORIGIN).host,
  origin: ORIGIN,
  /** The browser tab and the share title, which read the project name alone with no tagline after it. */
  title: 'Canon',
  description: TAGLINE,
  tagline: TAGLINE,
  /** The handle the social card signs with, rather than the copyright holder `LICENSE` names. */
  author: 'erclx',
}

export const skipLink = 'Skip to the page'

/**
 * The page's sections in the order they run, which the header, its menu, the
 * footer, and the marker for the section being read all read.
 */
export const sections = [
  // README.md: canon-allow-readme-paraphrase: short jump labels for the README's own section headings.
  { id: 'practices', label: 'Practices' },
  { id: 'checks', label: 'Checks' },
  { id: 'how', label: 'How it works' },
  { id: 'agents', label: 'Agents' },
  { id: 'install', label: 'Install' },
] as const

export const nav = {
  mark: 'Canon',
  back: 'Canon, home',
  // README.md: "Docs"
  docs: { href: DOCS, label: 'Docs' },
  github: { href: REPO, label: 'GitHub' },
  /** The menu at 900 and below, carrying every section, Docs, and GitHub. */
  menu: 'Menu',
  toggle: {
    toDark: 'Switch to dark theme',
    toLight: 'Switch to light theme',
  },
}

/** The two install commands, which the first screen copies together and Install copies one at a time. */
const COMMANDS = {
  // README.md: "claude plugin install canon --marketplace erclx/canon"
  plugin: 'claude plugin install canon --marketplace erclx/canon',
  // README.md: "bun install --global @erclx/canon"
  cli: 'bun install --global @erclx/canon',
}

/** What a copy control says after a press, in the control and to a screen reader. */
export const copyState = {
  // README.md: canon-allow-readme-paraphrase: the copy control's labels, which no README sentence carries.
  done: 'Copied',
  failed: 'Failed',
  failedStatus: 'Copy failed. Select the command and copy it by hand.',
}

export const hero = {
  // README.md: "Good engineering practice, before the code is written"
  headline: 'Good engineering practice, before the code is written',
  // README.md: canon-allow-readme-paraphrase: the name capitalized as the page writes it. "gives your coding agents guidance as each step starts, from planning a change to reviewing it."
  lead: 'Canon gives your coding agents guidance as each step starts, from planning a change to reviewing it.',
  install: {
    shown: COMMANDS.plugin,
    copied: `${COMMANDS.plugin}\n${COMMANDS.cli}`,
    // README.md: canon-allow-readme-paraphrase: the copy control's labels, which no README sentence carries.
    label: 'Copy',
    long: 'Copy the install commands',
    name: 'Copy the two install commands',
    status: 'Copied both commands',
    // README.md: canon-allow-readme-paraphrase: the README's install sentence, said of the button. "run on Linux or macOS with Claude Code 2.1.292 or later and Bun."
    note: 'Copies both commands, which run on Linux or macOS with Claude Code 2.1.292 or later and Bun.',
  },
  proof: {
    // README.md: canon-allow-readme-paraphrase: the labels around one real test and the line of `test-craft` it follows, which no README sentence carries.
    label: 'An agent loading guidance, then writing a test',
    said: 'The testing guidance says',
    /** Word for word from `claude/skills/test-craft/SKILL.md`, which `sample.test.ts` checks. */
    guidance: 'Verify one behavior per test.',
    wrote: 'The agent wrote',
    note: 'From a real session on Canon, where the guidance loads before the agent writes the test.',
  },
}

export const practicesCopy = {
  // README.md: "Practices with their sources attached"
  head: 'Practices with their sources attached',
  // README.md: "Each moment in the work has its own guidance, much of it from people who wrote it down well."
  lead: 'Each moment in the work has its own guidance, much of it from people who wrote it down well.',
  // README.md: canon-allow-readme-paraphrase: the tab row's name and the label over the skill's own line, which no README sentence carries.
  tabs: 'Moments in the work',
  told: 'What your agent is told',
}

export const checks = {
  // README.md: canon-allow-readme-paraphrase: the name capitalized as the page writes it. "Guidance is easy to skip, so" "adds checks"
  head: 'Guidance is easy to skip, so Canon adds checks',
  // README.md: canon-allow-readme-paraphrase: the README's sentence, cut at its first clause. "An agent can be stopped at three points between the plan and the merge"
  lead: 'An agent can be stopped at three points between the plan and the merge.',
  /** The three moments in the order the work reaches them, the last drawn large and filled. */
  cards: [
    {
      // README.md: "When an agent saves a plan"
      when: 'When an agent saves a plan',
      verdict: 'Blocked',
      // README.md: canon-allow-readme-paraphrase: the clause, capitalized to stand as its own sentence. "it has to read how plans are written before it can save a new one"
      line: 'It has to read how plans are written before it can save a new one.',
    },
    {
      // README.md: "When it pushes code"
      when: 'When it pushes code',
      verdict: 'Failed',
      // README.md: canon-allow-readme-paraphrase: the clause, capitalized to stand as its own sentence. "the push waits until the project's checks pass"
      line: 'The push waits until the project’s checks pass.',
    },
    {
      // README.md: "When it tries to merge"
      when: 'When it tries to merge',
      verdict: 'Denied',
      // README.md: canon-allow-readme-paraphrase: the clause, capitalized to stand as its own sentence. "the change goes in when you say so"
      line: 'The change goes in when you say so.',
    },
  ],
  setup: {
    // README.md: canon-allow-readme-paraphrase: the README's clause on turning the checks on, said to the reader. "once you turn the checks on for a project with the"
    before: 'Turn these on for each project with',
    link: 'the setup guide',
    href: `${REPO}/blob/main/docs/target/projects.md`,
  },
}

export const how = {
  // README.md: "What happens after you give it a task"
  head: 'What happens after you give it a task',
  // README.md: canon-allow-readme-paraphrase: the name capitalized as the page writes it. "You make two decisions and" "agents do the rest, each in its own session."
  lead: 'You make two decisions and Canon’s agents do the rest, each in its own session.',
  /** `you` marks a step the reader takes, which the page sets in ink where an agent's is grey. */
  steps: [
    {
      you: true,
      // README.md: "You approve the plan"
      name: 'You approve the plan',
      // README.md: "An agent writes down what it will change, and nothing is built until you say yes."
      line: 'An agent writes down what it will change, and nothing is built until you say yes.',
    },
    {
      you: false,
      // README.md: "An agent builds it"
      name: 'An agent builds it',
      // README.md: "It works in its own copy of your code and opens a pull request once the checks pass."
      line: 'It works in its own copy of your code and opens a pull request once the checks pass.',
    },
    {
      you: false,
      // README.md: "Another agent reviews it"
      name: 'Another agent reviews it',
      // README.md: "It did not write the code, so it reads it fresh, and any change to a screen is also tried in the running app."
      line: 'It did not write the code, so it reads it fresh, and any change to a screen is also tried in the running app.',
    },
    {
      you: true,
      // README.md: "You decide on the merge"
      name: 'You decide on the merge',
      // README.md: canon-allow-readme-paraphrase: the README names the merge command where the page leaves the call to the reader. "You get a reviewed pull request, and"
      line: 'You get a reviewed pull request, and merging it is up to you.',
    },
  ],
}

export const agents = {
  // README.md: "Several agents at once"
  head: 'Several agents at once',
  // README.md: "Each one works in its own copy of your code, so you can leave work running and come back to it."
  lead: 'Each one works in its own copy of your code, so you can leave work running and come back to it.',
  // README.md: canon-allow-readme-paraphrase: the caption and control under the demo, which no README sentence carries.
  note: 'A demo of Claude Code’s agent list, where you can type / or ! to try it.',
  pause: 'Pause',
  play: 'Play',
  pauseLabel: 'Pause the agent list',
  playLabel: 'Play the agent list',
  /** The strings inside the list, worded as Claude Code words its own. */
  // README.md: canon-allow-readme-paraphrase: the agent list's own prompt, menu, and hints, which no README sentence carries.
  view: {
    product: 'Claude Code',
    hint: 'describe a task for a new session',
    shellHint: 'run a shell command',
    askLabel: 'Describe a task for a new session',
    menuLabel: 'Commands',
    noMatch: 'No matching command',
    keys: '/ for Canon’s skills · ! for shell mode',
    nothingRuns: 'This is a demo, so nothing runs',
    started: 'Started a planner. This is a demo',
  },
}

export const install = {
  // README.md: canon-allow-readme-paraphrase: the README's heading with the name after it, since the page's own runs on. "Install"
  head: 'Install Canon',
  steps: [
    {
      // README.md: canon-allow-readme-paraphrase: what each command is for, condensed from the README's install sentence. "Two commands get you the plugin and the CLI"
      name: 'Add Canon to Claude Code',
      gives: 'The guidance itself',
      command: COMMANDS.plugin,
    },
    {
      name: 'Install the command line tool',
      gives: 'Canon’s guidance uses it',
      command: COMMANDS.cli,
    },
  ],
  // README.md: canon-allow-readme-paraphrase: the copy control's labels, which no README sentence carries.
  copyLabel: (command: string) => `Copy: ${command}`,
  status: 'Copied the command',
}

/**
 * The footer's line and its three link columns in order, the first listing
 * `sections` under its heading.
 */
export const footer = {
  // README.md: canon-allow-readme-paraphrase: the README's second sentence cut to what Canon is. "Claude Code plugin"
  line: 'A plugin for Claude Code',
  // README.md: canon-allow-readme-paraphrase: column headings for the footer's links, which no README sentence carries.
  heads: { page: 'On this page', read: 'Read', project: 'Project' },
  read: [
    { label: 'Docs', href: DOCS },
    {
      // README.md: "Skill map"
      label: 'Skill map',
      href: `${REPO}/blob/main/docs/workflow/skill-map.md`,
    },
  ],
  project: [
    { label: 'GitHub', href: REPO },
    { label: 'npm', href: NPM },
    // README.md: "MIT license"
    { label: 'MIT licensed', href: `${REPO}/blob/main/LICENSE` },
  ],
}
