import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderPreviewBody } from '@/pr/preview-comment'
import {
  CLI,
  REEL_LINK,
  RUN_TIMEOUT_MS,
  WEB_ONLY_DEPLOY,
  initBranchRepo,
  markedCommentBody,
  writeFakeGh,
} from '@/commands/pr/fixture'

describe('canon pr evidence --checklist', () => {
  let repoRoot: string

  beforeEach(async () => {
    repoRoot = await mkdtemp(join(tmpdir(), 'canon-pr-evidence-'))
  })

  afterEach(async () => {
    await rm(repoRoot, { recursive: true, force: true })
  })

  it('should refuse before any gh read when the checklist path resolves to nothing', async () => {
    const result = await execa(
      process.execPath,
      [
        CLI,
        'pr',
        'evidence',
        '--json',
        '--checklist',
        'absent.md',
        '--root',
        repoRoot,
      ],
      { cwd: repoRoot, reject: false, timeout: RUN_TIMEOUT_MS },
    )

    const record = JSON.parse(result.stdout) as { reason?: string }

    expect(record.reason).toBe('unreadable-checklist')
  })
})

describe('canon pr evidence --local', () => {
  let tempDir: string
  let repoRoot: string
  let bin: string

  async function runEvidenceCommand(args: string[]): Promise<{
    readonly reason?: string
    readonly body?: string
    readonly previewBody?: string
  }> {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'evidence', '7', '--json', '--root', repoRoot, ...args],
      {
        cwd: repoRoot,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: { PATH: `${bin}:${process.env.PATH}` },
      },
    )
    return JSON.parse(result.stdout)
  }

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'canon-pr-local-evidence-'))
    repoRoot = join(tempDir, 'repo')
    bin = join(tempDir, 'bin')
    const commentsFile = join(tempDir, 'comments.json')
    mkdirSync(repoRoot)
    writeFileSync(commentsFile, '{"comments":[]}')
    writeFakeGh(bin, commentsFile, join(tempDir, 'api.log'))
    initBranchRepo(repoRoot, { 'docs/guide.md': '# guide\n' })
    writeFileSync(join(tempDir, 'checklist.md'), '- [ ] the hero settles\n')
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('should still report no-evidence when only a local address is given', async () => {
    const record = await runEvidenceCommand([
      '--local',
      'http://localhost:5173',
    ])

    expect(record.reason).toBe('no-evidence')
  })

  it('should render a marked body for a checklist alone with no evidence image and no local address', async () => {
    const record = await runEvidenceCommand([
      '--checklist',
      join(tempDir, 'checklist.md'),
    ])

    expect(record.reason).toBe('ok')
    expect(record.body).toContain('<!-- pr-checklist:start -->')
    expect(record.body).toContain('<!-- pr-checklist:end -->')
    expect(record.body).toContain('<!-- pr-evidence:')
  })

  it('should render a checklist and hand the local address back as a Preview comment', async () => {
    const record = await runEvidenceCommand([
      '--local',
      'http://localhost:5173',
      '--checklist',
      join(tempDir, 'checklist.md'),
    ])

    expect(record.reason).toBe('ok')
    expect(record.body).not.toContain('localhost')
    expect(record.previewBody).toContain(
      '| Local | [localhost:5173](http://localhost:5173) |',
    )
  })

  it('should render a reel alone with no evidence image and no checklist', async () => {
    const record = await runEvidenceCommand(['--reel', REEL_LINK])

    expect(record.reason).toBe('ok')
    expect(record.body).toContain('<!-- pr-evidence:')
    expect(record.body).toMatch(/\*\*Reel\*\* filmed at `[0-9a-f]{7}`: /)
    expect(record.body).toContain(`[1280 wide](${REEL_LINK})`)
  })

  it('should link a passed reel under the heading at the head it renders', async () => {
    const record = await runEvidenceCommand([
      '--local',
      'http://localhost:5173',
      '--reel',
      REEL_LINK,
      '--checklist',
      join(tempDir, 'checklist.md'),
    ])

    expect(record.reason).toBe('ok')
    const line = record.body?.split('\n')[2]
    expect(line).toMatch(/^\*\*Reel\*\* filmed at `[0-9a-f]{7}`: /)
    expect(line).toContain(`[1280 wide](${REEL_LINK})`)
  })

  it('should put the passed coverage on its own line under the reel', async () => {
    const record = await runEvidenceCommand([
      '--reel',
      REEL_LINK,
      '--reel-covers',
      'Board, Search; left out: Settings',
    ])

    const lines = record.body?.split('\n') ?? []
    const reelAt = lines.findIndex((line) => line.startsWith('**Reel** '))
    expect(lines.slice(reelAt + 1, reelAt + 3)).toEqual([
      '',
      '**Reel covers:** Board, Search; left out: Settings',
    ])
  })

  it('should write no coverage line for a reel passed without --reel-covers', async () => {
    const record = await runEvidenceCommand(['--reel', REEL_LINK])

    expect(record.body).toContain('**Reel** filmed at')
    expect(record.body).not.toContain('**Reel covers:**')
  })

  describe('a reel per width', () => {
    const NARROW = REEL_LINK.replace('reel.webp', 'reel-390.webp')
    const WIDE = REEL_LINK.replace('reel.webp', 'reel-1280.webp')

    it('should post one reel line per --reel in the order passed, pairing each --reel-covers by position', async () => {
      const record = await runEvidenceCommand([
        '--reel',
        NARROW,
        '--reel-covers',
        'filmed: Board · left out: none',
        '--reel',
        WIDE,
        '--reel-covers',
        'filmed: Sheet · left out: none',
      ])

      const lines = (record.body?.split('\n') ?? []).filter(
        (line) => line.startsWith('**Reel') && line !== '',
      )
      expect(lines).toEqual([
        expect.stringContaining(`[390 wide](${NARROW})`),
        '**Reel covers:** filmed: Board · left out: none',
        expect.stringContaining(`[1280 wide](${WIDE})`),
        '**Reel covers:** filmed: Sheet · left out: none',
      ])
    })

    it('should refuse as reel-covers-unpaired when covers outnumber reels', async () => {
      const record = await runEvidenceCommand([
        '--reel',
        NARROW,
        '--reel-covers',
        'filmed: Board',
        '--reel-covers',
        'filmed: Sheet',
      ])

      expect(record).toMatchObject({ reason: 'reel-covers-unpaired' })
      expect(record).not.toHaveProperty('body')
    })

    it('should refuse as reel-covers-unpaired when reels outnumber covers', async () => {
      const record = await runEvidenceCommand([
        '--reel',
        NARROW,
        '--reel',
        WIDE,
        '--reel-covers',
        'filmed: Sheet',
      ])

      expect(record).toMatchObject({ reason: 'reel-covers-unpaired' })
      expect(record).not.toHaveProperty('body')
    })

    it('should refuse as reel-covers-unpaired for a coverage line with no reel', async () => {
      const record = await runEvidenceCommand([
        '--reel-covers',
        'filmed: Board',
      ])

      expect(record).toMatchObject({ reason: 'reel-covers-unpaired' })
    })

    it('should embed two distinct reels at one width in the order passed', async () => {
      const dark = 'https://github.com/o/r/raw/abc1234/assets/loops/readme.gif'
      const light =
        'https://github.com/o/r/raw/abc1234/assets/loops/readme-light.gif'

      const record = await runEvidenceCommand(['--reel', dark, '--reel', light])

      expect(record.reason).toBe('ok')
      const lines = (record.body?.split('\n') ?? []).filter((line) =>
        line.startsWith('**Reel** '),
      )
      expect(lines).toEqual([
        expect.stringContaining(`[1280 wide](${dark})`),
        expect.stringContaining(`[1280 wide](${light})`),
      ])
    })

    it('should refuse as reel-repeated for one link passed twice', async () => {
      const record = await runEvidenceCommand([
        '--reel',
        NARROW,
        '--reel',
        NARROW,
      ])

      expect(record).toMatchObject({ reason: 'reel-repeated' })
      expect(record).not.toHaveProperty('body')
    })

    it('should write a skip naming a width on its own line beside one naming every width', async () => {
      const record = await runEvidenceCommand([
        '--checklist',
        join(tempDir, 'checklist.md'),
        '--reel-skip',
        '390=no-visible-change: desktop only',
        '--reel-skip',
        'wrong-state: beat 1',
      ])

      expect(record.body).toContain('**No reel:** wrong-state: beat 1')
      expect(record.body).toContain(
        '**No reel at 390:** no-visible-change: desktop only',
      )
    })
  })
})

describe('canon pr evidence reports the marked comment', () => {
  let tempDir: string
  let repoRoot: string
  let bin: string
  let commentsFile: string

  async function runEvidenceRecord(
    files: Record<string, string>,
    args: string[] = [],
  ): Promise<Record<string, unknown>> {
    initBranchRepo(repoRoot, files)
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'evidence', '7', '--json', '--root', repoRoot, ...args],
      {
        cwd: repoRoot,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: { PATH: `${bin}:${process.env.PATH}` },
      },
    )
    return JSON.parse(result.stdout)
  }

  function writeComments(bodies: readonly string[]): void {
    const comments = bodies.map((body, index) => ({
      url: `https://github.com/o/r/pull/7#issuecomment-${100 + index}`,
      body,
    }))
    writeFileSync(commentsFile, JSON.stringify({ comments }))
  }

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'canon-pr-evidence-record-'))
    repoRoot = join(tempDir, 'repo')
    bin = join(tempDir, 'bin')
    commentsFile = join(tempDir, 'comments.json')
    mkdirSync(repoRoot)
    writeFakeGh(bin, commentsFile, join(tempDir, 'api.log'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('should carry the marked fields on a no-evidence record', async () => {
    writeComments([
      markedCommentBody().replace(
        /## What to look at[\s\S]*<!-- pr-checklist:end -->\n\n/,
        '',
      ),
    ])

    const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

    expect(record).toMatchObject({
      reason: 'no-evidence',
      preview: 'https://feat-x.site.pages.dev',
      local: 'http://localhost:5173',
    })
  })

  it('should report the posted reel and carry it forward under its own head', async () => {
    writeComments([
      markedCommentBody().replace(
        '## What to look at',
        `**Reel** filmed at \`abc1234\`:<br><img src="${REEL_LINK}" width="960" alt="reel filmed at abc1234">\n\n## What to look at`,
      ),
    ])

    const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

    expect(record).toMatchObject({
      reason: 'ok',
      reel: { link: REEL_LINK, head: 'abc1234' },
    })
    expect(record.body).toContain('**Reel** filmed at `abc1234`')
  })

  it('should report every posted reel as reels, keeping the first as reel', async () => {
    const narrow = REEL_LINK.replace('reel.webp', 'reel-390.webp')
    writeComments([
      markedCommentBody().replace(
        '## What to look at',
        [
          `**Reel** filmed at \`abc1234\`:<br><img src="${narrow}" width="390" alt="reel filmed at abc1234">`,
          '',
          `**Reel** filmed at \`abc1234\`:<br><img src="${REEL_LINK}" width="960" alt="reel filmed at abc1234">`,
          '',
          '## What to look at',
        ].join('\n'),
      ),
    ])

    const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

    expect(record).toMatchObject({
      reel: { link: narrow, head: 'abc1234', width: 390 },
      reels: [
        { link: narrow, head: 'abc1234', width: 390 },
        { link: REEL_LINK, head: 'abc1234', width: 1280 },
      ],
    })
  })

  it('should carry the posted coverage line forward with its reel', async () => {
    writeComments([
      markedCommentBody().replace(
        '## What to look at',
        `**Reel** filmed at \`abc1234\`:<br><img src="${REEL_LINK}" width="960" alt="reel filmed at abc1234">\n\n**Reel covers:** Board; left out: none\n\n## What to look at`,
      ),
    ])

    const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

    expect(record).toMatchObject({
      reel: {
        link: REEL_LINK,
        head: 'abc1234',
        covers: 'Board; left out: none',
      },
    })
    expect(record.body).toContain('**Reel covers:** Board; left out: none')
  })

  it('should drop the posted coverage line when a new reel replaces its reel', async () => {
    writeComments([
      markedCommentBody().replace(
        '## What to look at',
        `**Reel** filmed at \`abc1234\`:<br><img src="${REEL_LINK}" width="960" alt="reel filmed at abc1234">\n\n**Reel covers:** Board; left out: none\n\n## What to look at`,
      ),
    ])

    const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' }, [
      '--reel',
      REEL_LINK,
    ])

    expect(record.body).toContain('**Reel** filmed at')
    expect(record.body).not.toContain('**Reel covers:**')
  })

  describe('skip reasons', () => {
    function withoutAddresses(extra: string[] = []): string {
      return markedCommentBody().replace(
        '**Preview:** https://feat-x.site.pages.dev · **Local preview:** http://localhost:5173\n',
        extra.map((line) => `${line}\n\n`).join(''),
      )
    }

    it('should render each passed skip under the heading', async () => {
      writeComments([withoutAddresses()])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' }, [
        '--local-skip',
        'no-server: nothing listens on this worktree',
        '--reel-skip',
        'no-server',
      ])

      expect(record.reason).toBe('ok')
      expect(String(record.body).split('\n').slice(0, 6)).toEqual([
        '## Evidence',
        '',
        '**No local preview:** no-server: nothing listens on this worktree',
        '',
        '**No reel:** no-server',
        '',
      ])
    })

    it('should carry posted skips forward when no flag is passed', async () => {
      writeComments([
        withoutAddresses([
          '**No local preview:** no-server',
          '**No reel:** no-checklist',
        ]),
      ])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

      expect(record.body).toContain('**No local preview:** no-server')
      expect(record.body).toContain('**No reel:** no-checklist')
    })

    it('should replace a posted skip with the address and reel a later run passes', async () => {
      writeComments([
        withoutAddresses([
          '**No local preview:** no-server',
          '**No reel:** no-server',
        ]),
      ])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' }, [
        '--local',
        'http://localhost:5173',
        '--reel',
        // Names no commit, so the render takes it as filmed at the head.
        'https://example.com/raw/feat-x/reel.webp',
      ])

      expect(record.previewBody).toContain('(http://localhost:5173)')
      expect(record.body).toContain('**Reel** filmed at')
      expect(record.body).not.toContain('**No ')
    })

    it('should drop a carried local address when a local skip is passed', async () => {
      writeComments([markedCommentBody()])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' }, [
        '--local-skip',
        'no-server',
      ])

      expect(record.body).toContain('**No local preview:** no-server')
      expect(record.previewBody).not.toContain('localhost')
      expect(record.previewBody).toContain('(https://feat-x.site.pages.dev)')
    })

    it('should refuse a skip flag beside --check as check-writes', async () => {
      writeComments([withoutAddresses()])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' }, [
        '--check',
        '--reel-skip',
        'no-server',
      ])

      expect(record.reason).toBe('check-writes')
    })
  })

  describe('carried checklist', () => {
    it('should render a checklist-only branch rather than report no-evidence', async () => {
      writeComments([markedCommentBody()])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

      expect(record.reason).toBe('ok')
    })

    it('should clear a tick the comment earned at another head', async () => {
      writeComments([markedCommentBody()])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

      expect(record.body).toContain('- [ ] the hero settles')
      expect(record.body).not.toContain('- [x]')
    })

    it('should reset the body line to unchecked naming the new head', async () => {
      writeComments([markedCommentBody()])
      writeFileSync(
        join(tempDir, 'pr-body'),
        '## Testing\n\n- [x] UI pass, 1 of 1 boxes passed at `1111111` <!-- pr-ui-pass -->\n',
      )

      await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

      const head = execaSync('git', [
        '-C',
        repoRoot,
        'rev-parse',
        'HEAD',
      ]).stdout
      expect(readFileSync(join(tempDir, 'body-write.log'), 'utf8')).toBe(
        `body=## Testing\n\n- [ ] UI pass, not run at \`${head.slice(0, 7)}\` <!-- pr-ui-pass -->`,
      )
    })

    it('should leave the body alone when the line already names this head', async () => {
      writeComments([markedCommentBody()])
      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })
      const head = String(record.head).slice(0, 7)
      writeFileSync(
        join(tempDir, 'pr-body'),
        `## Testing\n\n- [x] UI pass, 1 of 1 boxes passed at \`${head}\` <!-- pr-ui-pass -->\n`,
      )
      rmSync(join(tempDir, 'body-write.log'), { force: true })

      await execa(
        process.execPath,
        [CLI, 'pr', 'evidence', '7', '--json', '--root', repoRoot],
        {
          cwd: repoRoot,
          reject: false,
          timeout: RUN_TIMEOUT_MS,
          env: { PATH: `${bin}:${process.env.PATH}` },
        },
      )

      expect(existsSync(join(tempDir, 'body-write.log'))).toBe(false)
    })

    it('should write no body line when the body carries none', async () => {
      writeComments([markedCommentBody()])
      writeFileSync(join(tempDir, 'pr-body'), '## Testing\n\n- [x] ran it\n')

      await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

      expect(existsSync(join(tempDir, 'body-write.log'))).toBe(false)
    })

    it('should report the boxes as posted rather than as the render settles them', async () => {
      writeComments([markedCommentBody()])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

      expect(record.boxes).toMatchObject([
        { number: 1, isTicked: true },
        { number: 2, isTicked: false },
      ])
    })

    it('should drop the carried checklist under --no-checklist rather than skip', async () => {
      writeComments([markedCommentBody()])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' }, [
        '--no-checklist',
      ])

      expect(record.reason).toBe('ok')
      expect(record.commentId).toBe(100)
      expect(record.body).not.toContain('<!-- pr-checklist:start -->')
      expect(record).not.toHaveProperty('checklist')
      expect(record).not.toHaveProperty('drivable')
    })

    it('should let the last of --checklist and --no-checklist win', async () => {
      writeComments([markedCommentBody()])
      writeFileSync(join(tempDir, 'checklist.md'), '- [ ] the nav wraps\n')

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' }, [
        '--no-checklist',
        '--checklist',
        join(tempDir, 'checklist.md'),
      ])

      expect(record.body).toContain('- [ ] the nav wraps')
    })

    it('should number the boxes the posted checklist carries', async () => {
      writeComments([markedCommentBody()])

      const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

      expect(record.boxes).toMatchObject([
        { number: 1, text: 'the hero settles' },
        { number: 2, text: 'the footer wraps' },
      ])
    })

    describe('a supplied checklist over a posted one', () => {
      async function rerender(posted: string, supplied: string) {
        writeComments([markedCommentBody()])
        const first = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })
        const head = String(first.head).slice(0, 7)
        writeComments([
          markedCommentBody().replace(
            /<!-- pr-checklist:start -->[\s\S]*<!-- pr-checklist:end -->/,
            `<!-- pr-checklist:start -->\n${posted.replaceAll('HEAD', head)}\n<!-- pr-checklist:end -->`,
          ),
        ])
        writeFileSync(join(tempDir, 'checklist.md'), supplied)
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
            '--checklist',
            join(tempDir, 'checklist.md'),
          ],
          {
            cwd: repoRoot,
            reject: false,
            timeout: RUN_TIMEOUT_MS,
            env: { PATH: `${bin}:${process.env.PATH}` },
          },
        )
        return { head, body: String(JSON.parse(result.stdout).body) }
      }

      it('should keep the tick on an unchanged box and clear the reworded one', async () => {
        const { head, body } = await rerender(
          '- [x] the hero settles · passed at `HEAD`\n- [x] the footer wraps · passed at `HEAD`',
          '- [ ] the hero settles\n- [ ] the footer wraps at 390\n',
        )

        expect(body).toContain(`- [x] the hero settles · passed at \`${head}\``)
        expect(body).toContain('- [ ] the footer wraps at 390')
      })

      it('should still clear a carried tick stamped at an older head', async () => {
        const { body } = await rerender(
          '- [x] the hero settles · passed at `1111111`',
          '- [ ] the hero settles\n',
        )

        expect(body).toContain('- [ ] the hero settles')
        expect(body).not.toContain('- [x]')
      })
    })
  })

  it('should carry the marked fields on an ok record', async () => {
    writeComments([markedCommentBody()])

    const record = await runEvidenceRecord({
      'evidence/hero.png': 'png',
    })

    expect(record).toMatchObject({
      reason: 'ok',
      preview: 'https://feat-x.site.pages.dev',
      local: 'http://localhost:5173',
      checklist: '- [x] the hero settles\n- [ ] the footer wraps',
      drivable: 2,
    })
  })

  it('should drop a carried hosted preview the deploy does not build from', async () => {
    writeComments([markedCommentBody()])

    const record = await runEvidenceRecord({
      'evidence/hero.png': 'png',
      '.github/workflows/deploy.yml': WEB_ONLY_DEPLOY,
    })

    expect(record.previewBody).not.toContain('| Hosted |')
    expect(record.previewBody).toContain('(http://localhost:5173)')
  })

  it('should keep an explicit --preview on a branch the deploy does not build from', async () => {
    writeComments([markedCommentBody()])

    const record = await runEvidenceRecord(
      {
        'evidence/hero.png': 'png',
        '.github/workflows/deploy.yml': WEB_ONLY_DEPLOY,
      },
      ['--preview', 'https://manual.pages.dev'],
    )

    expect(record.previewBody).toContain('(https://manual.pages.dev)')
  })

  it('should name the head the newest successful deploy built beside a carried preview', async () => {
    writeComments([markedCommentBody()])
    writeFileSync(
      join(tempDir, 'runs.json'),
      JSON.stringify([
        {
          databaseId: 7,
          status: 'completed',
          conclusion: 'success',
          headSha: 'da60d8794da60d8794da60d8794da60d8794da60',
          createdAt: '2026-11-18T00:18:00Z',
        },
      ]),
    )

    const record = await runEvidenceRecord({
      'evidence/hero.png': 'png',
      'web/index.html': '<p>hi</p>\n',
      '.github/workflows/deploy.yml': WEB_ONLY_DEPLOY,
    })

    expect(record.previewBody).toContain(
      '| Hosted | [feat-x.site.pages.dev](https://feat-x.site.pages.dev) | [`da60d87`]',
    )
  })

  it('should post a carried preview naming no built head when the deploy runs cannot be listed', async () => {
    writeComments([markedCommentBody()])

    const record = await runEvidenceRecord({
      'evidence/hero.png': 'png',
      'web/index.html': '<p>hi</p>\n',
      '.github/workflows/deploy.yml': WEB_ONLY_DEPLOY,
    })

    expect(record.reason).toBe('ok')
    expect(record.previewBody).toContain(
      '(https://feat-x.site.pages.dev) | Unknown |',
    )
  })

  it('should move an older address line out of Evidence and into a Preview comment', async () => {
    writeComments([markedCommentBody()])

    const record = await runEvidenceRecord({ 'evidence/hero.png': 'png' })

    expect(record.body).not.toContain('feat-x.site.pages.dev')
    expect(record.previewBody).toContain('(https://feat-x.site.pages.dev)')
    expect(record).not.toHaveProperty('previewCommentId')
  })

  it('should name the posted Preview comment and read its links over an older Evidence line', async () => {
    writeComments([
      markedCommentBody(),
      renderPreviewBody({ local: 'http://localhost:4100' }, 'o/r') ?? '',
    ])

    const record = await runEvidenceRecord({ 'evidence/hero.png': 'png' })

    expect(record.local).toBe('http://localhost:4100')
    expect(record).not.toHaveProperty('preview')
    expect(record.previewCommentId).toBe(101)
  })

  it('should give no Preview body once the last link is dropped, naming the comment left over', async () => {
    writeComments([
      renderPreviewBody({ local: 'http://localhost:4100' }, 'o/r') ?? '',
    ])

    const record = await runEvidenceRecord({ 'evidence/hero.png': 'png' }, [
      '--local-skip',
      'no-server',
    ])

    expect(record.reason).toBe('ok')
    expect(record).not.toHaveProperty('previewBody')
    expect(record.previewCommentId).toBe(100)
    expect(record.body).toContain('**No local preview:** no-server')
  })

  it('should omit every field when no comment carries the marker', async () => {
    writeComments(['- [ ] a checklist posted on its own'])

    const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

    expect(record).not.toHaveProperty('preview')
    expect(record).not.toHaveProperty('local')
    expect(record).not.toHaveProperty('checklist')
  })

  it('should refuse as gh-failed on a no-evidence branch when the thread is unreadable', async () => {
    const record = await runEvidenceRecord({ 'docs/guide.md': '# guide\n' })

    expect(record.reason).toBe('gh-failed')
  })
})
