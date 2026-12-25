import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  type ActingCase,
  BASH_DIAGNOSTIC,
  FORMS,
  INERT_PAYLOAD,
  payloadFor,
  REFUSAL_TIMEOUT_MS,
  ROOT,
  type Run,
  run,
  stopPayload,
  TREES,
  UNGUARDED,
  useFixture,
} from './fixture'

const ctx = useFixture()

for (const tree of TREES) {
  const hooks = readdirSync(tree.dir).filter(
    (name) => name.endsWith('.sh') && !UNGUARDED.has(name),
  )

  describe(tree.label, () => {
    // Concurrent, since each refusal test waits out the guard's two seconds.
    for (const name of hooks) {
      const hook = join(tree.dir, name)

      it.concurrent(
        `should refuse ${name} with a usage line when no payload arrives`,
        async ({ expect }) => {
          const result = await run(hook)

          expect(result.code).not.toBe(0)
          expect(result.stderr).toContain('cannot be run by hand')
        },
        REFUSAL_TIMEOUT_MS,
      )

      it.concurrent(`should leave ${name} silent on a payload it ignores`, async ({
        expect,
      }) => {
        const result = await run(hook, INERT_PAYLOAD)

        expect(result.stderr).toBe('')
        expect(result.stdout).toBe('')
        expect(result.code).toBe(0)
      })

      // A hook added without an acting case fails here, keeping the directory walk honest.
      it.concurrent(`should carry ${name} through to its verdict on an ctx.acting payload`, async ({
        expect,
      }) => {
        const expected = ctx.acting[name]
        expect(expected, `no ctx.acting case defined for ${name}`).toBeDefined()

        const result = await run(
          hook,
          expected.payload(`${tree.label}-${name}`),
          expected.path,
          undefined,
          expected.env,
        )

        expect(result[expected.stream ?? 'stdout']).toContain(expected.expect)
        expect(result.code).toBe(expected.code ?? 0)
        // A bash 3.2 runtime error keeps the verdict and exit, so only its diagnostic shows it.
        expect(result.stderr).not.toMatch(BASH_DIAGNOSTIC)
      })
    }
  })
}

/** A markdown file under one of the project's folders, on disk so only the folder can excuse it. */
function markdownIn(folder: string): string {
  const file = join(ctx.fixture, 'project', folder, 'note.md')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, '# Note\n')
  return file
}

// The scripts and the command carry each decision twice until the scripts retire, so one payload has
// to give one exit and one message through both.
describe('canon hooks check against the seeded scripts', () => {
  const seeds = join(ROOT, 'tooling/claude/seeds/.claude/hooks')

  const answerBoth = (name: string, acting: ActingCase): Promise<Run[]> =>
    Promise.all(
      [seeds, 'canon hooks check'].map((dir) =>
        run(
          join(dir, name),
          acting.payload(`${dir}-${name}-${acting.expect}`),
          acting.path,
          undefined,
          acting.env,
        ),
      ),
    )

  it.concurrent.each(readdirSync(seeds))(
    'should answer as %s does',
    async (name) => {
      const acting = ctx.acting[name]
      expect(acting, `no acting case defined for ${name}`).toBeDefined()

      const [script, command] = await answerBoth(name, acting)

      expect(command).toEqual(script)
      expect(command.code).toBe(acting.code ?? 0)
      expect(command[acting.stream ?? 'stdout']).toContain(acting.expect)
    },
  )

  // One row per branch the acting case leaves out. An empty expectation is a payload both forms ignore.
  const TEMP_NOTE = 'This write targets system temp'
  const branches: readonly (readonly [
    name: string,
    label: string,
    expected: string,
    bin: string,
    payload: () => Record<string, unknown>,
  ])[] = [
    ...[
      ['/tmp', '/tmp/a.txt', TEMP_NOTE],
      ['macOS temp', '/var/folders/x/a.txt', TEMP_NOTE],
      ['a mounted Windows Temp', '/mnt/c/Temp/a.txt', TEMP_NOTE],
      ['a Windows Temp path', 'C:\\Users\\x\\Temp\\a.txt', TEMP_NOTE],
      ['a Windows tmp path', 'C:\\tmp\\a.txt', TEMP_NOTE],
      ['the project scratch folder', '/tmp/r/.canon/tmp/x/a.md', ''],
      ['a job temp folder', '/home/x/.claude/jobs/1/tmp/a.md', ''],
    ].map(
      ([label = '', file_path, expected = '']) =>
        [
          'scratch-guard.sh',
          label,
          expected,
          'bin',
          () => ({ tool_input: { file_path }, tool_name: 'Write' }),
        ] as const,
    ),
    [
      'scratch-guard.sh',
      'a tmp folder inside the project',
      TEMP_NOTE,
      'bin',
      () => ({
        tool_input: { file_path: join(ctx.fixture, 'project/tmp/a.txt') },
        tool_name: 'Edit',
      }),
    ],
    [
      'scratch-guard.sh',
      'a project that itself sits under temp',
      '',
      'bin',
      () => ({
        tool_input: { file_path: join(ctx.fixture, 'project/src/a.ts') },
        tool_name: 'Edit',
      }),
    ],
    // canon-keep-record-root: the audit skips the old folders too
    ...['.claude/review', '.claude/plans', '.canon/tmp', '.canon/review']
      .concat('.canon/plans')
      .map(
        (folder) =>
          [
            'standards-audit.sh',
            `a document under ${folder}`,
            '',
            'bin',
            () => ({
              tool_input: { file_path: markdownIn(folder) },
              tool_name: 'Write',
            }),
          ] as const,
      ),
    [
      'standards-audit.sh',
      'a path named by the response alone',
      'via-canon',
      'bin',
      () => ({
        tool_input: {},
        tool_name: 'Write',
        tool_response: { filePath: join(ctx.fixture, 'project/doc.md') },
      }),
    ],
    [
      'standards-audit.sh',
      'a document that is not there',
      '',
      'bin',
      () => ({
        tool_input: { file_path: join(ctx.fixture, 'project/gone.md') },
        tool_name: 'Write',
      }),
    ],
    [
      'records-index.sh',
      'a regen that failed',
      'The tasks index regen failed',
      'bin-no-record',
      () => ({
        tool_input: { file_path: '/r/.canon/tasks/a.md' },
        tool_name: 'Edit',
      }),
    ],
    [
      'board-validate.sh',
      'a validation with no record',
      'wrote no record',
      'bin-no-record',
      () => ({
        tool_input: { file_path: '/r/.canon/tasks/priority.md' },
        tool_name: 'Edit',
      }),
    ],
    [
      'pr-create-log.sh',
      'a refused creation',
      '',
      'bin',
      () => ({
        tool_input: { command: 'gh pr create' },
        tool_response: { stdout: 'could not create' },
      }),
    ],
  ]

  it.concurrent.each(branches)(
    'should answer as %s does on %s',
    async (name, label, expected, bin, payload) => {
      const [script, command] = await answerBoth(name, {
        expect: label,
        path: [join(ctx.fixture, bin), ctx.hookPath].join(delimiter),
        payload: (session_id) => payloadFor({ session_id, ...payload() }),
      })

      expect(command).toEqual(script)
      expect(command.stdout === '').toBe(expected === '')
      expect(command.stdout).toContain(expected)
    },
  )
})

// The board hook validates the ordering file alone, so an edit to a sibling
// record exits before the verb, which the finding stub would otherwise report.
describe('board-validate.sh scope', () => {
  for (const tree of FORMS) {
    for (const name of ['backlog.md', 'index.md']) {
      it(`should stay silent on an edit to ${name} in ${tree.label}`, async () => {
        const result = await run(
          join(tree.dir, 'board-validate.sh'),
          payloadFor({
            tool_input: {
              file_path: join(ctx.fixture, `project/.canon/tasks/${name}`),
            },
            tool_name: 'Edit',
          }),
          [join(ctx.fixture, 'bin-board'), ctx.hookPath].join(delimiter),
        )

        expect(result.stdout).toBe('')
        expect(result.code).toBe(0)
      })
    }
  }
})

// A refusal carries `ok:false`, and a hook that reads it with `// empty` reports
// the board as unvalidated instead of refused.
describe('board-validate.sh refusal', () => {
  for (const tree of FORMS) {
    it(`should report a refused validation on ${tree.label}`, async () => {
      const result = await run(
        join(tree.dir, 'board-validate.sh'),
        payloadFor({
          tool_input: {
            file_path: join(ctx.fixture, 'project/.canon/tasks/priority.md'),
          },
          tool_name: 'Edit',
        }),
        [join(ctx.fixture, 'bin-board-refused'), ctx.hookPath].join(delimiter),
      )

      expect(result.stdout).toContain('refused the board after this edit')
      expect(result.stdout).toContain('no board here.')
      expect(result.code).toBe(0)
    })
  }
})

// The block fires once, and an ordinary turn never starts the CLI. The acting
// case above proves the stub still answers, which is what makes the silences
// here mean something.
describe('reply-check.sh firing conditions', () => {
  for (const tree of TREES) {
    const hook = join(tree.dir, 'reply-check.sh')
    const key = (suffix: string): string =>
      `reply-check-${tree.label.replace(/\W/g, '_')}-${suffix}`
    const calls = (name: string): string => join(ctx.fixture, `${name}.calls`)
    const callCount = (name: string): number =>
      existsSync(calls(name))
        ? readFileSync(calls(name), 'utf8').split('\n').filter(Boolean).length
        : 0
    const path = (): string =>
      [join(ctx.fixture, 'bin-reply-check'), ctx.hookPath].join(delimiter)

    // A turn whose transcript holds one tool call, a write or a read.
    const turnPayload = (
      name: string,
      reply: string,
      tool: string,
      active = false,
    ): string => {
      const transcriptPath = join(ctx.fixture, `${name}.jsonl`)
      const promptId = `prompt-${name}`
      writeFileSync(
        transcriptPath,
        [
          { promptId, type: 'user' },
          {
            message: {
              content: [
                {
                  input: { file_path: join(ctx.fixture, `${name}.txt`) },
                  name: tool,
                  type: 'tool_use',
                },
              ],
            },
            type: 'assistant',
          },
        ]
          .map((line) => JSON.stringify(line))
          .join('\n') + '\n',
      )
      return payloadFor({
        cwd: join(ctx.fixture, 'project'),
        hook_event_name: 'Stop',
        last_assistant_message: reply,
        prompt_id: promptId,
        stop_hook_active: active,
        transcript_path: transcriptPath,
      })
    }

    const recordFile = (name: string, record: string): string => {
      const file = join(ctx.fixture, `${name}.record.json`)
      writeFileSync(file, `${record}\n`)
      return file
    }

    const runWith = (
      payload: string,
      name: string,
      record?: string,
      runner = path(),
    ) =>
      run(hook, payload, runner, undefined, {
        REPLY_CHECK_CALLS: calls(name),
        REPLY_CHECK_RECORD_FILE: record && recordFile(name, record),
      })

    it.concurrent(`should pass the continuation without a check on ${tree.label}`, async ({
      expect,
    }) => {
      const name = key('active')
      const result = await runWith(
        turnPayload(
          name,
          'See [it](src/gone.ts) from 631880bb.',
          'Write',
          true,
        ),
        name,
      )

      expect(result.code).toBe(0)
      expect(result.stderr).toBe('')
      expect(callCount(name)).toBe(0)
    })

    it.concurrent(`should never start the CLI for a turn with no write, link, or id on ${tree.label}`, async ({
      expect,
    }) => {
      const name = key('ordinary')
      const result = await runWith(
        turnPayload(name, 'Done, with commit 5eb04ba44.', 'Read'),
        name,
      )

      expect(result.code).toBe(0)
      expect(result.stderr).toBe('')
      expect(callCount(name)).toBe(0)
    })

    it.concurrent(`should start the CLI for a turn that wrote a file on ${tree.label}`, async ({
      expect,
    }) => {
      const name = key('wrote')
      const result = await runWith(turnPayload(name, 'Done.', 'Edit'), name)

      expect(result.code).toBe(2)
      expect(callCount(name)).toBe(1)
    })

    it.concurrent(`should start the CLI for a reply naming an id on ${tree.label}`, async ({
      expect,
    }) => {
      const name = key('id')
      await runWith(turnPayload(name, 'Launched 631880bb.', 'Read'), name)

      expect(callCount(name)).toBe(1)
    })

    it.concurrent(`should leave ${tree.label} silent on a clean record`, async ({
      expect,
    }) => {
      const name = key('clean')
      const result = await runWith(
        stopPayload('See [it](src/real.ts).'),
        name,
        '{"ok":true,"findings":[]}',
      )

      expect(result.code).toBe(0)
      expect(result.stderr).toBe('')
    })

    it.concurrent(`should report rather than pass a check left unchecked on ${tree.label}`, async ({
      expect,
    }) => {
      const name = key('unchecked')
      const result = await runWith(
        stopPayload('Launched 631880bb.'),
        name,
        '{"ok":true,"findings":[],"unchecked":["sessions"],"message":"The session check did not run."}',
      )

      expect(result.code).toBe(1)
      expect(result.stderr).toContain('The sessions check could not run')
    })

    it.concurrent(`should exit 1 rather than 2 when no record comes back on ${tree.label}`, async ({
      expect,
    }) => {
      const name = key('norecord')
      const result = await runWith(
        stopPayload('See [it](src/gone.ts).'),
        name,
        undefined,
        [join(ctx.fixture, 'bin-no-record'), ctx.hookPath].join(delimiter),
      )

      expect(result.code).toBe(1)
      expect(result.stderr).toContain('was not checked')
    })

    it.concurrent(`should exit 1 rather than 2 when no CLI resolves on ${tree.label}`, async ({
      expect,
    }) => {
      const name = key('nocli')
      const result = await runWith(
        stopPayload('Launched 631880bb.'),
        name,
        undefined,
        join(ctx.fixture, 'bin-no-runner'),
      )

      expect(result.code).toBe(1)
      expect(result.stderr).toContain('was not checked')
    })
  }
})

const writeOf = (relative: string): string =>
  payloadFor({
    tool_input: { file_path: join(ctx.fixture, 'project', relative) },
    tool_name: 'Write',
  })

// Each folder under each root must name its own index. A merged hook that
// resolved one folder's spelling for every write would pass a single acting case.
describe('records-index.sh folders and roots', () => {
  for (const tree of FORMS) {
    const hook = join(tree.dir, 'records-index.sh')

    for (const folder of ['tasks']) {
      for (const root of ['.canon', '.claude']) {
        it.concurrent(`should name ${root}/${folder}/index.md on ${tree.label}`, async ({
          expect,
        }) => {
          const result = await run(hook, writeOf(`${root}/${folder}/x.md`))

          expect(result.stdout).toContain(`${root}/${folder}/index.md`)
          expect(result.code).toBe(0)
        })
      }
    }

    it.concurrent(`should index a task under a review folder on ${tree.label}`, async ({
      expect,
    }) => {
      const result = await run(hook, writeOf('.canon/tasks/review/x.md'))

      expect(result.stdout).toContain('.canon/tasks/index.md')
    })
  }
})

// The path guard's wildcard crosses a separator, so it reaches an archived
// task as readily as a live one, and a regen on it rebuilds the live index off
// the wrong folder. The cases above separate silence from a broken hook.
describe('records-index.sh exclusions', () => {
  const excluded = [
    ['tasks', 'archive/v01.0-shipped.md'],
    ['tasks', 'declined/idea.md'],
    ['tasks', 'index.md'],
    ['memory', 'sample.md'],
  ]

  for (const tree of FORMS) {
    const hook = join(tree.dir, 'records-index.sh')

    for (const [folder, rest] of excluded) {
      for (const root of ['.canon', '.claude']) {
        it.concurrent(`should leave ${tree.label} silent on ${root}/${folder}/${rest}`, async ({
          expect,
        }) => {
          const result = await run(hook, writeOf(`${root}/${folder}/${rest}`))

          expect(result.stdout).toBe('')
          expect(result.stderr).toBe('')
          expect(result.code).toBe(0)
        })
      }
    }
  }
})

// The reminder fires on a search and nothing else, once per session, and never
// on a key it had to invent. The acting case above proves it still fires, which
// is what makes each silence below mean something.
describe('search-reminder.sh firing conditions', () => {
  for (const tree of FORMS) {
    const hook = join(tree.dir, 'search-reminder.sh')
    const search = (session?: string) =>
      payloadFor({
        session_id: session,
        tool_input: { query: 'bun test runner' },
        tool_name: 'WebSearch',
      })

    it.concurrent(`should leave ${tree.label} silent on a fetch`, async ({
      expect,
    }) => {
      const result = await run(
        hook,
        payloadFor({
          session_id: `${tree.label}-fetch`,
          tool_input: { url: 'https://example.com' },
          tool_name: 'WebFetch',
        }),
      )

      expect(result.stdout).toBe('')
      expect(result.code).toBe(0)
    })

    it.concurrent(`should fire once per session on ${tree.label}`, async ({
      expect,
    }) => {
      const session = `${tree.label}-repeat`
      const first = await run(hook, search(session))
      const second = await run(hook, search(session))

      expect(first.stdout).toContain('canon:search-craft')
      expect(second.stdout).toBe('')
    })

    it.concurrent(`should leave ${tree.label} silent on a search with no session id`, async ({
      expect,
    }) => {
      const result = await run(hook, search())

      expect(result.stdout).toBe('')
      expect(result.code).toBe(0)
    })
  }
})

describe('pr-create-log.sh writes no file', () => {
  for (const tree of FORMS) {
    const hook = join(tree.dir, 'pr-create-log.sh')

    it.concurrent(`should remind on ${tree.label} and leave no log behind`, async ({
      expect,
    }) => {
      const project = mkdtempSync(join(tmpdir(), 'hooks-guard-pr-log-'))
      const result = await run(
        hook,
        payloadFor({
          session_id: `${tree.label}-pr-create-no-log`,
          tool_input: { command: 'gh pr create --title x --body y' },
          tool_response: {
            stdout: 'https://github.com/example/repo/pull/99\n',
          },
        }),
        undefined,
        project,
      )

      expect(result.code).toBe(0)
      expect(result.stdout).toContain(
        'Pull request https://github.com/example/repo/pull/99 just opened',
      )
      expect(existsSync(join(project, '.canon'))).toBe(false)
      rmSync(project, { recursive: true, force: true })
    })
  }
})

// git-pr opens a pull request over REST, so the command carries no subcommand
// to match. Its output says which path ran, which separates an opening from a
// rewrite of one that already existed.
describe('pr-create-log.sh REST create', () => {
  for (const tree of FORMS) {
    const hook = join(tree.dir, 'pr-create-log.sh')
    const payload = (nonce: string, opened: boolean): string =>
      payloadFor({
        session_id: nonce,
        tool_input: {
          command: "gh api -X POST 'repos/{owner}/{repo}/pulls' -f title=x",
        },
        tool_response: {
          stdout: `number=7\nurl=https://github.com/example/repo/pull/7\nhead=feat/x\nopened=${opened}\n`,
        },
      })

    it.concurrent(`should remind on ${tree.label} when the run opened a pull request`, async ({
      expect,
    }) => {
      const result = await run(hook, payload(`${tree.label}-rest-open`, true))

      expect(result.stdout).toContain(
        'Pull request https://github.com/example/repo/pull/7 just opened',
      )
      expect(result.code).toBe(0)
    })

    it.concurrent(`should stay silent on ${tree.label} when the run edited one`, async ({
      expect,
    }) => {
      const result = await run(hook, payload(`${tree.label}-rest-edit`, false))

      expect(result.stdout).toBe('')
      expect(result.code).toBe(0)
    })
  }
})

// A pull request opened with `gh pr create` skipped git-pr, so nothing has
// labelled it and the hook names the verb that does. The line stays off the
// REST path, which already ran the verb, and off a canon that predates it.
describe('pr-create-log.sh label line', () => {
  const byHand = (nonce: string): string =>
    payloadFor({
      session_id: nonce,
      tool_input: { command: 'gh pr create --title x --body y' },
      tool_response: { stdout: 'https://github.com/example/repo/pull/12\n' },
    })

  for (const tree of FORMS) {
    const treeHook = join(tree.dir, 'pr-create-log.sh')

    it.concurrent(`should name the apply verb on ${tree.label} after gh pr create`, async ({
      expect,
    }) => {
      const stubs = mkdtempSync(join(tmpdir(), 'hooks-guard-canon-'))
      writeFileSync(join(stubs, 'canon'), '#!/bin/sh\nexit 0\n')
      chmodSync(join(stubs, 'canon'), 0o755)

      const result = await run(
        treeHook,
        byHand(`${tree.label}-label-by-hand`),
        [stubs, ctx.hookPath].join(delimiter),
      )

      expect(result.stdout).toContain('Run canon labels apply 12 to label it.')
      rmSync(stubs, { recursive: true, force: true })
    })

    it.concurrent(`should stay off the apply verb on ${tree.label} after git-pr's own open`, async ({
      expect,
    }) => {
      const stubs = mkdtempSync(join(tmpdir(), 'hooks-guard-canon-'))
      writeFileSync(join(stubs, 'canon'), '#!/bin/sh\nexit 0\n')
      chmodSync(join(stubs, 'canon'), 0o755)

      const result = await run(
        treeHook,
        payloadFor({
          session_id: `${tree.label}-label-rest`,
          tool_input: {
            command: "gh api -X POST 'repos/{owner}/{repo}/pulls' -f title=x",
          },
          tool_response: {
            stdout:
              'number=7\nurl=https://github.com/example/repo/pull/7\nhead=feat/x\nopened=true\n',
          },
        }),
        [stubs, ctx.hookPath].join(delimiter),
      )

      expect(result.stdout).toContain('just opened')
      expect(result.stdout).not.toContain('canon labels apply')
      rmSync(stubs, { recursive: true, force: true })
    })

    it.concurrent(`should stay off the apply verb on ${tree.label} when the installed canon lacks it`, async ({
      expect,
    }) => {
      const result = await run(treeHook, byHand(`${tree.label}-label-absent`))

      expect(result.stdout).toContain('just opened')
      expect(result.stdout).not.toContain('canon labels apply')
    })
  }
})

// macOS ships bash 3.2 as `/usr/bin/env bash`, which refuses every construct
// below. A hook using one fails on a stock Mac and passes on every Linux
// runner, so nothing but a scan of the source catches it.
const BASH4_CONSTRUCTS = [
  { label: 'declare -A', pattern: /\bdeclare\s+-[A-Za-z]*A/ },
  { label: 'declare -n', pattern: /\bdeclare\s+-[A-Za-z]*n/ },
  { label: 'local -n', pattern: /\blocal\s+-[A-Za-z]*n/ },
  ...['mapfile', 'readarray', 'coproc'].map((word) => ({
    label: word,
    pattern: new RegExp(`\\b${word}\\b`),
  })),
  { label: 'case modification', pattern: /\$\{[A-Za-z_]\w*(\^\^?|,,?)\}/ },
]

function findBash4Constructs(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.sh'))
    .flatMap((name) =>
      readFileSync(join(dir, name), 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          line.trimStart().startsWith('#')
            ? []
            : BASH4_CONSTRUCTS.filter(({ pattern }) => pattern.test(line)).map(
                ({ label }) => `${name}:${index + 1} ${label}`,
              ),
        ),
    )
}

// A hook committed as 100644 prints a PreToolUse permission error on every
// call and never runs, and no test above notices because they invoke the file
// through bash. The index is the record, since a checkout can mask the mode.
describe('hook file modes', () => {
  it.each(TREES)(
    'should track every hook in $label as executable',
    ({ label }) => {
      const entries = execFileSync(
        'git',
        ['ls-files', '-s', '--', `${label}/*.sh`],
        {
          cwd: ROOT,
          encoding: 'utf8',
        },
      )
        .split('\n')
        .filter(Boolean)
      const notExecutable = entries
        .filter((line) => !line.startsWith('100755 '))
        .map((line) => line.split('\t')[1])

      expect(entries.length).toBeGreaterThan(0)
      expect(notExecutable).toEqual([])
    },
  )
})

describe('bash 3.2 compatibility', () => {
  it.each([
    ...TREES,
    { dir: join(ROOT, 'claude/hooks'), label: 'claude/hooks' },
  ])('should use no bash-4-only construct in $label', ({ dir }) => {
    expect(findBash4Constructs(dir)).toEqual([])
  })
})

// This copy resolves two runners where the seed resolves one, and the acting
// case cannot tell which ran, so a branch could stop resolving with every test
// green. Each stub reports a `kind` naming itself. The seed is covered below.

// The acting case proves a refusal reaches stderr and exits 0. These read the
// call log the stubs write, which is what shows the root each push was handed
// and whether a project with no records history spawned anything at all.
describe('records-push.sh roots and silence', () => {
  const sessionEnd = payloadFor({ hook_event_name: 'SessionEnd' })
  const recordsPath = (): string =>
    [join(ctx.fixture, 'bin-records'), ctx.hookPath].join(delimiter)
  const callLog = (label: string): string =>
    join(ctx.fixture, `records-push-${label.replace(/\W/g, '_')}.log`)

  for (const tree of FORMS) {
    const hook = join(tree.dir, 'records-push.sh')
    const runner = tree.label === '.claude/hooks' ? 'bun' : 'canon'

    it.concurrent(`should push the main root from a linked worktree on ${tree.label}`, async ({
      expect,
    }) => {
      const main = join(ctx.fixture, 'records-project')
      const log = callLog(`worktree-${tree.label}`)

      const result = await run(hook, sessionEnd, recordsPath(), undefined, {
        CLAUDE_PROJECT_DIR: join(main, '.claude/worktrees/demo'),
        RECORDS_PUSH_CALLS: log,
      })

      expect(result.code).toBe(0)
      expect(readFileSync(log, 'utf8')).toContain(
        `records push --root ${main} --json`,
      )
    })

    it.concurrent(`should run ${runner} on ${tree.label}`, async ({
      expect,
    }) => {
      const log = callLog(`runner-${tree.label}`)

      await run(hook, sessionEnd, recordsPath(), undefined, {
        CLAUDE_PROJECT_DIR: join(ctx.fixture, 'records-project'),
        RECORDS_PUSH_CALLS: log,
      })

      expect(readFileSync(log, 'utf8')).toMatch(new RegExp(`^${runner} `))
    })

    it.concurrent(`should spawn nothing without a records history on ${tree.label}`, async ({
      expect,
    }) => {
      const log = callLog(`silent-${tree.label}`)

      const result = await run(hook, sessionEnd, recordsPath(), undefined, {
        CLAUDE_PROJECT_DIR: join(ctx.fixture, 'project'),
        RECORDS_PUSH_CALLS: log,
      })

      expect(existsSync(log)).toBe(false)
      expect(result.stderr).toBe('')
      expect(result.code).toBe(0)
    })
  }
})
