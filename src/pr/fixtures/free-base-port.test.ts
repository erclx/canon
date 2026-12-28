import { createServer, type Server } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { freeBasePort } from '@/pr/fixtures/free-base-port'

const servers: Server[] = []

/** Listens on `host` and hands back the port, port 0 letting the system choose. */
async function hold(host: string, port = 0): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen({ host, port }, resolve)
  })
  servers.push(server)
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('The holder has no port.')
  }
  return address.port
}

async function releaseAll(): Promise<void> {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise((resolve) => server.close(resolve))),
  )
}

/** Hands out `ports` in order, the last repeating. */
function drawing(...ports: readonly number[]): () => number {
  let next = 0
  return () => ports[Math.min(next++, ports.length - 1)] ?? 0
}

describe('freeBasePort', () => {
  let free: number

  beforeEach(async () => {
    free = await hold('127.0.0.1')
    await releaseAll()
  })

  afterEach(releaseAll)

  it.each(['127.0.0.1', '::1'])(
    'should skip a base held on %s alone',
    async (host) => {
      const busy = await hold(host)

      expect(await freeBasePort([], drawing(busy, free))).toBe(free)
    },
  )

  it('should skip a base whose offset port is held', async () => {
    const busy = await hold('127.0.0.1')

    expect(await freeBasePort([25], drawing(busy - 25, free))).toBe(free)
  })

  it('should throw naming the range once every try is busy', async () => {
    const busy = await hold('127.0.0.1')

    await expect(freeBasePort([], drawing(busy))).rejects.toThrow(
      '20000 to 32000',
    )
  })

  it('should draw from the range by default', async () => {
    const base = await freeBasePort([25])

    expect(base).toBeGreaterThanOrEqual(20_000)
    expect(base).toBeLessThan(32_000)
  })
})
