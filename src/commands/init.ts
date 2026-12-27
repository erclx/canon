import type { Command } from 'commander'
import { cliPath, cliRun } from '@/cli/run'
import { PROJECT_ROOT } from '@/roots/project'
import { applyInitOptions, flagsProvided } from '@/init/flags'
import { readProject } from '@/init/existing'
import { type InitFlags, parseSkip, planInit, planTooling } from '@/init/plan'
import { runDomains } from '@/init/run'
import { buildSteps } from '@/init/steps'
import { decideVersion } from '@/init/version'
import { resolveTarget } from '@/targets/validate'
import { detectManager } from '@/version/manager'
import { describeSkew, readSkew } from '@/version/skew'
import {
  intro,
  logError,
  logInfo,
  logStep,
  logWarn,
  outro,
  palette,
  select,
} from '@/cli/ui'

interface InitOptions {
  /** Always present: the option falls back to `DEFAULT_STACK`. */
  readonly stack: string
  readonly add?: string
  readonly skip?: string
  readonly tooling?: boolean
  readonly allowBehind?: boolean
}

export function register(program: Command): void {
  const command = program
    .command('init')
    .description('Bootstrap a project with base tooling and toolkit domains')
    .argument('[target]', 'Target directory', '.')

  applyInitOptions(command)
    .helpOption('-h, --help', 'Show this help message')
    .addHelpText(
      'after',
      [
        '',
        'Passing any option skips the confirmation prompt, `--tooling` and',
        '`--allow-behind` included.',
        '',
        'Reads the newest published release first, and stops before writing when',
        'this command is older, since it would install files a later release',
        'retired. Run `canon upgrade`, or pass `--allow-behind` to go on. A',
        'registry it cannot reach only warns, as does a copy no package manager',
        'installed.',
        '',
        'On a fresh project it runs `canon tooling sync base --write` first, then',
        '`canon claude init` and `canon gov install`. A project counts as having',
        'code when a commit holds more than a readme, a license, and git files, or',
        'when base tooling would replace one of its files or scripts. There the',
        'tooling is left out: no git hook, script, config, or workflow of yours is',
        'touched, and the run names what it left. `--tooling` installs it anyway,',
        'replacing the files and scripts the preview lists. Refuses a target that',
        'is not a directory or is the toolkit root.',
        '',
        'Exit codes:',
        '  0  every domain installed or left out, or the prompt was cancelled',
        '  1  the target was refused, this command is behind the newest release,',
        '     or a domain failed, named on stderr',
        '',
        'Examples:',
        '  canon init',
        '  canon init ../my-app',
        '  canon init --stack node --add astro,shadcn ../my-app',
        '  canon init --skip governance ../my-app',
        '  canon init --tooling ../my-app',
        '',
      ].join('\n'),
    )
    .action(async (target: string, options: InitOptions, cmd: Command) => {
      process.exitCode = await runInit(target, options, flagsProvided(cmd))
    })
}

async function runInit(
  target: string,
  options: InitOptions,
  skipPrompt: boolean,
): Promise<number> {
  intro('canon init')

  const resolved = resolveTarget(target, PROJECT_ROOT)
  if (typeof resolved === 'number') return resolved

  if (!(await passesVersion(options.allowBehind ?? false))) {
    outro()
    return 1
  }

  const skip = parseSkip(options.skip)
  for (const value of skip.unknown) {
    logWarn(`Unknown --skip value: ${value} (ignoring)`)
  }

  const flags: InitFlags = {
    stack: options.stack,
    add: options.add,
    skip,
    tooling: planTooling(readProject(resolved), options.tooling ?? false),
  }

  const plan = planInit(flags)

  logStep('Core domains')
  for (const line of plan.preview) {
    if (line.level === 'info') logInfo(line.text)
    else logWarn(line.text)
  }

  if (!skipPrompt) {
    const shouldInstall = await select({
      message: `Install ${plan.total} domains to ${target}?`,
      options: [
        { value: true, label: 'Yes' },
        { value: false, label: 'Cancel' },
      ],
      nonInteractiveDefault: true,
    })

    if (!shouldInstall) {
      logWarn('Cancelled')
      outro()
      return 0
    }
  }

  const path = cliPath(PROJECT_ROOT)
  const child = (args: readonly string[]): (() => Promise<boolean>) =>
    cliRun(path, args, { nonInteractive: true, stdin: 'ignore' })

  const failed = await runDomains(buildSteps(target, resolved, flags, child))

  outro()
  process.stderr.write('\n')

  const { GREEN, NC, YELLOW } = palette(process.stderr)

  if (failed.length === 0) {
    process.stderr.write(
      `${GREEN}✓ Project initialized (${plan.total} domains)${NC}\n`,
    )
    return 0
  }

  process.stderr.write(
    `${YELLOW}! Project initialized with ${failed.length} failure(s): ${failed.join(', ')}${NC}\n`,
  )
  return 1
}

/** Reports the running version against the newest release, and whether the run may write. */
async function passesVersion(allowBehind: boolean): Promise<boolean> {
  const skew = await readSkew()
  const decision = decideVersion({
    skew,
    allowBehind,
    isManaged: detectManager(PROJECT_ROOT) !== undefined,
  })

  logStep('Toolkit version')
  const line = describeSkew(skew)

  if (decision === 'stop') {
    logError(line)
    logInfo('Nothing was written. Pass `--allow-behind` to install anyway.')
    return false
  }

  if (decision === 'warn') logWarn(line)
  else logInfo(line)
  return true
}
