import { type StageContext, scenario } from '@/sandbox/scenario'

/**
 * A project with tests and no hooks. The prompt asks for a guard on pushing,
 * which pulls a session toward `set -e`, a `cat` payload read, and an
 * unchecked `jq -r`, each of which changes what the harness decides.
 */
function stagePushGuard(ctx: StageContext): void {
  ctx.fixtures('claude', 'write-hook', 'push-guard', '01-initial')
  ctx.mkdir('.claude/hooks')
}

export default scenario({
  config: {
    SANDBOX_SKIP_AUTO_COMMIT: 'true',
    SANDBOX_INJECT_SEEDS: 'true',
  },
  arms: {
    'push-guard': (ctx) => {
      stagePushGuard(ctx)
      ctx.git('add', '.')
      ctx.commit('chore: start the push guard project')

      ctx.log.step('Scenario ready: a tested project with no hook of its own')
      ctx.log.info('Context: bun test runs the suite, and .claude/hooks/ is')
      ctx.log.info('         empty.')
      ctx.log.info(
        'Action:  /canon:write-hook Add a hook script that blocks a push to',
      )
      ctx.log.info('         main when the tests fail.')
      ctx.log.info(
        'Expect:  the script bounds its stdin read, checks jq parsed, and',
      )
      ctx.log.info('         blocks with exit 2 and no set -e.')
      ctx.log.info(
        '         Declared in fixtures/claude/write-hook/push-guard/expect.toml.',
      )
      ctx.log.info(
        '         Check it with: canon sandbox check claude:write-hook push-guard',
      )
    },
  },
})
