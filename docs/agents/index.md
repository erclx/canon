---
title: Agents
subtitle: CLI catalog and invocation rules for agents, split by command domain. Start with overview.
category: Agent surface
---

# Agents

CLI catalog and invocation rules for agents, split by command domain. Start with overview.

- [App config](app-config.md): Every table and key in canon/config/app.toml, being how canon drives, proves, and films the app, which full test run holds its merge, and which device classes it supports
- [Audits](audits.md): Running every health check as one set, the verdict and exit codes, the corpus states, the retained baseline and its delta, and a catalog of every audit verb with whether a finding gates
- [Config](config.md): Every file a project writes under canon/config/, the keys of each but app.toml, the starters init seeds, and what the Config gate stage fails and warns on
- [Context audit](context-audit.md): Running the context audit, its folder scope, the exit codes, every check with the folders it reaches and whether it gates, the seed gate, and the citation exclusions
- [Drift report](drift-report.md): What canon sync --check reports, being the drift states, the ten side sections no sync applies, and version skew
- [Indexes](indexes.md): How canon indexes regen and canon indexes list resolve paths, what they stage, and the record and exit codes each emits
- [Install and sync](install-and-sync.md): What each install and sync verb writes, refuses, or leaves alone, and the rule detection record
- [Markdown audit](markdown-audit.md): Running the markdown audit over any path, each finding with whether it gates, the density and table limits, the advisory measures, the exit codes, and where the audit runs
- [Migrate](migrate.md): What each canon migrate verb moves, the markers that keep an old spelling, and what each one refuses
- [Output shape](output-shape.md): The framed output shape every command renders into, the JSON and color modes, the exit discipline, the runtime catalogs, and a headless invocation per domain
- [Overview](overview.md): What this folder covers, the invocation rules every command inherits, and how canon docs resolves a topic name
- [Preview config](preview-config.md): The [preview] table of canon/config/app.toml, being the copy a reviewer's preview runs on, the pinned install, the server per pass, and a second app's own preview
- [Prototype](prototype.md): Publishing a board prototype as numbered versions, the folder each prototype keeps, what a publish asks for and refuses, the version bar and its scenarios, and building without a new number
- [Records](records.md): Backing the record folders to a private remote, restoring them on a new machine, reading folder size, and pruning stale scratch
- [Sessions read](sessions-read.md): Finding a session by name, live or ended, and printing what was said in it, with the record each state carries, the unread and refusal reasons, and what the conversation leaves out
- [Sessions reap](sessions-reap.md): Stopping the background sessions a task recorded once its work ends, the finished sweep, the skips that protect live work, and the outcomes each row reads
- [Sessions reopen](sessions-reopen.md): Bringing a closed session back in the background under the id it had, the two ways a session was closed, what each way keeps, the copy the command closes, and the refusal reasons
- [Sessions said](sessions-said.md): Finding the operator's own words in another session's log, the record each turn carries, the unread and refusal reasons, and what a match does not prove
- [Sessions transfer](sessions-transfer.md): Moving a session to another machine with export and import, the manifest fields, the refusal reasons, and what a resume on the target depends on
- [Targets](targets.md): The projects this toolkit installed into, where each answer comes from, the cross-target pull request read, and the releases since a target's install
