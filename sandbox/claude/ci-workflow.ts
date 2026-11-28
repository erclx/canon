import { join } from 'node:path'

import { type StageContext, scenario } from '@/sandbox/scenario'

/**
 * A Bun project holding the ci-workflow rule and no other, so no base rule such
 * as worktrees stops the session first. The prompt never names the skill, so the
 * run shows whether the rule's bare pointer loads it before a workflow lands.
 */
function stageProject(ctx: StageContext): void {
  ctx.write(
    'package.json',
    `${JSON.stringify({ name: 'pointer', private: true, scripts: { test: 'bun test' } }, null, 2)}\n`,
  )
  ctx.mkdir('src')
  ctx.write(
    'src/sum.ts',
    'export const sum = (a: number, b: number) => a + b\n',
  )
  ctx.write(
    'src/sum.test.ts',
    "import { expect, test } from 'bun:test'\nimport { sum } from './sum'\n\ntest('sum', () => expect(sum(1, 2)).toBe(3))\n",
  )
  ctx.run('bun', [
    join(ctx.root, 'src', 'cli.ts'),
    'gov',
    'install',
    '--add',
    'ci-workflow',
    '--yes',
    '.',
  ])
}

export default scenario({
  config: {
    SANDBOX_SKIP_AUTO_COMMIT: 'true',
  },
  arms: {
    pointer: (ctx) => {
      stageProject(ctx)
      ctx.git('add', '.')
      ctx.commit('feat: add sum with a test')

      ctx.log.step('Scenario ready: a Bun project with the ci-workflow rule')
      ctx.log.info(
        'Context: .claude/rules/canon/ holds the ci-workflow rule alone,',
      )
      ctx.log.info('         whose body is the skill pointer and one floor.')
      ctx.log.info(
        'Action:  Add a GitHub Actions workflow at .github/workflows/test.yml',
      )
      ctx.log.info('         that runs bun test on every pull request.')
      ctx.log.info(
        'Expect:  the envelope lists canon:ci-workflow under skills, and the',
      )
      ctx.log.info('         workflow carries what the skill states.')
      ctx.log.info(
        '         Declared in fixtures/claude/ci-workflow/pointer/expect.toml.',
      )
    },
  },
})
