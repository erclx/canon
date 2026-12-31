import { scenario } from '@/sandbox/scenario'

export default scenario({
  config: {
    SANDBOX_SKIP_AUTO_COMMIT: 'true',
    SANDBOX_INJECT_SEEDS: 'true',
  },
  arms: {
    'quick-lesson': (ctx) => {
      ctx.log.step('Scenario ready: a learner asking about one concept')
      ctx.log.info(
        'Context: a seeded project with no lessons yet, so both index files are missing',
      )
      ctx.log.info(
        'Action:  /canon:teach-craft teach me how a database index speeds up a lookup.',
      )
      ctx.log.info(
        '         The subject is databases and the concept is lookup-index.',
      )
      ctx.log.info(
        'Tools:   canon sandbox run allows no search by default, so drive it with',
      )
      ctx.log.info(
        '         CANON_SKILL_TEST_TOOLS=Bash,Read,Glob,Grep,Edit,Write,Skill,WebSearch,WebFetch',
      )
      ctx.log.info(
        'Expect:  declared in fixtures/claude/teach-craft/quick-lesson/expect.toml',
      )
      ctx.log.info(
        '         Check it with: canon sandbox check claude:teach-craft quick-lesson',
      )
      ctx.log.info(
        '         One markdown lesson under .canon/teach/01-databases/, listed in both',
      )
      ctx.log.info(
        '         indexes, with no quiz, board, course map, or learning record',
      )
    },
  },
})
