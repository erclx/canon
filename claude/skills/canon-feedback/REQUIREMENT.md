---
name: canon-feedback
description: Why a toolkit defect is reported from session context alone, and what filing it through the CLI replaces
---

# Canon feedback requirement

## Gap

Without this skill, a toolkit defect noticed in a target project dies with the session. The user retypes a report later without the context, so it is reported badly or not at all. A block printed in chat needs a copy-paste into another repository, which gets skipped under time pressure, and a report naming no surface cannot be routed.

Asked to report, a session also starts diagnosing, which spends the context the report was meant to capture and yields a diagnosis from a project that cannot see the toolkit's source.

## Must

- Build the report from session context, titled by the problem and renamed in the same run when the CLI cut it, naming the surface and its type, with the stated fallback for a field it cannot fill
- Carry the whole request in the report body, and what came after filing in a follow-up the CLI checks for links and for whether the fix still holds, never a hand-written comment
- File through the CLI alone, as an issue unless the operator says board, when `--board` files a private task on the toolkit checkout on this machine and writes nothing public
- Print the task path or issue URL on its own line, or the block and the reason when filing fails, and send a live orchestrator on that board one line naming the task
- Hold a report the operator marks sensitive on a public route, since an issue leaves the machine

## Must not

- Pick the board for the operator, or open an issue unasked for a report they wanted on it
- Probe the project, list files, grep, or read toolkit surfaces to enrich the report
- Guess the surface type when the session is ambiguous
- Diagnose or fix, which needs the toolkit's source rather than the target's
- Report from a session holding nothing that points at a toolkit issue

## Out of scope

- Fixing the defect, which happens in the toolkit repository against its own source
- Draining the queue this fills, which the toolkit's maintainers do in its own repository
- Filing an issue against the current project, which `git-issue` owns
- Complaints about tooling the toolkit does not own
