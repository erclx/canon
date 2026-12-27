---
title: Device classes reference
description: Where a project declares the device classes each surface supports, how a changed path matches a scope, and what the gate stage fails
---

# Device classes reference

The classes a project supports live under `[device-classes]` in `canon/config/app.toml`, or in `canon/config/device-classes.toml` before it, not in the record. A project with no table supports all three of phone, tablet, and desktop.

A `[device-classes]` table holds a `default` list and a `why`, and each `[device-classes.scopes.<name>]` table names a surface that differs. `canon docs app-config` lists every key in both.

```toml
[device-classes]
default = ["desktop"]
why = "The board is a two-dimensional canvas, exempt from Reflow"

[device-classes.scopes.landing]
groups = ["landing"]
paths = ["web/"]
classes = ["phone", "tablet", "desktop"]
why = "The landing page is responsive and meets phones first"
```

- A changed path matches a scope by a prefix in `paths`, and one matching no scope takes the default. A name in `groups` matches `canon design classes --group` alone, never a path.
- A change touching several surfaces takes the union of their classes
- `canon design classes` prints the classes for a group, a path, or the changed paths. A screenshot case has none, so it names its scope as `deviceScope` or captures at the default.
- A reader places a width under 600 in phone, 600 to 839 in tablet, and 840 and up in desktop
- The gate's Device classes stage fails a bad class name, an unknown key, or a missing `why`, rather than letting a reader drop a class

## Declaring fewer

Declare fewer only for content that needs a two-dimensional layout, such as a canvas or a drawing tool. Leaving phone out also drops the 320 reflow check, since WCAG Reflow exempts that content.

A record still carrying a `Device classes:` line under `## Layout` fails the same stage. Move its classes into `default` with a `why`, and delete the line.
