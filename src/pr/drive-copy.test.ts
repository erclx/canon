import { spawn } from 'node:child_process'
import {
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
import { dirname, join } from 'node:path'
import { execaSync } from 'execa'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addPinnedCheckout,
  branchSlug,
  buildDriveCopy,
  checkPassPage,
  loadPreviewConfig,
  PASS_OFFSET_SHIFT,
  type PinnedCheckoutInput,
  readWorktreeOffset,
  removePinnedCheckout,
  runSeed,
  type StartReaders,
  previewHome,
  startPassPreview,
  stopEveryPass,
  stopPassPreview,
} from '@/pr/drive-copy'
import { freeBasePort } from '@/pr/fixtures/free-base-port'

let tempDir: string
let worktree: string
let copyRoot: string

/** Ends a spawned stub once this runner is gone, so a run cut short leaves no server listening. */
const RUNNER_WATCH = `setInterval(() => { try { process.kill(${process.pid}, 0) } catch { process.exit(0) } }, 500)`

function git(...args: string[]): void {
  execaSync('git', ['-C', worktree, ...args], {
    env: {
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@t',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@t',
    },
  })
}

function write(path: string, text: string): void {
  mkdirSync(dirname(join(worktree, path)), { recursive: true })
  writeFileSync(join(worktree, path), text)
}

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'canon-drive-copy-'))
  worktree = join(tempDir, 'worktree')
  copyRoot = join(tempDir, 'copy', 'board')
  mkdirSync(worktree)
  git('init', '-q', '-b', 'feat/x')
  write('board/frames.json', '{"x":0}')
  write('board/assets/a.png', 'a')
  write('README.md', '# r\n')
  git('add', '.')
  git('commit', '-q', '-m', 'init')
})

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true })
})

describe('loadPreviewConfig', () => {
  it('should read as absent when the project declares no config', () => {
    expect(loadPreviewConfig(worktree)).toEqual({ kind: 'absent' })
  })

  it('should read the [preview] table of app.toml', () => {
    write(
      'canon/config/app.toml',
      [
        '[preview]',
        'writes = ["board"]',
        'keep = ["board/.run"]',
        'seed = ["bun", "seed.ts"]',
        'serve = ["bun", "serve.ts"]',
        'port = 4321',
        '',
      ].join('\n'),
    )

    expect(loadPreviewConfig(worktree)).toEqual({
      kind: 'read',
      config: {
        writes: ['board'],
        env: 'CANON_PREVIEW_ROOT',
        keep: ['board/.run'],
        seed: ['bun', 'seed.ts'],
        serve: ['bun', 'serve.ts'],
        port: 4321,
      },
    })
  })

  it('should name the table key when the [preview] table lacks writes', () => {
    write('canon/config/app.toml', '[preview]\nkeep = []\n')

    expect(loadPreviewConfig(worktree)).toEqual({
      kind: 'refused',
      reason: 'bad-config',
      detail:
        'canon/config/app.toml carries no "preview.writes" list of paths.',
    })
  })

  it('should refuse an app.toml that is not valid TOML', () => {
    write('canon/config/app.toml', '[preview\n')

    expect(loadPreviewConfig(worktree)).toEqual({
      kind: 'refused',
      reason: 'bad-config',
      detail: 'canon/config/app.toml is not valid TOML.',
    })
  })

  it('should read preview.json beside an app.toml holding only [drive]', () => {
    write('canon/config/app.toml', '[drive]\nlaunch = "bun run dev"\n')
    write('canon/config/preview.json', '{"writes":["board"]}')

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'read',
      config: { writes: ['board'] },
    })
  })

  it('should default the variable name when the config leaves it out', () => {
    write('canon/config/preview.json', '{"writes":["board"]}')

    expect(loadPreviewConfig(worktree)).toEqual({
      kind: 'read',
      config: { writes: ['board'], env: 'CANON_PREVIEW_ROOT', keep: [] },
    })
  })

  it('should read the keep paths a declared path holds', () => {
    write(
      'canon/config/preview.json',
      '{"writes":["board"],"keep":["board/.run"]}',
    )

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'read',
      config: { keep: ['board/.run'] },
    })
  })

  it('should refuse a keep that is not a list of paths', () => {
    write(
      'canon/config/preview.json',
      '{"writes":["board"],"keep":"board/.run"}',
    )

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'refused',
      reason: 'bad-config',
    })
  })

  it('should refuse a keep outside every declared path', () => {
    write(
      'canon/config/preview.json',
      '{"writes":["board"],"keep":["elsewhere/.run"]}',
    )

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'refused',
      reason: 'bad-config',
    })
  })

  it('should refuse a keep equal to a declared path', () => {
    write('canon/config/preview.json', '{"writes":["board"],"keep":["board"]}')

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'refused',
      reason: 'bad-config',
    })
  })

  it('should refuse a keep equal to a nested declared path', () => {
    write(
      'canon/config/preview.json',
      '{"writes":["board","board/assets"],"keep":["board/assets"]}',
    )

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'refused',
      reason: 'bad-config',
    })
  })

  it('should refuse a keep climbing out of the worktree', () => {
    write(
      'canon/config/preview.json',
      '{"writes":["board"],"keep":["board/../../etc"]}',
    )

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'refused',
      reason: 'unsafe-path',
    })
  })

  it('should keep the variable name the project declares', () => {
    write(
      'canon/config/preview.json',
      '{"writes":["board"],"env":"BOARD_ROOT"}',
    )

    expect(loadPreviewConfig(worktree)).toMatchObject({
      config: { env: 'BOARD_ROOT' },
    })
  })

  it('should refuse a config that does not parse', () => {
    write('canon/config/preview.json', '{"writes":')

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'refused',
      reason: 'bad-config',
    })
  })

  it('should refuse a writes path climbing out of the worktree', () => {
    write('canon/config/preview.json', '{"writes":["board/../../etc"]}')

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'refused',
      reason: 'unsafe-path',
    })
  })

  it('should refuse an absolute writes path', () => {
    write('canon/config/preview.json', '{"writes":["/etc"]}')

    expect(loadPreviewConfig(worktree)).toMatchObject({
      kind: 'refused',
      reason: 'unsafe-path',
    })
  })

  describe('with a seed', () => {
    it('should read the seed as the argv list the project declares', () => {
      write(
        'canon/config/preview.json',
        '{"writes":["board"],"seed":["bun","scripts/seed.ts"]}',
      )

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'read',
        config: { seed: ['bun', 'scripts/seed.ts'] },
      })
    })

    it('should carry no seed key when the project declares none', () => {
      write('canon/config/preview.json', '{"writes":["board"]}')

      const read = loadPreviewConfig(worktree)

      expect(read.kind === 'read' && 'seed' in read.config).toBe(false)
    })

    it.each([
      ['a string', '"bun scripts/seed.ts"'],
      ['an empty list', '[]'],
      ['a list holding a non-string', '["bun", 3]'],
      ['a list opening on an empty command', '["", "seed.ts"]'],
    ])('should refuse a seed that is %s', (_label, seed) => {
      write('canon/config/preview.json', `{"writes":["board"],"seed":${seed}}`)

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'refused',
        reason: 'bad-config',
      })
    })
  })

  describe('with an install command', () => {
    it('should read the install argv the project declares', () => {
      write(
        'canon/config/preview.json',
        '{"writes":["board"],"install":["bun","install"]}',
      )

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'read',
        config: { install: ['bun', 'install'] },
      })
    })

    it('should carry no install key when the project declares none', () => {
      write('canon/config/preview.json', '{"writes":["board"]}')

      const read = loadPreviewConfig(worktree)

      expect(read.kind === 'read' && 'install' in read.config).toBe(false)
    })

    it.each([
      ['a string', '"bun install"'],
      ['an empty list', '[]'],
      ['a list opening on an empty command', '["", "install"]'],
    ])('should refuse an install that is %s', (_label, install) => {
      write(
        'canon/config/preview.json',
        `{"writes":["board"],"install":${install}}`,
      )

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'refused',
        reason: 'bad-config',
        detail: expect.stringContaining('"install"'),
      })
    })
  })

  describe('with a serve command and a port', () => {
    it('should read the serve argv and the port the project declares', () => {
      write(
        'canon/config/preview.json',
        '{"writes":["board"],"serve":["bun","run","dev"],"port":5173}',
      )

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'read',
        config: { serve: ['bun', 'run', 'dev'], port: 5173 },
      })
    })

    it('should read a port declared without a serve command', () => {
      write('canon/config/preview.json', '{"writes":["board"],"port":4321}')

      const read = loadPreviewConfig(worktree)

      expect(read).toMatchObject({ kind: 'read', config: { port: 4321 } })
      expect(read.kind === 'read' && 'serve' in read.config).toBe(false)
    })

    it('should carry neither key when the project declares neither', () => {
      write('canon/config/preview.json', '{"writes":["board"]}')

      const read = loadPreviewConfig(worktree)

      expect(
        read.kind === 'read' &&
          ('serve' in read.config || 'port' in read.config),
      ).toBe(false)
    })

    it.each([
      ['a string', '"bun run dev"'],
      ['an empty list', '[]'],
      ['a list opening on an empty command', '["", "dev"]'],
    ])('should refuse a serve that is %s', (_label, serve) => {
      write(
        'canon/config/preview.json',
        `{"writes":["board"],"serve":${serve},"port":5173}`,
      )

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'refused',
        reason: 'bad-config',
      })
    })

    it.each([
      ['a string', '"5173"'],
      ['zero', '0'],
      ['a fraction', '5173.5'],
      ['above the last port', '65536'],
    ])('should refuse a port that is %s', (_label, port) => {
      write('canon/config/preview.json', `{"writes":["board"],"port":${port}}`)

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'refused',
        reason: 'bad-config',
      })
    })

    it('should refuse a serve command with no port to wait on', () => {
      write(
        'canon/config/preview.json',
        '{"writes":["board"],"serve":["bun","run","dev"]}',
      )

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'refused',
        reason: 'bad-config',
        detail: expect.stringContaining('"port"'),
      })
    })
  })

  describe('with targets', () => {
    function writeApp(...lines: readonly string[]): void {
      write('canon/config/app.toml', `${lines.join('\n')}\n`)
    }

    it('should read a target beside the flat table, each with its own keys', () => {
      writeApp(
        '[preview]',
        'writes = ["board"]',
        'port = 4173',
        '[preview.targets.web]',
        'root = "./web/"',
        'paths = ["packages/ui"]',
        'health = ["/status"]',
        'port = 4321',
      )

      expect(loadPreviewConfig(worktree)).toEqual({
        kind: 'read',
        config: {
          writes: ['board'],
          env: 'CANON_PREVIEW_ROOT',
          keep: [],
          port: 4173,
        },
        targets: [
          {
            name: 'web',
            root: 'web',
            paths: ['packages/ui'],
            health: ['/status'],
            writes: [],
            env: 'CANON_PREVIEW_ROOT',
            keep: [],
            port: 4321,
          },
        ],
      })
    })

    it('should read targets with no flat table as targets alone', () => {
      writeApp('[preview.targets.web]', 'root = "web"')

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'targets',
        targets: [{ name: 'web', root: 'web', health: [] }],
      })
    })

    it('should still refuse a flat table that lacks writes beside a target', () => {
      writeApp(
        '[preview]',
        'port = 4173',
        '[preview.targets.web]',
        'root = "web"',
      )

      expect(loadPreviewConfig(worktree)).toMatchObject({
        kind: 'refused',
        reason: 'bad-config',
        detail: expect.stringContaining('"preview.writes"'),
      })
    })

    it.each([
      ['no root', 'port = 4321', 'bad-config', 'preview.targets.web.root'],
      [
        'the repository as its root',
        'root = "."',
        'bad-config',
        'preview.targets.web.root',
      ],
      [
        'a root climbing out of the worktree',
        'root = "../site"',
        'unsafe-path',
        '../site',
      ],
      [
        'a paths entry climbing out of the worktree',
        'root = "web"\npaths = ["../ui"]',
        'unsafe-path',
        '../ui',
      ],
      [
        'a health path on another host',
        'root = "web"\nhealth = ["//host"]',
        'bad-config',
        'preview.targets.web.health',
      ],
      [
        'a serve with no port',
        'root = "web"\nserve = ["bun"]',
        'bad-config',
        'preview.targets.web.port',
      ],
    ])(
      'should refuse a target with %s, naming its key',
      (_label, lines, reason, named) => {
        writeApp('[preview.targets.web]', lines)

        expect(loadPreviewConfig(worktree)).toEqual({
          kind: 'refused',
          reason,
          detail: expect.stringContaining(named),
        })
      },
    )

    it.each([['main'], ['"../web"'], ['"a/b"']])(
      'should refuse a target named %s',
      (name) => {
        writeApp(`[preview.targets.${name}]`, 'root = "web"')

        expect(loadPreviewConfig(worktree)).toMatchObject({
          kind: 'refused',
          reason: 'bad-config',
        })
      },
    )
  })
})

describe('buildDriveCopy', () => {
  it('should copy each declared path into the copy root', () => {
    const result = buildDriveCopy(worktree, copyRoot, ['board'])

    expect(result).toEqual({ copied: ['board'], missing: [] })
    expect(readFileSync(join(copyRoot, 'board/frames.json'), 'utf8')).toBe(
      '{"x":0}',
    )
  })

  it('should replace what the last copy held', () => {
    buildDriveCopy(worktree, copyRoot, ['board'])
    writeFileSync(join(copyRoot, 'board/dragged.json'), '{}')

    buildDriveCopy(worktree, copyRoot, ['board'])

    expect(existsSync(join(copyRoot, 'board/dragged.json'))).toBe(false)
  })

  it('should name a declared path the worktree does not hold', () => {
    const result = buildDriveCopy(worktree, copyRoot, ['board', 'gone'])

    expect(result).toEqual({ copied: ['board'], missing: ['gone'] })
  })

  it('should leave an empty copy root when the worktree holds no declared path', () => {
    const result = buildDriveCopy(worktree, copyRoot, ['gone'], ['gone/.run'])

    expect(result).toEqual({ copied: [], missing: ['gone'] })
    expect(readdirSync(copyRoot)).toEqual([])
  })

  it('should leave a file at the copy root outside every declared path', () => {
    buildDriveCopy(worktree, copyRoot, ['board'])
    writeFileSync(join(copyRoot, 'server-state.json'), '{}')

    buildDriveCopy(worktree, copyRoot, ['board'])

    expect(existsSync(join(copyRoot, 'server-state.json'))).toBe(true)
  })

  it('should remove the copy of a declared path the worktree no longer holds', () => {
    buildDriveCopy(worktree, copyRoot, ['board', 'gone'])
    mkdirSync(join(copyRoot, 'gone'), { recursive: true })
    writeFileSync(join(copyRoot, 'gone/stale.json'), '{}')

    const result = buildDriveCopy(worktree, copyRoot, ['board', 'gone'])

    expect(result.missing).toEqual(['gone'])
    expect(existsSync(join(copyRoot, 'gone'))).toBe(false)
  })

  it('should end nested declared paths with the outer content and a fresh inner copy', () => {
    buildDriveCopy(worktree, copyRoot, ['board', 'board/assets'])
    writeFileSync(join(copyRoot, 'board/assets/dragged.png'), 'd')
    writeFileSync(join(copyRoot, 'board/dragged.json'), '{}')

    buildDriveCopy(worktree, copyRoot, ['board', 'board/assets'])

    expect(existsSync(join(copyRoot, 'board/dragged.json'))).toBe(false)
    expect(existsSync(join(copyRoot, 'board/assets/dragged.png'))).toBe(false)
    expect(readFileSync(join(copyRoot, 'board/assets/a.png'), 'utf8')).toBe('a')
  })

  describe('with a keep path', () => {
    it('should leave a keep path in the copy while resetting a dragged sibling', () => {
      buildDriveCopy(worktree, copyRoot, ['board'])
      mkdirSync(join(copyRoot, 'board/.run'), { recursive: true })
      writeFileSync(join(copyRoot, 'board/.run/address.json'), '{"pid":1}')
      writeFileSync(join(copyRoot, 'board/dragged.json'), '{}')

      buildDriveCopy(worktree, copyRoot, ['board'], ['board/.run'])

      expect(
        readFileSync(join(copyRoot, 'board/.run/address.json'), 'utf8'),
      ).toBe('{"pid":1}')
      expect(existsSync(join(copyRoot, 'board/dragged.json'))).toBe(false)
      expect(existsSync(join(copyRoot, 'board/frames.json'))).toBe(true)
    })

    it('should not copy a keep path the worktree holds, even into an empty root', () => {
      write('board/.run/address.json', '{"pid":"stale"}')

      buildDriveCopy(worktree, copyRoot, ['board'], ['board/.run'])

      expect(existsSync(join(copyRoot, 'board/.run'))).toBe(false)
      expect(existsSync(join(copyRoot, 'board/frames.json'))).toBe(true)
    })

    it('should not replace a kept file with the worktree copy of it', () => {
      buildDriveCopy(worktree, copyRoot, ['board'])
      mkdirSync(join(copyRoot, 'board/.run'), { recursive: true })
      writeFileSync(join(copyRoot, 'board/.run/address.json'), '{"pid":1}')
      write('board/.run/address.json', '{"pid":"stale"}')

      buildDriveCopy(worktree, copyRoot, ['board'], ['board/.run'])

      expect(
        readFileSync(join(copyRoot, 'board/.run/address.json'), 'utf8'),
      ).toBe('{"pid":1}')
    })

    it('should create nothing for a keep path the copy lacks', () => {
      const result = buildDriveCopy(
        worktree,
        copyRoot,
        ['board'],
        ['board/.run'],
      )

      expect(result).toEqual({ copied: ['board'], missing: [] })
      expect(existsSync(join(copyRoot, 'board/.run'))).toBe(false)
    })

    it('should keep state under a declared path the worktree no longer holds', () => {
      mkdirSync(join(copyRoot, 'gone/.run'), { recursive: true })
      writeFileSync(join(copyRoot, 'gone/.run/address.json'), '{"pid":1}')
      writeFileSync(join(copyRoot, 'gone/stale.json'), '{}')

      buildDriveCopy(worktree, copyRoot, ['gone'], ['gone/.run'])

      expect(existsSync(join(copyRoot, 'gone/.run/address.json'))).toBe(true)
      expect(existsSync(join(copyRoot, 'gone/stale.json'))).toBe(false)
    })
  })
})

describe('runSeed', () => {
  it('should run the seed from the worktree with the copy root in the variable', async () => {
    mkdirSync(copyRoot, { recursive: true })
    const seed = [
      process.execPath,
      '-e',
      "require('fs').writeFileSync(process.env.BOARD_ROOT + '/seeded.txt', process.cwd())",
    ]

    const run = await runSeed(worktree, copyRoot, seed, 'BOARD_ROOT')

    expect(run).toEqual({ kind: 'ran', exit: 0 })
    expect(readFileSync(join(copyRoot, 'seeded.txt'), 'utf8')).toBe(
      realpathSync(worktree),
    )
  })

  it('should report a seed that exits non-zero with the tail of its stderr', async () => {
    const lines = Array.from({ length: 25 }, (_, index) => `line ${index + 1}`)
    const seed = [
      process.execPath,
      '-e',
      `console.error(${JSON.stringify(lines.join('\n'))}); process.exit(3)`,
    ]

    const run = await runSeed(worktree, copyRoot, seed, 'BOARD_ROOT')

    expect(run).toEqual({
      kind: 'failed',
      exit: 3,
      timedOut: false,
      stderr: lines.slice(5),
    })
  })

  it('should stop a seed that runs past its limit and report it timed out', async () => {
    const seed = [process.execPath, '-e', 'setTimeout(() => {}, 10000)']

    const run = await runSeed(worktree, copyRoot, seed, 'BOARD_ROOT', 200)

    expect(run).toMatchObject({ kind: 'failed', timedOut: true })
  })

  it('should stop a seed whose work runs in a grandchild at the limit', async () => {
    const started = Date.now()

    const run = await runSeed(
      worktree,
      copyRoot,
      ['sh', '-c', 'sleep 10; true'],
      'BOARD_ROOT',
      200,
    )

    expect(run).toMatchObject({ kind: 'failed', timedOut: true })
    expect(Date.now() - started).toBeLessThan(5000)
  })

  it('should report a seed whose command does not exist as failed', async () => {
    const run = await runSeed(
      worktree,
      copyRoot,
      ['canon-no-such-seed-command'],
      'BOARD_ROOT',
    )

    expect(run).toMatchObject({
      kind: 'failed',
      exit: null,
      timedOut: false,
      error: expect.stringContaining('canon-no-such-seed-command'),
    })
  })

  it('should carry no error on a seed that started and exited non-zero', async () => {
    const run = await runSeed(
      worktree,
      copyRoot,
      [process.execPath, '-e', 'process.exit(1)'],
      'BOARD_ROOT',
    )

    expect(run).not.toHaveProperty('error')
  })
})

describe('branchSlug', () => {
  it('should drop a leading type segment and flatten the rest', () => {
    expect(branchSlug('feat/review-ui/drive-copy')).toBe('review-ui-drive-copy')
  })

  it('should keep a first segment that names no type', () => {
    expect(branchSlug('spike/parser')).toBe('spike-parser')
  })

  it('should keep a type that no further segment follows', () => {
    expect(branchSlug('feat')).toBe('feat')
  })
})

describe('readWorktreeOffset', () => {
  it('should read offset zero when the project installs no port helper', async () => {
    expect(await readWorktreeOffset(worktree)).toEqual({
      kind: 'offset',
      value: 0,
    })
  })

  it('should read the offset the port helper prints from the worktree', async () => {
    write(
      'scripts/worktree-port.sh',
      '[ "$(pwd -P)" = "$EXPECTED" ] || exit 9\necho $(( ${1:-0} + 17 ))\n',
    )

    const read = await readWorktreeOffset(worktree, {
      EXPECTED: realpathSync(worktree),
    })

    expect(read).toEqual({ kind: 'offset', value: 17 })
  })

  it('should refuse with the helper stderr when the helper refuses the folder', async () => {
    write(
      'scripts/worktree-port.sh',
      'echo "worktree-port: leftover folder" >&2\nexit 1\n',
    )

    expect(await readWorktreeOffset(worktree)).toEqual({
      kind: 'refused',
      detail: 'worktree-port: leftover folder',
    })
  })

  it('should refuse when the helper prints something other than a number', async () => {
    write('scripts/worktree-port.sh', 'echo offset\n')

    expect(await readWorktreeOffset(worktree)).toMatchObject({
      kind: 'refused',
    })
  })
})

/** Whether any process in the group `pid` leads is still alive. */
function isGroupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0)
    return true
  } catch {
    return false
  }
}

/** The pid a server record names, read before a stop deletes the record. */
function recordedPid(path: string): readonly number[] {
  if (!existsSync(path)) return []
  const { pid } = JSON.parse(readFileSync(path, 'utf8')) as { pid?: unknown }
  return typeof pid === 'number' && pid > 0 ? [pid] : []
}

function killGroup(pid: number): void {
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    // The group ended between the liveness read and the kill.
  }
}

describe('the pass preview', () => {
  let base: number
  let passPort: number

  beforeEach(async () => {
    base = await freeBasePort([PASS_OFFSET_SHIFT])
    passPort = base + PASS_OFFSET_SHIFT
  })

  /** A server on the base plus the offset it is handed, answering `/` with `status`. */
  function stubServe(status = 200): readonly string[] {
    return [
      process.execPath,
      '-e',
      [
        RUNNER_WATCH,
        `const port = ${base} + Number(process.env.WORKTREE_PORT_OFFSET)`,
        "require('fs').writeFileSync(process.env.CANON_PREVIEW_ROOT + '/served-from', process.cwd())",
        `Bun.serve({ port, fetch: () => new Response('<p>', { status: ${status}, headers: { 'content-type': 'text/html' } }) })`,
      ].join('\n'),
    ]
  }

  /** Every group a start in this test returned, for the backstop to check. */
  const startedPids: number[] = []

  async function start(
    serve: readonly string[],
    timeoutMs?: number,
    checkout?: string,
  ) {
    mkdirSync(copyRoot, { recursive: true })
    const outcome = await startPassPreview({
      worktree,
      copyRoot,
      serve,
      env: 'CANON_PREVIEW_ROOT',
      basePort: base,
      worktreeOffset: 0,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
      ...(checkout === undefined ? {} : { checkout }),
    })
    if (outcome.kind === 'started') startedPids.push(outcome.server.pid)
    return outcome
  }

  /** The readers a test started with, so its server stops under the same reading. */
  let readers: StartReaders | undefined

  /** Kills what the stop left alive before throwing, since a throw skips the temp-folder cleanup. */
  afterEach(async () => {
    const recorded = recordedPid(join(dirname(copyRoot), 'server.json'))
    await stopPassPreview(copyRoot, readers)
    readers = undefined
    const survivors = [...new Set([...startedPids, ...recorded])].filter(
      isGroupAlive,
    )
    startedPids.length = 0
    survivors.forEach(killGroup)
    if (survivors.length > 0) {
      throw new Error(
        `The stop left server group ${survivors.join(', ')} alive, so the backstop killed it.`,
      )
    }
  })

  it('should start the server on the copy at the pass offset and record it beside the copy root', async () => {
    const started = await start(stubServe())

    expect(started).toMatchObject({
      kind: 'started',
      server: { port: passPort, url: `http://localhost:${passPort}` },
    })
    expect(readFileSync(join(copyRoot, 'served-from'), 'utf8')).toBe(
      realpathSync(worktree),
    )
    expect(
      JSON.parse(readFileSync(join(dirname(copyRoot), 'server.json'), 'utf8')),
    ).toMatchObject({ port: passPort })
  })

  it('should end the whole server group on stop and forget it', async () => {
    const started = await start(stubServe())
    const pid = started.kind === 'started' ? started.server.pid : -1

    const stopped = await stopPassPreview(copyRoot)

    expect(stopped).toEqual({ kind: 'stopped', pid, port: passPort })
    expect(isGroupAlive(pid)).toBe(false)
    expect(existsSync(join(dirname(copyRoot), 'server.json'))).toBe(false)
  })

  it('should read as not running on a stop with no server started', async () => {
    expect(await stopPassPreview(copyRoot)).toEqual({ kind: 'not-running' })
  })

  describe('with a server per target', () => {
    async function startIn(slugRoot: string, target?: string) {
      const passRoot = join(previewHome(slugRoot, target), 'pass')
      mkdirSync(passRoot, { recursive: true })
      const folder = target ?? ''
      mkdirSync(join(worktree, folder), { recursive: true })
      const basePort = await freeBasePort([PASS_OFFSET_SHIFT])
      const started = await startPassPreview({
        worktree,
        copyRoot: passRoot,
        serve: [
          process.execPath,
          '-e',
          `${RUNNER_WATCH}\nBun.serve({ port: ${basePort + PASS_OFFSET_SHIFT}, fetch: () => new Response(process.cwd()) })`,
        ],
        env: 'CANON_PREVIEW_ROOT',
        basePort,
        worktreeOffset: 0,
        folder,
      })
      if (started.kind === 'failed') throw new Error(started.detail)
      return started.server
    }

    it('should run a target from its own folder', async () => {
      const slugRoot = join(tempDir, 'slug')
      const web = await startIn(slugRoot, 'web')

      const cwd = await (await fetch(web.url)).text()
      await stopEveryPass(slugRoot)

      expect(cwd).toBe(realpathSync(join(worktree, 'web')))
    })

    it('should end the main server and every target server, leaving no record', async () => {
      const slugRoot = join(tempDir, 'slug')
      const main = await startIn(slugRoot)
      const web = await startIn(slugRoot, 'web')

      const ended = await stopEveryPass(slugRoot)

      expect(ended).toEqual([
        { stop: { kind: 'stopped', pid: main.pid, port: main.port } },
        {
          target: 'web',
          stop: { kind: 'stopped', pid: web.pid, port: web.port },
        },
      ])
      expect([main.pid, web.pid].filter(isGroupAlive)).toEqual([])
      expect(existsSync(join(slugRoot, 'server.json'))).toBe(false)
      expect(existsSync(join(slugRoot, 'targets/web/server.json'))).toBe(false)
    })
  })

  describe('from a pinned checkout', () => {
    let checkout: string

    beforeEach(() => {
      checkout = realpathSync(mkdtempSync(join(tempDir, 'checkout-')))
    })

    it('should run the server from the checkout and record its path', async () => {
      await start(stubServe(), undefined, checkout)

      expect(readFileSync(join(copyRoot, 'served-from'), 'utf8')).toBe(checkout)
      expect(
        JSON.parse(
          readFileSync(join(dirname(copyRoot), 'server.json'), 'utf8'),
        ),
      ).toMatchObject({ checkout })
    })

    it('should hand the recorded checkout back on stop', async () => {
      const started = await start(stubServe(), undefined, checkout)
      const pid = started.kind === 'started' ? started.server.pid : -1

      const stopped = await stopPassPreview(copyRoot)

      expect(stopped).toEqual({
        kind: 'stopped',
        pid,
        port: passPort,
        checkout,
      })
    })

    it('should hand the checkout back when its server already died', async () => {
      const started = await start(stubServe(), undefined, checkout)
      if (started.kind === 'started') killGroup(started.server.pid)
      while (started.kind === 'started' && isGroupAlive(started.server.pid)) {
        await new Promise((done) => setTimeout(done, 50))
      }

      const stopped = await stopPassPreview(copyRoot)

      expect(stopped).toEqual({ kind: 'not-running', checkout })
    })
  })

  it('should fail as exited with the stderr tail when the serve command exits before answering', async () => {
    const outcome = await start(
      [process.execPath, '-e', "console.error('no vite'); process.exit(3)"],
      30_000,
    )

    expect(outcome).toEqual({
      kind: 'failed',
      cause: 'exited',
      exit: 3,
      output: ['no vite'],
      detail: expect.any(String),
    })
    expect(existsSync(join(dirname(copyRoot), 'server.json'))).toBe(false)
  })

  it('should fail as spawn when the serve command does not exist', async () => {
    const outcome = await start(['canon-no-such-serve-command'])

    expect(outcome).toMatchObject({ kind: 'failed', cause: 'spawn' })
  })

  it('should fail as port-taken and start nothing when the pass port already answers', async () => {
    const holder = Bun.serve({ port: passPort, fetch: () => new Response() })

    const outcome = await start(stubServe())
    await holder.stop(true)

    expect(outcome).toMatchObject({ kind: 'failed', cause: 'port-taken' })
    expect(existsSync(join(copyRoot, 'served-from'))).toBe(false)
  })

  it('should fail as timeout and end the group when the port never answers', async () => {
    const outcome = await start(
      [process.execPath, '-e', `${RUNNER_WATCH}\nsetInterval(() => {}, 1000)`],
      1_500,
    )

    expect(outcome).toMatchObject({ kind: 'failed', cause: 'timeout' })
    expect(existsSync(join(dirname(copyRoot), 'server.json'))).toBe(false)
  })

  it('should read a page answering 500 at the root as stale', async () => {
    const started = await start(stubServe(500))
    const url = started.kind === 'started' ? started.server.url : ''

    expect(await checkPassPage(url, [])).toEqual({ path: '/', status: 500 })
  })

  it('should read a page answering 200 with no failing health path as fresh', async () => {
    const started = await start(stubServe())
    const url = started.kind === 'started' ? started.server.url : ''

    expect(await checkPassPage(url, [])).toBeUndefined()
  })

  it('should record the leader start ticks where /proc reads', async () => {
    mkdirSync(copyRoot, { recursive: true })
    readers = {
      stat: (pid) => ({ kind: 'line', line: statLine(pid, 'bun', '4242') }),
      lstart: async () => 'Sat Nov 28 10:00:00 2026',
    }

    await startPassPreview({
      worktree,
      copyRoot,
      serve: stubServe(),
      env: 'CANON_PREVIEW_ROOT',
      basePort: base,
      worktreeOffset: 0,
      readers,
    })

    expect(
      JSON.parse(readFileSync(join(dirname(copyRoot), 'server.json'), 'utf8')),
    ).toMatchObject({ started: '4242' })
  })

  it('should record the time ps prints where /proc is absent', async () => {
    mkdirSync(copyRoot, { recursive: true })
    readers = {
      stat: () => ({ kind: 'absent' }),
      lstart: async () => 'Sat Nov 28 10:00:00 2026',
    }

    await startPassPreview({
      worktree,
      copyRoot,
      serve: stubServe(),
      env: 'CANON_PREVIEW_ROOT',
      basePort: base,
      worktreeOffset: 0,
      readers,
    })

    expect(
      JSON.parse(readFileSync(join(dirname(copyRoot), 'server.json'), 'utf8')),
    ).toMatchObject({ started: 'Sat Nov 28 10:00:00 2026' })
  })
})

/** A `/proc/<pid>/stat` line naming `comm`, with `ticks` at field 22. */
function statLine(pid: number, comm: string, ticks: string): string {
  const toField21 = ['S', ...Array.from({ length: 18 }, () => '0')]
  return `${pid} (${comm}) ${toField21.join(' ')} ${ticks} 3354624 384\n`
}

describe('the pass stop reading the leader start', () => {
  /** Zero until a spawn yields a pid, since signalling group zero hits this runner's own group. */
  let leader = 0

  function record(started: string): void {
    mkdirSync(dirname(copyRoot), { recursive: true })
    writeFileSync(
      join(dirname(copyRoot), 'server.json'),
      JSON.stringify({ pid: leader, port: 1, url: 'u', log: 'l', started }),
    )
  }

  beforeEach(() => {
    const child = spawn(
      process.execPath,
      ['-e', `${RUNNER_WATCH}\nsetInterval(() => {}, 1000)`],
      { detached: true, stdio: 'ignore' },
    )
    child.unref()
    if (child.pid === undefined) throw new Error('The leader did not spawn.')
    leader = child.pid
  })

  afterEach(() => {
    if (leader === 0) return
    try {
      process.kill(-leader, 'SIGKILL')
    } catch {
      // The stop under test already ended the group.
    }
    leader = 0
  })

  it('should stop a ticks record whose leader reads the same ticks even when ps prints another time', async () => {
    record('3201967')

    const stopped = await stopPassPreview(copyRoot, {
      stat: (pid) => ({ kind: 'line', line: statLine(pid, 'bun', '3201967') }),
      lstart: async () => 'Sat Nov 28 10:00:07 2026',
    })

    expect(stopped).toEqual({ kind: 'stopped', pid: leader, port: 1 })
    expect(isGroupAlive(leader)).toBe(false)
  })

  it('should read the ticks past a command name holding a space and a closing parenthesis', async () => {
    record('3201967')

    const stopped = await stopPassPreview(copyRoot, {
      stat: (pid) => ({
        kind: 'line',
        line: statLine(pid, 'vite dev) 7 8', '3201967'),
      }),
      lstart: async () => undefined,
    })

    expect(stopped).toMatchObject({ kind: 'stopped' })
  })

  it('should never signal a ticks record whose pid now leads a process started at other ticks', async () => {
    record('3201967')

    const stopped = await stopPassPreview(copyRoot, {
      stat: (pid) => ({ kind: 'line', line: statLine(pid, 'bun', '9900000') }),
      lstart: async () => undefined,
    })

    expect(stopped).toEqual({ kind: 'not-running' })
    expect(isGroupAlive(leader)).toBe(true)
  })

  it('should never signal a ticks record on a machine with no /proc', async () => {
    record('3201967')

    const stopped = await stopPassPreview(copyRoot, {
      stat: () => ({ kind: 'absent' }),
      lstart: async () => 'Sat Nov 28 10:00:00 2026',
    })

    expect(stopped).toEqual({ kind: 'not-running' })
    expect(isGroupAlive(leader)).toBe(true)
  })

  it('should stop a ticks record whose leader exited while its group lives on', async () => {
    record('3201967')

    const stopped = await stopPassPreview(copyRoot, {
      stat: () => ({ kind: 'gone' }),
      lstart: async () => undefined,
    })

    expect(stopped).toMatchObject({ kind: 'stopped' })
  })

  it('should stop a record written before the ticks when ps prints the same time', async () => {
    record('Sat Nov 28 10:00:00 2026')

    const stopped = await stopPassPreview(copyRoot, {
      stat: (pid) => ({ kind: 'line', line: statLine(pid, 'bun', '3201967') }),
      lstart: async () => 'Sat Nov 28 10:00:00 2026',
    })

    expect(stopped).toMatchObject({ kind: 'stopped' })
  })

  it('should never signal a record written before the ticks when ps prints another time', async () => {
    record('Sat Nov 28 10:00:00 2026')

    const stopped = await stopPassPreview(copyRoot, {
      stat: (pid) => ({ kind: 'line', line: statLine(pid, 'bun', '3201967') }),
      lstart: async () => 'Sat Nov 28 11:30:00 2026',
    })

    expect(stopped).toEqual({ kind: 'not-running' })
    expect(isGroupAlive(leader)).toBe(true)
  })
})

describe('the pinned checkout', () => {
  /** Every checkout a test made, removed by hand if a failing test skipped the removal. */
  const made: string[] = []

  afterEach(() => {
    for (const path of made.splice(0))
      rmSync(path, { recursive: true, force: true })
  })

  function head(): string {
    return execaSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).stdout
  }

  function registered(): string {
    return execaSync('git', ['-C', worktree, 'worktree', 'list', '--porcelain'])
      .stdout
  }

  const INSTALL = [
    process.execPath,
    '-e',
    "require('fs').writeFileSync('installed', process.cwd())",
  ]

  async function add(commit: string, install: readonly string[] = INSTALL) {
    const outcome = await addPinnedCheckout({
      worktree,
      branch: 'feat/x',
      commit,
      install,
    })
    if (outcome.kind === 'ready') made.push(outcome.path)
    return outcome
  }

  it('should add a detached checkout at the commit outside the repository and install there', async () => {
    const pinned = head()
    write('board/frames.json', '{"x":1}')
    git('commit', '-q', '-am', 'later')

    const outcome = await add(pinned)

    if (outcome.kind !== 'ready') throw new Error(JSON.stringify(outcome))
    expect(outcome.path.startsWith(realpathSync(worktree))).toBe(false)
    expect(readFileSync(join(outcome.path, 'board/frames.json'), 'utf8')).toBe(
      '{"x":0}',
    )
    expect(readFileSync(join(outcome.path, 'installed'), 'utf8')).toBe(
      outcome.path,
    )
    expect(registered()).toContain(
      `worktree ${outcome.path}\nHEAD ${pinned}\ndetached`,
    )
  })

  it('should install from the named folder of the checkout', async () => {
    const outcome = await addPinnedCheckout({
      worktree,
      branch: 'feat/x',
      commit: head(),
      install: INSTALL,
      folder: 'board',
    })
    if (outcome.kind !== 'ready') throw new Error(JSON.stringify(outcome))
    made.push(outcome.path)

    expect(existsSync(join(outcome.path, 'board/installed'))).toBe(true)
    expect(existsSync(join(outcome.path, 'installed'))).toBe(false)
  })

  it('should remove the checkout and its registration', async () => {
    const outcome = await add(head())
    if (outcome.kind !== 'ready') throw new Error(JSON.stringify(outcome))

    const removed = await removePinnedCheckout(worktree, outcome.path)

    expect(removed).toEqual({ removed: true })
    expect(existsSync(outcome.path)).toBe(false)
    expect(registered()).not.toContain(outcome.path)
  })

  it('should give each checkout its own folder', async () => {
    const [first, second] = await Promise.all([add(head()), add(head())])

    expect(first).toMatchObject({ kind: 'ready' })
    expect(second).toMatchObject({ kind: 'ready' })
    expect(
      first.kind === 'ready' &&
        second.kind === 'ready' &&
        first.path !== second.path,
    ).toBe(true)
  })

  describe('beside another session', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    /** Lays down the entry `git worktree add` leaves part way through, locked so no prune clears it. */
    function halfMadeEntry(): string {
      const entry = join(worktree, '.git/worktrees/canon-pass-other')
      mkdirSync(entry, { recursive: true })
      writeFileSync(join(entry, 'locked'), 'initializing')
      writeFileSync(join(entry, 'gitdir'), join(tempDir, 'other/.git'))
      writeFileSync(join(entry, 'commondir'), '')
      return entry
    }

    it('should get a checkout once a half-made one is finished', async () => {
      const commit = head()
      const entry = halfMadeEntry()
      const finished = setTimeout(
        () => rmSync(entry, { recursive: true, force: true }),
        40,
      )

      const outcome = await add(commit)
      clearTimeout(finished)

      expect(outcome).toMatchObject({ kind: 'ready' })
    })

    it("should refuse with git's message when the half-made one never finishes", async () => {
      halfMadeEntry()
      const temp = join(tempDir, 'temp')
      mkdirSync(temp)
      vi.stubEnv('TMPDIR', temp)

      const outcome = await add(head())

      expect(outcome).toMatchObject({
        kind: 'failed',
        cause: 'checkout',
        output: [expect.stringContaining('canon-pass-other/commondir')],
      })
      expect(readdirSync(temp)).toEqual([])
    })

    it('should try once when the add fails for another reason', async () => {
      const log = join(tempDir, 'attempts')
      const hook = join(worktree, '.git/hooks/post-checkout')
      mkdirSync(dirname(hook), { recursive: true })
      writeFileSync(
        hook,
        `#!/bin/sh\necho run >> '${log}'\necho 'hook says no' >&2\nexit 1\n`,
        { mode: 0o755 },
      )

      const outcome = await add(head())

      expect(outcome).toMatchObject({
        kind: 'failed',
        cause: 'checkout',
        output: ['hook says no'],
      })
      expect(readFileSync(log, 'utf8')).toBe('run\n')
    })
  })

  it('should refuse an install that exits non-zero, with its stderr tail, and leave no checkout registered', async () => {
    const before = registered()

    const outcome = await add(head(), [
      process.execPath,
      '-e',
      "console.error('lockfile drift'); process.exit(5)",
    ])

    expect(outcome).toMatchObject({
      kind: 'failed',
      cause: 'install',
      run: { exit: 5, timedOut: false, stderr: ['lockfile drift'] },
    })
    expect(registered()).toBe(before)
  })

  it('should stop an install past its limit and name the limit', async () => {
    const outcome = await addPinnedCheckout({
      worktree,
      branch: 'feat/x',
      commit: head(),
      install: [process.execPath, '-e', 'setTimeout(() => {}, 10000)'],
      timeoutMs: 200,
    })

    expect(outcome).toMatchObject({
      kind: 'failed',
      cause: 'install',
      run: { timedOut: true },
      detail: expect.stringContaining('0.2 seconds'),
    })
  })

  it('should fetch a head the worktree lacks from origin', async () => {
    const origin = join(tempDir, 'origin.git')
    const other = join(tempDir, 'other')
    execaSync('git', ['clone', '-q', '--bare', worktree, origin])
    git('remote', 'add', 'origin', origin)
    execaSync('git', ['clone', '-q', '-b', 'feat/x', origin, other])
    writeFileSync(join(other, 'pushed.txt'), 'remote')
    const env = {
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@t',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@t',
    }
    execaSync('git', ['-C', other, 'add', '.'], { env })
    execaSync('git', ['-C', other, 'commit', '-q', '-m', 'remote'], { env })
    execaSync('git', ['-C', other, 'push', '-q', 'origin', 'feat/x'])
    const remoteHead = execaSync('git', [
      '-C',
      other,
      'rev-parse',
      'HEAD',
    ]).stdout

    const outcome = await add(remoteHead)

    if (outcome.kind !== 'ready') throw new Error(JSON.stringify(outcome))
    expect(readFileSync(join(outcome.path, 'pushed.txt'), 'utf8')).toBe(
      'remote',
    )
  })

  it('should refuse a commit neither the worktree nor origin holds, naming it', async () => {
    const missing = 'f'.repeat(40)

    const outcome = await add(missing)

    expect(outcome).toMatchObject({
      kind: 'failed',
      cause: 'checkout',
      commit: missing,
      detail: expect.stringContaining(missing),
    })
  })

  describe('inside a folder the caller made', () => {
    let parent: string

    beforeEach(() => {
      parent = mkdtempSync(join(realpathSync(tmpdir()), 'canon-parent-'))
      made.push(parent)
    })

    function addInside(install?: PinnedCheckoutInput['install']) {
      return addPinnedCheckout({
        worktree,
        branch: 'feat/x',
        commit: head(),
        parent,
        ...(install === undefined ? {} : { install }),
      })
    }

    it('should add the checkout there and remove it alone', async () => {
      const outcome = await addInside()
      if (outcome.kind !== 'ready') throw new Error(JSON.stringify(outcome))

      const removed = await removePinnedCheckout(worktree, outcome.path, parent)

      expect(dirname(outcome.path)).toBe(parent)
      expect(removed).toEqual({ removed: true })
      expect(existsSync(parent)).toBe(true)
      expect(registered()).not.toContain(outcome.path)
    })

    it('should install by what the checkout itself holds', async () => {
      const outcome = await addInside((checkout) =>
        existsSync(join(checkout, 'README.md')) ? INSTALL : undefined,
      )
      if (outcome.kind !== 'ready') throw new Error(JSON.stringify(outcome))

      expect(existsSync(join(outcome.path, 'installed'))).toBe(true)
    })

    it('should leave no checkout there when the install fails', async () => {
      const outcome = await addInside([
        process.execPath,
        '-e',
        'process.exit(5)',
      ])

      expect(outcome).toMatchObject({ kind: 'failed', cause: 'install' })
      expect(readdirSync(parent)).toEqual([])
    })

    it('should leave a checkout whose folder is not the one named', async () => {
      const outcome = await addInside()
      if (outcome.kind !== 'ready') throw new Error(JSON.stringify(outcome))

      const removed = await removePinnedCheckout(worktree, outcome.path)

      expect(removed).toMatchObject({ removed: false })
      expect(existsSync(outcome.path)).toBe(true)
    })
  })

  it('should leave a folder outside the temp root even when the caller names it', async () => {
    const outside = join(realpathSync(tempDir), 'project')
    const path = join(outside, 'canon-pass-x')
    mkdirSync(path, { recursive: true })

    const removed = await removePinnedCheckout(worktree, path, outside)

    expect(removed).toMatchObject({ removed: false })
    expect(existsSync(path)).toBe(true)
  })

  it('should leave a path that is not a pinned checkout', async () => {
    const removed = await removePinnedCheckout(worktree, worktree)

    expect(removed).toMatchObject({ removed: false })
    expect(existsSync(join(worktree, 'README.md'))).toBe(true)
  })
})
