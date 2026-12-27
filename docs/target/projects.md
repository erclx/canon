---
title: Target projects
description: Scaffold, add domains later, and sync upstream drift in a toolkit-managed project
category: Agent surface
---

# Target projects

A project outside this repo scaffolds once, adds a domain later, and syncs when the upstream moves. For flags and JSON shapes see [agents](../agents/index.md).

## Getting the skills

Install the plugin once per machine. The installed copy stays at its version until you refresh it with `claude plugin marketplace update canon` and `claude plugin update canon@canon`, or turn on auto-update under `/plugin`. The URL form clones over HTTPS, and `erclx/canon` uses SSH only when your key works with GitHub.

```bash
claude plugin marketplace add https://github.com/erclx/canon
claude plugin install canon@canon
```

A machine that installed the plugin under its previous name re-registers once, uninstalling before removing the marketplace.

```bash
claude plugin uninstall aitk@aitk
claude plugin marketplace remove aitk
claude plugin marketplace add https://github.com/erclx/canon
claude plugin install canon@canon
```

Skills invoke the `canon` CLI, which the marketplace install does not put on `PATH`.

```bash
bun install --global @erclx/canon
```

To develop against a checkout, run `claude --plugin-dir <toolkit>/claude`.

## Scaffold

1. In an empty folder, invoke `canon:target-scaffold`. It runs the chosen stack's starter and cleanup, starts a git repository on `main` where none exists, and hands off to `canon:target-setup`.
   - For vite-react it asks site or full stack, and a full stack app lands under `web/` rather than `src/`
2. Otherwise invoke `canon:target-setup` in Claude Code. It detects the stack, previews the chain with the opt-in rules `canon gov detect` proposes, and runs it on your confirmation.

The chain runs these phases:

- `canon init` installs base tooling, Claude seeds, commented `canon/config/` starters, and governance rules into `.claude/rules/`. `canon docs config` lists every config file and its keys.
- `canon tooling sync <stack> --write` adds dependencies, scripts, gitignore entries, and the public layer when public. Setup runs `shadcn init` on an app unless declined, then `canon gov detect` again
- The agent follows `canon tooling reference <stack>` and extends `canon/context/development/ci.md` and `canon/context/development/local-loop.md` <!-- audit-ignore-citations -->
- The `verify` phase runs the installed scripts, starts the app for the end-to-end and screenshot stages, and lists each code folder no context entry names
- The `indexes` phase bootstraps `index.md` over the project's documentation folders, confirming candidates with you

A project already on canon goes to `canon:target-check` first, then to `canon:target-update` to apply the catch-up. One that already has code and no canon takes [the section below](#a-project-that-already-has-code). Run `canon:target-setup verify deep` by hand to repeat the server, end-to-end, and screenshot pass alone.

Keep the `## Scripts` table in `canon/context/development/local-loop.md` current as scripts are added. A split entry keeps it in any entry directly under `development/`, grouping a long set into short tables under lead sentences. <!-- audit-ignore-citations: canon/context/development/local-loop.md -->

### From scaffold to first feature

After setup, a scaffold run from a planning session writes a kickoff note and prints an opening prompt. Open the project's first session on that prompt, which tells it to read the note first.

- The note lands at `.canon/tmp/kickoff/next-session.md`, gitignored scratch that can cite a path outside the repository
- It names where the plan lives, the state of the requirements record, what setup did, the next sessions in order, and the first rows to file
- It carries one opening prompt per session. A bare scaffold with no planning behind it writes no note.

Before the first feature session:

1. Fill `canon/REQUIREMENTS.md` with the problem, goals, and non-goals. The seed's 600-word cap gates under `canon context audit`.
2. For a UI project, write `canon/DESIGN.md` from the seed and name the stylesheet in its lead, or work the direction out with `canon:design-pick`
3. Optionally invoke `canon:draw-figure` for an architecture view. The Mermaid CLI downloads on first use.
4. Start the feature loop in [AI workflow](../workflow/ai-workflow.md)

### Stack decision

The default is `base`. Escalate only for a project writing code, and `target-setup` picks the tooling stack from the manifest and framework configs, and the governance stack for the root's language. Run `canon tooling list --json` and `canon gov list --json` for the catalogs.

- In a monorepo each manifest folder gets `canon tooling sync <stack> <folder> --skip base`. Governance installs once at the root, with subfolder languages through `--add`.
- Server security and persistence rules come from `canon gov detect`, or `--add security-server,database`
- A language with no stack lands on `base`, marked as a fallback in the preview. Decline it and run `canon:target-setup gov` for governance alone.

### Core domains and skips

`canon init` installs base tooling on a fresh project, then the Claude workflow and governance on any project. Pass `--stack <name>` for a language stack, and `--tooling` for base tooling whatever the project holds.

Init then lists each markdown root that already passes the density limits in `canon/config/markdown.toml`, so those folders fail a push from the start. A root carrying a finding is named and left out, and `canon:document-repair` brings it to zero later. An existing config is kept as it is.

- `--skip governance` leaves `.claude/rules/` empty. The run prints the `canon gov install <stack> <path>` command that restores the rules it dropped.

## A project that already has code

Your git hooks, scripts, and configs stay as they are, and the run names what it left out. Commit your work, then run these at the project root.

```bash
claude plugin marketplace add https://github.com/erclx/canon
claude plugin install canon@canon
bun install --global @erclx/canon
canon init
```

A project counts as having code when a commit holds more than a readme, a license, and git's own files, or when base tooling would replace one of its files.

### What each command leaves

Only `canon init` writes to the project, and it needs no `canon gov install` after it.

- The plugin commands add skills and hooks to Claude Code, and the install puts `canon` on your `PATH`
- `canon init` adds rules under `.claude/rules/canon/`, records and settings under `canon/`, and a few `.gitignore` lines
- It writes `CLAUDE.md` and `.claude/settings.json` only where you have none
- `/canon:target-setup indexes`, run next in Claude Code, indexes the documentation folders you have

### Add the push check

The plugin's checks now run in Claude Code. No canon check runs yet when you commit, push, or open a pull request, since its git hooks, `check` script, and workflows were left out. One command adds them.

```bash
canon tooling sync base .
```

It lists every change before it asks, marking each file or script of yours it may replace with `!`. To keep one such as `.husky/pre-push`, restore it from git afterward and run `canon tooling customize .husky/pre-push`, so later syncs skip it.

## Add a domain later

Install one domain without re-running `canon init`.

- A rule for a newly adopted library: run `canon gov detect <path> --json`, then `canon gov install --add <rule> <path>`
- A project-specific rule: invoke `canon:write-rule`, which writes into `.claude/rules/project/`. A rule under `.claude/rules/canon/` is deleted on the next sync.
- An `index.md` system for a markdown-heavy folder: invoke `canon:target-setup indexes`

For a leftover `.claude/snippets/` see [target migrations by hand](../migrations/by-hand.md).

## Sync upstream drift

A project scaffolded before a layout move runs the one-time moves in [target migrations](../migrations/index.md) first. [Target sync](sync.md) covers reading drift and running a sync. [Target scenarios](scenarios.md) walks three worked setups.

## Related

- [AI workflow](../workflow/ai-workflow.md): the feature loop inside a managed project
- [tooling](../../canon/context/surfaces/tooling.md), [governance](../../canon/context/surfaces/governance.md), [claude plugin](../../canon/context/surfaces/plugin.md), [indexes](../../canon/context/context-model.md): per-domain mechanics
- [sandbox](../../canon/context/development/sandbox.md): scenario catalog for verifying domain flows
