import { existsSync, readFileSync } from 'node:fs'
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const REPO_ROOT = join(import.meta.dirname, '..', '..')
const CLI = join(REPO_ROOT, 'src', 'cli.ts')
const RUN_TIMEOUT_MS = 30_000

/**
 * Spawns the CLI rather than importing the action, because the refusal
 * reports through `process.exitCode` and an in-process call would set it on
 * the test runner.
 */
interface ScanRecord {
  readonly titleFormatIssues: string[]
  readonly sections?: {
    readonly checked: boolean
    readonly outside: string[]
    readonly missing: string[]
  }
  readonly bannedCharacters: string[]
  readonly measurement?: {
    readonly checked: boolean
    readonly missing: string[]
  }
  readonly density?: {
    readonly section: string | null
    readonly kind: string
    readonly line: number
    readonly value: number | null
    readonly limit: number | null
  }[]
  readonly missingClosures?: number[]
  readonly strayClosures?: number[]
  readonly description?: {
    readonly cutsRelease: boolean
    readonly bannedCharacters: string[]
    readonly sections: { readonly checked: boolean; readonly missing: string[] }
  } | null
  readonly exitCode: number
  readonly stderr: string
}

async function runScan(args: string[]): Promise<ScanRecord> {
  const result = await execa(
    process.execPath,
    [CLI, 'labels', 'scan', '--json', ...args],
    {
      reject: false,
      timeout: RUN_TIMEOUT_MS,
    },
  )
  const record = JSON.parse(result.stdout) as Omit<
    ScanRecord,
    'exitCode' | 'stderr'
  >
  return {
    ...record,
    exitCode: result.exitCode ?? -1,
    stderr: result.stderr,
  }
}

describe(
  'canon labels scan title format gate',
  { timeout: RUN_TIMEOUT_MS },
  () => {
    let cwdDir: string

    beforeEach(async () => {
      cwdDir = await mkdtemp(join(tmpdir(), 'canon-labels-scan-'))
    })

    afterEach(async () => {
      await rm(cwdDir, { recursive: true, force: true })
    })

    it('should skip the title format grade when --body-file carries no title', async () => {
      const bodyFile = join(cwdDir, 'reply.md')
      await writeFile(bodyFile, 'Looks good, one nit below.\n')

      const { titleFormatIssues } = await runScan(['--body-file', bodyFile])

      expect(titleFormatIssues).toEqual([])
    })

    it('should still grade a supplied title against the format rules', async () => {
      const { titleFormatIssues } = await runScan([
        '--title',
        'not a conventional title',
      ])

      expect(titleFormatIssues).toEqual(['structure'])
    })
  },
)

describe('canon labels scan text checks', { timeout: RUN_TIMEOUT_MS }, () => {
  let cwdDir: string

  beforeEach(async () => {
    cwdDir = await mkdtemp(join(tmpdir(), 'canon-labels-scan-'))
  })

  afterEach(async () => {
    await rm(cwdDir, { recursive: true, force: true })
  })

  async function writeBody(body: string): Promise<string> {
    const file = join(cwdDir, 'body.md')
    await writeFile(file, body)
    return file
  }

  async function writeEvent(payload: unknown): Promise<string> {
    const file = join(cwdDir, 'event.json')
    await writeFile(file, JSON.stringify(payload))
    return file
  }

  const TITLE = 'feat(x): add y'

  it('should fail a body carrying a heading outside the closed list', async () => {
    const body = await writeBody(
      '## Summary\n\n- a\n\n## Commits\n\n- b\n\n## Whatever\n',
    )

    const record = await runScan(['--title', TITLE, '--body-file', body])

    expect(record.exitCode).toBe(2)
    expect(record.sections?.outside).toEqual(['## Commits', '## Whatever'])
    expect(record.sections?.missing).toEqual(['## Key changes'])
  })

  it('should report a pending result naming no run, whatever the title', async () => {
    const table = [
      '| scan | result | baseline | conditions |',
      '| --- | --- | --- | --- |',
      '| 200 files | pending | 41 ms | still running |',
    ].join('\n')
    const body = await writeBody(
      `## Summary\n\n- a\n\n## Key changes\n\n- b\n\n## Outcome\n\n${table}\n`,
    )

    const record = await runScan(['--title', TITLE, '--body-file', body])

    expect(record.exitCode).toBe(2)
    expect(record.measurement).toEqual({ checked: true, missing: ['run-link'] })
  })

  it('should fail a body missing the closing line --closes expects', async () => {
    const body = await writeBody('## Summary\n\n- a\n\n## Key changes\n\n- b\n')

    const record = await runScan([
      '--title',
      TITLE,
      '--body-file',
      body,
      '--closes',
      '12',
    ])

    expect(record.exitCode).toBe(2)
    expect(record.missingClosures).toEqual([12])
    expect(record.strayClosures).toEqual([])
  })

  it('should fail a closing line --closes did not name', async () => {
    const body = await writeBody(
      '## Summary\n\n- a\n\nFixes #99\n\n## Key changes\n\n- b\n',
    )

    const record = await runScan([
      '--title',
      TITLE,
      '--body-file',
      body,
      '--closes',
      'none',
    ])

    expect(record.exitCode).toBe(2)
    expect(record.strayClosures).toEqual([99])
  })

  it('should pass a body whose closing lines match --closes', async () => {
    const body = await writeBody(
      '## Summary\n\n- a\n\nCloses #12\nCloses #13\n\n## Key changes\n\n- b\n',
    )

    const record = await runScan([
      '--title',
      TITLE,
      '--body-file',
      body,
      '--closes',
      '12,13',
    ])

    expect(record.exitCode).toBe(0)
  })

  it('should not grade closing lines without --closes', async () => {
    const body = await writeBody(
      '## Summary\n\n- a\n\nFixes #99\n\n## Key changes\n\n- b\n',
    )

    const record = await runScan(['--title', TITLE, '--body-file', body])

    expect(record.exitCode).toBe(0)
    expect(record.missingClosures).toEqual([])
    expect(record.strayClosures).toEqual([])
  })

  it('should refuse a --closes value that is not a number list', async () => {
    const record = await runScan(['--title', TITLE, '--closes', 'twelve'])

    expect(record.exitCode).toBe(1)
  })

  it('should pass a body holding the required pair', async () => {
    const body = await writeBody('## Summary\n\n- a\n\n## Key changes\n\n- b\n')

    const record = await runScan(['--title', TITLE, '--body-file', body])

    expect(record.exitCode).toBe(0)
  })

  it('should fail on a body density finding alone and still report it', async () => {
    const body = await writeBody(
      '## Summary\n\nOne.\n\n## Key changes\n\n- a\n- b\n- c\n- d\n- e\n- f\n',
    )

    const record = await runScan(['--title', TITLE, '--body-file', body])

    expect(record.exitCode).toBe(2)
    expect(record.density).toEqual([
      {
        section: 'Key changes',
        kind: 'bullet-run',
        line: 7,
        value: 6,
        limit: 5,
      },
    ])
  })

  it('should name the move remedy alone for a body whose only finding is a folded box', async () => {
    const body = await writeBody(
      '## Summary\n\nOne.\n\n## Key changes\n\n- a\n\n## Testing\n\n<details>\n<summary>1 check</summary>\n\n- [ ] phone check\n\n</details>\n',
    )

    const result = await execa(
      process.execPath,
      [CLI, 'labels', 'scan', '--title', TITLE, '--body-file', body],
      { reject: false, timeout: RUN_TIMEOUT_MS },
    )

    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('Move each open box above the fold')
    expect(result.stderr).not.toContain('Regroup the section')
  })

  it('should name the wrap remedy alone for a body whose only finding is a fence width', async () => {
    const body = await writeBody(
      `## Summary\n\nOne.\n\n## Key changes\n\n- a\n\n\`\`\`plaintext\n${'x'.repeat(91)}\n\`\`\`\n`,
    )

    const result = await execa(
      process.execPath,
      [CLI, 'labels', 'scan', '--title', TITLE, '--body-file', body],
      { reject: false, timeout: RUN_TIMEOUT_MS },
    )

    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('Break a wide fenced line by hand')
    expect(result.stderr).not.toContain('Regroup the section')
  })

  it('should name the fence remedy alone for a body whose only finding is a fence prompt', async () => {
    const body = await writeBody(
      '## Summary\n\nOne.\n\n## Key changes\n\n- a\n\n```plaintext\n$ bun run check\n```\n',
    )

    const result = await execa(
      process.execPath,
      [CLI, 'labels', 'scan', '--title', TITLE, '--body-file', body],
      { reject: false, timeout: RUN_TIMEOUT_MS },
    )

    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('line 10 in Key changes: fence-prompt')
    expect(result.stderr).toContain('own `console` fence')
    expect(result.stderr).not.toContain('Regroup the section')
    expect(result.stderr).not.toContain('Break a wide fenced line by hand')
  })

  it('should fail a pull request event whose body is dense', async () => {
    const event = await writeEvent({
      pull_request: {
        title: TITLE,
        body: '## Summary\n\nOne.\n\n## Key changes\n\n- a\n- b\n- c\n- d\n- e\n- f\n',
        head: { ref: 'feat/x' },
      },
    })

    const record = await runScan(['--event', event])

    expect(record.exitCode).toBe(2)
    expect(record.density?.map((finding) => finding.kind)).toEqual([
      'bullet-run',
    ])
  })

  it('should leave density empty and exit 0 on a body scanned with no title', async () => {
    const body = await writeBody('### Heading\n\nOne.\n')

    const record = await runScan(['--body-file', body])

    expect(record.exitCode).toBe(0)
    expect(record.density).toEqual([])
  })

  it('should report post density on a review body and still exit 0 on it alone', async () => {
    const body = await writeBody(
      `## Review\n\n- **minor** (line 1): A subject.\n  - ${'word '.repeat(45)}\n\n🤖 Reviewed by Claude Code\n`,
    )

    const record = await runScan(['--body-file', body])

    expect(record.exitCode).toBe(0)
    expect(record.density).toEqual([
      {
        section: 'Review',
        kind: 'bullet-length',
        line: 4,
        value: 224,
        limit: 200,
      },
    ])
  })

  it('should report post density on a review event', async () => {
    const event = await writeEvent({
      review: { body: '## Review closed\n\n- a\n- b\n- c\n- d\n- e\n- f\n' },
      pull_request: { head: { ref: 'feat/x' } },
    })

    const record = await runScan(['--event', event])

    expect(record.exitCode).toBe(0)
    expect(record.density?.map((finding) => finding.kind)).toEqual([
      'bullet-run',
    ])
  })

  it('should skip the headings check on a review event', async () => {
    const event = await writeEvent({
      review: { body: '## Review\n\n- fine\n' },
      pull_request: { head: { ref: 'feat/x' } },
    })

    const record = await runScan(['--event', event])

    expect(record.exitCode).toBe(0)
    expect(record.sections?.checked).toBe(false)
  })

  it('should exempt a release pull request from the headings check', async () => {
    const body = await writeBody('## [1.2.0](https://example.com)\n\n- a\n')

    const record = await runScan([
      '--title',
      'chore(main): release 1.2.0',
      '--body-file',
      body,
      '--head',
      'release-please--branches--main',
    ])

    expect(record.sections?.checked).toBe(false)
  })

  it('should skip the headings check on a body scanned with no title', async () => {
    const body = await writeBody('Looks good.\n')

    const record = await runScan(['--body-file', body])

    expect(record.sections?.checked).toBe(false)
    expect(record.exitCode).toBe(0)
  })

  it('should pass the review headings on a body-file scan with no event', async () => {
    const body = await writeBody(
      '## Review\n\n- a\n\n## Review closed\n\n## UI review\n\n## Review response\n',
    )

    const record = await runScan(['--body-file', body])

    expect(record.sections?.checked).toBe(false)
    expect(record.exitCode).toBe(0)
  })

  it('should fail an em dash in a title', async () => {
    const record = await runScan(['--title', 'feat(x): add y \u2014 now'])

    expect(record.exitCode).toBe(2)
    expect(record.bannedCharacters).toEqual(['\u2014'])
  })

  it('should fail a semicolon in a review body', async () => {
    const event = await writeEvent({
      review: { body: 'one; two\n' },
      pull_request: { head: { ref: 'feat/x' } },
    })

    const record = await runScan(['--event', event])

    expect(record.exitCode).toBe(2)
    expect(record.bannedCharacters).toEqual([';'])
  })

  it('should fail a clean review over a failing description and name the description', async () => {
    const event = await writeEvent({
      review: { body: '## Review\n\n- fine\n' },
      pull_request: {
        title: TITLE,
        body: '## Summary\n\n- one; two\n\n## Key changes\n\n- b\n',
        head: { ref: 'feat/x' },
      },
    })

    const record = await runScan(['--event', event])

    expect(record.exitCode).toBe(2)
    expect(record.bannedCharacters).toEqual([])
    expect(record.description?.bannedCharacters).toEqual([';'])
    expect(record.stderr).toContain('description line 3: ;')
  })

  it('should pass the same review once the description is corrected', async () => {
    const event = await writeEvent({
      review: { body: '## Review\n\n- fine\n' },
      pull_request: {
        title: TITLE,
        body: '## Summary\n\n- one, two\n\n## Key changes\n\n- b\n',
        head: { ref: 'feat/x' },
      },
    })

    const record = await runScan(['--event', event])

    expect(record.exitCode).toBe(0)
    expect(record.description?.bannedCharacters).toEqual([])
    expect(record.description?.sections.checked).toBe(true)
  })

  it('should fail a failing review over a clean description and keep its fields on the review', async () => {
    const event = await writeEvent({
      review: { body: 'one; two\n' },
      pull_request: {
        title: TITLE,
        body: '## Summary\n\n- a\n\n## Key changes\n\n- b\n',
        head: { ref: 'feat/x' },
      },
    })

    const record = await runScan(['--event', event])

    expect(record.exitCode).toBe(2)
    expect(record.bannedCharacters).toEqual([';'])
    expect(record.sections?.checked).toBe(false)
    expect(record.description?.bannedCharacters).toEqual([])
    expect(record.stderr).toContain('review line 1: ;')
  })

  it('should keep the release exemptions on a description read beside a review', async () => {
    const event = await writeEvent({
      review: { body: '## Review\n\n- fine\n' },
      pull_request: {
        title: 'chore(main): release 1.2.0',
        body: '## [1.2.0](https://example.com)\n\n- a\n',
        head: { ref: 'release-please--branches--main' },
      },
    })

    const record = await runScan(['--event', event])

    expect(record.exitCode).toBe(0)
    expect(record.description?.cutsRelease).toBe(true)
    expect(record.description?.sections.checked).toBe(false)
  })

  it('should report a null description on a pull request event', async () => {
    const event = await writeEvent({
      pull_request: {
        title: TITLE,
        body: '## Summary\n\n- a\n\n## Key changes\n\n- b\n',
        head: { ref: 'feat/x' },
      },
    })

    const record = await runScan(['--event', event])

    expect(record.exitCode).toBe(0)
    expect(record.description).toBeNull()
  })

  it('should pass a banned character inside a code span', async () => {
    const body = await writeBody(
      '## Summary\n\n- quotes `&quot;` here\n\n## Key changes\n\n- b\n',
    )

    const record = await runScan(['--title', TITLE, '--body-file', body])

    expect(record.bannedCharacters).toEqual([])
  })

  it('should pass a character reference in a title and a body', async () => {
    const body = await writeBody(
      '## Summary\n\n- point at assets/&lt;project&gt; and &#59; ok\n\n## Key changes\n\n- b\n',
    )

    const record = await runScan([
      '--title',
      'fix(x): read assets/&lt;project&gt;',
      '--body-file',
      body,
    ])

    expect(record.bannedCharacters).toEqual([])
  })
})

describe('canon labels scan release tags', { timeout: RUN_TIMEOUT_MS }, () => {
  let dir: string

  /** Scans the payload GitHub hands the gate for a posted review. */
  async function scanReview(body: string, pullRequest?: unknown) {
    const event = join(dir, 'event.json')
    await writeFile(
      event,
      JSON.stringify({ review: { body }, pull_request: pullRequest }),
    )
    const result = await execa(
      process.execPath,
      [CLI, 'labels', 'scan', '--json', '--event', event],
      { cwd: join(dir, 'clone'), reject: false, timeout: RUN_TIMEOUT_MS },
    )
    return {
      record: JSON.parse(result.stdout) as Record<string, unknown>,
      exitCode: result.exitCode,
      stderr: result.stderr,
    }
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'canon-labels-scan-'))
    const origin = join(dir, 'origin')
    execaSync('git', ['init', '-q', origin])
    execaSync('git', [
      '-C',
      origin,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'x',
    ])
    execaSync('git', ['-C', origin, 'tag', 'v5.178.0'])
    execaSync('git', [
      'clone',
      '-q',
      '--depth=1',
      '--no-tags',
      `file://${origin}`,
      join(dir, 'clone'),
    ])
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('should pass a posted review naming a release only the remote has tagged', async () => {
    const { record, exitCode } = await scanReview('Broken since v5.178.0.')

    expect(record).toMatchObject({ phaseLabels: [], semverTags: ['v5.178.0'] })
    expect(exitCode).toBe(0)
  })

  it('should pass a description naming a release only the remote has tagged', async () => {
    const { record, exitCode } = await scanReview('Looks good.', {
      title: 'fix(x): repair y',
      body: '## Summary\n\n- Broken since v5.178.0\n\n## Key changes\n\n- b\n',
      head: { ref: 'fix/x' },
    })

    expect(record.description).toMatchObject({
      phaseLabels: [],
      semverTags: ['v5.178.0'],
    })
    expect(exitCode).toBe(0)
  })

  it('should refuse an untagged version and say how to reword it', async () => {
    const { record, exitCode, stderr } = await scanReview('Since `v9.9.9`.')

    expect(record.boardReferences).toEqual(['v9.9.9'])
    expect(exitCode).toBe(2)
    expect(stderr).toContain('without its `v`')
  })
})

describe('canon labels scan release type', { timeout: RUN_TIMEOUT_MS }, () => {
  let repo: string

  const BODY = '## Summary\n\n- a\n\n## Key changes\n\n- b\n'

  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'canon-labels-release-'))
    const git = (...args: string[]) =>
      execaSync('git', ['-C', repo, ...args], {
        extendEnv: false,
        env: {
          GIT_AUTHOR_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test',
          GIT_COMMITTER_EMAIL: 'test@example.com',
        },
      })
    git('init', '-q', '-b', 'main')
    await writeFile(join(repo, 'README.md'), 'x\n')
    git('add', '.')
    git('commit', '-q', '-m', 'chore: init')
    git('checkout', '-q', '-b', 'feat/x')
    await mkdir(join(repo, 'e2e'))
    await writeFile(join(repo, 'e2e', 'x.spec.ts'), 'x\n')
    git('add', '.')
    git('commit', '-q', '-m', 'test: add a spec')
  })

  afterEach(async () => {
    await rm(repo, { recursive: true, force: true })
  })

  async function scanIn(args: string[]) {
    const bodyFile = join(repo, '..', `${repo.split('/').pop()}-body.md`)
    await writeFile(bodyFile, BODY)
    const result = await execa(
      process.execPath,
      [CLI, 'labels', 'scan', '--json', '--body-file', bodyFile, ...args],
      { cwd: repo, reject: false, timeout: RUN_TIMEOUT_MS },
    )
    await rm(bodyFile, { force: true })
    return {
      record: JSON.parse(result.stdout) as {
        releaseType: Record<string, unknown>
      },
      exitCode: result.exitCode,
    }
  }

  it('should warn on a feat over dev folders and still exit 0', async () => {
    const { record, exitCode } = await scanIn([
      '--title',
      'feat(x): add y',
      '--head',
      'feat/x',
    ])

    expect(record.releaseType).toEqual({
      checked: true,
      type: 'feat',
      bumping: true,
      warned: true,
      excluded: [],
      dev: ['e2e/x.spec.ts'],
      counted: true,
    })
    expect(exitCode).toBe(0)
  })

  it('should skip the reading when no head or event names the pull request', async () => {
    const { record } = await scanIn(['--title', 'feat(x): add y'])

    expect(record.releaseType).toEqual({
      checked: false,
      skipped: 'no-pull-request',
    })
  })

  it('should skip the reading when --head names another branch', async () => {
    const { record } = await scanIn([
      '--title',
      'feat(x): add y',
      '--head',
      'feat/other',
    ])

    expect(record.releaseType).toEqual({
      checked: false,
      skipped: 'other-branch',
    })
  })
})

describe('canon labels audit --all', { timeout: RUN_TIMEOUT_MS }, () => {
  let root: string

  async function writeTree(domains: string): Promise<void> {
    await mkdir(join(root, 'canon', 'config'), { recursive: true })
    await mkdir(join(root, 'src'), { recursive: true })
    await writeFile(join(root, 'src', 'cli.ts'), '')
    await writeFile(
      join(root, 'canon', 'config', 'pr-labels.toml'),
      `[domains]\n${domains}\n`,
    )
  }

  async function runAudit(args: string[]) {
    const result = await execa(
      process.execPath,
      [CLI, 'labels', 'audit', '--json', '--root', root, ...args],
      { reject: false, timeout: RUN_TIMEOUT_MS },
    )
    return { record: JSON.parse(result.stdout), exitCode: result.exitCode }
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-labels-audit-'))
    execaSync('git', ['-C', root, 'init', '--initial-branch=main'], {
      extendEnv: false,
      env: {},
    })
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should exit 2 with the unused prefix when every file earns a label', async () => {
    await writeTree('cli = ["src/", "gone/"]\nrepo = ["canon/"]')

    const { record, exitCode } = await runAudit(['--all'])

    expect(record).toEqual({
      root,
      files: 2,
      labels: ['cli', 'repo'],
      declined: [],
      uncovered: [],
      unused: [{ prefix: 'gone/', table: 'domains', row: 'cli' }],
    })
    expect(exitCode).toBe(2)
  })

  it('should exit 2 with the uncovered file when every prefix is used', async () => {
    await writeTree('cli = ["src/"]')

    const { record, exitCode } = await runAudit(['--all'])

    expect(record.uncovered).toEqual(['canon/config/pr-labels.toml'])
    expect(record.unused).toEqual([])
    expect(exitCode).toBe(2)
  })

  it('should exit 0 when nothing is uncovered or unused', async () => {
    await writeTree('cli = ["src/"]\nrepo = ["canon/"]')

    const { exitCode } = await runAudit(['--all'])

    expect(exitCode).toBe(0)
  })

  it('should leave unused out of a read over supplied paths', async () => {
    await writeTree('cli = ["src/", "gone/"]')

    const { record, exitCode } = await runAudit(['src/cli.ts'])

    expect(record).toEqual({
      root,
      changed: ['src/cli.ts'],
      labels: ['cli'],
      declined: [],
      uncovered: [],
    })
    expect(exitCode).toBe(0)
  })

  it.each([
    ['--base', ['--base', 'HEAD']],
    ['a path', ['src/cli.ts']],
  ])('should refuse --all beside %s before any read', async (_name, extra) => {
    const { record, exitCode } = await runAudit(['--all', ...extra])

    expect(record.reason).toBe('all-with-range')
    expect(exitCode).toBe(1)
  })
})

describe('canon labels apply', { timeout: RUN_TIMEOUT_MS }, () => {
  interface ApplyRecord {
    readonly reason?: string
    readonly earned?: string[]
    readonly added?: string[]
    readonly owed?: string[]
    readonly missingOnRemote?: string[]
    readonly size?: string | null
    readonly risk?: string | null
    readonly removed?: string[]
    readonly stale?: string[]
    readonly current?: string
    readonly previous?: string | null
    readonly exitCode: number
    readonly calls: string[]
  }

  interface Fake {
    readonly target?: string
    readonly present?: string[]
    readonly remote?: string[]
    /** Files the pull request lists. Set, the run omits --base and reads them. */
    readonly files?: { path: string; lines: number }[]
    readonly filesFail?: boolean
    /** Graded tables the seeded map gains. */
    readonly tables?: string
    readonly writeFail?: 'POST' | 'DELETE'
  }

  let root: string
  let logFile: string

  function git(...args: string[]): void {
    execaSync('git', ['-C', root, ...args], {
      extendEnv: false,
      env: {
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    })
  }

  async function seedRepo(hasMap: boolean): Promise<void> {
    git('init', '-q', '--initial-branch=main')
    await writeFile(join(root, 'README.md'), '# r\n')
    if (hasMap) {
      await mkdir(join(root, 'canon', 'config'), { recursive: true })
      await writeFile(
        join(root, 'canon', 'config', 'pr-labels.toml'),
        '[domains]\ncli = ["src/"]\ndocs = ["docs/"]\n',
      )
    }
    git('add', '.')
    git('commit', '-q', '-m', 'init')
    git('checkout', '-q', '-b', 'feat/x')
    await mkdir(join(root, 'src'), { recursive: true })
    await mkdir(join(root, 'docs'), { recursive: true })
    await writeFile(join(root, 'src', 'a.ts'), 'export {}\n')
    await writeFile(join(root, 'docs', 'a.md'), '# a\n')
    git('add', '.')
    git('commit', '-q', '-m', 'change')
  }

  async function writeFakeGh(): Promise<string> {
    const bin = join(root, 'bin')
    await mkdir(bin, { recursive: true })
    await writeFile(
      join(bin, 'gh'),
      readFileSync(
        new URL('./fixtures/gh-labels-apply.sh', import.meta.url),
        'utf8',
      ),
      { mode: 0o755 },
    )
    return bin
  }

  async function runVerb(
    verb: 'apply' | 'raise',
    args: string[],
    fake: Fake,
  ): Promise<ApplyRecord> {
    const bin = await writeFakeGh()
    if (fake.tables !== undefined) {
      await appendFile(
        join(root, 'canon', 'config', 'pr-labels.toml'),
        fake.tables,
      )
    }
    const result = await execa(
      process.execPath,
      [CLI, 'labels', verb, '--json', ...args],
      {
        cwd: root,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        extendEnv: false,
        env: {
          PATH: `${bin}:${process.env.PATH ?? ''}`,
          HOME: process.env.HOME ?? root,
          FAKE_LOG: logFile,
          FAKE_TARGET: fake.target ?? 'feat/x open',
          FAKE_PRESENT: (fake.present ?? []).join('\n'),
          FAKE_FILES: (fake.files ?? [])
            .map((file) => JSON.stringify(file))
            .join('\n'),
          FAKE_WRITE_FAIL: fake.writeFail ?? 'none',
          FAKE_FILES_FAIL: fake.filesFail ? '1' : '',
          FAKE_REMOTE: (fake.remote ?? ['cli', 'docs']).join('\n'),
        },
      },
    )
    const record = JSON.parse(result.stdout) as Omit<
      ApplyRecord,
      'exitCode' | 'calls'
    >
    const calls = existsSync(logFile)
      ? readFileSync(logFile, 'utf8').split('\n').filter(Boolean)
      : []
    return { ...record, exitCode: result.exitCode ?? -1, calls }
  }

  const runApply = (args: string[], fake: Fake): Promise<ApplyRecord> =>
    runVerb(
      'apply',
      [...(fake.files === undefined ? ['--base', 'main'] : []), ...args],
      fake,
    )

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-labels-apply-'))
    logFile = join(root, 'gh.log')
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should add the earned labels the pull request lacks', async () => {
    await seedRepo(true)

    const record = await runApply(['7'], {})

    expect(record.added).toEqual(['cli', 'docs'])
    expect(record.exitCode).toBe(0)
    expect(record.calls.some((call) => call.includes('-X POST'))).toBe(true)
  })

  it('should refuse a pull request whose head is another branch before any write', async () => {
    await seedRepo(true)

    const record = await runApply(['7'], { target: 'feat/other open' })

    expect(record.reason).toBe('head-mismatch')
    expect(record.exitCode).toBe(1)
    expect(record.calls.some((call) => call.includes('-X POST'))).toBe(false)
  })

  it('should refuse a pull request that is not open', async () => {
    await seedRepo(true)

    const record = await runApply(['7'], { target: 'feat/x closed' })

    expect(record.reason).toBe('head-mismatch')
  })

  it('should refuse a foreign head under --check as well', async () => {
    await seedRepo(true)

    const record = await runApply(['7', '--check'], {
      target: 'feat/other open',
    })

    expect(record.reason).toBe('head-mismatch')
  })

  it('should exit 2 under --check with owed labels and write nothing', async () => {
    await seedRepo(true)

    const record = await runApply(['7', '--check'], {})

    expect(record.owed).toEqual(['cli', 'docs'])
    expect(record.exitCode).toBe(2)
    expect(record.calls.some((call) => call.includes('-X POST'))).toBe(false)
  })

  it('should not re-add a label already on the pull request', async () => {
    await seedRepo(true)

    const record = await runApply(['7'], { present: ['cli', 'by-hand'] })

    expect(record.added).toEqual(['docs'])
  })

  it('should report a label the remote lacks and not add it', async () => {
    await seedRepo(true)

    const record = await runApply(['7'], { remote: ['cli'] })

    expect(record.added).toEqual(['cli'])
    expect(record.missingOnRemote).toEqual(['docs'])
    expect(record.exitCode).toBe(2)
  })

  it('should add nothing and exit 0 for a project with no map', async () => {
    await seedRepo(false)

    const record = await runApply(['7'], {})

    expect(record.reason).toBe('no-map')
    expect(record.earned).toEqual([])
    expect(record.exitCode).toBe(0)
    expect(record.calls.some((call) => call.includes('-X POST'))).toBe(false)
  })

  it('should refuse a foreign head before the no-map answer', async () => {
    await seedRepo(false)

    const record = await runApply(['7', '--check'], {
      target: 'feat/other open',
    })

    expect(record.reason).toBe('head-mismatch')
    expect(record.exitCode).toBe(1)
  })

  it('should label from the pull request files listing when no base is passed', async () => {
    await seedRepo(true)

    const record = await runApply(['7'], {
      files: [{ path: 'docs/new.md', lines: 1 }],
    })

    expect(record.earned).toEqual(['docs'])
    expect(record.added).toEqual(['docs'])
    expect(record.calls.some((call) => call.includes('pulls/7/files'))).toBe(
      true,
    )
  })

  it('should read the same listing under --check', async () => {
    await seedRepo(true)

    const record = await runApply(['7', '--check'], {
      files: [{ path: 'src/b.ts', lines: 1 }],
    })

    expect(record.owed).toEqual(['cli'])
    expect(record.exitCode).toBe(2)
  })

  it('should keep the git route when --base is passed', async () => {
    await seedRepo(true)

    const record = await runApply(['7'], {})

    expect(record.earned).toEqual(['cli', 'docs'])
    expect(record.calls.some((call) => call.includes('pulls/7/files'))).toBe(
      false,
    )
  })

  it('should refuse with gh-failed and write nothing when the listing read fails', async () => {
    await seedRepo(true)

    const record = await runApply(['7'], { files: [], filesFail: true })

    expect(record.reason).toBe('gh-failed')
    expect(record.exitCode).toBe(1)
    expect(record.calls.some((call) => call.includes('-X POST'))).toBe(false)
  })
  describe('with the graded tables on', () => {
    const graded = {
      tables: '\n[size]\n\n[risk]\nhigh = [".github/"]\n',
      remote: [
        'cli',
        'docs',
        'size: S',
        'size: M',
        'size: L',
        'risk: low',
        'risk: medium',
        'risk: high',
      ],
      files: [{ path: 'src/b.ts', lines: 120 }],
    }
    const deletes = (record: ApplyRecord): string[] =>
      record.calls.filter((call) => call.includes('-X DELETE'))

    it('should add one size and the risk it is handed', async () => {
      await seedRepo(true)

      const record = await runApply(['7', '--risk', 'low'], graded)

      expect(record.size).toBe('M')
      expect(record.risk).toBe('low')
      expect(record.added).toEqual(['cli', 'size: M', 'risk: low'])
      expect(record.exitCode).toBe(0)
    })

    it('should swap the size a later push changed', async () => {
      await seedRepo(true)

      const record = await runApply(['7'], {
        ...graded,
        present: ['cli', 'size: S', 'risk: low', 'by-hand'],
      })

      expect(record.added).toEqual(['size: M'])
      expect(record.removed).toEqual(['size: S'])
      expect(deletes(record)).toEqual([
        expect.stringContaining('issues/7/labels/size%3A%20S'),
      ])
    })

    it('should keep a raised risk over the lower one it is handed', async () => {
      await seedRepo(true)

      const record = await runApply(['7', '--risk', 'low'], {
        ...graded,
        present: ['cli', 'size: M', 'risk: high'],
      })

      expect(record.risk).toBe('high')
      expect(record.added).toEqual([])
      expect(deletes(record)).toEqual([])
    })

    it('should grade a change past the listing limit as L', async () => {
      await seedRepo(true)

      const record = await runApply(['7'], {
        ...graded,
        target: 'feat/x open 3001',
      })

      expect(record.size).toBe('L')
    })

    it('should leave the size as it is on the git route', async () => {
      await seedRepo(true)

      const record = await runApply(['7'], {
        ...graded,
        files: undefined,
        present: ['cli', 'docs', 'size: L'],
      })

      expect(record.size).toBeNull()
      expect(deletes(record)).toEqual([])
    })

    it('should report a stale label under --check and write nothing', async () => {
      await seedRepo(true)

      const record = await runApply(['7', '--check'], {
        ...graded,
        present: ['cli', 'size: M', 'size: S'],
      })

      expect(record.owed).toEqual([])
      expect(record.stale).toEqual(['size: S'])
      expect(record.exitCode).toBe(2)
      expect(deletes(record)).toEqual([])
    })

    it('should keep the old label when the add fails', async () => {
      await seedRepo(true)

      const record = await runApply(['7'], {
        ...graded,
        present: ['size: S'],
        writeFail: 'POST',
      })

      expect(deletes(record)).toEqual([])
      expect(record.exitCode).toBe(2)
    })

    it('should report the old label as stale when the delete fails', async () => {
      await seedRepo(true)

      const record = await runApply(['7'], {
        ...graded,
        present: ['cli', 'size: S'],
        writeFail: 'DELETE',
      })

      expect(record.added).toEqual(['size: M'])
      expect(record.removed).toEqual([])
      expect(record.stale).toEqual(['size: S'])
      expect(record.exitCode).toBe(2)
    })

    it('should refuse a level it does not know before any call', async () => {
      await seedRepo(true)

      const record = await runApply(['7', '--risk', 'severe'], graded)

      expect(record.reason).toBe('bad-risk')
      expect(record.exitCode).toBe(1)
      expect(record.calls).toEqual([])
    })

    describe('canon labels raise', () => {
      const runRaise = (level: string, fake: Partial<Fake>) =>
        runVerb('raise', ['7', level], {
          ...graded,
          target: 'open',
          ...fake,
        })

      it('should replace the lower risk', async () => {
        await seedRepo(true)

        const record = await runRaise('high', { present: ['risk: low'] })

        expect(record.risk).toBe('high')
        expect(record.previous).toBe('low')
        expect(record.added).toEqual(['risk: high'])
        expect(record.removed).toEqual(['risk: low'])
        expect(record.exitCode).toBe(0)
      })

      it('should refuse to lower and name the level it is at', async () => {
        await seedRepo(true)

        const record = await runRaise('medium', { present: ['risk: high'] })

        expect(record.reason).toBe('would-lower')
        expect(record.current).toBe('high')
        expect(record.exitCode).toBe(1)
      })

      it('should change nothing at the level already there', async () => {
        await seedRepo(true)

        const record = await runRaise('high', { present: ['risk: high'] })

        expect(record.added).toEqual([])
        expect(record.exitCode).toBe(0)
      })

      it('should refuse low, which raises nothing', async () => {
        await seedRepo(true)

        expect((await runRaise('low', {})).reason).toBe('bad-risk')
      })

      it('should refuse in a project with no risk table', async () => {
        await seedRepo(true)

        const record = await runRaise('high', { tables: '\n[size]\n' })

        expect(record.reason).toBe('risk-off')
      })

      it('should refuse a pull request that is not open', async () => {
        await seedRepo(true)

        const record = await runRaise('high', { target: 'closed' })

        expect(record.reason).toBe('not-open')
      })

      it('should refuse a label the remote lacks and keep the old one', async () => {
        await seedRepo(true)

        const record = await runRaise('high', {
          present: ['risk: low'],
          remote: ['risk: low'],
        })

        expect(record.reason).toBe('missing-on-remote')
        expect(deletes(record)).toEqual([])
      })
    })
  })

  it('should grade nothing and remove nothing for a map with neither table', async () => {
    await seedRepo(true)

    const record = await runApply(['7', '--risk', 'high'], {
      files: [{ path: 'src/b.ts', lines: 900 }],
      present: ['size: S'],
    })

    expect(record.size).toBeNull()
    expect(record.risk).toBeNull()
    expect(record.added).toEqual(['cli'])
    expect(record.removed).toEqual([])
  })
})

describe('canon labels sync', { timeout: RUN_TIMEOUT_MS }, () => {
  interface SyncRecord {
    readonly reason?: string
    readonly labels?: string[]
    readonly created?: string[]
    readonly colored?: { label: string; color: string }[]
    readonly missing?: string[]
    readonly drift?: { label: string; declared: string; remote: string }[]
    readonly failed?: string[]
    readonly exitCode: number
    readonly calls: string[]
  }

  interface Fake {
    readonly remote?: string[]
    readonly readFail?: boolean
    readonly createFail?: boolean
  }

  let root: string
  let logFile: string

  async function writeMap(
    domains = 'cli = ["src/"]\ndocs = ["docs/"]\n',
  ): Promise<void> {
    await mkdir(join(root, 'canon', 'config'), { recursive: true })
    await writeFile(
      join(root, 'canon', 'config', 'pr-labels.toml'),
      `[domains]\n${domains}`,
    )
  }

  async function runSync(args: string[], fake: Fake): Promise<SyncRecord> {
    const bin = join(root, 'bin')
    await mkdir(bin, { recursive: true })
    await writeFile(
      join(bin, 'gh'),
      readFileSync(
        new URL('./fixtures/gh-labels-sync.sh', import.meta.url),
        'utf8',
      ),
      { mode: 0o755 },
    )
    const result = await execa(
      process.execPath,
      [CLI, 'labels', 'sync', '--json', ...args],
      {
        cwd: root,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        extendEnv: false,
        env: {
          PATH: `${bin}:${process.env.PATH ?? ''}`,
          HOME: process.env.HOME ?? root,
          FAKE_LOG: logFile,
          FAKE_REMOTE: (fake.remote ?? []).join('\n'),
          FAKE_READ_FAIL: fake.readFail ? '1' : '',
          FAKE_CREATE_FAIL: fake.createFail ? '1' : '',
        },
      },
    )
    const record = JSON.parse(result.stdout) as Omit<
      SyncRecord,
      'exitCode' | 'calls'
    >
    const calls = existsSync(logFile)
      ? readFileSync(logFile, 'utf8').split('\n').filter(Boolean)
      : []
    return { ...record, exitCode: result.exitCode ?? -1, calls }
  }

  const posts = (record: SyncRecord): string[] =>
    record.calls.filter((call) => call.includes('-X POST'))

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'canon-labels-sync-'))
    logFile = join(root, 'gh.log')
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should create each map label the remote lacks', async () => {
    await writeMap()

    const record = await runSync([], { remote: ['cli', 'by-hand'] })

    expect(record.created).toEqual(['docs'])
    expect(record.exitCode).toBe(0)
    expect(posts(record)).toHaveLength(1)
    expect(posts(record)[0]).toContain('name=docs')
  })

  it('should write nothing and exit 0 when the remote carries every label', async () => {
    await writeMap()

    const record = await runSync([], { remote: ['cli', 'docs'] })

    expect(record.missing).toEqual([])
    expect(record.exitCode).toBe(0)
    expect(posts(record)).toEqual([])
  })

  it('should exit 2 under --check with missing labels and write nothing', async () => {
    await writeMap()

    const record = await runSync(['--check'], { remote: [] })

    expect(record.missing).toEqual(['cli', 'docs'])
    expect(record.exitCode).toBe(2)
    expect(posts(record)).toEqual([])
  })

  it('should create the graded labels a table turns on in their own colors', async () => {
    await writeMap('cli = ["src/"]\n\n[risk]\n')

    const record = await runSync([], { remote: ['cli'] })

    expect(record.colored).toEqual([
      { label: 'risk: low', color: '2da44e' },
      { label: 'risk: medium', color: 'd29922' },
      { label: 'risk: high', color: 'cf222e' },
    ])
  })

  it('should report a failed create and exit 2', async () => {
    await writeMap()

    const record = await runSync([], { remote: ['cli'], createFail: true })

    expect(record.failed).toEqual(['docs'])
    expect(record.missing).toEqual(['docs'])
    expect(record.exitCode).toBe(2)
  })

  it('should refuse with gh-failed when the remote labels cannot be read', async () => {
    await writeMap()

    const record = await runSync([], { readFail: true })

    expect(record.reason).toBe('gh-failed')
    expect(record.exitCode).toBe(1)
    expect(posts(record)).toEqual([])
  })

  it('should create nothing and exit 0 for a project with no map', async () => {
    const record = await runSync([], {})

    expect(record.reason).toBe('no-map')
    expect(record.labels).toEqual([])
    expect(record.exitCode).toBe(0)
    expect(record.calls).toEqual([])
  })

  it('should create a missing label with the palette color at its map position', async () => {
    await writeMap('cli = ["src/"]\ndocs = ["docs/"]\n')

    const record = await runSync([], { remote: ['cli\tededed'] })

    expect(record.colored).toEqual([{ label: 'docs', color: '1b7c83' }])
    expect(posts(record)[0]).toContain('color=1b7c83')
  })

  it('should create a missing label with the color its row declares', async () => {
    await writeMap(
      'cli = ["src/"]\ndocs = { paths = ["docs/"], color = "ABCDEF" }\n',
    )

    const record = await runSync([], { remote: ['cli\tededed'] })

    expect(posts(record)[0]).toContain('color=abcdef')
  })

  it('should exit 2 under --check when a declared color differs and write nothing', async () => {
    await writeMap('cli = { paths = ["src/"], color = "1f6feb" }\n')

    const record = await runSync(['--check'], { remote: ['cli\tededed'] })

    expect(record.drift).toEqual([
      { label: 'cli', declared: '1f6feb', remote: 'ededed' },
    ])
    expect(record.exitCode).toBe(2)
    expect(posts(record)).toEqual([])
  })

  it('should exit 0 under --check when a label with no declared color was recolored by hand', async () => {
    await writeMap('cli = ["src/"]\n')

    const record = await runSync(['--check'], { remote: ['cli\tff0000'] })

    expect(record.drift).toEqual([])
    expect(record.exitCode).toBe(0)
  })
})
