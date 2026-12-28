import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listInstalls, upgradeInstalls } from '@/version/installs'

let temp: string

beforeEach(async () => {
  temp = await realpath(await mkdtemp(join(tmpdir(), 'canon-installs-')))
})

afterEach(() => rm(temp, { recursive: true, force: true }))

/** A canon on PATH at `<bin>/canon`, linked to the file a manager's tree holds. */
function install(bin: string, target: string, script = 'exit 0'): string {
  const file = join(temp, target)
  mkdirSync(dirname(file), { recursive: true })
  mkdirSync(join(temp, bin), { recursive: true })
  writeFileSync(file, `#!/usr/bin/env bash\n${script}\n`)
  chmodSync(file, 0o755)
  symlinkSync(file, join(temp, bin, 'canon'))
  return join(temp, bin, 'canon')
}

const pathOf = (...bins: string[]): string =>
  bins.map((bin) => join(temp, bin)).join(delimiter)

const BUN_TREE = '.bun/install/global/node_modules/@erclx/canon/src/cli.ts'
const NPM_TREE = 'node/lib/node_modules/@erclx/canon/src/cli.ts'

/** What `canon upgrade --json` prints when it ends on `after`. */
const upgradesTo = (after: string): string =>
  `echo '{"state":"upgraded","before":"5.0.0","after":"${after}","message":"CLI upgraded 5.0.0 to ${after}."}'`

describe('listInstalls', () => {
  it('should list each different canon in PATH order with its manager', () => {
    const bun = install('.bun/bin', BUN_TREE)
    const npm = install('node/bin', NPM_TREE)

    expect(listInstalls(pathOf('node/bin', '.bun/bin'))).toEqual([
      { path: npm, manager: 'npm' },
      { path: bun, manager: 'bun' },
    ])
  })

  it('should list one install reached through two folders once', () => {
    const bun = install('.bun/bin', BUN_TREE)
    mkdirSync(join(temp, 'local'))
    symlinkSync(bun, join(temp, 'local', 'canon'))

    expect(listInstalls(pathOf('.bun/bin', '.bun/bin', 'local'))).toEqual([
      { path: bun, manager: 'bun' },
    ])
  })

  it('should list a source checkout with no manager', () => {
    const linked = install('bin', 'repos/canon/src/cli.ts')

    expect(listInstalls(pathOf('bin'))).toEqual([{ path: linked }])
  })

  it('should list nothing from empty, missing, and unrelated folders', () => {
    mkdirSync(join(temp, 'bin'))

    expect(listInstalls(`${pathOf('bin', 'gone')}${delimiter}`)).toEqual([])
  })
})

describe('upgradeInstalls', () => {
  it('should run the upgrade each install carries and read its version', async () => {
    const bun = install('.bun/bin', BUN_TREE, upgradesTo('5.1.0'))

    expect(
      await upgradeInstalls([{ path: bun, manager: 'bun' }], '5.1.0'),
    ).toEqual([
      {
        path: bun,
        manager: 'bun',
        after: '5.1.0',
        isCurrent: true,
        message: 'CLI upgraded 5.0.0 to 5.1.0.',
      },
    ])
  })

  it('should upgrade the rest when one install fails, and name that one', async () => {
    const npm = install('node/bin', NPM_TREE, 'echo broken >&2; exit 1')
    const bun = install('.bun/bin', BUN_TREE, upgradesTo('5.1.0'))

    const rows = await upgradeInstalls(
      [
        { path: npm, manager: 'npm' },
        { path: bun, manager: 'bun' },
      ],
      '5.1.0',
    )

    expect(rows.map(({ path, isCurrent }) => ({ path, isCurrent }))).toEqual([
      { path: npm, isCurrent: false },
      { path: bun, isCurrent: true },
    ])
  })

  it('should read an install that stayed below the release as not current', async () => {
    const bun = install('.bun/bin', BUN_TREE, upgradesTo('5.0.0'))

    const [row] = await upgradeInstalls(
      [{ path: bun, manager: 'bun' }],
      '5.1.0',
    )

    expect(row).toMatchObject({ after: '5.0.0', isCurrent: false })
  })

  it('should run nothing for a source checkout, which a pull upgrades', async () => {
    const linked = install('bin', 'repos/canon/src/cli.ts', 'exit 9')

    const [row] = await upgradeInstalls([{ path: linked }], '5.1.0')

    expect(row).toMatchObject({ path: linked, isCurrent: true })
  })
})
