---
title: Commit reference
description: Commit message format and type conventions
---

# Commit message reference

## Scope

Governs a git commit message: subject structure, the type and scope vocabulary, and the body.

Does not govern:

- Branch naming, which shares the type vocabulary: `branch.md`
- Pull request title and body, which share the subject form: `pr.md`
- Whether a phase label or a semver tag may appear in a subject: `versioning.md`

## Format

- Structure: `<type>(<scope>): <subject>`, with `!` before the colon for a breaking change
- Casing: lowercase for `<type>`, `<scope>`, and first word of `<subject>`
- Subject: 72 characters maximum, no trailing period

## Amend

- An amend keeps the existing message unless the ask names a new one, since the subject already describes the commit the staged set folds into
- A new message on an amend follows this format in full, and describes the amended commit as a whole rather than the staged change alone

## Types

| Type       | Use                                         |
| ---------- | ------------------------------------------- |
| `feat`     | new capability in changes users receive     |
| `fix`      | bug fix in changes users receive            |
| `refactor` | structural changes (not a fix or feature)   |
| `docs`     | documentation only (README)                 |
| `chore`    | maintenance tasks (deps, tooling, configs)  |
| `perf`     | faster or lighter changes users receive     |
| `test`     | add or modify tests                         |
| `style`    | code formatting (whitespace, semicolons)    |
| `build`    | build system changes (webpack, npm scripts) |
| `ci`       | CI/CD pipeline changes (GitHub Actions)     |
| `revert`   | revert a previous commit                    |

`feat`, `fix`, and `perf` cut a release under release-please, so they mark changes users receive. Type tooling, CI, tests, and evidence capture as `ci`, `test`, `build`, or `chore`, even when the change adds a capability.

## Scope vocabulary

- Single lowercase word representing a system component
- Prefer single word
- Use kebab-case only when two words are genuinely needed for specificity

### What a scope may not be

A scope names a component, never a file or the type again.

- Do not use specific filenames as scopes
- Do not use a scope that duplicates the type
- Write scopes for release readability. They surface in the release-please changelog.

## Subject

- Use imperative mood (`add` not `added`)
- Describe the actual technical change, not that something changed
- Do not use vague verbs (`improve`, `refine`, `enhance`)
- Name what changed in the project on a sync or upgrade commit, never the toolkit version, since the config stamp records it

### Form and quoting

The subject carries the change and nothing around it.

- Do not repeat the scope in the subject line
- Use single quotes if quoting
- No backslash escaping or internal double quotes
- No conversational filler or introductory phrases

## Examples

### Correct

Each line names a specific change in imperative mood.

```plaintext
feat(api): add retry logic for failed webhooks       # specific verb + clear change
fix(auth): update 'UserSession' validation logic     # scoped + imperative + single quotes
```

### Incorrect

Each line breaks at least one rule above, noted in its comment.

```plaintext
fix(user-auth): Fixed the redirect loop.    # wrong casing + period + multi-word scope
docs(docs): update the readme.              # duplicate scope + period
docs(api): improve documentation            # vague verb + lacks specificity
```
