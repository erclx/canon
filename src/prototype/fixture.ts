import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** A temporary board holding one project, laid out the way Frameboard lays one. */
export interface FixtureBoard {
  readonly root: string
  readonly project: string
  /** The folder of a prototype whose board page has a frame at each width. */
  prototype(page: string, html: string, widths?: readonly number[]): string
  write(path: string, text: string): void
}

export function fixtureBoard(): FixtureBoard {
  const root = mkdtempSync(join(tmpdir(), 'canon-prototype-'))
  const project = join(root, 'pick-01-demo')
  const write = (path: string, text: string): void => {
    const file = join(project, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  return {
    root,
    project,
    write,
    prototype(page, html, widths = [1280, 390]) {
      write(`assets/${page}/page.html`, html)
      for (const px of widths) write(`${page}/prototype-${px}.html`, 'empty')
      return join(project, 'assets', page)
    },
  }
}

export function pageOf(body: string, head = ''): string {
  return `<!doctype html>\n<html><head><title>Demo</title>${head}</head><body>${body}</body></html>\n`
}
