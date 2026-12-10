import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { toEvidenceGate } from '@/commands/pr/gates'
import type { Payload } from '@/pr/poll/classify'
import type { PollReads } from '@/pr/poll/run'

/**
 * Answers each read from files under `fx`, the way the verbs would answer
 * them, so a case writes the record it wants rather than the GitHub answers
 * that produce it.
 *
 * - `open.txt` lists the open numbers, `7` when absent, and `list-unreadable`
 *   fails the list. Each list read appends to `list-reads`.
 * - `reviews-<n>.jsonl` and `comments-<n>.jsonl` hold REST rows, failed by
 *   `unreadable`, and `comments-unreadable` fails the comments alone.
 * - `head-<n>.txt` holds the head, `scope-<n>.json` the review-state record,
 *   `lift-<n>.json` the lift check record, and `evidence-<n>.json` the
 *   evidence check record, each read as a refusal when absent. Each evidence
 *   read appends to `evidence-reads.txt`.
 */
export const fixtureReads = (fx: string): PollReads => {
  const at = (name: string): string => join(fx, name)
  const json = (name: string): unknown => {
    if (!existsSync(at(name))) return undefined
    try {
      return JSON.parse(readFileSync(at(name), 'utf8'))
    } catch {
      return undefined
    }
  }
  const rows = (name: string): Record<string, unknown>[] =>
    readFileSync(at(name), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  const text = (value: unknown): null | string =>
    typeof value === 'string' ? value : null

  return {
    listOpen: async () => {
      appendFileSync(at('list-reads'), 'read\n')
      if (existsSync(at('list-unreadable'))) return null
      const listed = existsSync(at('open.txt'))
        ? readFileSync(at('open.txt'), 'utf8')
        : '7'
      return listed.split(/\s+/).filter((number) => number !== '')
    },
    readThread: async (number): Promise<null | Payload> => {
      if (existsSync(at('unreadable'))) return null
      if (existsSync(at('comments-unreadable'))) return null
      return {
        comments: rows(`comments-${number}.jsonl`).map((row) => ({
          body: text(row.body),
          createdAt: text(row.created_at),
        })),
        reviews: rows(`reviews-${number}.jsonl`).map((row) => ({
          body: text(row.body),
          commit: { oid: text(row.commit_id) },
          submittedAt: text(row.submitted_at),
        })),
      }
    },
    readHead: async (number) =>
      existsSync(at(`head-${number}.txt`))
        ? readFileSync(at(`head-${number}.txt`), 'utf8').trim()
        : '',
    readReviewState: async (number) => json(`scope-${number}.json`),
    readLift: async (number) => json(`lift-${number}.json`),
    readEvidence: async (number) => {
      const record = json(`evidence-${number}.json`)
      if (typeof record !== 'object' || record === null) return undefined
      appendFileSync(at('evidence-reads.txt'), `${number}\n`)
      return toEvidenceGate(record)
    },
    readDefaultBranch: async () => 'main',
  }
}
