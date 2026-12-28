import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { hero, site } from './copy'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

function readText(path: string): string {
  return readFileSync(`${ROOT}${path}`, 'utf8')
}

function readJson(path: string) {
  return JSON.parse(readText(path)) as {
    description: string
    plugins?: { description: string }[]
  }
}

/** The two sentences under the README's bold line, the first the page's lead and the second the description. */
function readmeOpening(): readonly [string, string] {
  const line = readText('README.md')
    .split('\n')
    .find((candidate) => candidate.startsWith('canon gives '))
  const [first, second] = line?.split(/(?<=\.) (?=[A-Z])/) ?? []
  if (first === undefined || second === undefined)
    throw new Error(
      'README.md has no line opening "canon gives " with two sentences',
    )
  return [first, second]
}

describe('public positioning', () => {
  it('should carry one description on every typed surface', () => {
    const marketplace = readJson('.claude-plugin/marketplace.json')

    const surfaces = [
      site.tagline,
      marketplace.description,
      marketplace.plugins?.[0]?.description,
      readJson('claude/.claude-plugin/plugin.json').description,
      readJson('package.json').description,
    ]

    expect(new Set(surfaces).size).toBe(1)
  })

  it('should take the description from the README second sentence', () => {
    const [, second] = readmeOpening()

    expect(second.replace(/^It is a /, 'A ')).toBe(site.tagline)
  })

  it('should open the page on the README bold line', () => {
    expect(readText('README.md')).toContain(`\n**${hero.headline}**\n`)
  })

  it('should take the lead from the README first sentence', () => {
    const [first] = readmeOpening()

    expect(first.replace(/^canon /, 'Canon ')).toBe(hero.lead)
  })
})
