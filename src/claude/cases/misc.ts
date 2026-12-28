import type { SkillCase } from '@/claude/skills-rank'

/** Skills that share no prefix with any other domain file here. */
export const MISC_CASES: readonly SkillCase[] = [
  {
    prompt:
      'Bundle up every open call that only I can make and ask me all at once.',
    expect: 'decision-escalate',
  },
  {
    prompt: 'What do you need me to decide before you keep going?',
    expect: 'decision-escalate',
  },
  {
    prompt:
      'Poke holes in this plan before we build it. Is the problem even real?',
    expect: 'proposal-critique',
  },
  {
    prompt:
      'CI keeps failing on the install step and the plan is to add a retry. Is the cause actually ours, and is this fix worth it?',
    expect: 'proposal-critique',
  },
  {
    prompt:
      'Show me a few different treatments for this callout so I can pick one by looking.',
    expect: 'design-pick',
  },
  {
    prompt: 'Put a note on this board page saying the rename is still open.',
    expect: 'design-pick',
  },
  {
    prompt:
      'Before we draft the landing page, pull references from linear.app so the round has a real site to look at.',
    expect: 'design-gather',
  },
  {
    prompt:
      'Which layer of this landing page should I settle first, and what has to stay constant across it?',
    expect: 'design-taste',
  },
  {
    prompt:
      'This settings form needs validation and an empty state, so what does it owe for keyboard users and error messages before I build it?',
    expect: 'ui-craft',
  },
  {
    prompt:
      "I'm adding a searchable command menu to our plugin for a desktop notes app. How should it behave as people type and move through it with the arrow keys?",
    expect: 'ui-craft',
  },
  {
    prompt:
      'This project has no logo yet. Draft one and give me a social card to go with it.',
    expect: 'design-identity',
  },
  {
    prompt:
      'The operator picked the warmer accent and the 12px corner, so write both into the design record with why.',
    expect: 'design-record',
  },
  {
    prompt:
      "We're about to hit the context limit, write the handoff before we lose state.",
    expect: 'session-compact',
  },
  {
    prompt:
      "I'm moving this session to another machine, write the handoff before I pack it up.",
    expect: 'session-compact',
  },
  {
    prompt:
      'I am the orchestrating session and about to compact, so write the board handoff as a session map on the task board.',
    expect: 'session-map',
  },
  {
    prompt: 'Catch me up on what was in progress before this session started.',
    expect: 'session-resume',
  },
  {
    prompt:
      'Pick up the terminal session named parser-talk in this desktop session and carry on from what was said there.',
    expect: 'session-transfer',
  },
  {
    prompt: "This test just started failing and I don't know why yet.",
    expect: 'systematic-debugging',
  },
  {
    prompt:
      "I'm about to write the retry helper we settled on and nothing covers it yet, so get the failing case in first.",
    expect: 'test-first',
  },
  {
    prompt:
      'The loading state already shipped. Should its test be an e2e test or a component one, and is the one I wrote any good?',
    expect: 'test-craft',
  },
  {
    prompt:
      "The e2e folder has specs and helpers mixed together and I'm adding two more, where should they go?",
    expect: 'codebase-layout',
  },
  {
    prompt:
      "I'm adding a field to the JSON this command prints and renaming one flag, anything to watch?",
    expect: 'api-design',
  },
  {
    prompt:
      'The same discount rule sits in two files and I need a third variant. Should I extract it, or add a strategy class for the two cases?',
    expect: 'code-craft',
  },
  {
    prompt:
      'Find me the strongest evidence on whether rent control reduces housing supply. Where should I look?',
    expect: 'search-craft',
  },
  {
    prompt:
      "I've got the plan approved and it touches the parser, the command, and the docs. How should I build it so I don't end up with one giant diff?",
    expect: 'build-in-slices',
  },
  {
    prompt:
      'The old parseDate helper was replaced months ago. Can I just delete it, or could a few files still be calling it?',
    expect: 'deprecation-migration',
  },
  {
    prompt:
      'Clear out the canon folder with me. List the old scratch, design rounds, and stray folders, and remove only what I pick.',
    expect: 'records-tidy',
  },
  {
    prompt: 'Connect this repo to Cloudflare Pages and set up the deploy.',
    expect: 'deploy-app',
  },
  {
    prompt: 'Set up a Vercel project for this app and wire up its secrets.',
    expect: 'deploy-app',
  },
]
