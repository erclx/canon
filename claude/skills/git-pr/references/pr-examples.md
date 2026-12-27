---
title: Pull request examples
description: The body template holding every section in order, and a correct and an incorrect body with the rule each line follows or breaks
---

# Pull request examples

The rules each example follows sit in `pr.md` beside this file.

## Template

Every section a body may carry, in order.

```markdown
## Summary

<Action Verb> <Direct Object> to <Result>.

Closes #<number>

## Outcome

<The command that produces the shape, in a console fence, each line opening on $>

<Its record, in a json fence laid out as jq . prints it, with placeholders for the values>

<The result it writes, in a fence of its own kind such as markdown or yaml>

## Technical context

<details>
<summary>Decisions and their reasons</summary>

**<Decision in a few words>.** <Why this approach, what the code can't show, and any shortcoming>

**<Next decision>.** <Why>

</details>

## Testing

- [ ] <Human-only check> (<which human, why>)

Not run: <command>, declined by the operator.

<details>
<summary><N> checks passed</summary>

- [x] <Command run> <observed result>
- [x] <Test file run> <observed result>

</details>

## For the reviewer

- <What the reviewing session should confirm>

## Key changes

<details>
<summary>Files by area, <N> groups</summary>

**<Area a reviewer opens together>**

- <Verb> <specific component/file/function> (<reason if non-obvious>)
- <Verb> <specific component/file/function>

**<Next area>**

- <Verb> <specific component/file/function>

</details>
```

Four notes on what the template leaves open.

- Five Key changes bullets or fewer take no fold and no labels, and a Technical context of 80 words or fewer or a single passed box takes no fold, since folding so little hides more than it saves
- An open box is never inside a fold, so a Testing section with nothing passed carries none and one with everything passed is the fold alone
- Put each `<details>` and `<summary>` tag on a line of its own, since `canon pr merge` drops only such a line from the commit, and keep the blank lines around what it holds so GitHub renders it
- Leave the reel block out, since `canon pr body --reel` writes it first under Outcome once the pull request exists

## Correct

Each line's comment names the rule it follows.

```markdown
## Summary

Update auth middleware to enforce jwt expiration checks. # imperative + direct object + result

## Technical context

<details>
<summary>Decisions and their reasons</summary> # past 80 words, so folded

**Stateless sessions.** Expiry lives in the token, so any instance can reject it without a shared store. A revoked token stays valid until it expires, which an hour's lifetime bounds. # bold lead-in + why + shortcoming

**Clock skew.** A 30-second window absorbs drift between instances, so a token can outlive its expiry by that much. # decision + shortcoming

**Missing expiry.** A token with no expiry is rejected rather than given a default, since a default would accept every token an older client signed. Those clients sign in again once after the release. # decision + why + cost

</details>

## Testing

- [ ] Staging smoke test (release owner, needs staging credentials). # unchecked and in view + which human + why

Not run: `npm run eval:auth`, declined by the operator. # a declined paid run, so no box

<details>
<summary>2 checks passed</summary> # two or more passed, so folded under what is still open

- [x] `npm run test:auth` passes, 42 tests. # command run + observed result
- [x] Expired token rejected with a 401 against a local server. # edge case + what happened

</details>

## For the reviewer

- Confirm the 401 and 403 split reads correctly for the public API. # a request, not a test result

## Key changes # last, so the reason and the result come first

<details>
<summary>Files by area, 2 groups</summary> # past 5 bullets, so grouped and folded

**Validation** # bold label on its own line, no period

- Add `verifyExpiration()` to `src/auth/validators.ts`. # specific function + file path
- Add the clock skew window to `src/auth/config.ts`. # one change per bullet
- Reject a token with no expiry in `src/auth/validators.ts`. # a second change to one file, its own bullet

**Session handling** # one label per area a reviewer opens together

- Refactor `AuthService.authenticate()` to handle 401 codes. # named component + clear change
- Clear the session cookie in `src/auth/session.ts` on a 401. # names the trigger
- Cover both paths in `src/auth/session.test.ts`. # the test beside its change

</details>
```

## Performance

A `perf` body carries the headline number, a table under Outcome, and what it trades.

```markdown
## Summary

Cache the directory walk to cut a repeat scan. A 200-file scan drops from 41 ms to 12 ms.

## Outcome

| What was measured        | Result | Baseline | Conditions         |
| ------------------------ | ------ | -------- | ------------------ |
| Scan of 200 files, run 1 | 12 ms  | 43 ms    | warm cache, 3 runs |
| Scan of 200 files, run 2 | 12 ms  | 40 ms    | warm cache, 3 runs |
| Scan of 200 files, run 3 | 11 ms  | 40 ms    | warm cache, 3 runs |

## Technical context

**Stale entries.** The cache holds a walk until the process exits, so a file added mid-run is missed.

## Key changes

- Add a walk cache to `src/scan/walk.ts`.
```

## Incorrect

Each line's comment names the rule it breaks.

```markdown
## Summary

This PR updates the authentication system to be more robust. # "This PR" opener + buzzword

## Key changes # ahead of the reason, where it belongs last

### Middleware # H3 inside a body

- Updated auth middleware files # vague, no specific component, no period
- The old system used to check tokens differently # describes historical behavior

## Technical context

- Tokens are stateless now. # a bullet

The skew window trades precision for no shared store. # mixed with a paragraph in one section

## Testing

- Tested manually # no specific command or case
- [ ] `npm run test:auth` # unchecked box for a check the agent can run
- [ ] `npm run eval:auth` (the operator declined the spend) # an open box for a run nobody owes
- [ ] The reviewing session confirms the error split reads correctly # a reviewer request, belongs under `## For the reviewer`
```
