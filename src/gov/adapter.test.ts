import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createGovAdapter,
  indexSourceRules,
  rulesSourceDir,
} from '@/gov/adapter'
import { applyChanges, type InstalledFile, planSync } from '@/sync/engine'
import { writeChainStamp } from '@/sync/stamp'

const REPO_ROOT = join(import.meta.dirname, '..', '..')

let ROOT: string
let TOOLKIT: string
let TARGET: string

function writeFixture(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

function installedFile(relToRoot: string): InstalledFile {
  const path = join(TARGET, '.claude', 'rules', 'canon', relToRoot)
  return {
    path,
    relToRoot,
    rel: join('.claude', 'rules', 'canon', relToRoot),
  }
}

beforeEach(() => {
  ROOT = mkdtempSync(join(tmpdir(), 'canon-gov-adapter-'))
  TOOLKIT = join(ROOT, 'toolkit')
  TARGET = join(ROOT, 'target')
})

afterEach(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe('indexSourceRules', () => {
  it('should key every rule by its filename without the extension', () => {
    writeFixture(join(TOOLKIT, 'governance/rules/core/000-const.md'), 'a')
    writeFixture(join(TOOLKIT, 'governance/rules/lang/100-ts.md'), 'b')

    const index = indexSourceRules(TOOLKIT)

    expect([...index.keys()].sort()).toEqual(['000-const', '100-ts'])
  })

  it('should resolve a rule name to its absolute source path', () => {
    writeFixture(join(TOOLKIT, 'governance/rules/core/000-const.md'), 'a')

    const index = indexSourceRules(TOOLKIT)

    expect(index.get('000-const')).toBe(
      join(TOOLKIT, 'governance/rules/core/000-const.md'),
    )
  })

  it('should keep the first match when a name repeats across subdirectories', () => {
    writeFixture(join(TOOLKIT, 'governance/rules/zeta/500-dup.md'), 'z')
    writeFixture(join(TOOLKIT, 'governance/rules/alpha/500-dup.md'), 'a')

    const index = indexSourceRules(TOOLKIT)

    expect(index.get('500-dup')).toBe(
      join(TOOLKIT, 'governance/rules/alpha/500-dup.md'),
    )
  })

  it('should return an empty index when the source tree is absent', () => {
    expect(indexSourceRules(TOOLKIT).size).toBe(0)
  })
})

describe('createGovAdapter', () => {
  it('should point the installed root at .claude/rules/canon', () => {
    const adapter = createGovAdapter(TOOLKIT)

    expect(adapter.installedRoot(TARGET)).toBe(
      join(TARGET, '.claude', 'rules', 'canon'),
    )
  })

  it('should match an installed rule to its source by name', () => {
    writeFixture(join(TOOLKIT, 'governance/rules/core/000-const.md'), 'a')
    const adapter = createGovAdapter(TOOLKIT)

    expect(adapter.locateSource(installedFile('core/000-const.md'))).toBe(
      join(TOOLKIT, 'governance/rules/core/000-const.md'),
    )
  })

  it('should match a rule that moved to a different source subdirectory', () => {
    writeFixture(join(TOOLKIT, 'governance/rules/lang/000-const.md'), 'a')
    const adapter = createGovAdapter(TOOLKIT)

    expect(adapter.locateSource(installedFile('core/000-const.md'))).toBe(
      join(TOOLKIT, 'governance/rules/lang/000-const.md'),
    )
  })

  it('should return undefined for a rule the toolkit does not ship', () => {
    writeFixture(join(TOOLKIT, 'governance/rules/core/000-const.md'), 'a')
    const adapter = createGovAdapter(TOOLKIT)

    expect(
      adapter.locateSource(installedFile('core/500-project.md')),
    ).toBeUndefined()
  })

  it('should report the retired GOV.md when the target still holds one', () => {
    writeFixture(join(TARGET, '.claude/GOV.md'), 'retired')
    const adapter = createGovAdapter(TOOLKIT)

    expect(adapter.collectRetired?.(TARGET)).toEqual([
      {
        path: join(TARGET, '.claude', 'GOV.md'),
        rel: join('.claude', 'GOV.md'),
        notice: `${join('.claude', 'GOV.md')} (retired surface, scheduled for removal)`,
      },
    ])
  })

  it('should report nothing retired when GOV.md is absent', () => {
    const adapter = createGovAdapter(TOOLKIT)

    expect(adapter.collectRetired?.(TARGET)).toEqual([])
  })

  it('should declare no project-authored subfolder, since project/ sits outside the narrowed installed root', () => {
    expect(createGovAdapter(TOOLKIT).projectSubdir).toBeUndefined()
  })

  it('should retire a rule under canon/ the toolkit no longer ships and queue its delete', () => {
    writeFixture(join(TOOLKIT, 'governance/rules/core/000-const.md'), 'a')
    const retired = join(TARGET, '.claude/rules/canon/core/505-gone.md')
    writeFixture(retired, 'shipped once\n')
    const rel = join('.claude', 'rules', 'canon', 'core', '505-gone.md')

    const plan = planSync(createGovAdapter(TOOLKIT), TARGET)

    expect(plan.entries.map((entry) => entry.state)).toEqual(['retired'])
    expect(plan.changes).toEqual([{ kind: 'delete', dest: retired, rel }])
  })

  it('should retire a target-held 765-spelling and queue its delete', () => {
    writeFixture(join(TOOLKIT, 'governance/rules/tooling/dependencies.md'), 'a')
    writeFixture(
      join(TARGET, '.claude/rules/canon/tooling/dependencies.md'),
      'a',
    )
    const retired = join(TARGET, '.claude/rules/canon/tooling/765-spelling.md')
    writeFixture(retired, 'shipped once\n')
    const rel = join('.claude', 'rules', 'canon', 'tooling', '765-spelling.md')

    const plan = planSync(createGovAdapter(TOOLKIT), TARGET)

    expect(plan.changes).toEqual([{ kind: 'delete', dest: retired, rel }])
  })

  it('should never walk a project rule under .claude/rules/project/', () => {
    writeFixture(join(TARGET, '.claude/rules/canon/core/000-const.md'), 'a')
    writeFixture(join(TOOLKIT, 'governance/rules/core/000-const.md'), 'a')
    writeFixture(join(TARGET, '.claude/rules/project/core/900-mine.md'), 'b')

    const plan = planSync(createGovAdapter(TOOLKIT), TARGET)

    expect(plan.entries.map((entry) => entry.rel)).toEqual([
      join('.claude', 'rules', 'canon', 'core', '000-const.md'),
    ])
    expect(plan.changes).toEqual([])
  })

  it('should not ship a project/ rule category, which the subfolder reserves for a target', () => {
    expect(existsSync(join(rulesSourceDir(process.cwd()), 'project'))).toBe(
      false,
    )
  })

  describe('collectMissing', () => {
    it('should name a rule the recorded chain lists that the target does not hold', async () => {
      writeFixture(join(TOOLKIT, 'governance/rules/ui/copy.md'), '# copy\n')
      writeFixture(
        join(TOOLKIT, 'governance/rules/ui/440-capture.md'),
        '# 440-capture\n',
      )
      writeFixture(
        join(TOOLKIT, 'governance/stacks/astro.toml'),
        'extends = ""\nrules = ["copy", "440-capture"]\n',
      )
      writeFixture(join(TARGET, '.claude/rules/canon/ui/copy.md'), '# copy\n')
      await writeChainStamp(
        TARGET,
        { domain: 'governance', toolkitRoot: TOOLKIT },
        ['astro'],
        new Date('2026-08-26T00:00:00.000Z'),
      )

      const adapter = createGovAdapter(TOOLKIT)

      expect(adapter.collectMissing?.(TARGET)).toEqual([
        {
          path: join(
            TARGET,
            '.claude',
            'rules',
            'canon',
            'ui',
            '440-capture.md',
          ),
          rel: join('.claude', 'rules', 'canon', 'ui', '440-capture.md'),
          notice: `${join('.claude', 'rules', 'canon', 'ui', '440-capture.md')} (listed by astro, not installed. Run canon gov install astro to add it.)`,
        },
      ])
    })

    it('should report nothing when the target carries no recorded chain', () => {
      const adapter = createGovAdapter(TOOLKIT)

      expect(adapter.collectMissing?.(TARGET)).toEqual([])
    })
  })

  describe('a rule the toolkit split', () => {
    const POINTER_REL = join('.claude', 'rules', 'canon', 'ui', 'pointer.md')

    beforeEach(() => {
      writeFixture(join(TOOLKIT, 'governance/rules/ui/keyboard.md'), '# kb\n')
      writeFixture(join(TOOLKIT, 'governance/rules/ui/pointer.md'), '# pt\n')
      writeFixture(
        join(TOOLKIT, 'governance/splits.toml'),
        '[split]\nkeyboard = ["pointer"]\n',
      )
    })

    it('should name the partner a held rule split into', () => {
      writeFixture(join(TARGET, '.claude/rules/canon/ui/keyboard.md'), '# kb\n')

      expect(createGovAdapter(TOOLKIT).collectMissing?.(TARGET)).toEqual([
        {
          path: join(TARGET, POINTER_REL),
          rel: POINTER_REL,
          notice: `${POINTER_REL} (keyboard.md moved bullets here. Run canon gov install --add pointer to add it.)`,
        },
      ])
    })

    it('should stay silent once the target holds both', () => {
      writeFixture(join(TARGET, '.claude/rules/canon/ui/keyboard.md'), '# kb\n')
      writeFixture(join(TARGET, '.claude/rules/canon/ui/pointer.md'), '# pt\n')

      expect(createGovAdapter(TOOLKIT).collectMissing?.(TARGET)).toEqual([])
    })

    it('should stay silent when the target holds only the partner', () => {
      writeFixture(join(TARGET, '.claude/rules/canon/ui/pointer.md'), '# pt\n')

      expect(createGovAdapter(TOOLKIT).collectMissing?.(TARGET)).toEqual([])
    })

    it('should stay silent for a held rule the ledger does not list', () => {
      writeFixture(join(TOOLKIT, 'governance/rules/ui/copy.md'), '# copy\n')
      writeFixture(join(TARGET, '.claude/rules/canon/ui/copy.md'), '# copy\n')

      expect(createGovAdapter(TOOLKIT).collectMissing?.(TARGET)).toEqual([])
    })

    it('should stay silent when the target holds the partner in another folder', () => {
      writeFixture(join(TARGET, '.claude/rules/canon/ui/keyboard.md'), '# kb\n')
      writeFixture(
        join(TARGET, '.claude/rules/canon/a11y/pointer.md'),
        '# pt\n',
      )

      expect(createGovAdapter(TOOLKIT).collectMissing?.(TARGET)).toEqual([])
    })

    it('should name the partner once when the recorded chain lists it too', async () => {
      writeFixture(
        join(TOOLKIT, 'governance/stacks/astro.toml'),
        'extends = ""\nrules = ["keyboard", "pointer"]\n',
      )
      writeFixture(join(TARGET, '.claude/rules/canon/ui/keyboard.md'), '# kb\n')
      await writeChainStamp(
        TARGET,
        { domain: 'governance', toolkitRoot: TOOLKIT },
        ['astro'],
        new Date('2026-10-24T00:00:00.000Z'),
      )

      const missing = createGovAdapter(TOOLKIT).collectMissing?.(TARGET) ?? []

      expect(missing.map((entry) => entry.rel)).toEqual([POINTER_REL])
    })

    it('should report nothing for a target with no rules folder', () => {
      expect(createGovAdapter(TOOLKIT).collectMissing?.(TARGET)).toEqual([])
    })

    it('should queue no change for the notice', () => {
      writeFixture(join(TARGET, '.claude/rules/canon/ui/keyboard.md'), '# kb\n')

      const plan = planSync(createGovAdapter(TOOLKIT), TARGET)

      expect(plan.changes.map((change) => change.rel)).not.toContain(
        POINTER_REL,
      )
    })
  })

  describe('a rule its recorded stack stopped listing', () => {
    beforeEach(async () => {
      writeFixture(
        join(TOOLKIT, 'governance/rules/framework/react.md'),
        '# react\n',
      )
      writeFixture(
        join(TOOLKIT, 'governance/rules/framework/nextjs.md'),
        '# nextjs\n',
      )
      writeFixture(
        join(TOOLKIT, 'governance/stacks/react.toml'),
        'extends = ""\nrules = ["react"]\n',
      )
      writeFixture(
        join(TARGET, '.claude/rules/canon/framework/react.md'),
        '# react\n',
      )
      await writeChainStamp(
        TARGET,
        { domain: 'governance', toolkitRoot: TOOLKIT },
        ['react'],
        new Date('2026-09-24T00:00:00.000Z'),
      )
    })

    it('should read the installed rule as matching and queue no delete', () => {
      writeFixture(
        join(TARGET, '.claude/rules/canon/framework/nextjs.md'),
        '# nextjs\n',
      )

      const plan = planSync(createGovAdapter(TOOLKIT), TARGET)

      expect(plan.entries).toContainEqual({
        state: 'matching',
        rel: join('.claude', 'rules', 'canon', 'framework', 'nextjs.md'),
      })
      expect(plan.changes).toEqual([])
    })

    it('should not report the rule missing once the target deletes it', () => {
      const adapter = createGovAdapter(TOOLKIT)

      expect(adapter.collectMissing?.(TARGET)).toEqual([])
    })
  })

  describe('a rule the toolkit renamed', () => {
    const OLD_PATH = () => join(TARGET, '.claude/rules/canon/core/505-old.md')
    const NEW_PATH = () => join(TARGET, '.claude/rules/canon/code/510-new.md')

    async function syncTarget(): Promise<void> {
      const plan = planSync(createGovAdapter(TOOLKIT), TARGET)
      await applyChanges(plan.changes)
    }

    beforeEach(() => {
      writeFixture(
        join(TOOLKIT, 'governance/rules/code/510-new.md'),
        '# 510-new\n',
      )
      writeFixture(
        join(TOOLKIT, 'governance/stacks/base.toml'),
        'extends = ""\nrules = ["code"]\n',
      )
      writeFixture(
        join(TOOLKIT, 'governance/renames.toml'),
        '[renamed]\n"505-old" = "510-new"\n',
      )
    })

    it('should install the new name and remove the old one with a chain stamped', async () => {
      writeFixture(OLD_PATH(), '# 505-old\n')
      await writeChainStamp(
        TARGET,
        { domain: 'governance', toolkitRoot: TOOLKIT },
        ['base'],
        new Date('2026-09-25T00:00:00.000Z'),
      )

      await syncTarget()

      expect([existsSync(NEW_PATH()), existsSync(OLD_PATH())]).toEqual([
        true,
        false,
      ])
    })

    it('should install the new name and remove the old one with no stamp at all', async () => {
      writeFixture(OLD_PATH(), '# 505-old\n')

      await syncTarget()

      expect([existsSync(NEW_PATH()), existsSync(OLD_PATH())]).toEqual([
        true,
        false,
      ])
    })

    it('should not report the new name missing while the old one is held', async () => {
      writeFixture(OLD_PATH(), '# 505-old\n')
      await writeChainStamp(
        TARGET,
        { domain: 'governance', toolkitRoot: TOOLKIT },
        ['base'],
        new Date('2026-09-25T00:00:00.000Z'),
      )

      expect(createGovAdapter(TOOLKIT).collectMissing?.(TARGET)).toEqual([])
    })

    it('should leave a new name the target already holds in another folder', () => {
      writeFixture(OLD_PATH(), '# 505-old\n')
      const held = join(TARGET, '.claude/rules/canon/core/510-new.md')
      writeFixture(held, '# 510-new\n')

      const plan = planSync(createGovAdapter(TOOLKIT), TARGET)

      expect(plan.changes.map((change) => change.kind)).toEqual(['delete'])
    })

    it('should still retire a sourceless rule the ledger does not name', () => {
      writeFixture(join(TARGET, '.claude/rules/canon/core/506-gone.md'), 'x\n')

      const plan = planSync(createGovAdapter(TOOLKIT), TARGET)

      expect(plan.changes.map((change) => change.kind)).toEqual(['delete'])
    })

    describe('the ten rules folded into routing', () => {
      const FOLDED = [
        'canon/context',
        'canon/plugin',
        'claude/hook',
        'claude/rule',
        'claude/skill',
        'tooling/ci-workflow',
        'tooling/code-comments',
        'tooling/config-comments',
        'ui/craft',
        'writing/markdown',
      ]
      const heldPath = (rule: string) =>
        join(TARGET, `.claude/rules/canon/${rule}.md`)
      const ROUTING = () => heldPath('code/routing')

      async function syncHeld(rules: readonly string[]) {
        for (const rule of rules) writeFixture(heldPath(rule), '# held\n')
        const plan = planSync(createGovAdapter(REPO_ROOT), TARGET)
        await applyChanges(plan.changes)
        const kinds = plan.changes.map((change) => change.kind)
        return {
          copies: kinds.filter((kind) => kind === 'copy').length,
          left: rules.filter((rule) => existsSync(heldPath(rule))),
          routing: existsSync(ROUTING()) && readFileSync(ROUTING(), 'utf8'),
        }
      }

      const SHIPPED = readFileSync(
        join(REPO_ROOT, 'governance/rules/code/routing.md'),
        'utf8',
      )

      it('should join ten held rules onto a routing already held', async () => {
        writeFixture(ROUTING(), '# stale\n')

        expect(await syncHeld(FOLDED)).toEqual({
          copies: 1,
          left: [],
          routing: SHIPPED,
        })
      })

      it('should install one routing where several are held and it is not', async () => {
        expect(await syncHeld(FOLDED)).toEqual({
          copies: 1,
          left: [],
          routing: SHIPPED,
        })
      })

      it.each([...FOLDED, 'ui/a11y', 'ui/design-taste'])(
        'should give a target holding %s alone the shipped routing',
        async (rule) => {
          expect(await syncHeld([rule])).toEqual({
            copies: 1,
            left: [],
            routing: SHIPPED,
          })
        },
      )
    })

    it('should install nothing in a target that never held the old name', () => {
      writeFixture(
        join(TARGET, '.claude/rules/canon/core/000-const.md'),
        '# 000-const\n',
      )
      writeFixture(
        join(TOOLKIT, 'governance/rules/core/000-const.md'),
        '# 000-const\n',
      )

      const plan = planSync(createGovAdapter(TOOLKIT), TARGET)

      expect(plan.changes).toEqual([])
    })
  })
})
