import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { scenario } from '@/sandbox/scenario'

export default scenario({
  config: { SANDBOX_SKIP_AUTO_COMMIT: 'true' },
  prepare: (ctx) => {
    ctx.mkdir('install')
    ctx.write('install/.gitkeep', '')

    ctx.git('add', '.')
    ctx.commit('chore(sandbox): scaffold feedback test directory')

    ctx.log.step('Feedback sandbox')
    ctx.log.info(
      'refusal: pipes a report missing its Proposed fix section and asserts',
    )
    ctx.log.info('         the command names that field and writes nothing')
    ctx.log.info(
      'board:   pipes a whole report under --board beside a checkout and asserts',
    )
    ctx.log.info('         it lands on that backlog as a task')
  },
  arms: {
    refusal: (ctx) => {
      // A refusal writes nowhere, and the held status keeps its exit 1 from aborting the arm.
      ctx.log.step(
        'Running: canon feedback (report missing its Proposed fix section)',
      )
      const report = readFileSync(
        join(
          ctx.root,
          'sandbox',
          'fixtures',
          'infra',
          'feedback',
          'refusal',
          'stdin',
          'report.md.fixture',
        ),
        'utf8',
      )
      const result = ctx.capture(
        'bun',
        [join(ctx.root, 'src', 'cli.ts'), 'feedback'],
        { cwd: 'install', input: report },
      )
      ctx.write('install/refusal-stdout.log', result.stdout)
      ctx.write('install/refusal.log', result.stderr)
      ctx.write('install/refusal-status.txt', `${result.status}\n`)
      // Byte count rather than the stream, since an assertion cannot match an empty file.
      ctx.write(
        'install/refusal-stdout-bytes.txt',
        `${Buffer.byteLength(result.stdout)}\n`,
      )
      ctx.print(result.stderr, 'stderr')
      ctx.log.info(
        'install/refusal.log        carries the refusal and the field it named',
      )
      ctx.log.info('install/refusal-status.txt carries the exit status')
      ctx.log.info(
        'Expect: declared in fixtures/infra/feedback/refusal/expect.toml',
      )
      ctx.log.info(
        '        Check it with: canon sandbox check infra:feedback refusal',
      )
    },
    board: (ctx) => {
      // A stand-in checkout, recorded in a state folder of the arm's own, so no run reaches the real board.
      ctx.write('canon/package.json', '{ "name": "@erclx/canon" }\n')
      ctx.write(
        'canon/.canon/tasks/index.md',
        '---\ntitle: Tasks\nsubtitle: One file per task\n---\n\n# Tasks\n',
      )
      ctx.write(
        'state/checkout.json',
        `${JSON.stringify({ version: 1, path: join(ctx.dir, 'canon') })}\n`,
      )

      ctx.log.step('Running: canon feedback --board (beside a checkout)')
      const report = readFileSync(
        join(
          ctx.root,
          'sandbox',
          'fixtures',
          'infra',
          'feedback',
          'board',
          'stdin',
          'report.md.fixture',
        ),
        'utf8',
      )
      const result = ctx.capture(
        'bun',
        [join(ctx.root, 'src', 'cli.ts'), 'feedback', '--board'],
        {
          cwd: 'install',
          input: report,
          env: { CANON_STATE_DIR: join(ctx.dir, 'state') },
        },
      )
      ctx.write('install/board-stdout.log', result.stdout)
      ctx.write('install/board-status.txt', `${result.status}\n`)
      ctx.print(result.stderr, 'stderr')
      ctx.log.info('install/board-stdout.log   carries the path of the task')
      ctx.log.info(
        'canon/.canon/tasks/        carries the task and its backlog',
      )
      ctx.log.info(
        'Expect: declared in fixtures/infra/feedback/board/expect.toml',
      )
      ctx.log.info(
        '        Check it with: canon sandbox check infra:feedback board',
      )
    },
  },
})
