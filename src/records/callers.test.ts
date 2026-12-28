import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkCallers, readCallersRoot } from '@/records/callers'

let root: string

function write(rel: string, text: string): void {
  const path = join(root, rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

function files(...paths: string[]): string[] {
  return paths.map((path) => `- \`${path}\`: changes it`)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'plan-callers-'))
  write(
    'src/commands/pr/drive-copy.ts',
    "pr.command('drive-copy').description('x')\n",
  )
  write(
    'claude/skills/review-ui/SKILL.md',
    '```bash\ncanon pr drive-copy --stop\n```\n',
  )
  write(
    'claude/skills/pr-evidence/references/copy.md',
    'Run `canon pr drive-copy` first.\n',
  )
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('readCallersRoot', () => {
  it('reads nothing in a project shipping no skills', () => {
    const bare = mkdtempSync(join(tmpdir(), 'plan-callers-bare-'))

    expect(readCallersRoot(bare)).toBeUndefined()
    rmSync(bare, { recursive: true, force: true })
  })
})

describe('checkCallers', () => {
  it('reports each calling skill a plan touching a command leaves unstated', () => {
    const context = readCallersRoot(root)!

    const found = checkCallers(
      files('src/commands/pr/drive-copy.ts'),
      undefined,
      context,
    )

    expect(found.map((one) => [one.kind, one.subject])).toEqual([
      ['callers-unstated', 'claude/skills/pr-evidence'],
      ['callers-unstated', 'claude/skills/review-ui'],
    ])
  })

  it('counts a skill bullet as covering its skill and only its skill', () => {
    const context = readCallersRoot(root)!
    const section = [
      '- `claude/skills/review-ui/SKILL.md`: here, close-out calls --stop',
    ]

    const found = checkCallers(
      files('src/commands/pr/drive-copy.ts'),
      section,
      context,
    )

    expect(found.map((one) => one.subject)).toEqual([
      'claude/skills/pr-evidence',
    ])
  })

  it('counts one verb bullet as covering every caller of the verb', () => {
    const context = readCallersRoot(root)!
    const section = ['- `canon pr drive-copy`: none, the flag is additive']

    expect(
      checkCallers(files('src/commands/pr/drive-copy.ts'), section, context),
    ).toEqual([])
  })

  it('counts a family bullet as covering each verb under it', () => {
    const context = readCallersRoot(root)!
    const section = ['- `canon pr`: none, no pr caller changes']

    expect(
      checkCallers(files('src/commands/pr/drive-copy.ts'), section, context),
    ).toEqual([])
  })

  it('reports a bullet with no verdict reading here or none with a reason', () => {
    const context = readCallersRoot(root)!
    const section = [
      '- `claude/skills/review-ui`: later',
      '- `claude/skills/pr-evidence`: none',
    ]

    const found = checkCallers(
      files('src/commands/pr/drive-copy.ts'),
      section,
      context,
    )

    expect(found.map((one) => one.kind)).toEqual([
      'callers-malformed',
      'callers-malformed',
    ])
  })

  it('ignores a test file and a path outside src/commands', () => {
    const context = readCallersRoot(root)!

    expect(
      checkCallers(
        files('src/commands/pr/drive-copy.test.ts', 'src/records/validate.ts'),
        undefined,
        context,
      ),
    ).toEqual([])
  })

  it('reads a command file with no caller as clean', () => {
    write('src/commands/pr/quiet.ts', "pr.command('quiet')\n")
    const context = readCallersRoot(root)!

    expect(
      checkCallers(files('src/commands/pr/quiet.ts'), undefined, context),
    ).toEqual([])
  })

  describe('a file holding several commands', () => {
    const file = 'src/commands/notes.ts'

    function subjects(
      filesToTouch: readonly string[],
      section?: readonly string[],
    ): string[] {
      return checkCallers(filesToTouch, section, readCallersRoot(root)!).map(
        (one) => one.subject,
      )
    }

    beforeEach(() => {
      write(
        file,
        "notes.command('add')\nnotes.command('list')\nnotes.command('drop')\n",
      )
      write('claude/skills/adder/SKILL.md', 'Run `canon notes add`.\n')
      write('claude/skills/lister/SKILL.md', 'Run `canon notes list`.\n')
      write('claude/skills/dropper/SKILL.md', 'Run `canon notes drop`.\n')
    })

    it('asks about the skills calling the command its entry spells and no others', () => {
      expect(subjects([`- \`${file}\`: \`canon notes add\` sorts`])).toEqual([
        'claude/skills/adder',
      ])
    })

    it('still reports a caller of the spelled command the section leaves out', () => {
      const section = ['- `claude/skills/lister`: none, it reads the same rows']

      expect(
        subjects([`- \`${file}\`: \`canon notes add\` sorts`], section),
      ).toEqual(['claude/skills/adder'])
    })

    it('reads a command spelled with its arguments and flags', () => {
      expect(
        subjects([`- \`${file}\`: \`canon notes add <text> --json\` sorts`]),
      ).toEqual(['claude/skills/adder'])
    })

    it('counts a family spelled alone as every command under it', () => {
      expect(
        subjects([`- \`${file}\`: the helper all of \`canon notes\` uses`]),
      ).toEqual([
        'claude/skills/adder',
        'claude/skills/lister',
        'claude/skills/dropper',
      ])
    })

    it('gives one finding on the file, listing its commands, when none is spelled', () => {
      const found = checkCallers(files(file), undefined, readCallersRoot(root)!)

      expect(found.map((one) => [one.kind, one.subject])).toEqual([
        ['callers-unstated', file],
      ])
      expect(found[0].message).toContain(
        '`canon notes add`, `canon notes list`, `canon notes drop`',
      )
    })

    it('asks which command changes when the spelled one is not in the file', () => {
      expect(subjects([`- \`${file}\`: adds \`canon notes archive\``])).toEqual(
        [file],
      )
    })

    it('keeps the finding when a bullet rules out only one of its commands', () => {
      const section = ['- `canon notes list`: none, it only shares the file']

      expect(subjects(files(file), section)).toEqual([file])
    })

    it('clears the finding on a family bullet', () => {
      const section = ['- `canon notes`: none, a new command changes no caller']

      expect(subjects(files(file), section)).toEqual([])
    })

    it('passes skill bullets covering every caller with none spelled', () => {
      const section = [
        '- `claude/skills/adder`: here, new flag',
        '- `claude/skills/lister` and `claude/skills/dropper`: none, unchanged',
      ]

      expect(subjects(files(file), section)).toEqual([])
    })

    it('ignores a command spelled in another entry', () => {
      const entries = [
        ...files(file),
        `- \`src/notes.ts\`: lifted from \`${file}\` for \`canon notes add\``,
      ]

      expect(subjects(entries)).toEqual([file])
    })

    it('ignores a command spelled in prose after the list', () => {
      const entries = [
        ...files(file),
        '',
        'The help of `canon notes add` stays.',
      ]

      expect(subjects(entries)).toEqual([file])
    })

    it('reads a command spelled on a wrapped line or a nested bullet', () => {
      const entries = [
        `- \`${file}\`: two changes`,
        '  in `canon notes add`',
        '  - `canon notes list` sorts',
      ]

      expect(subjects(entries)).toEqual([
        'claude/skills/adder',
        'claude/skills/lister',
      ])
    })

    it('narrows each file of an entry naming two on its own commands', () => {
      write('src/commands/tags.ts', "tags.command('a')\ntags.command('b')\n")
      write('claude/skills/tagger/SKILL.md', 'Run `canon tags a`.\n')

      expect(
        subjects([
          `- \`${file}\` and \`src/commands/tags.ts\`: \`canon notes add\` sorts`,
        ]),
      ).toEqual(['claude/skills/adder', 'src/commands/tags.ts'])
    })

    it('asks nothing about a command its entry calls new', () => {
      expect(
        subjects([`- \`${file}\`: a new \`canon notes archive <id>\``]),
      ).toEqual([])
    })

    it('asks only about the changed command beside a new one', () => {
      expect(
        subjects([
          `- \`${file}\`: a new \`canon notes archive\`, and \`canon notes add\` sorts`,
        ]),
      ).toEqual(['claude/skills/adder'])
    })

    it('still asks about a command called new that the file holds', () => {
      expect(subjects([`- \`${file}\`: a new \`canon notes add\``])).toEqual([
        'claude/skills/adder',
      ])
    })

    it('reports a misspelled command beside something else that is new', () => {
      expect(
        subjects([`- \`${file}\`: a new flag on \`canon notes ad\``]),
      ).toEqual([file])
    })
  })

  describe('a file that only registers a family', () => {
    const file = 'src/commands/pr.ts'

    function subjects(entry: string): string[] {
      return checkCallers([entry], undefined, readCallersRoot(root)!).map(
        (one) => one.subject,
      )
    }

    beforeEach(() => {
      write(file, "const pr = program.command('pr')\nregisterDriveCopy(pr)\n")
      write('claude/skills/lifter/SKILL.md', 'Run `canon pr lift`.\n')
    })

    it('asks nothing when its entry names no command', () => {
      expect(subjects(`- \`${file}\`: registers it`)).toEqual([])
    })

    it('asks nothing when its entry names only a new command', () => {
      expect(
        subjects(`- \`${file}\`: registers the new \`canon pr sections\``),
      ).toEqual([])
    })

    it('asks about every caller when its entry names the family', () => {
      expect(
        subjects(`- \`${file}\`: the help of \`canon pr\` changes`),
      ).toEqual([
        'claude/skills/lifter',
        'claude/skills/pr-evidence',
        'claude/skills/review-ui',
      ])
    })

    it('asks only about the changed command beside a new one', () => {
      expect(
        subjects(
          `- \`${file}\`: a new \`canon pr sections\`, and \`canon pr drive-copy\` moves`,
        ),
      ).toEqual(['claude/skills/pr-evidence', 'claude/skills/review-ui'])
    })

    it('asks about every caller when it names a command the family lacks', () => {
      expect(subjects(`- \`${file}\`: \`canon pr drive-cop\` moves`)).toEqual([
        'claude/skills/lifter',
        'claude/skills/pr-evidence',
        'claude/skills/review-ui',
      ])
    })

    it('still asks about a file that is its own command, with no folder', () => {
      write('src/commands/census.ts', 'export const x = 1\n')
      write('claude/skills/counter/SKILL.md', 'Run `canon census`.\n')

      expect(subjects('- `src/commands/census.ts`: sorts')).toEqual([
        'claude/skills/counter',
      ])
    })

    it('asks nothing about a new command under a file that is its own command', () => {
      write('src/commands/census.ts', 'export const x = 1\n')
      write('claude/skills/counter/SKILL.md', 'Run `canon census`.\n')

      expect(
        subjects('- `src/commands/census.ts`: a new `canon census history`'),
      ).toEqual([])
      expect(
        subjects('- `src/commands/census.ts`: a new `canon census`'),
      ).toEqual(['claude/skills/counter'])
    })

    it('still asks about a file with a folder and commands of its own', () => {
      write(file, "pr.command('lift')\npr.command('list')\n")

      expect(subjects(`- \`${file}\`: registers it`)).toEqual([file])
    })
  })
})
