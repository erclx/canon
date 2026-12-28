import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa, execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CLI,
  RUN_TIMEOUT_MS,
  initBranchRepo,
  markedCommentBody,
  writeFakeGh,
} from '@/commands/pr/fixture'

const DESKTOP = '[device-classes]\ndefault = ["desktop"]\nwhy = "canvas"\n'
const LANDING_SCOPE = [
  '[device-classes.scopes.landing]',
  'paths = ["web/"]',
  'classes = ["phone", "tablet", "desktop"]',
  'why = "responsive"',
  '',
].join('\n')
const DOCS_SCOPE = [
  '[device-classes.scopes.docs]',
  'paths = ["docs/"]',
  'classes = ["phone"]',
  'why = "read on a phone"',
  '',
].join('\n')
const APP_TOML = join('canon', 'config', 'app.toml')

describe('canon pr evidence reads the app config at the pull request head', () => {
  let tempDir: string
  let repoRoot: string

  async function run(args: readonly string[]): Promise<{
    record: Record<string, unknown>
    stderr: string
  }> {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'evidence', '7', ...args, '--json', '--root', repoRoot],
      {
        cwd: repoRoot,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: { PATH: `${join(tempDir, 'bin')}:${process.env.PATH}` },
      },
    )
    return { record: JSON.parse(result.stdout), stderr: result.stderr }
  }

  const runCheck = () => run(['--check'])

  /** Commits `text` as the head's `app.toml`, leaving the checkout on main, and points the pull request at it. */
  function commitHeadConfig(text: string): void {
    const git = (...args: string[]) =>
      execaSync('git', ['-C', repoRoot, ...args], {
        env: {
          GIT_AUTHOR_NAME: 't',
          GIT_AUTHOR_EMAIL: 't@t',
          GIT_COMMITTER_NAME: 't',
          GIT_COMMITTER_EMAIL: 't@t',
        },
      })
    git('checkout', '-q', 'feat/x')
    mkdirSync(join(repoRoot, 'canon', 'config'), { recursive: true })
    writeFileSync(join(repoRoot, APP_TOML), text)
    git('add', '.')
    git('commit', '-q', '-m', 'head config')
    git('checkout', '-q', 'main')
    writeFileSync(join(tempDir, 'head'), git('rev-parse', 'feat/x').stdout)
  }

  /** The checkout's own `app.toml`, which the head read must not take. */
  function writeCheckoutConfig(text: string): void {
    mkdirSync(join(repoRoot, 'canon', 'config'), { recursive: true })
    writeFileSync(join(repoRoot, APP_TOML), text)
  }

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'canon-pr-evidence-head-config-'))
    repoRoot = join(tempDir, 'repo')
    const commentsFile = join(tempDir, 'comments.json')
    mkdirSync(repoRoot)
    writeFileSync(commentsFile, '{"comments":[]}')
    writeFakeGh(join(tempDir, 'bin'), commentsFile, join(tempDir, 'api.log'))
    initBranchRepo(repoRoot, { 'docs/guide.md': '# guide\n' })
    execaSync('git', ['-C', repoRoot, 'checkout', '-q', 'main'])
    writeFileSync(join(tempDir, 'files.tsv'), 'modified\tweb/index.html\n')
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('should take the device classes a head scope adds over the checkout without it', async () => {
    commitHeadConfig(`${DESKTOP}\n${LANDING_SCOPE}`)
    writeCheckoutConfig(DESKTOP)

    const { record } = await runCheck()

    expect(record.deviceClasses).toEqual(['phone', 'tablet', 'desktop'])
  })

  it('should take the painted globs a head adds over the checkout without them', async () => {
    writeFileSync(join(tempDir, 'files.tsv'), 'modified\tdocs/page.md\n')
    commitHeadConfig(
      `${DESKTOP}\n${DOCS_SCOPE}\n[painted]\npaths = ["docs/**"]\n`,
    )
    writeCheckoutConfig(`${DESKTOP}\n${DOCS_SCOPE}`)

    const { record } = await runCheck()

    expect(record.deviceClasses).toEqual(['phone'])
  })

  it('should read the head config in one call when app.toml carries both tables', async () => {
    commitHeadConfig(`${DESKTOP}\n[painted]\npaths = ["docs/**"]\n`)

    await runCheck()

    expect(
      readFileSync(join(tempDir, 'config-calls.log'), 'utf8')
        .trim()
        .split('\n'),
    ).toEqual(['canon/config/app.toml'])
  })

  it('should read a head with no app config as absent rather than take the checkout', async () => {
    writeCheckoutConfig(DESKTOP)

    const { record, stderr } = await runCheck()

    expect(record.deviceClasses).toEqual(['phone', 'tablet', 'desktop'])
    expect(stderr).not.toContain('checkout')
  })

  it('should refuse a head app.toml that does not parse, naming the head', async () => {
    commitHeadConfig('[device-classes\n')
    writeCheckoutConfig(`${DESKTOP}\n${LANDING_SCOPE}`)

    const { record, stderr } = await runCheck()

    expect(record.deviceClasses).toEqual(['phone', 'tablet', 'desktop'])
    expect(stderr).toContain('canon/config/app.toml at head')
  })

  it('should refuse the check as gh-failed rather than judge by the checkout when the head read fails', async () => {
    commitHeadConfig(`${DESKTOP}\n${LANDING_SCOPE}`)
    writeCheckoutConfig(DESKTOP)
    writeFileSync(join(tempDir, 'config-fail'), '')

    const { record, stderr } = await runCheck()

    expect(record.reason).toBe('gh-failed')
    expect(record).not.toHaveProperty('deviceClasses')
    expect(stderr).toContain('canon/config/app.toml at head')
  })

  describe('a head declaring the app has no address', () => {
    beforeEach(() => {
      writeFileSync(
        join(tempDir, 'comments.json'),
        JSON.stringify({ comments: [{ body: markedCommentBody() }] }),
      )
    })

    it('should count no box of a checklist already posted and carry the reason', async () => {
      commitHeadConfig('[drive]\nno-address = "A VS Code extension"\n')

      const { record } = await runCheck()

      expect(record).toMatchObject({
        reason: 'settled',
        drivable: 0,
        undrivable: 'A VS Code extension',
      })
      expect(record.boxes).toHaveLength(2)
    })

    it.each([
      ['an empty reason', '[drive]\nno-address = ""\n'],
      ['a config that does not parse', '[drive\n'],
      [
        'an app that has an address',
        '[drive]\nno-address = "A VS Code extension"\naccess = "/"\n',
      ],
    ])('should keep the boxes drivable and warn on %s', async (_name, text) => {
      commitHeadConfig(text)

      const { record, stderr } = await runCheck()

      expect(record.drivable).toBe(2)
      expect(record).not.toHaveProperty('undrivable')
      expect(stderr).toContain('canon/config/app.toml at head')
      expect(stderr).toContain('still counts as drivable')
    })

    it('should say so on the comment and on stderr when it renders', async () => {
      commitHeadConfig('[drive]\nno-address = "A VS Code extension"\n')

      const { record, stderr } = await run([])

      expect(record.body).toContain('**No address:** A VS Code extension.')
      expect(stderr).toContain('A VS Code extension')
    })

    it('should ignore the checkout key when the head read fails outside the check', async () => {
      commitHeadConfig(DESKTOP)
      writeCheckoutConfig('[drive]\nno-address = "A VS Code extension"\n')
      writeFileSync(join(tempDir, 'config-fail'), '')

      const { record } = await run([])

      expect(record.drivable).toBe(2)
      expect(record).not.toHaveProperty('undrivable')
    })

    it('should not take the key from the checkout when the head leaves it out', async () => {
      commitHeadConfig(DESKTOP)
      writeCheckoutConfig('[drive]\nno-address = "A VS Code extension"\n')

      const { record } = await runCheck()

      expect(record.drivable).toBe(2)
    })
  })

  it('should fall back to the checkout and warn when the head read fails outside the check', async () => {
    commitHeadConfig(DESKTOP)
    writeCheckoutConfig(DESKTOP)
    writeFileSync(join(tempDir, 'config-fail'), '')

    const { record, stderr } = await run([])

    expect(record.reason).not.toBe('gh-failed')
    expect(stderr).toMatch(/head .*this checkout/s)
  })
})
