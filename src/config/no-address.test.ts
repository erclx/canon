import { describe, expect, it } from 'vitest'
import { noAddressFrom } from '@/config/no-address'

const DECLARED = '[drive]\nno-address = "A VS Code extension"\n'

function read(app: string | undefined, preview?: string) {
  const files: Record<string, string | undefined> = {
    'canon/config/app.toml': app,
    'canon/config/preview.json': preview,
  }
  return noAddressFrom({ read: (rel) => files[rel] })
}

describe('noAddressFrom', () => {
  it('should read the reason a project declares', () => {
    expect(read(DECLARED)).toEqual({ ok: true, reason: 'A VS Code extension' })
  })

  it.each([
    ['a [drive] table without the key', '[drive]\nlaunch = "bun run dev"\n'],
    ['no [drive] table', '[painted]\npaths = ["src/**"]\n'],
    ['no config file', undefined],
  ])('should read %s as declaring nothing', (_name, text) => {
    expect(read(text)).toEqual({ ok: true })
  })

  it.each([
    ['an empty reason', '[drive]\nno-address = ""\n', 'blank'],
    ['a blank reason', '[drive]\nno-address = "  "\n', 'blank'],
    ['a reason that is not text', '[drive]\nno-address = true\n', 'wrong-type'],
    ['a config that does not parse', '[drive\n', 'unparsable'],
  ])('should refuse %s', (_name, text, fault) => {
    expect(read(text)).toMatchObject({ ok: false, fault })
  })

  it.each([
    ['an access path', `${DECLARED}access = "/"\n`, 'drive.access'],
    [
      'a second app',
      `${DECLARED}[drive.targets.admin]\nroot = "admin"\n`,
      'drive.targets',
    ],
    ['a preview', `${DECLARED}[preview]\nport = 4173\n`, '[preview]'],
    [
      'a proof command',
      `${DECLARED}[prove]\nrun = ["bun", "run", "shots"]\n`,
      '[prove]',
    ],
  ])('should refuse the key beside %s, naming it', (_name, text, named) => {
    expect(read(text)).toEqual({
      ok: false,
      fault: 'has-address',
      message: expect.stringContaining(named),
    })
  })

  it('should refuse the key beside a preview still in its old file', () => {
    expect(read(DECLARED, '{"port": 4173}')).toMatchObject({
      ok: false,
      fault: 'has-address',
    })
  })

  it('should keep the key beside a launch that serves no page', () => {
    expect(read(`${DECLARED}launch = "bun run extension"\n`)).toEqual({
      ok: true,
      reason: 'A VS Code extension',
    })
  })
})
