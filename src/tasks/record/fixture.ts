import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach } from 'vitest'
import { recordDir } from '@/roots/record'
import { tasksDir } from '@/tasks/archive'

export let ROOT: string

export const INDEX_SEED = `---
title: Tasks
subtitle: One file per task, ordered by phase label
---

# Tasks

One file per task, ordered by phase label
`

interface TaskFixture {
  readonly stem?: string
  readonly plan?: string
  readonly pullRequest?: number
  readonly outcomes?: readonly string[]
  readonly pending?: readonly string[]
}

function taskBody({
  plan,
  pullRequest,
  outcomes = ['- [ ] Outcome: it ships'],
  pending,
}: TaskFixture): string {
  const lines = [
    '---',
    "title: 'v28.1: A task'",
    'description: One line on what this task achieves',
    '---',
    '',
    '# v28.1: A task',
    '',
  ]

  if (plan) lines.push(`Plan: [${plan}](../plans/${plan}.md)`)
  if (pullRequest) lines.push(`Pull request: #${pullRequest}`)
  if (pending) lines.push(`Pending branch: ${pending.join(', ')}`)

  lines.push(
    '',
    '## Outcomes',
    '',
    ...outcomes,
    '',
    '## Findings',
    '',
    '- A note.',
  )

  return `${lines.join('\n')}\n`
}

export async function seedTask(fixture: TaskFixture = {}): Promise<string> {
  const stem = fixture.stem ?? 'v28.1-trigger-escalation'
  const dir = tasksDir(ROOT)

  mkdirSync(dir, { recursive: true })
  await writeFile(join(dir, 'index.md'), INDEX_SEED)
  await writeFile(join(dir, `${stem}.md`), taskBody(fixture))

  return stem
}

export function readTask(stem: string): Promise<string> {
  return readFile(join(tasksDir(ROOT), `${stem}.md`), 'utf8')
}

export async function seedPlan(slug: string): Promise<void> {
  const dir = recordDir(ROOT, 'plans')

  mkdirSync(dir, { recursive: true })
  await writeFile(join(dir, `feature-${slug}.md`), `# Feature: ${slug}\n`)
}

export function useRoot(): void {
  beforeEach(() => {
    ROOT = mkdtempSync(join(tmpdir(), 'canon-tasks-record-'))
  })

  afterEach(() => {
    rmSync(ROOT, { recursive: true, force: true })
  })
}
