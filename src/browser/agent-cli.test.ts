import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AGENT_CLI,
  CHROMIUM_REVISION,
  agentCliFile,
  browsersRoot,
  planAgentCall,
} from '@/browser/agent-cli'

const installed = () => true
const missing = () => false

describe('planAgentCall', () => {
  it('should force the bundled Chromium onto open', () => {
    const call = planAgentCall(['open', 'http://localhost:4321'], installed)

    expect(call).toEqual({
      kind: 'run',
      args: ['open', '--browser=chromium', 'http://localhost:4321'],
    })
  })

  it('should keep leading global flags ahead of the verb', () => {
    const call = planAgentCall(
      ['-s=canon-12', '--raw', 'open', 'http://localhost:4321'],
      installed,
    )

    expect(call).toEqual({
      kind: 'run',
      args: [
        '-s=canon-12',
        '--raw',
        'open',
        '--browser=chromium',
        'http://localhost:4321',
      ],
    })
  })

  it('should add no second browser when the caller names one', () => {
    const args = ['open', '--browser=firefox', 'http://localhost:4321']

    expect(planAgentCall(args, installed)).toEqual({ kind: 'run', args })
  })

  it('should read a spaced browser flag as the caller naming one', () => {
    const args = ['open', '--browser', 'firefox', 'http://localhost:4321']

    expect(planAgentCall(args, installed)).toEqual({ kind: 'run', args })
  })

  it('should pass a verb other than open through untouched', () => {
    const args = ['-s=canon-12', '--raw', 'eval', 'document.title']

    expect(planAgentCall(args, missing)).toEqual({ kind: 'run', args })
  })

  it('should refuse open with the install hint when the revision is absent', () => {
    const call = planAgentCall(['open', 'http://localhost:4321'], missing)

    expect(call.kind).toBe('refused')
    if (call.kind !== 'refused') return
    expect(call.message).toContain(`Chromium revision ${CHROMIUM_REVISION}`)
    expect(call.message).toContain('canon browser install-browser chromium')
  })

  it('should expand swipe into run-code behind the leading global flags', () => {
    const call = planAgentCall(
      ['-s=canon-12', '--raw', 'swipe', '195', '700', '580'],
      missing,
    )

    expect(call.kind).toBe('run')
    if (call.kind !== 'run') return
    expect(call.args.slice(0, 3)).toEqual(['-s=canon-12', '--raw', 'run-code'])
    expect(call.args).toHaveLength(4)
    expect(call.args[3]).toContain('Input.dispatchTouchEvent')
  })

  it('should refuse swipe with a dy of 0 before any child runs', () => {
    const call = planAgentCall(['swipe', '195', '700', '0'], installed)

    expect(call.kind).toBe('refused')
  })

  it('should refuse swipe given a non-number', () => {
    const call = planAgentCall(['swipe', '195', 'top', '580'], installed)

    expect(call.kind).toBe('refused')
  })

  it('should pass a bare flag call such as version through', () => {
    expect(planAgentCall(['--version'], missing)).toEqual({
      kind: 'run',
      args: ['--version'],
    })
  })
})

describe('browsersRoot', () => {
  it('should prefer the browsers path the environment sets', () => {
    expect(
      browsersRoot({ PLAYWRIGHT_BROWSERS_PATH: '/opt/pw' }, 'linux', '/home/x'),
    ).toBe('/opt/pw')
  })

  it('should read the macOS cache on darwin', () => {
    expect(browsersRoot({}, 'darwin', '/Users/x')).toBe(
      '/Users/x/Library/Caches/ms-playwright',
    )
  })

  it('should read the XDG cache elsewhere', () => {
    expect(browsersRoot({}, 'linux', '/home/x')).toBe(
      '/home/x/.cache/ms-playwright',
    )
  })
})

describe('agentCliFile', () => {
  let scratch = ''

  afterEach(() => {
    if (scratch !== '') rmSync(scratch, { recursive: true, force: true })
    scratch = ''
  })

  it("should find the tool's command file in canon's own packages", () => {
    const file = agentCliFile()

    expect(basename(file ?? '')).toBe('playwright-cli.js')
    expect(existsSync(file ?? '')).toBe(true)
  })

  it('should answer nothing where the package is not installed', () => {
    scratch = mkdtempSync(join(tmpdir(), 'canon-agent-cli-'))

    expect(agentCliFile(join(scratch, 'index.js'))).toBeUndefined()
  })
})

// A dependency update moves the package alone, so these fail until a person
// moves the pin and the Chromium revision with it.
describe('the pin against the installed package', () => {
  const manifestPath = createRequire(import.meta.url).resolve(
    '@playwright/cli/package.json',
  )

  it('should name the installed version', () => {
    const { version } = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      version: string
    }

    expect(AGENT_CLI).toBe(`@playwright/cli@${version}`)
  })

  it("should name the Chromium revision the tool's own engine lists", () => {
    const engine = createRequire(manifestPath).resolve(
      'playwright-core/package.json',
    )
    const { browsers } = JSON.parse(
      readFileSync(join(dirname(engine), 'browsers.json'), 'utf8'),
    ) as { browsers: { name: string; revision: string }[] }

    expect(CHROMIUM_REVISION).toBe(
      browsers.find(({ name }) => name === 'chromium')?.revision,
    )
  })
})
