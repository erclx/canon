---
title: Proposal critique skill ledger
description: Sources for claude/skills/proposal-critique/SKILL.md, one row per bullet in its steps
---

# Proposal critique skill ledger

The field is judgment and decision-making, plus red teaming doctrine. Kahneman, Lovallo, and Sibony carry the question set and independence, Klein the premortem, Bezos the scaling, and the UK Ministry of Defence handbook the devil's advocate.

A row opening `House choice` states a rule no source makes. `## Output` and `## What this delegates` restate the steps or route, so they take no table.

## Guards

| Bullet                          | Source                                                                                                                                                                                     | Read       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| Stop when no proposal is named  | House choice: a critique of a guessed proposal answers questions nobody asked                                                                                                              | 2026-10-28 |
| Critique only what is not built | [Klein, 2007](https://hbr.org/2007/09/performing-a-project-premortem): those with reservations "may speak freely at the outset, so that the project can be improved rather than autopsied" | 2026-10-28 |
| Write nothing into the record   | House choice: a plan's sections belong to its validator, and the operator decides what moves into a record                                                                                 | 2026-10-28 |

## Step 1: read the proposal

| Bullet                                | Source                                                                                                                                                                                                                                                           | Read       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Say it was read from the conversation | [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): "What you see is all there is", so the reader names what it saw                                                        | 2026-10-28 |
| Say when this session wrote it        | [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): "the individuals using this quality screen should be completely independent from the teams making the recommendations" | 2026-10-28 |
| Read the requirements record          | House choice: the goal and non-goal questions need the record that states them                                                                                                                                                                                   | 2026-10-28 |

## Step 2: size the critique

| Bullet        | Source                                                                                                                                                                                                                                   | Read       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Reversibility | [Bezos, 2016 letter](https://www.aboutamazon.com/news/company-news/2016-letter-to-shareholders): "Many decisions are reversible, two-way doors. Those decisions can use a light-weight process"                                          | 2026-10-28 |
| Reach         | [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): "This approach is not designed for routine decisions that an executive formally rubber-stamps" | 2026-10-28 |

## Step 3: ask in both directions

| Bullet                          | Source                                                                                                                                                                                                                                                                                                                                                                                               | Read       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| What does it solve, who hits it | [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): the third group of questions is "aimed at evaluating the proposal"                                                                                                                                                                                         | 2026-10-28 |
| Which goal, which non-goal      | House choice: a requirements record states goals and non-goals, and a proposal crossing one is decided there                                                                                                                                                                                                                                                                                         | 2026-10-28 |
| Is the cause ours               | House choice: a fix for an upstream fault ships as ours unless the evidence separating the two is named first                                                                                                                                                                                                                                                                                        | 2026-10-28 |
| The strongest rival explanation | [UK MoD Red Teaming Handbook, 2021](https://assets.publishing.service.gov.uk/media/61702155e90e07197867eb93/20210625-Red_Teaming_Handbook.pdf): "Team members should adopt the role of devil's advocate"                                                                                                                                                                                             | 2026-10-28 |
| Where the numbers came from     | [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): "Do you know where the numbers came from?" and "Which numbers in this plan are facts and which are estimates?"                                                                                                                                             | 2026-10-28 |
| What doing nothing costs        | [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): "Is the base case overly optimistic?"                                                                                                                                                                                                                      | 2026-10-28 |
| Around the cause or into it     | House choice: a retry into an upstream failure repeats it, which only a question about the mechanism catches                                                                                                                                                                                                                                                                                         | 2026-10-28 |
| Has its mechanism worked once   | House choice: a mechanism never seen working, such as a cache that never saved, is a guess the fix rests on                                                                                                                                                                                                                                                                                          | 2026-10-28 |
| Is it too cautious              | [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): "Is the recommending team overly cautious?", since "excessive conservatism is a source of less visible but serious chronic underperformance"                                                                                                               | 2026-10-28 |
| Assume it shipped and failed    | [Klein, 2007](https://hbr.org/2007/09/performing-a-project-premortem): "the premortem operates on the assumption that the 'patient' has died, and so asks what did go wrong". [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): "Imagine that the worst has happened, and develop a story about the causes." | 2026-10-28 |
| The cheapest reversible probe   | [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): "what information would you want, and can you get more of it now?"                                                                                                                                                                                         | 2026-10-28 |
| When to stop mitigating         | House choice: a mitigation chain with no end point set in advance keeps adding fixes after each one fails                                                                                                                                                                                                                                                                                            | 2026-10-28 |

## Step 4: route what evidence cannot answer

| Bullet                                   | Source                                                                                                                                                                                                  | Read       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| One batch through the question surface   | House choice: `decision-escalate` owns the batch shape, so a preference question takes its form rather than a second one                                                                                | 2026-10-28 |
| Hold the verdict when an answer moves it | [Bezos, 2016 letter](https://www.aboutamazon.com/news/company-news/2016-letter-to-shareholders): "most decisions should probably be made with somewhere around 70% of the information you wish you had" | 2026-10-28 |

## Step 5: give one verdict

| Bullet      | Source                                                                                                                                                                                | Read       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Go          | [Bezos, 2016 letter](https://www.aboutamazon.com/news/company-news/2016-letter-to-shareholders): "If you're good at course correcting, being wrong may be less costly than you think" | 2026-10-28 |
| Probe first | [Kahneman, Lovallo, and Sibony, 2011](https://thecne.org/wp-content/uploads/2016/04/The-Big-Idea_-Before-You-Make-That-Big-Decision.pdf): "can you get more of it now?"               | 2026-10-28 |
| Absorb      | House choice: a fix costing more than the problem it removes is declined with its reason recorded                                                                                     | 2026-10-28 |
| Stop        | House choice: a problem not shown or a cause not ours leaves the fix nothing to act on                                                                                                | 2026-10-28 |
