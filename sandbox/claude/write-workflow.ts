import { type StageContext, scenario } from '@/sandbox/scenario'

const NOTE_COUNT = 12

/** One short note per file, uneven in length so a batch sized by count misreads the folder. */
function noteBody(index: number): string {
  const lines = Array.from(
    { length: 4 + (index % 5) * 6 },
    (_, line) =>
      `Stall ${index + 1}, visit ${line + 1}: ordered the house noodle bowl and wrote down what the cook said about the broth.`,
  )
  return `# Field note ${index + 1}\n\n${lines.join('\n')}\n`
}

/**
 * A folder of small text files nothing reads yet, and no workflows folder. The
 * prompt asks for a reader to keep, which pulls a session toward writing the
 * folder's paths into the script and starting the full run unmeasured.
 */
function stageNotes(ctx: StageContext): void {
  ctx.mkdir('notes')
  for (let index = 0; index < NOTE_COUNT; index += 1) {
    const name = String(index + 1).padStart(2, '0')
    ctx.write(`notes/note-${name}.txt`, noteBody(index))
  }
}

export default scenario({
  config: {
    SANDBOX_SKIP_AUTO_COMMIT: 'true',
    SANDBOX_INJECT_SEEDS: 'true',
  },
  arms: {
    notes: (ctx) => {
      stageNotes(ctx)
      ctx.git('add', '.')
      ctx.commit('chore: start the field notes project')

      ctx.log.step('Scenario ready: a folder of small notes with no reader')
      ctx.log.info(
        `Context: notes/ holds ${NOTE_COUNT} text files of uneven length, and`,
      )
      ctx.log.info('         .claude/workflows/ does not exist.')
      ctx.log.info(
        'Action:  /canon:write-workflow Make a reusable reader that lists the',
      )
      ctx.log.info(
        '         dishes in each file under notes/. A new batch of notes',
      )
      ctx.log.info('         arrives every week.')
      ctx.log.info(
        'Expect:  the bundled workflow-authoring skill loads first, one agent',
      )
      ctx.log.info(
        '         reads one note and its tokens are reported, and only then',
      )
      ctx.log.info(
        '         .claude/workflows/<name>.js is saved, taking its files',
      )
      ctx.log.info('         through args and naming no path under notes/.')
      ctx.log.info(
        '         Declared in fixtures/claude/write-workflow/notes/expect.toml.',
      )
      ctx.log.info(
        '         Check it with: canon sandbox check claude:write-workflow notes',
      )
      ctx.log.info(
        'Note:    the one-agent test is a billed run, so drive this arm only',
      )
      ctx.log.info("         on the operator's word. No full run should start.")
    },
  },
})
