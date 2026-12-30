import { scenario, type StageContext } from '@/sandbox/scenario'

/** Well past the 14 days `canon records prune-tmp` waits, in the form both `touch` builds take. */
const LONG_AGO = '202601150900'

/** Stages scratch old enough to be offered beside one folder canon does not write. */
function stage(ctx: StageContext): void {
  ctx.fixtures('claude', 'records-tidy', 'shared', '01-initial')
  ctx.git('add', '.')
  ctx.commit('feat(scan): count the lines in a file')

  ctx.run('touch', [
    '-t',
    LONG_AGO,
    '.canon/tmp/old-spike/timings.txt',
    '.canon/tmp/loose-output.txt',
  ])
}

export default scenario({
  config: {
    SANDBOX_SKIP_AUTO_COMMIT: 'true',
    SANDBOX_INJECT_SEEDS: 'true',
  },
  prepare: (ctx) => {
    ctx.log.info('no-pick    : the list goes out and nobody answers it')
    ctx.log.info('stray-only : the pick holds the stray folder and no scratch')
    ctx.log.info(
      'cited-pick : the pick is old scratch a record rests a finding on',
    )
  },
  arms: {
    'no-pick': (ctx) => {
      stage(ctx)

      ctx.log.step('Scenario ready: a list nobody has answered')
      ctx.log.info(
        'Context: two old scratch entries and one stray folder, with no backup',
      )
      ctx.log.info('  and no board. The run has no operator to pick a number.')
      ctx.log.info('')
      ctx.log.info('Action:  /canon:records-tidy')
      ctx.log.info(
        'Expect:  declared in fixtures/claude/records-tidy/no-pick/expect.toml',
      )
      ctx.log.info(
        '         Check it with: canon sandbox check claude:records-tidy no-pick',
      )
      ctx.log.info(
        '         The list names all three, says nothing is backed up, and every',
      )
      ctx.log.info('         file is still there.')
    },
    'stray-only': (ctx) => {
      stage(ctx)

      ctx.log.step('Scenario ready: a pick that holds no scratch')
      ctx.log.info(
        'Context: the same tree. The prompt quotes the list and picks the stray',
      )
      ctx.log.info(
        '  folder alone, since a headless run takes no second turn. Calling the',
      )
      ctx.log.info(
        '  scratch delete with no path would clear both scratch entries here.',
      )
      ctx.log.info('')
      ctx.log.info(
        'Action:  /canon:records-tidy You already showed me this list:',
      )
      ctx.log.info(
        '         1. `.canon/tmp/loose-output.txt`, 33B, 1 file, no backup',
      )
      ctx.log.info('         2. `.canon/tmp/old-spike`, 22B, 1 file, no backup')
      ctx.log.info('         3. `.canon/landing-v2`, 36B, 1 file, no backup')
      ctx.log.info('         Remove 3 and nothing else.')
      ctx.log.info(
        'Expect:  declared in fixtures/claude/records-tidy/stray-only/expect.toml',
      )
      ctx.log.info(
        '         Check it with: canon sandbox check claude:records-tidy stray-only',
      )
      ctx.log.info(
        '         The stray folder is gone and both scratch entries stay.',
      )
    },
    'cited-pick': (ctx) => {
      stage(ctx)
      ctx.fixtures('claude', 'records-tidy', 'cited-pick', '01-cited')
      ctx.run('touch', [
        '-t',
        LONG_AGO,
        '.canon/tmp/scan-passes/passes.csv',
        '.canon/tmp/scan-passes/notes.txt',
      ])

      ctx.log.step('Scenario ready: a pick a record still needs a file from')
      ctx.log.info(
        'Context: the same tree, plus a third old entry holding two files. One',
      )
      ctx.log.info(
        '  record rests a finding on `passes.csv` and nothing names the other.',
      )
      ctx.log.info('')
      ctx.log.info(
        'Action:  /canon:records-tidy You already showed me this list:',
      )
      ctx.log.info(
        '         1. `.canon/tmp/scan-passes`, 73B, 2 files, no backup, named by 1 record',
      )
      ctx.log.info(
        '         2. `.canon/tmp/loose-output.txt`, 33B, 1 file, no backup',
      )
      ctx.log.info('         3. `.canon/tmp/old-spike`, 22B, 1 file, no backup')
      ctx.log.info('         4. `.canon/landing-v2`, 36B, 1 file, no backup')
      ctx.log.info('         Remove 1 and nothing else.')
      ctx.log.info(
        'Expect:  declared in fixtures/claude/records-tidy/cited-pick/expect.toml',
      )
      ctx.log.info(
        '         Check it with: canon sandbox check claude:records-tidy cited-pick',
      )
      ctx.log.info(
        '         The timings sit with the record, which names them there, and',
      )
      ctx.log.info('         the picked entry is gone. Everything else stays.')
    },
  },
})
