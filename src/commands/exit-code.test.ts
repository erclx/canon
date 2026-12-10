import { existsSync } from 'node:fs'
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { AUDITS } from '@/audits/catalog'
import { execa } from 'execa'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'

const REPO_ROOT = join(import.meta.dirname, '..', '..')
const CLI = join(REPO_ROOT, 'src', 'cli.ts')

/**
 * A linked worktree carries an empty `node_modules`, so the packages resolve
 * from an ancestor. The relocated copy sits under the temp directory and
 * reaches neither, which is why it needs the populated one named outright.
 */
function findInstalledModules(): string {
  let dir = REPO_ROOT
  while (!existsSync(join(dir, 'node_modules', 'commander'))) {
    const parent = dirname(dir)
    if (parent === dir) throw new Error('No node_modules holding commander')
    dir = parent
  }
  return join(dir, 'node_modules')
}
const SETUP_TIMEOUT_MS = 60_000
const RUN_TIMEOUT_MS = 30_000

/**
 * Carries every field `REQUIRED_FIELDS` names, so a case below fails on the
 * branch it is written for rather than on the shape validator that runs ahead
 * of the issue call.
 */
const CONFORMING_REPORT = [
  '## Toolkit feedback',
  '',
  '### Surface',
  '',
  'CLI, canon feedback',
  '',
  '### Observed',
  '',
  'Something broke.',
  '',
  '### Proposed fix',
  '',
  'open',
  '',
].join('\n')

interface CliResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

interface RunOptions {
  readonly cwd: string
  readonly cli?: string
  readonly input?: string
  readonly emptyPath?: string
}

/**
 * Spawns the CLI as a process rather than importing it, because the exit code
 * is the assertion. `process.execPath` is the Bun binary under `bun --bun
 * vitest`, and naming it absolutely lets a case blank `PATH` to hide `gh`.
 */
async function runCli(args: string[], opts: RunOptions): Promise<CliResult> {
  const result = await execa(process.execPath, [opts.cli ?? CLI, ...args], {
    cwd: opts.cwd,
    input: opts.input ?? '',
    reject: false,
    timeout: RUN_TIMEOUT_MS,
    env: opts.emptyPath ? { PATH: opts.emptyPath } : {},
  })
  return {
    exitCode: result.exitCode ?? 1,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

describe('command action exit codes', () => {
  let workDir: string
  let emptyPath: string
  let namelessCli: string

  // A copy of the CLI outside the toolkit tree, for the nameless-manifest root.
  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'canon-exit-code-'))
    emptyPath = join(workDir, 'empty-path')
    await mkdir(emptyPath)

    const relocatedRoot = join(workDir, 'relocated')
    await cp(join(REPO_ROOT, 'src'), join(relocatedRoot, 'src'), {
      recursive: true,
    })
    await cp(
      join(REPO_ROOT, 'tsconfig.json'),
      join(relocatedRoot, 'tsconfig.json'),
    )
    await symlink(findInstalledModules(), join(relocatedRoot, 'node_modules'))

    // A nameless manifest under `node_modules`, since the copy above refuses before the name check.
    const namelessRoot = join(workDir, 'node_modules', 'nameless')
    await cp(join(relocatedRoot, 'src'), join(namelessRoot, 'src'), {
      recursive: true,
    })
    await cp(
      join(REPO_ROOT, 'tsconfig.json'),
      join(namelessRoot, 'tsconfig.json'),
    )
    await symlink(findInstalledModules(), join(namelessRoot, 'node_modules'))
    await writeFile(
      join(namelessRoot, 'package.json'),
      JSON.stringify({ version: '0.1.0' }),
      'utf8',
    )
    namelessCli = join(namelessRoot, 'src', 'cli.ts')
  }, SETUP_TIMEOUT_MS)

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true })
  })

  it('should exit 1 when feedback receives an empty body on stdin', async () => {
    const result = await runCli(['feedback'], { cwd: workDir, input: '   \n' })

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('Empty feedback body')
  })

  // The validator runs before any `gh` call, so passing it would file a real issue.
  it('should exit 1 when feedback is missing a required field', async () => {
    const result = await runCli(['feedback'], {
      cwd: workDir,
      input: '## Toolkit feedback\n\n### Observed\n\nSomething broke.\n',
    })

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('### Surface')
  })

  it('should exit 1 and print the block when feedback finds no gh', async () => {
    const result = await runCli(['feedback'], {
      cwd: workDir,
      input: CONFORMING_REPORT,
      emptyPath,
    })

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('gh is not installed')
    expect(result.stdout).toContain('## Toolkit feedback')
  })

  // `script` allocates the pty this check needs, and `-e` is util-linux only.
  it.skipIf(process.platform !== 'linux' || Bun.which('script') === null)(
    'should exit 1 when feedback is run with a terminal on stdin',
    async () => {
      const result = await execa(
        'script',
        ['-qec', `'${process.execPath}' '${CLI}' feedback`, '/dev/null'],
        { cwd: workDir, input: '', reject: false, timeout: RUN_TIMEOUT_MS },
      )

      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain('No feedback on stdin')
    },
  )

  // The refusal lands before the registry lookup, so the case needs no network.
  it('should exit 1 when upgrade is run against a source checkout', async () => {
    const result = await runCli(['upgrade'], { cwd: workDir, emptyPath })

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('No package manager owns')
  })

  it('should record the refusal when upgrade is asked for JSON', async () => {
    const result = await runCli(['upgrade', '--json'], {
      cwd: workDir,
      emptyPath,
    })

    expect(JSON.parse(result.stdout).state).toBe('refused')
  })

  // A nameless manifest would install the placeholder, and a headless prompt defaults to yes.
  it('should exit 1 when upgrade finds a manifest carrying no package name', async () => {
    const result = await runCli(['upgrade'], {
      cwd: workDir,
      cli: namelessCli,
      emptyPath,
    })

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('No package name in')
  })

  it('should never name a package it could not read out of the manifest', async () => {
    const result = await runCli(['upgrade', '--json'], {
      cwd: workDir,
      cli: namelessCli,
      emptyPath,
    })

    const record = JSON.parse(result.stdout)
    expect(record.state).toBe('refused')
    expect(record.command).toBeUndefined()
  })

  it('should exit 1 when transcripts cannot find yt-dlp', async () => {
    const result = await runCli(
      ['transcripts', 'https://youtu.be/dQw4w9WgXcQ'],
      { cwd: workDir, emptyPath },
    )

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('yt-dlp not found on PATH')
  })

  // `git-pr` swallows these refusals, so they pin the reason, not the shared exit code.
  it('should refuse a non-numeric pull request number as bad-input', async () => {
    const result = await runCli(
      ['tasks', 'pull-request', 'not-a-number', '--plan', 'x', '--json'],
      { cwd: workDir },
    )

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout).reason).toBe('bad-input')
  })

  it('should refuse an outcome call naming no position as bad-input', async () => {
    const result = await runCli(['tasks', 'outcome', '--plan', 'x', '--json'], {
      cwd: workDir,
    })

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout).reason).toBe('bad-input')
  })

  it('should refuse naming both a stem and a pull request as bad-input', async () => {
    const result = await runCli(
      ['tasks', 'archive', 'v1-task', '--pull-request', '5', '--json'],
      { cwd: workDir },
    )

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout).reason).toBe('bad-input')
  })

  it('should refuse naming both a task and a plan as bad-input', async () => {
    const result = await runCli(
      ['tasks', 'pull-request', '5', 'v1-task', '--plan', 'x', '--json'],
      { cwd: workDir },
    )

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout).reason).toBe('bad-input')
  })
})

/**
 * The comma form is split in the option parser, so only a spawned process
 * reaches it. The board sits under `--root`, and the cwd holds no repository,
 * so no branch or pull request read runs beside the write.
 */
describe('outcome positions as a comma list', () => {
  const STEM = 'v1.0-comma-task'
  let workDir: string
  let taskPath: string

  beforeEach(async () => {
    workDir = await realpath(
      await mkdtemp(join(tmpdir(), 'canon-outcome-comma-')),
    )
    const dir = join(workDir, '.canon', 'tasks')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'index.md'), '# Tasks\n', 'utf8')
    taskPath = join(dir, `${STEM}.md`)
    await writeFile(
      taskPath,
      [
        '---',
        "title: 'v1.0: A task'",
        'description: One line on what this task achieves',
        '---',
        '',
        '# v1.0: A task',
        '',
        '## Outcomes',
        '',
        '- [ ] Outcome: one',
        '- [ ] Outcome: two',
        '- [ ] Outcome: three',
        '',
      ].join('\n'),
      'utf8',
    )
  })

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true })
  })

  function runOutcome(...flags: string[]): Promise<CliResult> {
    return runCli(
      ['tasks', 'outcome', STEM, ...flags, '--json', '--root', workDir],
      { cwd: workDir },
    )
  }

  it('should close every position a comma list names', async () => {
    const result = await runOutcome('--close', '1,2')

    expect(result.exitCode).toBe(0)
    const text = await readFile(taskPath, 'utf8')
    expect(text).toContain('- [x] Outcome: one')
    expect(text).toContain('- [x] Outcome: two')
    expect(text).toContain('- [ ] Outcome: three')
  })

  it('should close across a comma list and a repeated flag', async () => {
    const result = await runOutcome('--close', '1,2', '--close', '3')

    expect(result.exitCode).toBe(0)
    expect(await readFile(taskPath, 'utf8')).not.toContain('- [ ]')
  })

  it('should cut every position a comma list names', async () => {
    const result = await runOutcome('--cut', '2,3', '--reason', 'x')

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout).cut).toHaveLength(2)
  })

  it.each([['1,'], [',1'], [',']])(
    'should refuse the empty segment in %s as bad-input',
    async (value) => {
      const result = await runOutcome('--close', value)

      expect(result.exitCode).toBe(1)
      const record = JSON.parse(result.stdout)
      expect(record.reason).toBe('bad-input')
      expect(record.message).toContain('empty')
      expect(await readFile(taskPath, 'utf8')).not.toContain('- [x]')
    },
  )

  it('should refuse a position a comma list names twice', async () => {
    const result = await runOutcome('--close', '1,1')

    expect(result.exitCode).toBe(1)
    const record = JSON.parse(result.stdout)
    expect(record.reason).toBe('bad-input')
    expect(record.message).toContain('more than once')
  })
})

/**
 * Every audited verb refuses over a corpus this workDir does not carry, and
 * `canon audits run` reads each `--json` record over its exit alone, so these
 * pin the parseable shape the catalog matches on, not the wording.
 */
describe('refusal records over an unmeasured corpus', () => {
  let workDir: string

  beforeAll(async () => {
    workDir = await realpath(
      await mkdtemp(join(tmpdir(), 'canon-refusal-record-')),
    )
  }, SETUP_TIMEOUT_MS)

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true })
  })

  it('should record the reason when context audit finds no folder', async () => {
    const result = await runCli(['context', 'audit', '--json'], {
      cwd: workDir,
    })

    expect(result.exitCode).toBe(1)
    const record = JSON.parse(result.stdout)
    expect(record.root).toBe(workDir)
    expect(record.reason).toBe('no-folders')
  })

  it('should record the reason when markdown audit finds no git tree', async () => {
    const result = await runCli(['markdown', 'audit', '--json'], {
      cwd: workDir,
    })

    expect(result.exitCode).toBe(1)
    const record = JSON.parse(result.stdout)
    expect(record.root).toBe(workDir)
    expect(record.reason).toBe('no-git')
  })

  it('should record the reason when the skill audit finds no corpus', async () => {
    const result = await runCli(['claude', 'skills', 'audit', '--json'], {
      cwd: workDir,
    })

    expect(result.exitCode).toBe(1)
    const record = JSON.parse(result.stdout)
    expect(record.root).toBe(workDir)
    expect(record.reason).toBe('no-corpus')
  })

  it('should record the reason when comments scan is given a bad language', async () => {
    const result = await runCli(
      ['comments', 'scan', '--languages', 'cobol', '--json'],
      { cwd: workDir },
    )

    expect(result.exitCode).toBe(1)
    const record = JSON.parse(result.stdout)
    expect(record.root).toBe(workDir)
    expect(record.reason).toBe('bad-languages')
  })

  it('should record the reason when test order finds no git history', async () => {
    const result = await runCli(['gov', 'test-order', '--json'], {
      cwd: workDir,
    })

    expect(result.exitCode).toBe(1)
    const record = JSON.parse(result.stdout)
    expect(record.root).toBe(workDir)
    expect(record.reason).toBe('no-history')
  })

  // Parameterized over the catalog, and `deps` reaches a network, so it has its own suite.
  it.each(
    AUDITS.filter((audit) => audit.id !== 'deps').map(
      (audit) => [audit.id, audit.argv] as const,
    ),
  )(
    'should write parseable JSON when %s runs --json here',
    async (_id, argv) => {
      const result = await runCli([...argv], { cwd: workDir })

      expect(() => JSON.parse(result.stdout)).not.toThrow()
    },
  )
})
