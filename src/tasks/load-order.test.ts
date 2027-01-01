import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const TASKS = import.meta.dirname

const files = readdirSync(TASKS, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .sort()

/**
 * These files import each other in a circle, so a value one of them reads from
 * another while loading is unset under some orders and throws. Which order a
 * suite hits is chance, so each file here takes its turn at loading first.
 */
describe('load order', () => {
  it.each(files)('should load %s first without a crash', async (file) => {
    vi.resetModules()

    await expect(import(join(TASKS, file))).resolves.toBeDefined()
  })
})
