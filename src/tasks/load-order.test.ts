import { execa } from 'execa'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const TASKS = import.meta.dirname

const files = readdirSync(TASKS, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .sort()

/**
 * These files import each other in a circle, so a value one reads from another
 * while loading can be unset. Each loads in a Bun process of its own, since Bun
 * throws on that read where Vitest hands back `undefined` and lets it pass.
 */
describe('load order', () => {
  it.each(files)('should load %s first without a crash', async (file) => {
    const script = `await import(${JSON.stringify(join(TASKS, file))})`

    const { exitCode, stderr } = await execa('bun', ['-e', script], {
      cwd: TASKS,
      reject: false,
    })

    expect(exitCode, stderr).toBe(0)
  })
})
