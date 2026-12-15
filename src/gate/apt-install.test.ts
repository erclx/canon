import { type SpawnSyncReturns, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../scripts/ci/apt-install.sh')

const AZURE = 'http://azure.archive.ubuntu.com/ubuntu/\tpriority:1'
const ARCHIVE = 'https://archive.ubuntu.com/ubuntu/\tpriority:2'

// The script bounds each attempt with GNU timeout, which a stock Mac lacks
const hasTimeout = spawnSync('timeout', ['--version']).status === 0

let fixture: string
let bin: string
let log: string
let mirrors: string
let sources: string
let osRelease: string

const stubBin = (name: string, body: string): void => {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`, {
    mode: 0o755,
  })
}

// Logs each call beside the mirror apt would read first, then runs the body
const stubAptGet = (body: string): void => {
  stubBin(
    'apt-get',
    `echo "apt-get $1 $(head -n 1 "${mirrors}" 2>/dev/null | cut -f 1)" >>"${log}"\n${body}`,
  )
}

const readLog = (): string[] =>
  existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []

const runScript = (packages: string[]): SpawnSyncReturns<string> =>
  spawnSync('bash', [SCRIPT, ...packages], {
    cwd: fixture,
    encoding: 'utf8',
    env: {
      ...process.env,
      APT_MIRRORS_FILE: mirrors,
      APT_SOURCES_FILE: sources,
      OS_RELEASE_FILE: osRelease,
      INSTALL_ATTEMPT_SECONDS: '1',
      PATH: `${bin}:${process.env.PATH}`,
    },
    timeout: 20_000,
  })

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), 'apt-install-'))
  bin = join(fixture, 'bin')
  mkdirSync(bin, { recursive: true })
  log = join(fixture, 'calls.log')
  mirrors = join(fixture, 'apt-mirrors.txt')
  sources = join(fixture, 'ubuntu.sources')
  osRelease = join(fixture, 'os-release')

  writeFileSync(mirrors, `${AZURE}\n${ARCHIVE}\n`)
  writeFileSync(sources, 'Types: deb\n')
  writeFileSync(osRelease, 'NAME="Ubuntu"\nVERSION_CODENAME=resolute\n')

  // sudo runs its command as the caller, so every privileged tool is a fake
  stubBin('sudo', 'exec "$@"')
  stubBin('pkill', `echo "pkill $*" >>"${log}"`)
  stubBin('dpkg', `echo "dpkg $*" >>"${log}"`)
  stubAptGet('exit 0')
})

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true })
})

describe.skipIf(!hasTimeout)('apt-install.sh', () => {
  it('should refresh the index and install once when the first attempt succeeds', () => {
    const result = runScript(['shfmt', 'shellcheck'])

    expect(result.status).toBe(0)
    expect(readLog()).toEqual([
      'apt-get update http://azure.archive.ubuntu.com/ubuntu/',
      'apt-get install http://azure.archive.ubuntu.com/ubuntu/',
    ])
  })

  it('should pass every named package to the install', () => {
    stubBin('apt-get', `echo "$*" >>"${log}"`)

    runScript(['shfmt', 'shellcheck'])

    expect(readLog()[1]).toMatch(/^install .* shfmt shellcheck$/)
  })

  it('should kill an install that hangs and retry on archive.ubuntu.com', () => {
    stubAptGet(
      `[ "$1" = update ] || [ "$(wc -l <"${log}")" -gt 2 ] || exec sleep 30`,
    )

    const result = runScript(['ffmpeg'])

    expect(result.status).toBe(0)
    expect(readLog()).toEqual([
      'apt-get update http://azure.archive.ubuntu.com/ubuntu/',
      'apt-get install http://azure.archive.ubuntu.com/ubuntu/',
      'pkill -KILL -x apt-get|dpkg',
      'dpkg --configure -a',
      'apt-get update https://archive.ubuntu.com/ubuntu/',
      'apt-get install https://archive.ubuntu.com/ubuntu/',
    ])
  })

  it('should kill an index refresh that hangs and retry', () => {
    stubAptGet(`[ "$(wc -l <"${log}")" -gt 1 ] || exec sleep 30`)

    const result = runScript(['ffmpeg'])

    expect(result.status).toBe(0)
    expect(result.stderr).toContain('attempt 1/2')
  })

  it('should name the last mirror and the packages when every attempt fails', () => {
    stubAptGet('exit 100')

    const result = runScript(['ffmpeg'])

    expect(result.status).toBe(100)
    expect(result.stdout).toMatch(
      /^::error::.*ffmpeg.*https:\/\/archive\.ubuntu\.com\/ubuntu\//m,
    )
  })

  it('should say an attempt ran out of time rather than print its exit code', () => {
    stubAptGet('exec sleep 30')

    const result = runScript(['ffmpeg'])

    expect(result.status).toBe(124)
    expect(result.stdout).toMatch(/^::error::.*timed out/m)
  })

  it('should keep retrying when dpkg --configure -a fails', () => {
    stubBin('dpkg', 'exit 1')
    stubAptGet(`[ "$(wc -l <"${log}")" -gt 1 ] || exit 100`)

    const result = runScript(['ffmpeg'])

    expect(result.status).toBe(0)
  })

  it('should rewrite an empty sources file over the mirror list', () => {
    writeFileSync(sources, '')

    const result = runScript(['ffmpeg'])

    expect(result.status).toBe(0)
    expect(readFileSync(sources, 'utf8')).toBe(
      [
        'Types: deb',
        `URIs: mirror+file:${mirrors}`,
        'Suites: resolute resolute-updates resolute-backports resolute-security',
        'Components: main universe restricted multiverse',
        'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg',
        '',
      ].join('\n'),
    )
  })

  it('should write a missing sources file before the first refresh', () => {
    rmSync(sources)
    stubAptGet(`[ -s "${sources}" ] || exit 100`)

    const result = runScript(['ffmpeg'])

    expect(result.status).toBe(0)
    expect(readLog()).toHaveLength(2)
  })

  it('should point a rewritten sources file at archive.ubuntu.com when the mirror list is missing', () => {
    rmSync(mirrors)
    writeFileSync(sources, '')

    runScript(['ffmpeg'])

    expect(readFileSync(sources, 'utf8')).toContain(
      'URIs: https://archive.ubuntu.com/ubuntu/\n',
    )
  })

  it('should leave a sources file that holds anything unchanged', () => {
    runScript(['ffmpeg'])

    expect(readFileSync(sources, 'utf8')).toBe('Types: deb\n')
  })

  it('should refuse with exit 2 when no package is named', () => {
    const result = runScript([])

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('Usage:')
    expect(readLog()).toEqual([])
  })
})
