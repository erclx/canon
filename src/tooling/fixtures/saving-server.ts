import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// The app src/tooling/screenshot-parallel.e2e.test.ts shoots. Each visit saves
// its own name, then draws the name it reads back, so two visits sharing one
// saved file draw each other's.
const root = process.env.SAVING_ROOT ?? '.'
const saved = join(root, 'data', 'last-visit.txt')
const port = Number(process.env.PREVIEW_PORT)

Bun.serve({
  port,
  fetch(request) {
    const { pathname } = new URL(request.url)
    if (pathname === '/') return new Response('ready')
    if (pathname === '/last') return new Response(readFileSync(saved, 'utf8'))

    mkdirSync(join(root, 'data'), { recursive: true })
    writeFileSync(saved, pathname.slice(1))
    appendFileSync(process.env.VISIT_LOG ?? '', `${port}\n`)
    return new Response(Bun.file(join(import.meta.dir, 'saving-page.html')))
  },
})
