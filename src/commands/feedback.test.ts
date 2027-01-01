import {
  copyFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FOLLOW_UP_FIELDS,
  REQUIRED_FIELDS,
  deriveDomainLabels,
  deriveTitle,
  followUpProblem,
  missingField,
  missingFieldMessage,
  missingFollowUpField,
  parseSections,
  readField,
  titleWarning,
} from '@/feedback/body'
import { feedbackRoute } from '@/feedback/list'
import { PROJECT_ROOT } from '@/roots/project'

function report(overrides: Record<string, string> = {}): string {
  const fields: Record<string, string> = {
    'From project': 'canon',
    Surface: 'plugin skill, git-commit',
    Observed: 'it broke',
    Expected: 'unclear',
    Repro: 'none',
    'Proposed fix': 'open',
    ...overrides,
  }
  const sections = Object.entries(fields)
    .filter(([, value]) => value !== '')
    .map(([heading, value]) => `### ${heading}\n\n${value}`)
    .join('\n\n')
  return `## Toolkit feedback\n\n${sections}\n`
}

describe('parseSections', () => {
  it('should read each ### heading as a field carrying its body', () => {
    const sections = parseSections(report())

    expect(sections.get('surface')).toBe('plugin skill, git-commit')
    expect(sections.get('observed')).toBe('it broke')
    expect(sections.get('proposed fix')).toBe('open')
  })

  it('should keep a multi-line field body whole', () => {
    const body = report({ Observed: 'first line\nsecond line' })

    expect(readField(body, 'Observed')).toBe('first line\nsecond line')
  })

  it('should not read the retired bold form as a field', () => {
    const body =
      '## Toolkit feedback\n\n**Surface:** plugin skill, git-commit\n'

    expect(readField(body, 'Surface')).toBeUndefined()
  })

  it('should ignore the report title, which is not a field', () => {
    expect(parseSections(report()).has('toolkit feedback')).toBe(false)
  })

  it('should read a ### line inside a fenced block as body, not a field', () => {
    const fenced = ['```bash', '### not a field', 'canon feedback', '```'].join(
      '\n',
    )
    const body = report({ Repro: fenced })

    expect(readField(body, 'Repro')).toBe(fenced)
    expect(parseSections(body).has('not a field')).toBe(false)
  })

  it('should keep the fields following a fenced block', () => {
    const body = report({ Repro: '```\n### fenced\n```' })

    expect(readField(body, 'Proposed fix')).toBe('open')
  })

  it('should read each optional suggested-shape field as its own section', () => {
    const body = report({
      'Suggested shape': 'a template',
      Why: '- one reason',
      Links: 'https://example.com',
    })

    const sections = parseSections(body)

    expect(sections.get('suggested shape')).toBe('a template')
    expect(sections.get('why')).toBe('- one reason')
    expect(sections.get('links')).toBe('https://example.com')
  })

  it('should keep a three-backtick block holding ### lines inside a four-backtick fence', () => {
    const shape = [
      '````markdown',
      '### Outer',
      '```bash',
      '### inner heading',
      '```',
      '### still body',
      '````',
    ].join('\n')
    const body = report({ 'Suggested shape': shape, Why: 'because' })

    const sections = parseSections(body)

    expect(sections.get('suggested shape')).toBe(shape)
    expect(sections.has('outer')).toBe(false)
    expect(sections.has('inner heading')).toBe(false)
    expect(sections.has('still body')).toBe(false)
    expect(sections.get('why')).toBe('because')
  })

  it('should not close a backtick fence on a tilde line', () => {
    const fenced = ['```', '~~~', '### body', '```'].join('\n')
    const body = report({ Repro: fenced })

    expect(readField(body, 'Repro')).toBe(fenced)
    expect(parseSections(body).has('body')).toBe(false)
  })

  it('should read an indented fence as a fence', () => {
    const fenced = ['  ```', '### body', '  ```'].join('\n')
    const body = report({ Repro: fenced })

    expect(parseSections(body).has('body')).toBe(false)
  })
})

describe('missingField', () => {
  it('should find nothing missing in a report carrying every required field', () => {
    expect(missingField(report())).toBeUndefined()
  })

  it('should find nothing missing in a report without the optional suggested-shape fields', () => {
    const body = report({ 'Suggested shape': '', Why: '', Links: '' })

    expect(missingField(body)).toBeUndefined()
  })

  it('should find nothing missing in a report carrying the optional fields', () => {
    const body = report({ 'Suggested shape': 'x', Why: 'y', Links: 'z' })

    expect(missingField(body)).toBeUndefined()
  })

  it.each(REQUIRED_FIELDS)(
    'should name %s when its section is absent',
    (field) => {
      const body = report({ [field]: '' })

      expect(missingField(body)).toBe(field)
    },
  )

  it('should name a required field whose section is present but empty', () => {
    const body = '## Toolkit feedback\n\n### Surface\n\n### Observed\n\nbroke\n'

    expect(missingField(body)).toBe('Surface')
  })

  it('should name the first missing field rather than every one', () => {
    expect(missingField('## Toolkit feedback\n')).toBe('Surface')
  })

  it('should name every required field in the repair message', () => {
    const message = missingFieldMessage('Surface')

    expect(message).toContain('### Surface')
    expect(message).toContain('### Observed')
    expect(message).toContain('### Proposed fix')
  })
})

describe('deriveTitle', () => {
  it('should take the title line over the surface', () => {
    const body = report({ Title: 'the audit misses nested lists' })

    expect(deriveTitle(body)).toEqual({
      title: 'feedback: the audit misses nested lists',
    })
  })

  it('should read only the first line of the title field', () => {
    const body = report({ Title: 'the audit stops early\nand says nothing' })

    expect(deriveTitle(body).title).toBe('feedback: the audit stops early')
  })

  it('should carry the prefix once when the writer typed it', () => {
    const body = report({ Title: 'Feedback: the audit stops early' })

    expect(deriveTitle(body).title).toBe('feedback: the audit stops early')
  })

  it('should keep a title of exactly the limit whole', () => {
    const subject = `${'x'.repeat(57)} tail`

    expect(deriveTitle(report({ Title: subject }))).toEqual({
      title: `feedback: ${subject}`,
    })
  })

  it('should cut a long title at the last whole word inside the limit', () => {
    const body = report({ Title: `${'x'.repeat(50)} whole severed words` })

    expect(deriveTitle(body)).toEqual({
      title: `feedback: ${'x'.repeat(50)} whole`,
      problem: 'cut',
    })
  })

  it('should keep a last word that ends on the limit', () => {
    const body = report({ Title: `${'x'.repeat(57)} tail more` })

    expect(deriveTitle(body).title).toBe(`feedback: ${'x'.repeat(57)} tail`)
  })

  it('should cut inside a word longer than the limit', () => {
    const body = report({ Title: 'x'.repeat(200) })

    expect(deriveTitle(body)).toEqual({
      title: `feedback: ${'x'.repeat(62)}`,
      problem: 'cut',
    })
  })

  it.each([
    ['no title heading', report()],
    [
      'an empty title heading',
      report().replace('### Surface', '### Title\n\n### Surface'),
    ],
    ['a title holding the prefix alone', report({ Title: 'feedback:' })],
  ])('should fall back to the surface with %s', (_, body) => {
    expect(deriveTitle(body)).toEqual({
      title: 'feedback: plugin skill, git-commit',
      problem: 'untitled',
    })
  })

  it('should cut a long surface at a whole word with no title line', () => {
    const body = report({ Surface: `${'x'.repeat(50)} whole severed words` })

    expect(deriveTitle(body)).toEqual({
      title: `feedback: ${'x'.repeat(50)} whole`,
      problem: 'untitled',
    })
  })

  it('should fall back to a generic title when no Surface field is present', () => {
    const body = '## Toolkit feedback\n\n### Observed\n\nit broke\n'

    expect(deriveTitle(body)).toEqual({
      title: 'toolkit feedback',
      problem: 'untitled',
    })
  })
})

describe('titleWarning', () => {
  const issue = 'https://github.com/erclx/canon/issues/1'

  it('should say nothing about a title filed whole', () => {
    expect(titleWarning({ title: 'feedback: it broke' }, { issue })).toBe(
      undefined,
    )
  })

  it.each(['cut', 'untitled'] as const)(
    'should give the rename command for a title that was %s',
    (problem) => {
      const warning = titleWarning(
        { title: 'feedback: it broke', problem },
        { issue },
      )

      expect(warning?.split('\n').at(-1)?.trim()).toBe(
        `gh issue edit ${issue} --title 'feedback: it broke'`,
      )
    },
  )

  it('should name the task file and no gh command for a task', () => {
    const warning = titleWarning(
      { title: 'v01.0: Feedback on CLI', problem: 'untitled' },
      { task: '/canon/.canon/tasks/backlog/v01.0-feedback-cli.md' },
    )

    expect(warning).toContain('v01.0: Feedback on CLI')
    expect(warning).toContain(
      '/canon/.canon/tasks/backlog/v01.0-feedback-cli.md',
    )
    expect(warning).not.toContain('gh issue edit')
  })

  it('should print a rename command a shell reads back to the same title', async () => {
    const title = 'feedback: it\'s "off" in `a $(b)`'
    const warning = titleWarning({ title, problem: 'cut' }, { issue })
    const command = warning?.split('\n').at(-1) ?? ''

    const { stdout } = await execa('bash', [
      '-c',
      `gh() { printf '%s\\n' "$@"; }\n${command}`,
    ])

    expect(stdout.split('\n').at(-1)).toBe(title)
  })
})

describe('deriveDomainLabels', () => {
  it('should map a plugin skill surface to the area: skills label', () => {
    expect(deriveDomainLabels(report())).toEqual(['area: skills'])
  })

  it('should map a surface naming two domains to both labels in table order', () => {
    const body = report({ Surface: 'plugin skill and CLI, canon feedback' })

    expect(deriveDomainLabels(body)).toEqual(['area: skills', 'area: cli'])
  })

  it('should map tooling and governance words together', () => {
    const body = report({
      Surface: 'tooling config and governance rules, base',
    })

    expect(deriveDomainLabels(body)).toEqual([
      'area: tooling',
      'area: governance',
    ])
  })

  it('should match the domain word in a near variant of the tooling type', () => {
    const body = report({ Surface: 'tooling sync, base' })

    expect(deriveDomainLabels(body)).toEqual(['area: tooling'])
  })

  it('should match the domain word in a near variant of the governance type', () => {
    const body = report({ Surface: 'governance stack, core' })

    expect(deriveDomainLabels(body)).toEqual(['area: governance'])
  })

  it('should return a label once when two words map to it', () => {
    const body = report({ Surface: 'seed, tooling/claude/seeds/CLAUDE.md' })

    expect(deriveDomainLabels(body)).toEqual(['area: tooling'])
  })

  it('should ignore domain words after the first comma', () => {
    const body = report({ Surface: 'CLI, canon tasks list' })

    expect(deriveDomainLabels(body)).toEqual(['area: cli'])
  })

  it('should return no labels for a surface type the table does not name', () => {
    const body = report({ Surface: 'standard, markdown.md' })

    expect(deriveDomainLabels(body)).toEqual([])
  })

  it('should return no labels when no Surface field is present', () => {
    expect(deriveDomainLabels('no surface here')).toEqual([])
  })
})

function followUp(overrides: Record<string, string> = {}): string {
  const fields: Record<string, string> = {
    Observed: 'the painted rule caught the case',
    'Changes the fix': 'No, the proposed fix stands',
    Links: 'https://github.com/erclx/frameboard/issues/156',
    ...overrides,
  }
  const sections = Object.entries(fields)
    .filter(([, value]) => value !== '')
    .map(([heading, value]) => `### ${heading}\n\n${value}`)
    .join('\n\n')
  return `## Toolkit feedback follow-up\n\n${sections}\n`
}

describe('missingFollowUpField', () => {
  it('should find nothing missing in a follow-up carrying every field', () => {
    expect(missingFollowUpField(followUp())).toBeUndefined()
  })

  it.each(FOLLOW_UP_FIELDS)(
    'should name %s when its section is absent',
    (field) => {
      expect(missingFollowUpField(followUp({ [field]: '' }))).toBe(field)
    },
  )
})

describe('followUpProblem', () => {
  it('should accept a well-formed follow-up', () => {
    expect(followUpProblem(followUp())).toBeUndefined()
  })

  it('should name the missing field', () => {
    expect(followUpProblem(followUp({ Links: '' }))).toContain('### Links')
  })

  it('should refuse a Changes the fix not opening on yes or no', () => {
    const body = followUp({ 'Changes the fix': 'Probably, the rule moved' })

    expect(followUpProblem(body)).toContain('### Changes the fix')
  })

  it('should refuse a Changes the fix opening on a word starting with yes', () => {
    const body = followUp({ 'Changes the fix': 'yesterday it moved' })

    expect(followUpProblem(body)).toContain('### Changes the fix')
  })

  it('should accept a Changes the fix opening on yes in any case', () => {
    const body = followUp({ 'Changes the fix': 'Yes, the painted rule moved' })

    expect(followUpProblem(body)).toBeUndefined()
  })

  it('should accept a Links holding only a cross-repo issue reference', () => {
    expect(
      followUpProblem(followUp({ Links: 'frameboard#156' })),
    ).toBeUndefined()
  })

  it('should accept a Links holding an owner/repo issue reference', () => {
    expect(
      followUpProblem(followUp({ Links: 'erclx/canon#2801' })),
    ).toBeUndefined()
  })

  it('should refuse a Links holding only bare names', () => {
    const body = followUp({ Links: 'frameboard issue, commit abc123' })

    expect(followUpProblem(body)).toContain('### Links')
  })

  it('should refuse a Links whose # carries no number', () => {
    const body = followUp({ Links: 'frameboard#next' })

    expect(followUpProblem(body)).toContain('### Links')
  })
})

describe('feedbackRoute', () => {
  let project: string

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'feedback-route-'))
    writeFileSync(join(project, 'package.json'), '{"name":"some-app"}')
  })

  afterEach(() => {
    rmSync(project, { recursive: true, force: true })
  })

  it('should read board for a checkout of the toolkit', () => {
    expect(feedbackRoute(PROJECT_ROOT, undefined)).toBe('board')
  })

  it('should read issues for a target project', () => {
    expect(feedbackRoute(project, undefined)).toBe('issues')
  })

  it('should read board from a subdirectory of the toolkit checkout', () => {
    expect(
      feedbackRoute(join(PROJECT_ROOT, 'src', 'feedback'), undefined),
    ).toBe('board')
  })

  it('should read issues from a subdirectory of a target project', () => {
    const nested = join(project, 'src', 'deep')
    mkdirSync(nested, { recursive: true })

    expect(feedbackRoute(nested, undefined)).toBe('issues')
  })

  it('should read issues where no package.json exists', () => {
    rmSync(join(project, 'package.json'))

    expect(feedbackRoute(project, undefined)).toBe('issues')
  })
})

describe('filing a report', () => {
  const RUN_TIMEOUT_MS = 30_000
  const twoTopics = report({ Surface: 'plugin skill and CLI, canon feedback' })
  let root: string

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'feedback-file-')))
    const gh = join(root, 'gh')
    copyFileSync(join(import.meta.dirname, 'fixtures', 'gh-feedback.sh'), gh)
    chmodSync(gh, 0o755)
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  interface Fake {
    readonly labels?: string[]
    readonly listFail?: boolean
    readonly args?: string[]
  }

  function labelsSent(): string[] {
    const log = join(root, 'labels.log')
    return existsSync(log)
      ? readFileSync(log, 'utf8').split('\n').filter(Boolean)
      : []
  }

  async function file(body: string, fake: Fake = {}) {
    const result = await execa(
      process.execPath,
      [join(PROJECT_ROOT, 'src', 'cli.ts'), 'feedback', ...(fake.args ?? [])],
      {
        cwd: root,
        input: body,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: {
          PATH: `${root}:${process.env.PATH ?? ''}`,
          // Read from here alone, or a run would file on this machine's own board.
          CANON_STATE_DIR: join(root, 'state'),
          FAKE_LOG: join(root, 'labels.log'),
          FAKE_LABELS: JSON.stringify(
            (fake.labels ?? []).map((name) => ({ name })),
          ),
          FAKE_LIST_FAIL: fake.listFail ? '1' : '',
        },
      },
    )
    return { ...result, labels: labelsSent() }
  }

  /** A folder standing in for the toolkit's checkout, recorded as the one on this machine. */
  function seedCheckout(): string {
    const checkout = join(root, 'canon')
    const tasks = join(checkout, '.canon', 'tasks')
    mkdirSync(tasks, { recursive: true })
    writeFileSync(join(checkout, 'package.json'), '{"name":"@erclx/canon"}')
    writeFileSync(
      join(tasks, 'index.md'),
      '---\ntitle: Tasks\nsubtitle: The board\n---\n\n# Tasks\n',
    )
    mkdirSync(join(root, 'state'))
    writeFileSync(
      join(root, 'state', 'checkout.json'),
      JSON.stringify({ version: 1, path: checkout }),
    )
    return tasks
  }

  function tasksIn(dir: string): string[] {
    return readdirSync(dir).filter((name) => /^v\d/.test(name))
  }

  it(
    'should file a task under --board and call no gh',
    async () => {
      const tasks = seedCheckout()

      const filed = await file(report(), { args: ['--board'] })

      expect(filed.exitCode).toBe(0)
      const backlog = join(tasks, 'backlog')
      const path = join(backlog, tasksIn(backlog)[0] ?? 'no task')
      expect(filed.stdout).toBe(path)
      expect(filed.stderr).toContain(`title line and the heading in ${path}`)
      expect(filed.labels).toEqual([])
    },
    RUN_TIMEOUT_MS,
  )

  it.each([
    ['no flag', []],
    ['--github, as an older plugin sends', ['--github']],
  ])(
    'should open an issue on %s with a checkout recorded',
    async (_, args) => {
      const tasks = seedCheckout()

      const filed = await file(report(), { args })

      expect(filed.exitCode).toBe(0)
      expect(filed.stdout).toBe('https://github.com/erclx/canon/issues/1')
      expect(tasksIn(tasks)).toEqual([])
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should warn on stderr alone when an issue took its title from the surface',
    async () => {
      const filed = await file(report())

      expect(filed.stdout).toBe('https://github.com/erclx/canon/issues/1')
      expect(filed.stderr).toContain(
        "gh issue edit https://github.com/erclx/canon/issues/1 --title 'feedback: plugin skill, git-commit'",
      )
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should give no rename command for a report carrying a title',
    async () => {
      const filed = await file(report({ Title: 'the audit stops early' }))

      expect(filed.stdout).toBe('https://github.com/erclx/canon/issues/1')
      expect(filed.stderr).not.toContain('gh issue edit')
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should hand the report back and open no issue under --board with no checkout',
    async () => {
      const filed = await file(report(), { args: ['--board'] })

      expect(filed.exitCode).toBe(1)
      expect(filed.stdout).toBe(report().trim())
      expect(filed.stderr).toContain('--board')
      expect(filed.labels).toEqual([])
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should hand the report back and open no issue when the board refuses it',
    async () => {
      const tasks = seedCheckout()
      mkdirSync(join(tasks, 'backlog.md'))

      const filed = await file(report(), { args: ['--board'] })

      expect(filed.exitCode).toBe(1)
      expect(filed.stdout).toBe(report().trim())
      expect(filed.stderr).toContain(join(root, 'canon'))
      expect(filed.labels).toEqual([])
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should write nothing on the board for a report missing a field',
    async () => {
      const tasks = seedCheckout()

      const filed = await file(report({ 'Proposed fix': '' }), {
        args: ['--board'],
      })

      expect(filed.stdout).toBe('')
      expect(tasksIn(tasks)).toEqual([])
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should send a follow-up to its issue whatever checkout is here',
    async () => {
      const tasks = seedCheckout()

      const filed = await file(followUp(), { args: ['--on', '7'] })

      expect(filed.stdout).toBe(
        'https://github.com/erclx/canon/issues/7#issuecomment-1',
      )
      expect(tasksIn(tasks)).toEqual([])
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should file with every topic label the repository holds',
    async () => {
      const filed = await file(twoTopics, {
        labels: ['feedback', 'area: skills', 'area: cli'],
      })

      expect(filed.labels).toEqual(['feedback', 'area: skills', 'area: cli'])
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should drop only the topic label the repository lacks',
    async () => {
      const filed = await file(twoTopics, { labels: ['feedback', 'area: cli'] })

      expect(filed.labels).toEqual(['feedback', 'area: cli'])
      expect(filed.exitCode).toBe(0)
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should send the feedback label even when the list does not carry it',
    async () => {
      const filed = await file(twoTopics, { labels: ['area: cli'] })

      expect(filed.labels).toEqual(['feedback', 'area: cli'])
    },
    RUN_TIMEOUT_MS,
  )

  it(
    'should still file, with feedback alone, when the label list cannot be read',
    async () => {
      const filed = await file(twoTopics, { listFail: true })

      expect(filed.labels).toEqual(['feedback'])
      expect(filed.stdout).toBe('https://github.com/erclx/canon/issues/1')
      expect(filed.exitCode).toBe(0)
    },
    RUN_TIMEOUT_MS,
  )
})
