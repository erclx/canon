import { execaSync } from 'execa'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gitEnv } from '@/git/env'
import { checkStaged, type StagedCheck } from '@/hooks/pre-commit'

const RULE = '.claude/rules/project/ui/forms.md'
const SKILL = '.claude/skills/ship-it/SKILL.md'

let root: string

function git(...args: string[]): void {
  execaSync('git', args, { cwd: root, env: gitEnv(), extendEnv: false })
}

function put(path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

function stage(path: string, text: string): void {
  put(path, text)
  git('add', '--', path)
}

function commit(path: string, text: string): void {
  stage(path, text)
  git('commit', '-m', 'base')
}

/** A rule body of exactly `count` words, heading included. */
function words(count: number): string {
  return `# Forms\n\n${'word '.repeat(count - 2).trim()}\n`
}

function bullet(chars: number, letter = 'a'): string {
  return `- ${letter.repeat(chars)}\n`
}

function skill(name: string, description: string): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n# Ship\n`
}

function limits(check: StagedCheck): string[] {
  if ('reason' in check) return [check.reason]
  return check.refused.flatMap((file) =>
    file.findings.map((finding) => `${file.file} ${finding.limit}`),
  )
}

beforeEach(() => {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_')) vi.stubEnv(key, undefined)
  }
  root = realpathSync(mkdtempSync(join(tmpdir(), 'canon-pre-commit-')))
  git('init', '--initial-branch=main')
  git('config', 'user.name', 'canon-test')
  git('config', 'user.email', 'canon-test@example.com')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'core.hooksPath', '/dev/null')
  commit('README.md', 'hello\n')
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

describe('checkStaged on a rule', () => {
  it('should refuse an edit past the word limit, naming the file, the limit, and the skill', async () => {
    commit(RULE, words(290))
    stage(RULE, words(301))

    const check = await checkStaged(root)

    expect(check).toMatchObject({
      ok: false,
      refused: [
        {
          file: RULE,
          skill: 'canon:write-rule',
          findings: [{ limit: 'words', count: 301, max: 300 }],
        },
      ],
    })
    expect(check.message).toContain(RULE)
    expect(check.message).toContain('300')
    expect(check.message).toContain('canon:write-rule')
  })

  it('should pass a rule sitting on the word limit', async () => {
    stage(RULE, words(300))

    expect(await checkStaged(root)).toEqual({ ok: true, refused: [] })
  })

  it('should judge a rule HEAD does not hold on its own', async () => {
    stage(RULE, words(301))

    expect(limits(await checkStaged(root))).toEqual([`${RULE} words`])
  })

  it('should pass a rule already past a limit and no worse', async () => {
    commit(RULE, words(320))
    stage(RULE, words(320).replace('word', 'term'))

    expect(limits(await checkStaged(root))).toEqual([])
  })

  it('should refuse a rule already past a limit that grows', async () => {
    commit(RULE, words(320))
    stage(RULE, words(321))

    expect(limits(await checkStaged(root))).toEqual([`${RULE} words`])
  })

  it('should name the line of a new long bullet and leave the old one out', async () => {
    commit(RULE, `# Forms\n\n${bullet(250)}`)
    stage(RULE, `# Forms\n\n${bullet(210, 'b')}${bullet(250)}`)

    const check = await checkStaged(root)

    expect(check).toMatchObject({
      refused: [{ findings: [{ limit: 'chars', count: 210, line: 3 }] }],
    })
    expect('refused' in check && check.refused[0]?.findings).toHaveLength(1)
  })

  it('should pass a long bullet that moved or got shorter', async () => {
    commit(RULE, `# Forms\n\n${bullet(250)}${bullet(230, 'b')}`)
    stage(RULE, `# Forms\n\n${bullet(210, 'b')}${bullet(250)}`)

    expect(limits(await checkStaged(root))).toEqual([])
  })

  it('should refuse a bad staged copy whose fix was left unstaged', async () => {
    stage(RULE, words(301))
    put(RULE, words(10))

    expect(limits(await checkStaged(root))).toEqual([`${RULE} words`])
  })

  it('should pass a good staged copy beside a bad unstaged edit', async () => {
    stage(RULE, words(10))
    put(RULE, words(301))

    expect(limits(await checkStaged(root))).toEqual([])
  })

  it('should never judge a synced rule', async () => {
    stage('.claude/rules/canon/code/testing.md', words(400))

    expect(limits(await checkStaged(root))).toEqual([])
  })

  it('should judge an authored rule and its directive cap in a canon checkout', async () => {
    const pointer = '- Load the `canon:code-craft` skill first.\n'
    stage(
      'governance/rules/code/routing.md',
      `# Routing\n\n${pointer}${'- One.\n'.repeat(4)}`,
    )

    expect(limits(await checkStaged(root))).toEqual([
      'governance/rules/code/routing.md directives',
    ])
  })
})

describe('checkStaged on a skill', () => {
  it('should refuse a name that does not match its folder', async () => {
    stage(SKILL, skill('ship', 'Ships it.'))

    const check = await checkStaged(root)

    expect(limits(check)).toEqual([`${SKILL} name`])
    expect(check.message).toContain('canon:write-skill')
  })

  it('should refuse a description past its limit', async () => {
    stage(SKILL, skill('ship-it', 'a'.repeat(1025)))

    expect(limits(await checkStaged(root))).toEqual([`${SKILL} description`])
  })

  it('should pass a description on its limit', async () => {
    stage(SKILL, skill('ship-it', 'a'.repeat(1024)))

    expect(limits(await checkStaged(root))).toEqual([])
  })

  it('should refuse a skill losing its description', async () => {
    commit(SKILL, skill('ship-it', 'a'.repeat(1100)))
    stage(SKILL, skill('ship-it', ''))

    expect(limits(await checkStaged(root))).toEqual([
      `${SKILL} missing-description`,
    ])
  })

  it('should name frontmatter that does not parse rather than its fields', async () => {
    stage(SKILL, skill('ship-it', 'Ships it. Not: this'))

    expect(limits(await checkStaged(root))).toEqual([`${SKILL} frontmatter`])
  })

  it('should pass a skill that already declared no name', async () => {
    commit(SKILL, '---\ndescription: Ships it.\n---\n\n# Ship\n')
    stage(SKILL, '---\ndescription: Ships it.\n---\n\n# Ship it\n')

    expect(limits(await checkStaged(root))).toEqual([])
  })

  it('should refuse a nameless skill gaining a name that misses its folder', async () => {
    commit(SKILL, '---\ndescription: Ships it.\n---\n\n# Ship\n')
    stage(SKILL, skill('wrong', 'Ships it.'))

    expect(limits(await checkStaged(root))).toEqual([`${SKILL} name`])
  })

  it('should leave a reference file and a symlinked skill alone', async () => {
    stage('.claude/skills/ship-it/references/a.md', words(900))
    symlinkSync('references/a.md', join(root, SKILL))
    git('add', '--', SKILL)

    expect(limits(await checkStaged(root))).toEqual([])
  })
})

describe('checkStaged on the staged list', () => {
  it('should pass a commit staging no rule or skill', async () => {
    stage('README.md', words(900))

    expect(await checkStaged(root)).toEqual({ ok: true, refused: [] })
  })

  it('should pass a deleted rule', async () => {
    commit(RULE, words(320))
    git('rm', '--', RULE)

    expect(limits(await checkStaged(root))).toEqual([])
  })

  it('should hold a renamed rule to the copy it was renamed from', async () => {
    commit(RULE, words(320))
    renameSync(join(root, RULE), join(root, '.claude/rules/project/ui/new.md'))
    git('add', '--all')

    expect(limits(await checkStaged(root))).toEqual([])
  })

  it('should judge a document moved into the rules on its own', async () => {
    commit('docs/forms.md', words(320))
    mkdirSync(dirname(join(root, RULE)), { recursive: true })
    git('mv', 'docs/forms.md', RULE)

    expect(limits(await checkStaged(root))).toEqual([`${RULE} words`])
  })

  it('should refuse a skill folder renamed without its name', async () => {
    commit(SKILL, skill('ship-it', 'Ships it.'))
    git('mv', '.claude/skills/ship-it', '.claude/skills/send-it')

    expect(limits(await checkStaged(root))).toEqual([
      '.claude/skills/send-it/SKILL.md name',
    ])
  })

  it('should read a file name holding a space and a non-ASCII letter', async () => {
    const path = '.claude/rules/project/ui/mise en forme é.md'
    stage(path, words(301))

    expect(limits(await checkStaged(root))).toEqual([`${path} words`])
  })

  it('should read the temporary index a pathspec commit hands the hook', async () => {
    stage(RULE, words(301))
    const index = join(root, '.git/next-index')
    execaSync('git', ['read-tree', 'HEAD'], {
      cwd: root,
      env: { ...gitEnv(), GIT_INDEX_FILE: index },
      extendEnv: false,
    })
    vi.stubEnv('GIT_INDEX_FILE', index)

    expect(limits(await checkStaged(root))).toEqual([])
  })

  it('should judge the first commit of a repository', async () => {
    git('update-ref', '-d', 'HEAD')
    stage(RULE, words(301))

    expect(limits(await checkStaged(root))).toEqual([`${RULE} words`])
  })

  it('should say nothing was checked when git cannot read the repository', async () => {
    rmSync(join(root, '.git'), { recursive: true })

    const check = await checkStaged(root)

    expect(check).toMatchObject({ reason: 'unreadable' })
    expect(check.message).toContain('Nothing was checked')
  })
})

describe('checkStaged while git replays a commit', () => {
  it.each([
    ['merge', 'MERGE_HEAD'],
    ['cherry-pick', 'CHERRY_PICK_HEAD'],
    ['revert', 'REVERT_HEAD'],
    ['rebase', 'rebase-merge/head-name'],
    ['rebase', 'rebase-apply/head-name'],
  ])('should skip a %s marked by %s', async (operation, marker) => {
    stage(RULE, words(301))
    put(join('.git', marker), 'x\n')

    expect(await checkStaged(root)).toEqual({
      ok: true,
      refused: [],
      skipped: operation,
    })
  })

  it('should read the marker of a linked worktree and not the main one', async () => {
    const linked = join(root, 'linked')
    git('worktree', 'add', linked, '-b', 'side')
    put(join('.git', 'MERGE_HEAD'), 'x\n')
    put(join('linked', RULE), words(301))
    execaSync('git', ['add', '--all'], {
      cwd: linked,
      env: gitEnv(),
      extendEnv: false,
    })

    expect(limits(await checkStaged(linked))).toEqual([`${RULE} words`])
  })
})

describe('canon hooks pre-commit', () => {
  function run(): { code: number; stdout: string; stderr: string } {
    const result = execaSync(
      'bun',
      [join(import.meta.dirname, '../cli.ts'), 'hooks', 'pre-commit', '--json'],
      { cwd: root, env: gitEnv(), extendEnv: false, reject: false },
    )
    return {
      code: result.exitCode ?? -1,
      stdout: result.stdout,
      stderr: result.stderr,
    }
  }

  it('should exit 0 and stay quiet when nothing staged got worse', () => {
    stage(RULE, words(10))

    expect(run()).toEqual({
      code: 0,
      stdout: '{"ok":true,"refused":[]}',
      stderr: '',
    })
  })

  it('should exit 2 with the refusal on stderr', () => {
    stage(RULE, words(301))

    const { code, stdout, stderr } = run()

    expect({ code, ok: JSON.parse(stdout).ok }).toEqual({ code: 2, ok: false })
    expect(stderr).toContain(RULE)
  })

  it('should exit 1 when git cannot read the repository', () => {
    rmSync(join(root, '.git'), { recursive: true })

    const { code, stderr } = run()

    expect(code).toBe(1)
    expect(stderr).toContain('Nothing was checked')
  })
})
