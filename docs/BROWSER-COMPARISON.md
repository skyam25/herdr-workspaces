# Browser hosting for Herdr surfaces

December 14, 2026

The shared Surfaces app now offers [experimental macOS docking](GUIDE.md#dock-a-surface-on-macos) for one existing window. Pixel still handles in-pane work. The direct renderer already handles drawing and review. The dock tracks the Herdr window independently.

## What the other mods do

[Cockpit's slot](https://github.com/quaresc/cockpit/blob/main/app/mods/cockpit/web.js) calculates its position from the layout and measured insets. The [Electron dock](https://github.com/quaresc/cockpit/blob/main/browser/main/dock.js) also needs the Herdr window's position on the display and which windows sit above it. It hides during moves and restores afterwards. Its [entry point](https://github.com/quaresc/cockpit/blob/main/browser/main/index.js) is macOS-only. Herdr 0.1.21's mod window API gives us visibility and active state but no global frame. A layout block by itself cannot position a native window.

[Herdr Web Tab](https://github.com/Stormxftw/herdr-webtab/blob/main/mods/webtab/node/webtabd.mjs) runs a headless browser and sends JPEG frames over a file-backed path. Its [view](https://github.com/Stormxftw/herdr-webtab/blob/main/mods/webtab/main.js) keeps older frames visible during image decoding and forwards input. This adds another input and image transport to maintain alongside Pixel. Neither mod gives us an embedded platform web view. Track [Herdr #853](https://github.com/herdrdev/herdr-app/issues/853).

## Headless comparison

On Apple silicon, macOS 27.2.1 and Node 26.15.0, the [driver](../surface/app/scripts/verify-web.mjs) ran our loopback board in cached Playwright Chromium headless shell build 1255. The viewport was 1750 × 1070 at scale 2. Each stroke produced 241 pointer moves. One run, no live Herdr window or external browser mod.

| Measurement | Direct | With CDP JPEG capture |
|---|---:|---:|
| Page animation frames per second | 45.4 | 45.1 |
| Captured JPEG frames per second | — | 29.7 |
| JPEG traffic at quality 85 | — | 1.3 MiB/s |

The direct run measured 12.7 ms at the 95th percentile from pointer movement to the next animation frame. Capture produced 239 frames. These figures exclude file writes, GPUI decoding, on-screen display and input forwarding. The difference between renderer and capture rates is not a measured gain over Pixel.

All 18 checks passed. The [board](../surface/evidence/browser-comparison/after-stroke.png) survived a tab change, a 640 × 760 viewport and a return to full size. Done exported a sketch. A [review pin](../surface/evidence/browser-comparison/page-pinned.png) reached fake delivery with its picture. The fixture verified the reviewed page had no host bridge.

Run from the repository root with a built Surface app and Playwright Chromium installed. Set `HWS_VERIFY_CHROMIUM` to an existing headless executable if necessary. The driver prints the unique directory holding its evidence.

```sh
HWS_COMPARE_HOSTS=1 node surface/app/scripts/verify-web.mjs chromium
```

## Dock implementation and remaining checks

The [slot](../mods/hws-panel/dock.js) sits at the far right, spanning the viewport height. The [native helper](../surface/dock.swift) finds a single Herdr window and reports its frame and whether another window covers it. The [host](../surface/dock.cjs) waits for two stable samples before showing the surface. It restores the original bounds on undock.

The [Electron fixture](../surface/test/verify-dock.cjs) uses a synthetic Herdr frame, the real Pixel Electron binary and a test text area. It checks placement, changing width, hiding, restoring the bounds, and keeping text in the same renderer. It does not establish live focus behavior or frame rates. The [lifecycle tests](../core/test/dock.test.js) cover the failure paths.

- In a disposable Herdr workspace, verify that the slot hides under a modal dialog, the palette or a minimized window and follows only the owning agent.
- Test mixed-scale displays, moving and resizing, full screen, focus return, clipboard, file drops, keyboard shortcuts, multiple boards, writing notes and switching between Chat and Terminal. Compare actual displayed frame times and input latency with Pixel in the same window.
- Keep the current Linux route. Neither a macOS-only tracker nor JPEG capture solves cross-platform native embedding.
