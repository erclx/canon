import { createConnection, createServer } from 'node:net'

const LOWEST = 20_000
/** Kept under the range Linux gives outgoing connections, which starts at 32,768. */
const CEILING = 32_000
const MAX_TRIES = 50

function drawBase(): number {
  return LOWEST + Math.floor(Math.random() * (CEILING - LOWEST))
}

function answersOn(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port })
    const settle = (answered: boolean) => {
      socket.destroy()
      resolve(answered)
    }
    socket.setTimeout(1_000, () => settle(false))
    socket.once('connect', () => settle(true))
    socket.once('error', () => settle(false))
  })
}

function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(port, () => server.close(() => resolve(true)))
  })
}

/**
 * Asks both loopback addresses before listening, since a holder may sit on one of them alone and
 * macOS lets a listen succeed beside it.
 */
async function isFree(port: number): Promise<boolean> {
  const answers = await Promise.all(
    ['127.0.0.1', '::1'].map((host) => answersOn(host, port)),
  )
  return !answers.includes(true) && (await canListen(port))
}

/**
 * A base port that is free along with the port at each of `offsets` above it. `draw` is an argument
 * so a test can hand over a busy base first.
 */
export async function freeBasePort(
  offsets: readonly number[],
  draw: () => number = drawBase,
): Promise<number> {
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const base = draw()
    const ports = [base, ...offsets.map((offset) => base + offset)]
    const free = await Promise.all(ports.map(isFree))
    if (!free.includes(false)) return base
  }
  throw new Error(
    `No free base port from ${LOWEST} to ${CEILING} in ${MAX_TRIES} tries.`,
  )
}
