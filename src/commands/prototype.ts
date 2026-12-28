import type { Command } from 'commander'
import {
  type Build,
  buildPrototype,
  findPlace,
  newestVersion,
  type Place,
} from '@/prototype/build'
import { type PublishOutcome, publishPrototype } from '@/prototype/publish'
import { intro, logAdd, logInfo, logStep, logWarn, outro } from '@/cli/ui'

interface PublishOptions {
  readonly what?: string
  readonly who?: string
  readonly look?: string
  readonly json?: boolean
}

interface BuildOptions {
  readonly json?: boolean
}

export function register(program: Command): void {
  const prototype = program
    .command('prototype')
    .description('Keep the versions of a board prototype and its version bar')
    .helpOption('-h, --help', 'Show this help message')

  prototype
    .command('publish')
    .description('Save the page as a numbered version and put it on the board')
    .argument('<folder>', 'Prototype folder, <board>/<project>/assets/<page>')
    .helpOption('-h, --help', 'Show this help message')
    .option('--what <change>', 'What changed, in a sentence. Required')
    .option('--who <name>', 'Who asked, such as "the operator". Required')
    .option(
      '--look <source>',
      'Where the look came from: same, asked, or <page>/<frame>. Required',
    )
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Reads page.html in the folder, saves it under the next number, adds a',
        'line to versions.md, and writes the page with the version bar to each',
        'prototype-<px> frame of the board page the folder is named after.',
        '',
        'What --look takes:',
        '  same            nothing about the look changed',
        '  asked           the operator asked for this change to a picked part',
        '  <page>/<frame>  the board frame of the option the operator picked',
        '',
        'A page unchanged since the last version saves no new one, writes the',
        'board again, and exits 0, so publishing again repairs a board an error',
        'left behind. A section page, whose body carries data-only="<id>", is',
        'refused while any of its styles sits outside #<id>.',
        '',
        'Exit codes:',
        '  0  published, or unchanged with published false in the record',
        '  1  refused, with the reason on stderr or in the JSON record',
        '',
        'Examples:',
        '  canon prototype publish .canon/board/<project>/assets/prototype --what "The header stays fixed" --who "the operator" --look same',
        '  canon prototype publish .canon/board/<project>/assets/hero-section --what "The picked first screen" --who "the operator" --look hero-section/arm-2-1280 --json',
        '',
      ].join('\n'),
    )
    .action((folder: string, opts: PublishOptions) => {
      process.exitCode = runPublish(folder, opts)
    })

  prototype
    .command('build')
    .description(
      'Put the current bar on the newest version, with no new number',
    )
    .argument('<folder...>', 'Prototype folders, each <project>/assets/<page>')
    .helpOption('-h, --help', 'Show this help message')
    .option('--json', 'Add a machine-readable record on stdout')
    .addHelpText(
      'after',
      [
        '',
        'Run it after an upgrade, or after an edit to scenarios.js in the folder',
        'or to prototype-shared.css beside it, which every section page shows.',
        'An edit to page.html waits for a publish.',
        '',
        'Exit codes:',
        '  0  every prototype named was built',
        '  1  refused before any was written, with the reason on stderr or in the JSON record',
        '',
        'Example:',
        '  canon prototype build .canon/board/<project>/assets/hero-section .canon/board/<project>/assets/how-section --json',
        '',
      ].join('\n'),
    )
    .action((folders: string[], opts: BuildOptions) => {
      process.exitCode = runBuild(folders, opts)
    })
}

function runPublish(folder: string, opts: PublishOptions): number {
  const emitJson = opts.json ?? false
  intro('canon prototype publish')

  const outcome = publishPrototype({
    folder,
    what: opts.what,
    who: opts.who,
    look: opts.look,
    // The Swedish form is the local date as year, month, and day.
    date: new Date().toLocaleDateString('sv-SE'),
  })
  if (outcome.kind === 'refused') {
    return refuse(emitJson, outcome.reason, outcome.message)
  }

  if (outcome.kind === 'unchanged') {
    logStep('Unchanged')
    logInfo(
      `page.html is as version ${outcome.version} left it, so nothing was saved`,
    )
  } else {
    logStep(`Version ${outcome.version}`)
    logAdd(outcome.source)
    logAdd(outcome.shown)
    for (const frame of outcome.frames) logAdd(frame)
  }
  warnUnlisted(outcome.unlisted)
  outro()
  emit(emitJson, publishRecord(outcome))
  return 0
}

function publishRecord(
  outcome: Exclude<PublishOutcome, { kind: 'refused' }>,
): Record<string, unknown> {
  const { kind, ...rest } = outcome
  return { ok: true, published: kind === 'published', ...rest }
}

function warnUnlisted(numbers: readonly number[]): void {
  if (numbers.length === 0) return
  logWarn(
    `versions.md has no line for ${numbers.join(', ')}, whose saved page is in source/. A publish stopped before writing it, so add the line or delete the file.`,
  )
}

function runBuild(folders: readonly string[], opts: BuildOptions): number {
  const emitJson = opts.json ?? false
  intro('canon prototype build')

  const places: Place[] = []
  for (const folder of folders) {
    const read = findPlace(folder)
    if (read.kind === 'refused') {
      return refuse(emitJson, read.reason, read.message)
    }
    if (newestVersion(read.place) === undefined) {
      return refuse(
        emitJson,
        'no-version',
        `${read.place.folder} has no published version. Run canon prototype publish on it first.`,
      )
    }
    places.push(read.place)
  }

  logStep('Built')
  const built: (Build & { folder: string })[] = []
  for (const place of places) {
    const build = buildPrototype(place)
    if (!build) continue
    logInfo(`${place.page} at version ${build.version}`)
    built.push({ folder: place.folder, ...build })
  }
  outro()
  emit(emitJson, { ok: true, built })
  return 0
}

function refuse(emitJson: boolean, reason: string, message: string): number {
  logStep('Refused')
  logWarn(message)
  outro()
  emit(emitJson, { ok: false, reason, message })
  return 1
}

function emit(json: boolean, record: unknown): void {
  if (json) process.stdout.write(`${JSON.stringify(record)}\n`)
}
