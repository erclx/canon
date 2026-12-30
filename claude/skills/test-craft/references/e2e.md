---
title: End to end tests
description: Which journeys earn a browser run, how to settle rather than pause, why motion is off by default, and how isolation and sharding keep the suite fast, with two worked failures
---

# End to end tests

Read this before writing the first end to end test for a change. A browser run across the real site is the most expensive test a project owns and the most exposed to timing, so every one written here has to be one no lower layer could have been.

Read the settle, guard, and run-scope rules in the project's end to end reliability and test scope rules once they load. They fire on a read of an existing end to end file, and not on the creation of a new one, so the two floors below are repeated here for the session writing its first spec.

## What earns a browser run

- A journey across routes a user cannot lose without the product failing, such as sign up or check out ([Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html)).
- Behavior only a real browser computes across the whole page: layout at a breakpoint, scroll position, focus crossing a route, motion.
- Not a state a component test can reach. Loading, empty, and error states, a toggle, and a validation message belong one layer down, even on a page with other end to end coverage.
- Not copy. Asserting exact wording in a browser run makes every copy edit a failure across every engine the gate runs.

Suites dominated by end to end tests inflate both runtime and flake ([Google Testing Blog, 2015](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html)). Nothing fixes a count ceiling, and the right shape depends on the architecture ([Pyramid or Crab](https://web.dev/articles/ta-strategies)). A site whose behavior is mostly layout and motion carries more browser tests than a form-heavy app, and each one still has to earn its place.

## Settle on conditions

- Assert with a web-first assertion that retries until the condition holds. A manual visibility check reads once and does not retry ([best practices](https://playwright.dev/docs/best-practices)).
- Lean on actionability for clicks and fills, which wait out an animation on their own ([actionability](https://playwright.dev/docs/actionability)). A read does not wait, so poll it.
- Never pause for a fixed duration to stand in for a condition. Reserve a fixed window for asserting that nothing happened across it.
- Settle a smooth scroll on the `scrollend` event. Fall back to a stillness window only when the target was already in view.

An element counts as stable once it "has maintained the same bounding box for at least two consecutive animation frames", which is why an action needs no wait of its own.

## Act once the app is ready

Actionability proves a control can take a click, and says nothing about whether the app finished the last step. A step meeting every element check still fails when the app has not yet counted the one before it.

### Wait on the app's own signal

Settle on the state the app shows once it took the last step, then act. Element readiness alone is the wrong condition.

- Assert the signal with a web-first assertion before the next action, such as a control turning enabled, a count updating, or a value the page announces
- Drive a click or fill through the locator, whose actionability checks count a control disabled under an `aria-disabled` ancestor ([actionability](https://playwright.dev/docs/actionability))
- A press, a focus, and a project's own helper that clicks by script or coordinates run no such check, so assert `toBeEnabled` on the control first

### Retry an action the app may refuse

Some apps refuse an early action by design, such as a click landing before a frame reports in. Retrying it is a settle on its effect, and the same retry around an action that can land twice is a new bug.

- Wrap the action and an assertion on its effect in one `expect(...).toPass()` block, so the block repeats until the effect holds ([assertions](https://playwright.dev/docs/test-assertions))
- Give the block a `timeout`, since `toPass` defaults to 0, and give each assertion inside a short one, so an attempt fails fast and the block retries
- Retry only an action whose second landing changes nothing once the first took. Send a create, a send, or a toggle to the readiness wait above.

This is the one place a browser test puts a side effect inside a retry. `component.md` forbids it for the simulated DOM's wait, whose callback reruns on every poll and holds no action meant to repeat.

## Motion off by default

- Run with motion reduced unless the test asserts motion, and opt back in per test with `page.emulateMedia({ reducedMotion: 'no-preference' })`.
- Set it once in the config's `use` block as `contextOptions: { reducedMotion: 'reduce' }`, since the option defaults to `'no-preference'` ([BrowserContext options](https://playwright.dev/docs/api/class-browser#browser-new-context)).
- From Playwright 1.50 a top-level `use: { reducedMotion: 'reduce' }` works too ([TestOptions](https://playwright.dev/docs/api/class-testoptions)). Before 1.50 it is no test option, so a spec asserting the media query catches it

A site honoring the reduced preference then has nothing to wait out in any test that does not opt back in.

## Isolation and speed

- Give every test its own state: a fresh context, its own account or seed, nothing left behind for the next test.
- Speed a slow suite with parallel workers and sharding rather than by cutting waits ([best practices](https://playwright.dev/docs/best-practices)).
- A suite that fails once workers rise carries timing-sensitive assertions, and those are the tests to move down a layer
- Capture a trace on the first retry rather than a video on every run ([best practices](https://playwright.dev/docs/best-practices)).
- Count the cost before adding a test: its runtime, times every engine in the matrix, times every push. That product is what the gate charges each later change.

### Sharding across machines

A shard is one slice of the suite on its own machine, and how evenly the slices cut decides what sharding saves.

- Shard a long suite across CI machines, where the `ci-workflow` skill shapes the jobs and sets the count.
- Turn on `fullyParallel` only where every test owns its state, such as its own server or data folder for a spec that writes ([sharding](https://playwright.dev/docs/test-sharding)).
- Keep spec files small and evenly sized while `fullyParallel` is off, since a shard then takes whole files and one long file sets its time.

### Several sessions on one machine

Each session starts its own run and sees no other, so a cap on one run's workers still lets three runs fill the machine. Tests then time out and pass once it has room.

- Put the limit in the test setup, where every run meets it. An instruction to take turns is forgotten, or makes sessions wait for nothing.
- Count the heavy thing a test starts, such as a browser or an app window, and never the runs, since one run can start several
- Allow about half the cores in total, so the number of places is half the cores divided by what one of them loads, and never below one
- Have a run that finds no place wait and say so, and keep that wait out of the test's own timeout, such as in a worker fixture with `timeout: 0` ([timeouts](https://playwright.dev/docs/test-timeouts))
- Hold each place with a lock kept outside any checkout that ends with its process, so a crash frees it

## Two worked failures

Both failures were fixed by moving the assertion down a layer rather than by tuning the browser run.

### A copy assertion in a browser run

A portfolio site's home spec asserted the exact wording of its about section. A one-line copy edit then failed three engines in continuous integration, and the deploy waited on it.

- The breaking change was a decision rather than a bug, which makes the assertion a change detector
- The copy belonged in a unit test beside the module holding it, and the browser run needed at most the section's presence

### A settle that narrowed a failure without removing it

A focus-ring spec replaced a fixed pause with a condition wait on a scripted focus read. The next trunk push still failed one engine on every attempt with the condition timing out, and flaked a second test in the file, which skipped the deploy.

- The settle was correct and the layer was wrong. An assertion whose result depends on how loaded the CI machine is keeps failing at the layer where load decides it.
- Moving the focus behavior to a real-browser component test takes it off the whole-site run
