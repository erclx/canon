import type { LeaveReason, ProjectReading } from '@/init/existing'

export const SKIPPABLE_DOMAINS = ['governance', 'records'] as const

export type SkippableDomain = (typeof SKIPPABLE_DOMAINS)[number]

/**
 * The stack a caller gets without asking. Governance installs on every init so
 * a scaffolded project arrives with the rules that route it, and
 * `--skip governance` is the one spelling for declining.
 */
export const DEFAULT_STACK = 'base'

export interface SkipPlan {
  readonly skipped: ReadonlySet<SkippableDomain>
  /** Values that named nothing skippable. Warned about, never fatal. */
  readonly unknown: readonly string[]
}

export type PreviewLevel = 'info' | 'warn'

export interface PreviewLine {
  readonly level: PreviewLevel
  readonly text: string
}

export interface InitPlan {
  readonly preview: readonly PreviewLine[]
  readonly total: number
}

/** What a run does with base tooling. `replaces` is absent where the project could not be compared. */
export type ToolingPlan =
  | { readonly kind: 'install'; readonly replaces?: readonly string[] }
  | {
      readonly kind: 'leave'
      readonly reason: LeaveReason
      readonly replaces?: readonly string[]
    }

export interface InitFlags {
  readonly stack?: string
  readonly add?: string
  readonly skip: SkipPlan
  readonly tooling: ToolingPlan
}

/** Left out wherever the reading gives a reason to, unless `--tooling` asked for it. */
export function planTooling(
  project: ProjectReading,
  isRequested: boolean,
): ToolingPlan {
  const { leave, replaces } = project

  return leave === undefined || isRequested
    ? { kind: 'install', replaces }
    : { kind: 'leave', reason: leave, replaces }
}

/**
 * Resolves the stack the run will install. An empty `--stack` reads as absent
 * rather than as a way to decline, so the flag carries a real name or nothing
 * and `--skip governance` stays the only spelling for opting out.
 */
export function resolveStack(stack: string | undefined): string {
  return stack === undefined || stack === '' ? DEFAULT_STACK : stack
}

/**
 * Reads the `--skip` list. An unrecognized value is reported and dropped rather
 * than aborting, because the flag names optional domains and a typo should not
 * cost the operator the whole init.
 */
export function parseSkip(csv: string | undefined): SkipPlan {
  const skipped = new Set<SkippableDomain>()
  const unknown: string[] = []

  for (const raw of (csv ?? '').split(',')) {
    const item = raw.trim()
    if (item === '') continue

    if (isSkippable(item)) skipped.add(item)
    else unknown.push(item)
  }

  return { skipped, unknown }
}

/**
 * Builds the preview and the count from one pass, so the two cannot disagree.
 * Every `info` line is a domain that will run, so the count is a filter.
 * The skip drops `--add`, and the warning names the flag rather than dropping it.
 */
export function planInit(flags: InitFlags): InitPlan {
  const preview: PreviewLine[] = [
    ...toolingPreview(flags.tooling),
    { level: 'info', text: 'claude (workflow docs, settings)' },
  ]

  const stack = resolveStack(flags.stack)

  if (flags.skip.skipped.has('governance')) {
    const detail =
      flags.add === undefined || flags.add === ''
        ? ''
        : `, --add ${flags.add} not installed`
    preview.push({ level: 'warn', text: `governance (skipped${detail})` })
  } else if (flags.add === undefined || flags.add === '') {
    preview.push({ level: 'info', text: `governance (stack: ${stack})` })
  } else {
    preview.push({
      level: 'info',
      text: `governance (stack: ${stack}, extras: ${flags.add})`,
    })
  }

  if (!flags.skip.skipped.has('records')) {
    preview.push({
      level: 'info',
      text: 'records (one-time backup setup notice)',
    })
  }

  const total = preview.filter((line) => line.level === 'info').length

  return { preview, total }
}

function leftOutReason(reason: LeaveReason): string {
  if (reason === 'has-code') {
    return 'this project already has code, so pass --tooling to add it'
  }
  if (reason === 'unread') {
    return 'this project could not be read, so pass --tooling to add it'
  }
  return `already installed, so canon tooling sync ${reason.stack} updates it`
}

function toolingPreview(tooling: ToolingPlan): PreviewLine[] {
  if (tooling.kind === 'leave') {
    const text = `base tooling (skipped, ${leftOutReason(tooling.reason)})`
    return [{ level: 'warn', text }]
  }

  const lines: PreviewLine[] = [
    { level: 'info', text: 'base tooling (configs, seeds, deps, scripts)' },
  ]
  if (tooling.replaces === undefined) {
    lines.push({
      level: 'warn',
      text: 'base tooling may replace files here, since this project could not be compared',
    })
  } else if (tooling.replaces.length > 0) {
    lines.push({
      level: 'warn',
      text: `base tooling replaces ${tooling.replaces.join(', ')}`,
    })
  }
  return lines
}

function isSkippable(value: string): value is SkippableDomain {
  return (SKIPPABLE_DOMAINS as readonly string[]).includes(value)
}
