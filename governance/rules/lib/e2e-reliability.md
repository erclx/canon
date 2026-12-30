---
description: Enforce settled waits and falsifiable guards in end-to-end tests
paths:
  - '**/e2e/**/*.ts'
  - '**/*.e2e.test.ts'
---

# End-to-end reliability standards

## Waiting

- Bound every settle with an explicit timeout. `toPass` defaults to none and ignores the expect timeout.
- Do not raise a timeout to clear a failure that reproduces under load. Replace the wait with a settle.

## Falsifiable guards

- Assert the set under test is non-empty before asserting a property over its members.
- Raise from an instrument that was refused rather than returning a value a passing assertion accepts.
- Run a new guard against the defect it was written for, and see it fail, before trusting it.
- Do not weaken an assertion to clear a failure. Narrow the wait instead.

## Before a review

- Run each new or changed end-to-end test 10 times in a row with retries off, on its own and never with the full suite. In Playwright, pass `--repeat-each=10 --retries=0`.
- Write the command and the count that passed in the pull request, and fix a test that failed even once.

## Reproducing a failure that only appears in CI

- Reproduce under `Emulation.setCPUThrottlingRate` rather than by rerunning the gate.
- Vary the condition under suspicion deliberately. Do not compare counts across runs that differed in something uncontrolled.

## Authority

- Follow `.claude/rules/canon/lib/testing-ts.md` for file placement and test naming.
