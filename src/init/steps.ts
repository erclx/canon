import { logInfo, logWarn, plural } from '@/cli/ui'
import { type InitFlags, resolveStack, type ToolingPlan } from '@/init/plan'
import type { DomainStep } from '@/init/run'
import { GATED_CONFIG_REL, gateScopeRoots } from '@/markdown/gated'

/** Builds the child-process invocation for one domain. */
export type RunFactory = (args: readonly string[]) => () => Promise<boolean>

/**
 * States the same fact as `docs/migrations/by-hand.md`'s backup section
 * in its own words. Keep the two in step by hand; nothing compares them.
 */
const RECORDS_SETUP_NOTICE =
  "No private repository to push to yet. Run 'canon records push' once one exists to print the one-time setup command, or --skip records to silence this."

/**
 * Orders the domains an init installs. Base tooling seeds the files the later
 * domains install alongside, so the sequence is part of the contract. The caller
 * supplies the run factory so the list reads without spawning anything.
 */
export function buildSteps(
  target: string,
  resolved: string,
  flags: InitFlags,
  child: RunFactory,
): DomainStep[] {
  const steps: DomainStep[] = [
    flags.tooling.kind === 'leave'
      ? {
          kind: 'skip',
          label: 'Base tooling',
          notice: leftOutNotice(flags.tooling, target),
        }
      : {
          kind: 'run',
          label: 'Base tooling',
          run: child(['tooling', 'sync', 'base', resolved, '--write']),
        },
    {
      kind: 'run',
      label: 'Claude workflow',
      run: child(['claude', 'init', resolved]),
    },
  ]

  const stack = resolveStack(flags.stack)

  if (flags.skip.skipped.has('governance')) {
    const recovery = govArgs(stack, flags.add, target).join(' ')
    steps.push({
      kind: 'skip',
      label: 'Governance',
      notice: `Skipped: --skip governance. Run 'canon ${recovery}' to install rules.`,
    })
  } else {
    steps.push({
      kind: 'run',
      label: 'Governance',
      run: child(govArgs(stack, flags.add, resolved)),
    })
  }

  // In-process, since the audit reads the working directory, and after every seeding domain.
  steps.push({
    kind: 'run',
    label: 'Markdown gating',
    run: () => gateMarkdown(resolved),
  })

  if (!flags.skip.skipped.has('records')) {
    // `skip` here means there is nothing to run non-interactively, unlike every other push above.
    steps.push({
      kind: 'skip',
      label: 'Records backup',
      notice: RECORDS_SETUP_NOTICE,
    })
  }

  return steps
}

/** The only sign that hooks and scripts are missing, so it names them and the command that adds them. */
function leftOutNotice(
  tooling: Extract<ToolingPlan, { kind: 'leave' }>,
  target: string,
): string {
  if (typeof tooling.reason === 'object') {
    return `Skipped: base tooling is already installed. Run 'canon tooling sync ${tooling.reason.stack} ${target}' to see what changed and update it.`
  }

  const cause =
    tooling.reason === 'has-code'
      ? 'this project already has code'
      : 'this project could not be read'
  const replaces =
    tooling.replaces === undefined || tooling.replaces.length === 0
      ? ''
      : ` They would replace ${tooling.replaces.join(', ')}.`

  return `Left out: base git hooks, scripts, configs, and workflows, since ${cause}.${replaces} Run 'canon tooling sync base ${target}' to see each change and add them.`
}

/**
 * Starts a new project with every density root gated that passes now. A root
 * with a finding is named and left out, since gating it would fail the first
 * push on prose a scaffolder wrote.
 */
async function gateMarkdown(root: string): Promise<boolean> {
  const result = await gateScopeRoots(root)

  if (result.kind === 'exists') {
    logInfo(`${GATED_CONFIG_REL} already exists, so its list is kept.`)
    return true
  }

  // A scaffold such as `npm create vite` makes no repository, so this is a skip rather than a failure.
  if (result.kind === 'unavailable') {
    logWarn(
      "Skipped: not a git repository, so no root was measured or gated. Run 'canon markdown gated add <prefix>' once it is one.",
    )
    return true
  }

  logInfo(
    `Gated ${result.gated.length === 0 ? 'nothing' : result.gated.join(', ')} in ${GATED_CONFIG_REL}.`,
  )
  for (const { prefix, findings } of result.left) {
    logWarn(
      `Left ${prefix} ungated with ${plural(findings, 'finding')}. Repair it, then run 'canon markdown gated add ${prefix}'.`,
    )
  }
  return true
}

/**
 * Builds the `gov install` argv. The run and the recovery command a skip prints
 * come from here both, so the command a caller is told to paste installs what
 * the run would have.
 */
function govArgs(
  stack: string,
  add: string | undefined,
  path: string,
): string[] {
  const args = ['gov', 'install', stack]
  if (add !== undefined && add !== '') args.push('--add', add)
  args.push(path)

  return args
}
