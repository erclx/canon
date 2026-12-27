---
name: prompt-keep-warm
description: Keep this session's prompt cache warm with a ping every 55 minutes until a set time
argument-hint: <stop time>
disable-model-invocation: true
metadata:
  family: answer
---

Keep this session's prompt cache warm until $ARGUMENTS. Start a self-paced loop, with no fixed interval, whose next wake is always 55 minutes out and whose prompt is exactly: "keep-warm ping: if it is past $ARGUMENTS, stop this loop, otherwise reply ok and nothing else." Do no other work on a ping.
