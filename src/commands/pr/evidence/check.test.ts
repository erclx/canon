import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CLI,
  REEL_LINK,
  RUN_TIMEOUT_MS,
  WEB_ONLY_DEPLOY,
  initBranchRepo,
  markedCommentBody,
  writeFakeGh,
} from '@/commands/pr/fixture'

/** A deploy workflow `findDeployWorkflow` resolves as `found`. */
const FENCED_DEPLOY = [
  'on:',
  '  workflow_dispatch:',
  'jobs:',
  '  deploy:',
  '    steps:',
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a workflow expression, not a template
  '      - run: wrangler pages deploy dist --branch=${{ github.ref_name }}',
  '      - run: echo "canon-preview-alias: $ALIAS_URL"',
  '',
].join('\n')

describe('canon pr evidence --check', () => {
  let tempDir: string
  let repoRoot: string
  let commentsFile: string

  async function runCheck(
    args: string[] = [],
  ): Promise<Record<string, unknown>> {
    const result = await execa(
      process.execPath,
      [
        CLI,
        'pr',
        'evidence',
        '7',
        '--check',
        '--json',
        '--root',
        repoRoot,
        ...args,
      ],
      {
        cwd: repoRoot,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: { PATH: `${join(tempDir, 'bin')}:${process.env.PATH}` },
      },
    )
    return JSON.parse(result.stdout)
  }

  function writeComment(body: string): void {
    writeFileSync(
      commentsFile,
      JSON.stringify({
        comments: [
          { url: 'https://github.com/o/r/pull/7#issuecomment-100', body },
        ],
      }),
    )
  }

  function writeDeployWorkflow(): void {
    mkdirSync(join(repoRoot, '.github', 'workflows'), { recursive: true })
    writeFileSync(
      join(repoRoot, '.github', 'workflows', 'deploy.yml'),
      FENCED_DEPLOY,
    )
  }

  /** Pushes the branch to a bare origin, so the check reads its tip off the remote, and returns that tip. */
  function pushBranch(): string {
    const origin = join(tempDir, 'origin.git')
    execaSync('git', ['init', '-q', '--bare', origin])
    execaSync('git', ['-C', repoRoot, 'remote', 'add', 'origin', origin])
    execaSync('git', ['-C', repoRoot, 'push', '-q', 'origin', 'feat/x'])
    return execaSync('git', ['-C', repoRoot, 'rev-parse', 'feat/x']).stdout
  }

  /** The deploy dispatch runs `gh run list` answers with, newest first by `createdAt`. */
  function writeRuns(
    rows: readonly {
      headSha: string
      status?: string
      conclusion?: string
      createdAt?: string
    }[],
  ): void {
    writeFileSync(
      join(tempDir, 'runs.json'),
      JSON.stringify(
        rows.map((row, index) => ({
          databaseId: 100 + index,
          status: row.status ?? 'completed',
          conclusion: row.conclusion ?? 'success',
          headSha: row.headSha,
          createdAt: row.createdAt ?? '2026-11-18T00:00:00Z',
        })),
      ),
    )
  }

  describe('with a carried preview read against the tip', () => {
    const BUILT = 'da60d8794da60d8794da60d8794da60d8794da60'
    let tip: string
    let forkPoint: string

    function writeCompared(lines: readonly string[]): void {
      writeFileSync(join(tempDir, 'compared.txt'), `${lines.join('\n')}\n`)
    }

    beforeEach(() => {
      mkdirSync(join(repoRoot, '.github', 'workflows'), { recursive: true })
      writeFileSync(
        join(repoRoot, '.github', 'workflows', 'deploy.yml'),
        WEB_ONLY_DEPLOY,
      )
      writeFileSync(join(tempDir, 'files.tsv'), 'modified\tweb/index.html\n')
      writeComment(markedCommentBody())
      tip = pushBranch()
      forkPoint = execaSync('git', ['-C', repoRoot, 'rev-parse', 'main']).stdout
    })

    it('should settle a preview built at the tip and name the build', async () => {
      writeRuns([{ headSha: tip }])

      const record = await runCheck()

      expect(record).toMatchObject({
        reason: 'settled',
        owed: [],
        previewHead: { reason: 'fresh', built: tip, tip, runId: 100 },
      })
    })

    it('should owe a preview built before a served path changed', async () => {
      writeRuns([{ headSha: forkPoint }])
      writeCompared(['complete', 'web/index.html', 'docs/guide.md'])

      const record = await runCheck()

      expect(record).toMatchObject({
        reason: 'owed',
        owed: ['preview'],
        previewHead: {
          reason: 'stale',
          built: forkPoint,
          tip,
          servedSinceBuilt: true,
        },
      })
    })

    it('should settle a preview built before a push touching no served path', async () => {
      writeRuns([{ headSha: forkPoint }])
      writeCompared(['complete', 'assets/evidence/dark/hero.png', 'docs/a.md'])

      const record = await runCheck()

      expect(record).toMatchObject({
        reason: 'settled',
        previewHead: { reason: 'stale', servedSinceBuilt: false },
      })
    })

    it('should owe a stale preview whose compare listing GitHub cut short', async () => {
      writeRuns([{ headSha: forkPoint }])
      writeCompared(['truncated'])

      const record = await runCheck()

      expect(record).toMatchObject({
        reason: 'owed',
        previewHead: { reason: 'stale', servedSinceBuilt: true },
      })
    })

    it('should owe a preview while a deploy of the tip is still building', async () => {
      writeRuns([
        {
          headSha: tip,
          status: 'in_progress',
          conclusion: '',
          createdAt: '2026-11-18T01:00:00Z',
        },
        { headSha: BUILT },
      ])

      const record = await runCheck()

      expect(record).toMatchObject({
        reason: 'owed',
        owed: ['preview'],
        previewHead: { reason: 'building', built: BUILT, tip },
      })
    })

    it('should owe a carried preview no deploy of the branch built', async () => {
      writeRuns([{ headSha: BUILT, conclusion: 'failure' }])

      const record = await runCheck()

      expect(record).toMatchObject({
        reason: 'owed',
        previewHead: { reason: 'no-build', tip },
      })
    })

    it('should refuse as gh-failed when the deploy runs cannot be listed', async () => {
      const record = await runCheck()

      expect(record).toMatchObject({ reason: 'gh-failed' })
    })

    it('should refuse as gh-failed when the changes since the build cannot be listed', async () => {
      writeRuns([{ headSha: forkPoint }])

      const record = await runCheck()

      expect(record).toMatchObject({ reason: 'gh-failed' })
    })

    it('should refuse as gh-failed when the remote no longer holds the built head', async () => {
      writeRuns([{ headSha: BUILT }])
      writeCompared(['complete', 'docs/a.md'])

      const record = await runCheck()

      expect(record).toMatchObject({ reason: 'gh-failed' })
    })

    it('should read no built head when the comment carries no hosted preview', async () => {
      writeComment('## What to look at\n\n<!-- pr-evidence: head=abc -->')

      const record = await runCheck()

      expect(record).toMatchObject({ reason: 'owed', owed: ['preview'] })
      expect(record).not.toHaveProperty('previewHead')
    })
  })

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'canon-pr-evidence-check-'))
    repoRoot = join(tempDir, 'repo')
    commentsFile = join(tempDir, 'comments.json')
    mkdirSync(repoRoot)
    writeFileSync(commentsFile, '{"comments":[]}')
    writeFakeGh(join(tempDir, 'bin'), commentsFile, join(tempDir, 'api.log'))
    initBranchRepo(repoRoot, { 'docs/guide.md': '# guide\n' })
    execaSync('git', ['-C', repoRoot, 'checkout', '-q', 'main'])
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('should owe evidence for a changed evidence image with no marked comment, read from a checkout on another branch', async () => {
    writeFileSync(
      join(tempDir, 'files.tsv'),
      'modified\tevidence/dark/nav.png\n',
    )

    const record = await runCheck()

    expect(record).toMatchObject({ reason: 'owed', owed: ['evidence'] })
  })

  it('should owe a preview for a marked comment with no preview line when a deploy workflow resolves', async () => {
    writeDeployWorkflow()
    writeComment('## What to look at\n\n<!-- pr-evidence: head=abc -->')

    const record = await runCheck()

    expect(record).toMatchObject({ reason: 'owed', owed: ['preview'] })
  })

  it('should owe no preview on a branch the deploy does not build from', async () => {
    mkdirSync(join(repoRoot, '.github', 'workflows'), { recursive: true })
    writeFileSync(
      join(repoRoot, '.github', 'workflows', 'deploy.yml'),
      WEB_ONLY_DEPLOY,
    )
    writeFileSync(join(tempDir, 'files.tsv'), 'modified\tsrc/canvas/a.ts\n')
    writeComment('## What to look at\n\n<!-- pr-evidence: head=abc -->')

    const record = await runCheck()

    expect(record).toMatchObject({ reason: 'settled', owed: [] })
  })

  it('should report settled for a marked comment with no preview line when no deploy workflow resolves', async () => {
    writeComment('## What to look at\n\n<!-- pr-evidence: head=abc -->')

    const record = await runCheck()

    expect(record).toMatchObject({ reason: 'settled', owed: [] })
  })

  it('should not read a local preview line as a hosted preview', async () => {
    writeDeployWorkflow()
    writeComment(
      '**Local preview:** http://localhost:5173\n\n<!-- pr-evidence: head=abc -->',
    )

    const record = await runCheck()

    expect(record).toMatchObject({ reason: 'owed', owed: ['preview'] })
  })

  it('should report settled and carry the marked fields when the comment opens with a preview', async () => {
    writeDeployWorkflow()
    writeFileSync(
      join(tempDir, 'files.tsv'),
      'modified\tevidence/dark/nav.png\n',
    )
    writeComment(markedCommentBody())
    writeRuns([{ headSha: pushBranch() }])

    const record = await runCheck()

    expect(record).toMatchObject({
      reason: 'settled',
      owed: [],
      preview: 'https://feat-x.site.pages.dev',
      local: 'http://localhost:5173',
      checklist: '- [x] the hero settles\n- [ ] the footer wraps',
      drivable: 2,
    })
  })

  it('should report settled with no evidence image and no marked comment', async () => {
    writeDeployWorkflow()

    const record = await runCheck()

    expect(record).toMatchObject({ reason: 'settled', owed: [] })
  })

  it('should carry the reel skip line the marked comment holds as reelSkip', async () => {
    writeComment(
      '**No reel:** target-missing: beat 2: no match\n\n## What to look at\n\n<!-- pr-evidence: head=abc -->',
    )

    const record = await runCheck()

    expect(record).toMatchObject({
      reason: 'settled',
      reelSkip: 'target-missing: beat 2: no match',
    })
  })

  it('should read the reel skip unchanged beside a reel coverage line', async () => {
    writeComment(
      '**Reel** filmed at `abc1234`:<br><img src="https://x/reel.webp" width="960" alt="reel filmed at abc1234">\n\n**Reel covers:** Board; left out: Settings\n\n**No reel:** wrong-state: beat 1\n\n## What to look at\n\n<!-- pr-evidence: head=abc -->',
    )

    const record = await runCheck()

    expect(record).toMatchObject({ reelSkip: 'wrong-state: beat 1' })
  })

  it('should carry the per-width reel skip lines the marked comment holds as reelSkips', async () => {
    writeComment(
      '**No reel:** deferred: behind #1\n\n**No reel at 390:** no-visible-change\n\n**No reel at 1280:** wrong-state: beat 1\n\n## What to look at\n\n<!-- pr-evidence: head=abc -->',
    )

    const record = await runCheck()

    expect(record).toMatchObject({
      reelSkip: 'deferred: behind #1',
      reelSkips: [
        { width: 390, skip: 'no-visible-change' },
        { width: 1280, skip: 'wrong-state: beat 1' },
      ],
    })
  })

  it('should omit reelSkip when the marked comment holds no reel skip line', async () => {
    writeComment('## What to look at\n\n<!-- pr-evidence: head=abc -->')

    const record = await runCheck()

    expect(record).not.toHaveProperty('reelSkip')
  })

  it('should render no body and write nothing', async () => {
    writeFileSync(
      join(tempDir, 'files.tsv'),
      'modified\tevidence/dark/nav.png\n',
    )

    const record = await runCheck()

    expect(record).not.toHaveProperty('body')
    expect(existsSync(join(tempDir, 'api.log'))).toBe(false)
  })

  it.each([
    ['--preview', 'https://p.dev'],
    ['--local', 'http://localhost:5173'],
    ['--checklist', 'absent.md'],
    ['--reel', 'https://github.com/o/r/blob/canon/frames/reel.webp?raw=true'],
    ['--reel-covers', 'Board; left out: none'],
  ])(
    'should refuse %s before any gh call and print no body',
    async (flag, value) => {
      const record = await runCheck([flag, value])

      expect(record).toMatchObject({ reason: 'check-writes' })
      expect(record).not.toHaveProperty('body')
      expect(existsSync(join(tempDir, 'files-calls.log'))).toBe(false)
    },
  )

  it('should refuse --no-checklist before any gh call', async () => {
    const record = await runCheck(['--no-checklist'])

    expect(record).toMatchObject({ reason: 'check-writes' })
    expect(existsSync(join(tempDir, 'files-calls.log'))).toBe(false)
  })

  it('should check without the merge base the render needs', async () => {
    writeFileSync(
      join(tempDir, 'files.tsv'),
      'modified\tevidence/dark/nav.png\n',
    )
    writeFileSync(join(tempDir, 'merge-base'), '')

    const record = await runCheck()

    expect(record).toMatchObject({ reason: 'owed', owed: ['evidence'] })
  })

  it('should refuse gh-failed rather than report settled off an unread thread', async () => {
    rmSync(commentsFile)

    const record = await runCheck()

    expect(record.reason).toBe('gh-failed')
  })

  describe('uncaptured', () => {
    function writeBaseTree(truncated: boolean, paths: string[]): void {
      writeFileSync(
        join(tempDir, 'base-tree.json'),
        JSON.stringify({
          truncated,
          tree: paths.map((path) => ({ path, type: 'blob' })),
        }),
      )
    }

    it('should name a painted change made with no capture in a project that keeps captures', async () => {
      writeBaseTree(false, ['e2e/evidence/dark/board.png', 'src/app.tsx'])
      writeFileSync(
        join(tempDir, 'files.tsv'),
        'modified\tsrc/client/styles.css\nadded\tcanon/design/board/claim.png\n',
      )

      const record = await runCheck()

      expect(record).toMatchObject({
        reason: 'settled',
        uncaptured: ['src/client/styles.css'],
      })
    })

    it('should report an empty list once an evidence image changed beside the stylesheet', async () => {
      writeBaseTree(false, ['e2e/evidence/dark/board.png'])
      writeFileSync(
        join(tempDir, 'files.tsv'),
        'modified\tsrc/client/styles.css\nmodified\te2e/evidence/dark/board.png\n',
      )

      const record = await runCheck()

      expect(record.uncaptured).toEqual([])
    })

    it('should report an empty list when the only painted change is a deletion', async () => {
      writeBaseTree(false, ['e2e/evidence/dark/board.png'])
      writeFileSync(
        join(tempDir, 'files.tsv'),
        'removed\tsrc/client/old-styles.css\n',
      )

      const record = await runCheck()

      expect(record.uncaptured).toEqual([])
    })

    it('should name only the modified painted path beside a deleted one', async () => {
      writeBaseTree(false, ['e2e/evidence/dark/board.png'])
      writeFileSync(
        join(tempDir, 'files.tsv'),
        'removed\tsrc/client/old-styles.css\nmodified\tsrc/client/styles.css\n',
      )

      const record = await runCheck()

      expect(record.uncaptured).toEqual(['src/client/styles.css'])
    })

    it('should not let a deleted evidence image clear a modified painted path', async () => {
      writeBaseTree(false, ['e2e/evidence/dark/board.png'])
      writeFileSync(
        join(tempDir, 'files.tsv'),
        'removed\te2e/evidence/dark/stale.png\nmodified\tsrc/client/styles.css\n',
      )

      const record = await runCheck()

      expect(record.uncaptured).toEqual(['src/client/styles.css'])
    })

    it('should omit the field when the base keeps no capture', async () => {
      writeBaseTree(false, ['src/app.tsx'])
      writeFileSync(join(tempDir, 'files.tsv'), 'modified\tsrc/client/a.css\n')

      const record = await runCheck()

      expect(record).not.toHaveProperty('uncaptured')
    })

    it('should omit the field when the base tree cannot be read', async () => {
      writeFileSync(join(tempDir, 'files.tsv'), 'modified\tsrc/client/a.css\n')

      const record = await runCheck()

      expect(record).toMatchObject({ reason: 'settled' })
      expect(record).not.toHaveProperty('uncaptured')
    })

    it('should omit the field when a cut-short listing shows no capture', async () => {
      writeBaseTree(true, ['src/app.tsx'])
      writeFileSync(join(tempDir, 'files.tsv'), 'modified\tsrc/client/a.css\n')

      const record = await runCheck()

      expect(record).not.toHaveProperty('uncaptured')
    })

    it('should read a capture found before the listing was cut short', async () => {
      writeBaseTree(true, ['e2e/evidence/dark/board.png'])
      writeFileSync(join(tempDir, 'files.tsv'), 'modified\tsrc/client/a.css\n')

      const record = await runCheck()

      expect(record.uncaptured).toEqual(['src/client/a.css'])
    })

    it('should open the comment on an uncaptured path with no other evidence news', async () => {
      writeBaseTree(false, ['e2e/evidence/dark/board.png'])
      writeFileSync(join(tempDir, 'files.tsv'), 'modified\tsrc/client/a.css\n')

      const result = await execa(
        process.execPath,
        [CLI, 'pr', 'evidence', '7', '--json', '--root', repoRoot],
        {
          cwd: repoRoot,
          reject: false,
          timeout: RUN_TIMEOUT_MS,
          env: { PATH: `${join(tempDir, 'bin')}:${process.env.PATH}` },
        },
      )

      const record = JSON.parse(result.stdout)
      expect(record).toMatchObject({
        reason: 'ok',
        uncaptured: ['src/client/a.css'],
      })
      expect(record.body).toContain('**Uncaptured:** `src/client/a.css`')
    })

    describe('beside a reel filmed at an earlier head', () => {
      function commitOnBranch(path: string, text: string): void {
        const git = (...args: string[]) =>
          execaSync('git', ['-C', repoRoot, ...args], {
            env: {
              GIT_AUTHOR_NAME: 't',
              GIT_AUTHOR_EMAIL: 't@t',
              GIT_COMMITTER_NAME: 't',
              GIT_COMMITTER_EMAIL: 't@t',
            },
          })
        mkdirSync(join(repoRoot, path, '..'), { recursive: true })
        writeFileSync(join(repoRoot, path), text)
        git('add', '.')
        git('commit', '-q', '-m', `edit ${path}`)
      }

      function writeReelCommentAt(head: string): void {
        const short = head.slice(0, 7)
        writeComment(
          `## Evidence\n\n**Reel** filmed at \`${short}\`:<br><img src="${REEL_LINK}" width="960" alt="reel filmed at ${short}">\n\n## What to look at\n\n<!-- pr-evidence: head=${short} -->`,
        )
      }

      async function renderAtHead(): Promise<Record<string, unknown>> {
        const result = await execa(
          process.execPath,
          [CLI, 'pr', 'evidence', '7', '--json', '--root', repoRoot],
          {
            cwd: repoRoot,
            reject: false,
            timeout: RUN_TIMEOUT_MS,
            env: { PATH: `${join(tempDir, 'bin')}:${process.env.PATH}` },
          },
        )
        return JSON.parse(result.stdout)
      }

      beforeEach(() => {
        writeBaseTree(false, ['e2e/evidence/dark/board.png'])
        writeFileSync(
          join(tempDir, 'files.tsv'),
          'modified\tsrc/client/a.css\n',
        )
        execaSync('git', ['-C', repoRoot, 'checkout', '-q', 'feat/x'])
        writeReelCommentAt(
          execaSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD']).stdout,
        )
      })

      it('should drop the uncaptured line when the gap changed only markdown', async () => {
        commitOnBranch('docs/guide.md', '# guide, reworded\n')

        const record = await renderAtHead()

        expect(record.reason).toBe('ok')
        expect(record.body).toContain('**Reel** filmed at')
        expect(record.body).not.toContain('Uncaptured')
      })

      it('should keep the uncaptured line when the gap changed a source path', async () => {
        commitOnBranch('src/client/a.css', 'a { color: red }\n')

        const record = await renderAtHead()

        expect(record.body).toContain('**Uncaptured:** `src/client/a.css`')
      })

      it('should keep the uncaptured field raw on a carried reel', async () => {
        commitOnBranch('docs/guide.md', '# guide, reworded\n')

        const record = await renderAtHead()

        expect(record.uncaptured).toEqual(['src/client/a.css'])
      })
    })

    it('should still skip as no-evidence when the base keeps no capture', async () => {
      writeBaseTree(false, ['src/app.tsx'])
      writeFileSync(join(tempDir, 'files.tsv'), 'modified\tsrc/client/a.css\n')

      const result = await execa(
        process.execPath,
        [CLI, 'pr', 'evidence', '7', '--json', '--root', repoRoot],
        {
          cwd: repoRoot,
          reject: false,
          timeout: RUN_TIMEOUT_MS,
          env: { PATH: `${join(tempDir, 'bin')}:${process.env.PATH}` },
        },
      )

      const record = JSON.parse(result.stdout)
      expect(record.reason).toBe('no-evidence')
      expect(record).not.toHaveProperty('uncaptured')
    })

    it('should carry the field on the ok render record', async () => {
      writeBaseTree(false, ['e2e/evidence/dark/board.png'])
      writeFileSync(join(tempDir, 'files.tsv'), 'modified\tsrc/client/a.css\n')

      const result = await execa(
        process.execPath,
        [
          CLI,
          'pr',
          'evidence',
          '7',
          '--json',
          '--root',
          repoRoot,
          '--preview',
          'https://p.dev',
        ],
        {
          cwd: repoRoot,
          reject: false,
          timeout: RUN_TIMEOUT_MS,
          env: { PATH: `${join(tempDir, 'bin')}:${process.env.PATH}` },
        },
      )

      expect(JSON.parse(result.stdout)).toMatchObject({
        reason: 'ok',
        uncaptured: ['src/client/a.css'],
      })
    })
  })
})
