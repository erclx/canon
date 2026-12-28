import { describe, expect, it } from 'vitest'
import { detectManager, installCommand } from '@/version/manager'

describe('detectManager', () => {
  it('should read bun off its global install tree', () => {
    const manager = detectManager(
      '/home/u/.bun/install/global/node_modules/@erclx/canon',
    )

    expect(manager?.id).toBe('bun')
  })

  it('should read pnpm off its global install tree', () => {
    const manager = detectManager(
      '/home/u/.local/share/pnpm/global/5/node_modules/@erclx/canon',
    )

    expect(manager?.id).toBe('pnpm')
  })

  it('should read yarn off its global install tree', () => {
    const manager = detectManager(
      '/home/u/.config/yarn/global/node_modules/@erclx/canon',
    )

    expect(manager?.id).toBe('yarn')
  })

  it('should fall back to npm for a plain node_modules path', () => {
    const manager = detectManager('/usr/local/lib/node_modules/@erclx/canon')

    expect(manager?.id).toBe('npm')
  })

  it('should read a windows path, where the separator differs', () => {
    const manager = detectManager(
      'C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@erclx\\canon',
    )

    expect(manager?.id).toBe('npm')
  })

  it('should detect nothing for a source checkout', () => {
    expect(detectManager('/home/u/repos/ai/canon')).toBeUndefined()
  })

  it('should carry the segment it matched so a wrong read is correctable', () => {
    const manager = detectManager(
      '/home/u/.bun/install/global/node_modules/@erclx/canon',
    )

    expect(manager?.evidence).toBe('.bun')
  })
})

describe('installCommand', () => {
  it('should fall back to the latest tag when no version was read', () => {
    expect(installCommand('npm', '@erclx/canon')).toContain(
      '@erclx/canon@latest',
    )
  })

  it.each(['bun', 'pnpm', 'yarn', 'npm'] as const)(
    'should pin %s to the exact version the registry lookup read',
    (manager) => {
      expect(installCommand(manager, '@erclx/canon', '5.149.0')).toContain(
        '@erclx/canon@5.149.0',
      )
    },
  )

  it('should spell yarn its own way, which takes no --global flag', () => {
    expect(installCommand('yarn', 'pkg')).toEqual([
      'yarn',
      'global',
      'add',
      'pkg@latest',
    ])
  })

  it('should make npm check its saved version list again', () => {
    expect(installCommand('npm', 'pkg', '2.0.0')).toEqual([
      'npm',
      'install',
      '--global',
      '--prefer-online',
      'pkg@2.0.0',
    ])
  })

  it.each(['bun', 'pnpm', 'yarn'] as const)(
    'should leave the npm option off %s',
    (manager) => {
      expect(installCommand(manager, 'pkg')).not.toContain('--prefer-online')
    },
  )
})
