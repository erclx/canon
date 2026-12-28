---
name: canon-feedback
description: Formats a report about something broken, missing, or off in canon and files it through `canon feedback`, on a toolkit board on this machine or as an issue. Use when asked to "report this to canon", "send this to the toolkit", or "file toolkit feedback". Do NOT use for an in-project bug that does not implicate canon.
metadata:
  family: upkeep
---

# Canon feedback

Format a `## Toolkit feedback` block from the current session, then pipe it to `canon feedback`. The command picks where it lands. Beside a toolkit checkout with a task board on this machine, it becomes a task on that board's backlog. Everywhere else it opens a public GitHub issue the toolkit's maintainers triage.

## Guards

- If nothing in session context points to a toolkit issue, stop: `❌ No toolkit issue in session context. Describe what broke, then re-invoke.`
- If the surface type is ambiguous (plugin skill vs. CLI vs. seed), ask one line before formatting.
- Do not probe the project, list files, grep, or read toolkit surfaces. Use only what the session already contains.

## Step 1: read the route, then build the block

Read where the report will land first, since the route decides what the report may name. Skip the call when the skill that invoked this one already read it.

```bash
canon feedback --list --json
```

Take `route` from the record whether its `ok` is true or false, since a failed issue read still carries it.

- `route: checkout`: the report becomes a task on the board in the record's `board` folder, private to this machine
- Any other value, no record, or a refused `--list`: a public route, since an older command and a session in the toolkit's own checkout can both open an issue
- A follow-up: a public comment on every route

### A follow-up or a new issue

Pick the form before filling any field, from what the session already holds.

- A follow-up, when the session cites an open feedback issue and the new case sits on its surface, such as a fix landing elsewhere, a second instance, or a finding that overturns the proposed fix
- A new issue, when no feedback issue is cited or the case sits on a different surface

For a follow-up, fill the `## Toolkit feedback follow-up` block in `${CLAUDE_SKILL_DIR}/references/template.md` and go to Step 2. For a new issue, build the report below.

A follow-up carries `### Observed`, `### Changes the fix`, and `### Links`, and the CLI refuses one missing any of them. `### Changes the fix` opens with yes or no, since a yes tells triage the body's fix no longer stands. `### Links` holds at least one URL or issue reference such as `frameboard#156`, never a bare name.

### The report fields

From the conversation so far, identify:

- Target project name or kind, never its path, which names one machine's folder and nothing triage routes on
  - On the `checkout` route, write the project's name, since the report stays on this machine
  - On a public route, name a private project by kind, such as `a Next.js app`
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

The fields fall into three groups, and each treats a missing value differently.

| Fields                                            | When the session has nothing                                                        |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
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

These two checks run on a public route and on every follow-up. Skip both for a report on the `checkout` route, which writes nothing public.

- Hold the report and ask when the operator has marked it sensitive, and never send it on a guess
- Run the scan in `${CLAUDE_SKILL_DIR}/../git-pr/references/publish.md` against the composed block, phase-label half included. Nothing else checks what reaches the remote, so this scan is the only gate.

### Pipe the block

Both routes take the block on stdin, and the CLI chooses between them.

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

On the `checkout` route the CLI prints the path of the task it wrote. Pass `--github` to open an issue instead, only when the operator asks for one, and run the public checks above first.

On a public route the CLI labels the issue `feedback` and each domain label the surface type names, such as `area: skills` for a plugin skill. A domain label the toolkit repo lacks is left off, and the report is still filed. An issue needs `gh` authenticated, and `git-issue` is not the route, since it files on the current repository.

### Reading the outcome

Read the outcome off stdout, never off the exit code, since a shell wrapper can flatten it. Stdout takes one of these shapes:

- An absolute path ending in `.md` is the filed task. Report it on its own line, then run Step 4.
- A line opening with `https://` is the filed issue, or the posted comment for a follow-up. Report the URL.
- Empty stdout is a refusal. Step 3 says how to repair it from stderr.

A block opening with `## Toolkit feedback` is a report that was not filed, and stderr says which case it is:

- An issue call failed. Show it in chat with the stderr reason and `📋 Paste this into an issue at https://github.com/erclx/canon/issues/new`.
- A follow-up's comment failed. Show the block the same way, pointing the paste line at the issue's own URL.
- The board refused the task. Show the block with the reason and no paste line, since nothing went to GitHub and an issue is the operator's call.
  - Re-run once when the reason says another command held the board

If `canon` is not on PATH, fall back: print the block in chat and tell the user `📋 Copy the block above into a toolkit-repo session.`

## Step 3: read what the CLI said back

A report that was not filed reads one of two ways on stdout, and stderr carries the reason in both:

- Empty stdout, with a named missing field on stderr. Add that heading with a real value or its stated fallback, then re-run. Do not report the defect as filed.
- Empty stdout on a follow-up naming a field, an unreadable number, a closed issue, or a missing label. Repair the field or number, or file a new issue for a closed or unlabeled one.
- The block on stdout, with `gh` absent or its call failed on stderr, which names which, since the two repairs differ. Show the block in chat with the reason and the paste line from Step 2.

## Step 4: tell a running orchestrator

Run this only when stdout was a task path. An orchestrator owns the order of its board, and it learns of a task filed from outside only when told.

1. Take the checkout's root from the path, being everything before `/.canon/tasks/`.
2. Read `canon sessions list --json` and keep each row whose `repository` is that root's `.git` folder and whose `name` starts with `orchestrator-`, leaving out this session's own row.
3. Send each one this line through `canon:session-relay`, naming the operator's ask to file the report, since the relay refuses another repository without one:

```plaintext
Feedback filed on the backlog: <path>
```

Send nothing when no row matches or the read fails, since the task is already on the backlog. Say in the report which of the two it was.
