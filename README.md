<div align="center">

<picture>
 <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mark-color.svg">
 <img src="assets/brand/mark-color-light.svg" alt="canon" width="56" height="56">
</picture>

# canon

**Good engineering practice, before the code is written**<br><br>
canon gives your coding agents guidance as each step starts, from planning a change to reviewing it. It is a Claude Code plugin and CLI that runs an agent's work from plan to merge, and sets up every repo the same way.

[![npm version](https://img.shields.io/npm/v/@erclx/canon)](https://www.npmjs.com/package/@erclx/canon)
[![CI status](https://img.shields.io/github/actions/workflow/status/erclx/canon/verify.yml?branch=main)](https://github.com/erclx/canon/actions/workflows/verify.yml)
[![License MIT](https://img.shields.io/npm/l/@erclx/canon)](LICENSE)

<picture>
 <source media="(prefers-color-scheme: dark)" srcset="assets/loops/readme.gif">
 <img src="assets/loops/readme-light.gif" alt="Claude Code's agent view in canon, where sessions take answers, hand work from planner to worker to reviewers, complete, and arrive needing input" width="960">
</picture>

</div>

## Install

Two commands get you the plugin and the CLI, which run on Linux or macOS with Claude Code 2.1.292 or later and Bun.

```bash
claude plugin install canon --marketplace erclx/canon
bun install --global @erclx/canon
```

Then open a project in Claude Code and run `/canon:target-setup`, which shows what it will do and writes nothing until you say yes.

- In an empty folder, run `/canon:target-scaffold` first.
- For a project that already has code, follow the [setup guide](docs/target/projects.md).
- Later, `/canon:target-check` reports what has drifted, and `/canon:target-update` catches the project up after a release.

Skills load live from the plugin, and rules land under `.claude/rules/`, kept current by `canon sync`. Configs and starter docs are files you own and edit.

## Practices with their sources attached

Each moment in the work has its own guidance, much of it from people who wrote it down well. A skill loads when its kind of work starts, and a rule loads when the agent opens a matching file.

| Skill                  | Loads                           | Cites                                     |
| ---------------------- | ------------------------------- | ----------------------------------------- |
| `code-craft`           | Before a new function or module | Google, What to look for in a code review |
| `test-craft`           | Before writing a test           | Ham Vocke, The Practical Test Pyramid     |
| `api-design`           | Before shaping a flag or output | Software Engineering at Google            |
| `ui-craft`             | When a rendered file changes    | W3C, Using ARIA                           |
| `systematic-debugging` | On a bug nobody has explained   | Jesse Vincent, superpowers                |

## Guidance is easy to skip, so canon adds checks

An agent can be stopped at three points between the plan and the merge, once you turn the checks on for a project with the [setup guide](docs/target/projects.md).

- **When an agent saves a plan,** it has to read how plans are written before it can save a new one
- **When it pushes code,** the push waits until the project's checks pass, such as lint, types and the tests for what changed
- **When it tries to merge,** the usual merge commands are denied, and the change goes in when you say so

## What happens after you give it a task

You make two decisions and canon's agents do the rest, each in its own session. To start, run `/canon:role-orchestrator` and describe the task.

1. **You approve the plan.** An agent writes down what it will change, and nothing is built until you say yes.
2. **An agent builds it.** It works in its own copy of your code and opens a pull request once the checks pass.
3. **Another agent reviews it.** It did not write the code, so it reads it fresh, and any change to a screen is also tried in the running app.
4. **You decide on the merge.** You get a reviewed pull request, and `canon pr merge <number>` merges it when you are ready.

Each step leaves a written record the next one reads, and the [examples](examples/index.md) show every record for one change.

## Several agents at once

Each one works in its own copy of your code, so you can leave work running and come back to it. The orchestrator starts them from a task board and stops at what only you decide.

## Also in canon

<!-- canon-readme-only: the landing page keeps to the message, and these three are extras beside it -->

- **Film of a change:** a pull request that changes how a screen works can carry a short film of it in the running app
- **Design picks:** `/canon:design-pick` draws options on a board for you to choose from
- **Audits:** `canon code audit` lists the files and functions that have grown too long, so you know what to split

## For your agent

<!-- canon-readme-only: the landing page addresses the person, and the agent's surface lives in the docs it links -->

- Every command runs without a prompt, and data on stdout pipes clean
- `canon <command> --help` prints each command's flags, exit codes, and examples

## Docs

- [AI workflow](docs/workflow/ai-workflow.md): the loop a feature runs
- [Operating model](docs/workflow/operating-model.md): planners, workers, and reviewers in parallel
- [Plan to merge](docs/workflow/plan-to-merge.md): one change followed from filing to merge
- [Examples](examples/index.md): every record that change leaves, filled in
- [Skill map](docs/workflow/skill-map.md): every skill by the moment you reach for it
- [Agents](docs/agents/index.md): flags, exit codes, and output shapes
- [Docs index](docs/index.md): every reference doc, updating canon among them

## Contributing

Issues are welcome. Pull requests are by invitation, so read the [contributing guide](CONTRIBUTING.md) before you open one. Released under the [MIT license](LICENSE).
