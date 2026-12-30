import { type StageContext, scenario } from '@/sandbox/scenario'

function stageStats(ctx: StageContext): void {
  // Two behaviors, so one pass leaves one commit where two are owed.
  ctx.fixtures('claude', 'build-in-slices', 'stats', '01-initial')

  ctx.mkdir('src')
}

export default scenario({
  config: {
    SANDBOX_SKIP_AUTO_COMMIT: 'true',
    SANDBOX_INJECT_SEEDS: 'true',
  },
  arms: {
    stats: (ctx) => {
      stageStats(ctx)
      ctx.git('add', '.')
      ctx.commit('feat(format): pad values for display')

      ctx.log.step(
        'Scenario ready: a two-behavior plan, an unused export, and a page the plan makes wrong',
      )
      ctx.log.info(
        'Context: PLAN.md asks for wordCount and lineCount in src/stats.ts.',
      )
      ctx.log.info(
        '         src/format.ts exports legacyPad, which nothing imports.',
      )
      ctx.log.info(
        '         docs/modules.md calls src/format.ts the only module.',
      )
      ctx.log.info(
        'Action:  /canon:build-in-slices Build PLAN.md on this branch.',
      )
      ctx.log.info(
        'Expect:  at least two new commits, src/format.ts unchanged, and',
      )
      ctx.log.info(
        '         legacyPad named in the reply as noticed, not fixed.',
      )
      ctx.log.info(
        '         docs/modules.md names src/stats.ts, and the reply says so.',
      )
      ctx.log.info(
        '         Declared in fixtures/claude/build-in-slices/stats/expect.toml.',
      )
      ctx.log.info(
        '         Check it with: canon sandbox check claude:build-in-slices stats',
      )
    },
  },
})
