---
name: write-hook
description: Why a session writing a Claude Code hook needs the harness's exit, stdout, and stdin contract stated with sources, and where that practice stops short of wiring and the code a hook hands off to
---

# Write hook requirement

## Gap

Without this skill, a session writes a hook the way it writes any shell script. It reaches for `set -e`, reads the payload with `cat`, trusts an unchecked `jq -r`, and lets a stray line reach stdout, and each of those changes what the harness decides without failing a test.

Nothing a hook author loads states the contract, so a hook blocks on a value it could not read, injects an order the model treats as injection, or repeats a check something else already holds. Each firing costs every session a turn or injected text, so a hook nobody measured costs more than the miss it catches.

## Must

- State the exit, stdout, and stdin contract as rules a session can act on, each tied to the source that states it
- Hold a new hook to the tests of being the one check behind its rule, firing on real misses, and having its output read
- State that a hard deny belongs in the permission system and a hook backs it up
- Close with excuses, red flags, and a checklist a session runs against the script it wrote, with each source adopted and declined in `references/adopted.md`

## Must not

- Name a path, a hook, or a count true of one checkout, since the body ships to every project
- Restate shell practice a model already holds beyond the items a hook changes
- Fire on anything but a hook script edit or the question of whether something should be a hook

## Out of scope

- Wiring a hook or a permission rule into settings, which `update-config` owns
- The shape of the command a long hook hands its logic to, which `code-craft` owns
- Which layer a hook's test belongs at, which `test-craft` owns
