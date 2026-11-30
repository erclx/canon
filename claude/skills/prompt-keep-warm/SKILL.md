---
name: prompt-keep-warm
description: Keep this session's prompt cache warm with an hourly ping until a set time
argument-hint: <stop time>
disable-model-invocation: true
metadata:
  family: parallel
---

Keep this session's prompt cache warm until $ARGUMENTS. Start a loop at a 55-minute interval whose prompt is exactly: "keep-warm ping: if it is past $ARGUMENTS, stop this loop, otherwise reply ok and nothing else." Do no other work on a ping.
