---
description: Enforce Electron's security checklist on main-process and preload code
paths:
  - '**/main.{ts,js,mjs,cjs}'
  - '**/preload.{ts,js,mjs,cjs}'
  - '**/electron/**'
  - '**/src/main/**'
  - '**/src/preload/**'
---

# Electron standards

## Renderer settings

- Never set `nodeIntegration: true` on a window, view, or `<webview>` that loads remote content.
- Never set `contextIsolation: false`, which also turns the sandbox off. Isolation is the default since Electron 12.
- Never set `sandbox: false` on a renderer. The sandbox is the default since Electron 20.
- Never set `webSecurity: false` or `allowRunningInsecureContent: true` in a production build.

## Content

- Load every resource the app does not bundle over `https:` or `wss:`, never `http:` or `ws:`.
- Set a Content Security Policy on every page the app loads, through a response header or a `<meta>` tag.
- Serve local pages from a custom protocol through `protocol.handle`, not `file://`, whose pages can read any file on disk.

## IPC and preload

- Check `event.senderFrame.origin` against an allow-list in every `ipcMain` handler before acting or replying.
- Expose one wrapper per message through `contextBridge`, never `ipcRenderer`, its `on`, or a callback handed the IPC event.

## Navigation and windows

- Block navigation in a `will-navigate` handler, or allow-list it by the parsed `URL` origin, never a string prefix.
- Return `{ action: 'deny' }` from `setWindowOpenHandler` for every window the app does not expect.
- Pass `shell.openExternal` only a URL the app built or checked against an allow-list, never raw renderer input.

## Packaging

- Turn the `nodeCliInspect` fuse off through `@electron/fuses`, since it is on by default.
- Turn `runAsNode` off too once any `child_process.fork` call moves to `utilityProcess`, since `fork` throws without it.
