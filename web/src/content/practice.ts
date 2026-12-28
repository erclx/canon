/**
 * The five moments Practices shows, typed here rather than parsed from the
 * ledger, so `ruleFile` and `ledger` name the two places a reviewer checks each
 * line. `practice.test.ts` holds both word for word.
 */

export interface Practice {
  /** The moment in the work, which names the tab. */
  readonly moment: string
  /** The skill's own line. */
  readonly rule: string
  /** The skill file the rule is taken from. */
  readonly ruleFile: string
  readonly source: string
  /** The source's words as its ledger row carries them. */
  readonly quote: string
  /** The quote as the page shows it, present only where a word is swapped in brackets. */
  readonly shown?: string
  /** The address the ledger row cites beside the quote, which the source's name links to. */
  readonly url: string
  /** The ledger file whose source row carries the quote word for word. */
  readonly ledger: string
}

/** The moment open when the page loads. */
export const OPEN_PRACTICE = 1

export const practices: readonly Practice[] = [
  {
    moment: 'Planning',
    rule: 'Assume it shipped and failed. What is the likeliest story of how?',
    ruleFile: 'claude/skills/proposal-critique/SKILL.md',
    source: 'Kahneman, Lovallo and Sibony, Before You Make That Big Decision',
    quote:
      'Imagine that the worst has happened, and develop a story about the causes.',
    ledger: 'governance/ledger/skills/proposal-critique/SKILL.md',
    url: 'https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf',
  },
  {
    moment: 'Writing code',
    rule: 'When no next change can be named, write the plainest code that passes, since a shape built for an unnamed change is a guess.',
    ruleFile: 'claude/skills/code-craft/SKILL.md',
    source: 'Google, What to look for in a code review',
    quote:
      'solve the problem they know needs to be solved now, not the problem that the developer speculates might need to be solved in the future',
    ledger: 'governance/ledger/skills/code-craft/SKILL.md',
    url: 'https://google.github.io/eng-practices/review/reviewer/looking-for.html',
  },
  {
    moment: 'Testing',
    rule: 'Break the code under test in three to five plausible ways in your head. At least one test fails for each, or a case is missing.',
    ruleFile: 'claude/skills/test-craft/SKILL.md',
    source: 'Google, What to look for in a code review',
    quote: 'Will the tests actually fail when the code is broken?',
    ledger: 'governance/ledger/skills/review-craft/SKILL.md',
    url: 'https://google.github.io/eng-practices/review/reviewer/looking-for.html',
  },
  {
    moment: 'Fixing a bug',
    rule: 'Trace bad values backward to their source. Fix at the origin, not the symptom.',
    ruleFile: 'claude/skills/systematic-debugging/SKILL.md',
    source: 'Jesse Vincent, superpowers, Systematic Debugging',
    quote: 'Fix at source, not at symptom',
    ledger: 'governance/ledger/skills/systematic-debugging/SKILL.md',
    url: 'https://github.com/obra/superpowers/blob/8ca22dba9a94f28898bbce59f2537ff4d87c747d/skills/systematic-debugging/SKILL.md',
  },
  {
    moment: 'Reviewing',
    rule: 'Does the change do one thing, is it more complex than the problem needs, and does it build what nobody asked for?',
    ruleFile: 'claude/skills/review-craft/SKILL.md',
    source: 'Google, What to look for in a code review',
    quote:
      'The most important thing to cover in a review is the overall design of the CL',
    shown:
      'The most important thing to cover in a review is the overall design of the [change]',
    ledger: 'governance/ledger/skills/review-craft/SKILL.md',
    url: 'https://google.github.io/eng-practices/review/reviewer/looking-for.html',
  },
]
