---
name: prompt-keep-warm
description: Why the keep-warm loop is a saved prompt, and why its scheduled prompt stays plain text
---

# Prompt keep warm requirement

## Gap

Without this prompt, a user who steps away from a session through a usage window comes back to a cold prompt cache, and setting up the ping loop by hand means retyping the interval and the stop condition each time. A fixed 55-minute interval fails too, since a cron step cannot hold it and a repeating job can start late enough to miss the cache.

## Must

- The sent prompt starts a recurring loop that pings until the stop time in the argument, then stops itself
- Each wake lands inside the hour the cache lasts
- Each ping does no work beyond its reply

## Must not

- Carry steps, guards, or lookups in the body, since a procedure belongs in a skill
- Name this skill as the loop's prompt, since a scheduled task cannot fire a user-only skill
