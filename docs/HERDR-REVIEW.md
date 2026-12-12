# Herdr long-session review, December 12, 2026

## What could turn several panels red at once?

The strongest lead is accumulated work in the window's shared JavaScript engine. The red boxes were gone at both status checks. The exact error and a heap sample from the incident are missing, so the cause remains unconfirmed.

* At inspection the app had been open over three days with 44 tabs across 24 spaces. Its physical footprint stayed around 632 MiB over a short sample. Core and the older processes serving active terminals looked stable. No Pixel surface was running. Process memory includes native allocations and cannot tell us how full the JavaScript heap was.
* Herdr [keeps hidden copies](https://github.com/herdrdev/herdr-app/blob/v0.1.21/src/window.rs#L1524) and sets a [256 MiB QuickJS limit](https://github.com/herdrdev/herdr-app/blob/v0.1.21/crates/herdr-shell/src/engine/quickjs/sandbox.rs#L407). If a [new mod fails to load](https://github.com/herdrdev/herdr-app/blob/v0.1.21/src/window.rs#L2081) at 75% usage or above, or runs out of memory, Herdr can [rebuild the window's mod engine](https://github.com/herdrdev/herdr-app/blob/v0.1.21/src/window.rs#L4688). A new tab mounts a header, so this could explain the recovery. Opening a tab does not always reset the engine.
* [Herdr #1643](https://github.com/herdrdev/herdr-app/issues/1643) describes similar simultaneous failures. If this happens again, save the first box's exact text, the time and `herdr-app status` before opening a tab. An interrupted render points toward a time budget. An allocation failure points toward heap pressure. A null exception alone is inconclusive.

## What changed

The former pane header raced a five-second timer against the same unresolved command. Each tick attached another callback until a command arrived. In a standalone QuickJS test with a mocked clock, one idle header grew from 56,017 to 6,691,601 bytes after 17,280 ticks (24 hours). With a direct command wait the same test went from 54,716 to 54,844 bytes. These figures measure only the isolated loop. Herdr's live heap usage across tabs remains unknown.

| Area | Changes and remaining limits |
| --- | --- |
| Headers, Chat and Viewer | Await one command directly. Herdr cancels the task when the copy is unloaded. Headers also share a terminal snapshot per refresh interval. |
| Chat | Cancel quiet folder watches on poll, keep one permission watcher across agent changes, retain one helper transcript and bound folder, status and model caches. Clear old measurements and results. Loading earlier history can still temporarily increase memory. |
| Viewer | Keep six loaded previews per viewer. File tabs remain available and evicted files reload from disk. Drop superseded reads and release editor and scrolling handles. Retain tab metadata for layouts that still have the viewer. |
| Sidebar and parked agents | Limit concurrent subprocesses and forget missing terminal IDs. A gap between missing-pane observations no longer counts toward closing an agent. |
| Surface | Release timed-out readiness callbacks, failed sends and empty poll sets. Recheck a file once after starting its watcher to cover a missed initial event. Review servers retain one port per project until their host closes. |

## Updates and embedding

Installed [Herdr 0.1.21](https://releases.herdr.dev/app/latest.json) and [Core 0.1.23](https://releases.herdr.dev/core/latest.json) matched the release feeds. The three fork bases matched the shipped mods. The [December 8 release](https://github.com/herdrdev/herdr-app/blob/v0.1.21/CHANGELOG.md) addressed busy-window typing and scrolling on macOS.

Keep the shared pop-out app for boards and the native Viewer for reading files. Use patched Pixel for Pop in. Pixel went from 0.3.17 to 0.4.11. The patched terminal test saw 65 partial updates while typing, zero full repaints and zero idle frames during its sample. It also saved and exited. This does not establish a new full-window frame rate in Herdr.

The existing loopback web host is the best candidate for direct embedding. The headless drawing check measured 45.3 fps in Chromium and 60.1 in WebKit over 241 moves each. Those results exclude Herdr and terminal transport. Revisit after [the browser mod request](https://github.com/herdrdev/herdr-app/issues/853) or [shared-memory frame support](https://github.com/herdrdev/herdr-app/pull/704) lands. Verify note editing, audio, focus and live Herdr drawing before changing defaults.

The Pixel host stays on React 19.2.9 to match its peer requirement. Pixel supplies Electron 45.5.0. The separate app uses React 19.3.1 and Electron 45.7.0. Updated Tiptap, Mermaid conversion, the build tools and both lockfiles. Production audits were clear. The app's full audit fell from 31 findings to one moderate [glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) in electron-builder's dependencies. Its asar dependency uses the legacy callback API. A forced glob 14 upgrade would break that API. Recheck when the packager updates.

## Verification and gaps

CLI, plugin, mods, native mod checks, 91 forced states including two negative controls, Surface unit tests, TypeScript and the production build passed. One platform-specific CLI test was skipped. The isolated terminal driver passed 30 checks across seven scenarios. The browser driver passed 30 checks. All 32 selected Electron scenarios passed, including editable diagrams, review and pasted-image delivery. Console output included review resource 404s and a blocked temporary `att:` image URL. The attachment bytes were verified on disk. The unsigned standalone packaging check warned that two upstream Agent Brief plugin directories are absent from this workspace copy.

The tests used fixtures and accelerated time. A multi-day run of the updated mods in a live window is still needed to confirm the original symptom is gone.
