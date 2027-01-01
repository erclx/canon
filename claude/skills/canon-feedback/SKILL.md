---
name: canon-feedback
description: Formats a report about something broken, missing, or off in canon and files it through `canon feedback`, on a local board or as an issue. Use when asked to "report this to canon", "send this to the toolkit", or "file toolkit feedback". Do NOT use for an in-project bug that does not implicate canon.
metadata:
  family: upkeep
---

# Canon feedback

Format a `## Toolkit feedback` block from the current session, then pipe it to `canon feedback`. It opens a public GitHub issue the toolkit's maintainers triage. When the operator says board, `--board` files it as a task on the toolkit checkout on this machine instead.

## Guards

- If nothing in session context points to a toolkit issue, stop: `❌ No toolkit issue in session context. Describe what broke, then re-invoke.`
- If the surface type is ambiguous (plugin skill vs. CLI vs. seed), ask one line before formatting.
- Do not probe the project, list files, grep, or read toolkit surfaces. Use only what the session already contains.

## Step 1: settle the route, then build the block

The route comes first, since it decides what the report may name. A report takes the public route unless the operator asks for the board in their own words, such as "file it on the board". Never pick the board for them.

- No board asked for: the public route, with nothing to run
- Board asked for: read the route below, unless the skill that invoked this one already did
- A follow-up: a public comment, since `--on` refuses `--board`. When the operator said board, build a new report naming the issue under Links instead.

### When the operator says board

Check that a board is in reach before building a report that may name a private project.

```bash
canon feedback --list --board --json
```

Read `route` whether the record's `ok` is true or false, since a failed issue read still carries it.

- `checkout` or `board`: the board route. The report becomes a task private to this machine, and Step 2 passes `--board`.
- Anything else, no record, or an unknown `--board` from an older command: no board is in reach. Say so, and ask whether to open an issue instead, since the operator asked for something private.

### A follow-up or a new issue

Pick the form before filling any field, from what the session already holds.

- A follow-up, when the session cites an open feedback issue and the new case sits on its surface, such as a fix landing elsewhere, a second instance, or a finding that overturns the proposed fix
- A new issue, when no feedback issue is cited or the case sits on a different surface

For a follow-up, fill the `## Toolkit feedback follow-up` block in `${CLAUDE_SKILL_DIR}/references/template.md` and go to Step 2. For a new issue, build the report below.

A follow-up carries `### Observed`, `### Changes the fix`, and `### Links`, and the CLI refuses one missing any of them. `### Changes the fix` opens with yes or no, since a yes tells triage the body's fix no longer stands. `### Links` holds at least one URL or issue reference such as `frameboard#156`, never a bare name.

### The report fields

From the conversation so far, identify:

- Title, the problem in at most 62 characters with no file path, such as `the audit skips nested lists`. Triage matches a new report against the open ones by title alone.
- Target project name or kind, never its path, which names one machine's folder and nothing triage routes on
  - On the board route, write the project's name, since the report stays on this machine
  - On the public route, name a private project by kind, per `### Before a public send`
- Toolkit surface and its type (plugin skill, tooling config, governance rule, seed, or CLI). The type leads `### Surface`, ahead of the first comma, since the CLI labels from it alone.
- Specific toolkit file or name when the session cites one

### Behavior and fix

From the same conversation, identify:

- Observed behavior
- Expected behavior, or `unclear`
- Repro details already in context (commands run, files touched), or `none`
- Proposed fix, or `open` when the session settled on no direction

**Fields the report omits when the session has none:**

- Suggested shape, when the session worked out what the change should look like, such as a template, a command's output, or a field list
- Why, when the session has reasons for the fix beyond the observed failure
- Links, when the session cites an issue, a pull request, or a document

Format as a single fenced markdown block, one `###` heading per field. Read `${CLAUDE_SKILL_DIR}/references/template.md` on reaching this point for the block and each field's fallback.

### Required and optional fields

The fields fall into four groups, and each treats a missing value differently.

| Fields                                            | When the session has nothing                                                        |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `### Title`                                       | Always write one. A report without it is still filed, under its Surface line        |
| `### Surface`, `### Observed`, `### Proposed fix` | Required, and `canon feedback` refuses a report missing one, naming it              |
| `### From project`, `### Expected`, `### Repro`   | Write the template's literal fallback, so the field reads as absent, not unreported |
| `### Suggested shape`, `### Why`, `### Links`     | Omit the heading with no fallback, since a placeholder reads as nothing to say      |

Keep Observed and Expected to one or two lines each, so the report scans. Length belongs in Proposed fix, Suggested shape, and Why.

### Headings, not bold labels

A GitHub issue form renders a submitted field as `### <label>`, so one shape reaches the toolkit whichever route a report takes, and the CLI parses both with one parser. The retired `**Surface:**` form is refused, so a block carrying it has to be rewritten.

The report body is the request. Put everything the toolkit needs to act on it there, since a comment is easy to miss and a body and a comment that differ leave triage choosing. A comment carries only what happens after filing, and goes out as a follow-up through `canon feedback --on`, never a hand-written `gh issue comment`.

## Step 2: ship to the toolkit

Detect whether `canon` is on PATH:

```bash
command -v canon >/dev/null 2>&1
```

### Before a public send

These checks run on the public route and on every follow-up. Skip them on the board route, which writes nothing public.

- Name a private project by kind in every field, such as `a Next.js app`, and leave out its paths and its links
  - A follow-up has no project field, so read its Observed and Links sections for a name
- Hold the report and ask when the operator has marked it sensitive, and never send it on a guess
- Run the scan in `${CLAUDE_SKILL_DIR}/../git-pr/references/publish.md` against the composed block, phase-label half included. Nothing else checks what reaches the remote, so this scan is the only gate.

### Pipe the block

Both routes take the block on stdin. This form opens an issue, and the board route adds `--board` to the command.

```bash
cat <<'EOF' | canon feedback
## Toolkit feedback

...
EOF
```

A follow-up pipes the same way with the issue number, and the CLI refuses a closed issue or one without the `feedback` label before posting anything:

```bash
cat <<'EOF' | canon feedback --on <issue>
## Toolkit feedback follow-up

...
EOF
```

### What the CLI does with it

On the board route the CLI prints the path of the task it wrote.

On the public route the CLI labels the issue `feedback` and each domain label the surface type names, such as `area: skills` for a plugin skill. A domain label the toolkit repo lacks is left off, and the report is still filed. An issue needs `gh` authenticated, and `git-issue` is not the route, since it files on the current repository.

### Reading the outcome

Read the outcome off stdout, never off the exit code, since a shell wrapper can flatten it. Stdout takes one of these shapes, and a filed report may also carry a title warning on stderr, which Step 3 repairs before the report:

- An absolute path ending in `.md` is the filed task. Report it on its own line, then run Step 4.
- A line opening with `https://` is the filed issue, or the posted comment for a follow-up. Report the URL.
- Empty stdout is a refusal. Step 3 says how to repair it from stderr.

A block opening with `## Toolkit feedback` is a report that was not filed, and stderr says which case it is:

- An issue call failed. Show it in chat with the stderr reason and `📋 Paste this into an issue at https://github.com/erclx/canon/issues/new`.
- A follow-up's comment failed. Show the block the same way, pointing the paste line at the issue's own URL.
- A `--board` call failed. Show the block with the reason and no paste line, since nothing went to GitHub and an issue is the operator's call.
  - Re-run once when the reason says another command held the board

If `canon` is not on PATH, fall back: print the block in chat and tell the user `📋 Copy the block above into a toolkit-repo session.`

## Step 3: read what the CLI said back

A report that was not filed reads one of two ways on stdout, and stderr carries the reason in both:

- Empty stdout, with `--board` named as an unknown option. The command predates it, so ask whether to open an issue, and never drop the flag unasked.
- Empty stdout, with a named missing field on stderr. Add that heading with a real value or its stated fallback, then re-run. Do not report the defect as filed.
- Empty stdout on a follow-up naming a field, an unreadable number, a closed issue, or a missing label. Repair the field or number, or file a new issue for a closed or unlabeled one.
- The block on stdout, with `gh` absent or its call failed on stderr, which names which, since the two repairs differ. Show the block in chat with the reason and the paste line from Step 2.

### A title warning

A filed report whose title was cut, or taken from Surface, prints a warning on stderr with the title it got. Repair it in this run, before reporting the URL or path.

**An issue.** The warning ends on a `gh issue edit` command holding the current title in single quotes.

- Replace the text after `feedback: ` with the problem in at most 62 characters, writing an apostrophe as `'\''`, then run it
- Hold the new title to `### Before a public send` first, since it is public
- Report the reason beside the URL when the command fails

**A task.** The warning names the task file, which no command renames.

- Correct its `title:` line and its `#` heading, keeping the label, using no bracket or pipe, and doubling an apostrophe inside the quoted `title:`
- Run `canon indexes regen --no-stage --root <checkout> <path>` after, so the backlog lists the new title

## Step 4: tell a running orchestrator

Run this only when stdout was a task path. An orchestrator owns the order of its board, and it learns of a task filed from outside only when told.

1. Take the checkout's root from the path, being everything before `/.canon/tasks/`.
2. Read `canon sessions list --json` and keep each row whose `repository` is that root's `.git` folder and whose `name` starts with `orchestrator-`, leaving out this session's own row.
3. Send each one this line through `canon:session-relay`, naming the operator's ask to file the report, since the relay refuses another repository without one:

```plaintext
Feedback filed on the backlog: <path>
```

Send nothing when no row matches or the read fails, since the task is already on the backlog. Say in the report which of the two it was.
