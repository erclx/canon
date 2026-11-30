---
description: Routes code placement, shape, and interface decisions to the skills that carry them, and library calls and vendor facts to current docs
---

# Code standards

## Placement

- Load the `canon:codebase-layout` skill before placing a new file.

## Shape

- Load the `canon:code-craft` skill before deciding the shape of a new function, class, or module.

## Interfaces

- Load `canon:api-design` before shaping a public function, flag or output, record format, endpoint, or caller-handled error.

## Outside facts

- Before calling a library API new to the codebase, or writing down how a third-party service, console, or platform feature behaves, read its docs for the version in use through `canon:search-craft`.
- Name what those docs leave open rather than guessing it, and settle it through `canon:plan-groundwork` only before a plan commits to it.
