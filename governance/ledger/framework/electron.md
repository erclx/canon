---
title: Electron rule ledger
description: Sources for governance/rules/framework/electron.md, one row per bullet
---

# Electron rule ledger

The field is desktop application engineering on Electron, and the authority is the Electron project's own documentation, read from the `docs/tutorial/` folder on the `main` branch of its repository, the source of electronjs.org. The rule holds the security checklist items a model gets wrong in main-process and preload code. A bullet restating a default stays as a floor against a project turning it off, and its row names the version that made it the default.

The `paths` globs cover every TypeScript and JavaScript source file, as `governance/rules/framework/nextjs.md` does for its own. A main-process entry sits wherever a project puts it, so a list of file and folder names leaves the window, IPC, and updater code of an entry outside it with no checklist loaded. Detection keys on the `electron` dependency, so only an Electron project gets the rule offered. The cost is that the rule also loads on renderer files, and on a web app kept beside the desktop app.

## Renderer settings

| Bullet                                        | Source                                                                                                                                                                                                                                                                                                                                                                                                               | Read                      |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| No `nodeIntegration` for remote content       | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 2: "It is paramount that you do not enable Node.js integration in any renderer ... that loads remote content", the default since Electron 5.0.0                                                                                                                                                                           | 2026-12-10, Electron main |
| Keep `contextIsolation`                       | [Context isolation](https://github.com/electron/electron/blob/main/docs/tutorial/context-isolation.md): "Context isolation has been enabled by default since Electron 12, and it is a recommended security setting for _all applications_", and [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 4: "_Disabling context isolation_ ... _also disables process sandboxing_" | 2026-12-10, Electron main |
| Keep the sandbox                              | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 4: "This recommendation is the default behavior in Electron since 20.0.0", and "You should enable the sandbox in all renderers"                                                                                                                                                                                           | 2026-12-10, Electron main |
| Keep `webSecurity` and block insecure content | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), items 6 and 8: "Do not disable `webSecurity` in production applications", and setting `allowRunningInsecureContent` to `true` "disables that protection" against mixed content                                                                                                                                                 | 2026-12-10, Electron main |

## Content

| Bullet                         | Source                                                                                                                                                                                                                                                                           | Read                      |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| HTTPS and WSS for remote loads | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 1: "Any resources not included with your application should be loaded using a secure protocol like `HTTPS`", and "we recommend the use of `WSS` over `WS`"                            | 2026-12-10, Electron main |
| A Content Security Policy      | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 7: a CSP is "an additional layer of protection against cross-site-scripting attacks and data injection attacks", delivered by HTTP header or, where that cannot reach, a `<meta>` tag | 2026-12-10, Electron main |
| Custom protocol over `file://` | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 18: "Pages running on `file://` have unilateral access to every file on your machine", with `protocol.handle` named as the way to serve a custom protocol                             | 2026-12-10, Electron main |

## IPC and preload

| Bullet                    | Source                                                                                                                                                                                                                                                                                                   | Read                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Check the sender's origin | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 17: "You should be validating the `sender` of **all** IPC messages by default", with the example checking `senderFrame.origin` and the note "Use the origin, not the URL"                                     | 2026-12-10, Electron main |
| One wrapper per message   | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 20: "Exposing raw APIs like `ipcRenderer.on` is dangerous", and passing a callback through directly hands the renderer the `IpcRendererEvent`, whose `sender` reaches "the underlying `ipcRenderer` instance" | 2026-12-10, Electron main |

## Navigation and windows

| Bullet                         | Source                                                                                                                                                                                                                                                                           | Read                      |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Limit navigation by origin     | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 13: "Navigation is a common attack vector", and "a `startsWith('https://example.com')` test would let `https://example.com.attacker.com` through", so it recommends Node's URL parser | 2026-12-10, Electron main |
| Deny unexpected windows        | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 14: "We recommend that you register a handler to monitor the creation of windows, and deny any unexpected window creation", with the example returning `{ action: 'deny' }`           | 2026-12-10, Electron main |
| Checked URLs to `openExternal` | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 15: "When openExternal is used with untrusted content, it can be leveraged to execute arbitrary commands"                                                                             | 2026-12-10, Electron main |

## Packaging

| Bullet                             | Source                                                                                                                                                                                                                                                                                                                                                                                       | Read                      |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `nodeCliInspect` off               | [Security](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 19: `runAsNode` and `nodeCliInspect` "can be used to execute commands on the device through your application", and [Fuses](https://github.com/electron/electron/blob/main/docs/tutorial/fuses.md) lists `nodeCliInspect` with "**Default:** Enabled" and "Most apps can safely disable this fuse" | 2026-12-10, Electron main |
| `runAsNode` off after `fork` moves | [Fuses](https://github.com/electron/electron/blob/main/docs/tutorial/fuses.md), `runAsNode`: "**Default:** Enabled", and "With this fuse disabled, `child_process.fork` throws", recommending Utility Processes instead                                                                                                                                                                      | 2026-12-10, Electron main |

## Declined

Every checklist item the rule leaves out, grouped by why.

### Already the default and rarely turned on

- Left out item 9, experimental features, and item 10, `enableBlinkFeatures`. Both are off by default and a model has no reason to reach for them, so the bullets would load without preventing a mistake.
- Left out items 11 and 12 on `<webview>`, whose `allowpopups` is off by default. The checklist itself steers new code toward `WebContentsView`.

### Procedure rather than a line of code

- Left out item 5, a permission request handler on every session loading remote content. It turns on which permissions each site needs, a project call no one-line bullet can fix.
- Left out item 16, a current Electron. Upgrading is a release process, and no bullet verifies against a line of main-process code.
