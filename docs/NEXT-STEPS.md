# Next steps

Handoff updated December 25, 2026. See the [README](../README.md) for setup, [guide](GUIDE.md) for workflows and [contract](CONTRACT.md) for interfaces.

## macOS CI

GitHub could not assign Apple Silicon runners in [run 49](https://github.com/skyam25/herdr-workspaces/actions/runs/49366357942) and [run 54](https://github.com/skyam25/herdr-workspaces/actions/runs/51752944757). The [CI workflow](../.github/workflows/ci.yml) now requests macOS 26 Intel for tests and fresh installs. The surface release still uses Apple Silicon. In [run 53](https://github.com/skyam25/herdr-workspaces/actions/runs/50996900915/job/157440427471), a fake hc could recreate its log during cleanup. The [signal tests](../plugin/tests/ask-hook.test.mjs) now discard that log.

Local checks on December 25, macOS 27.3.1. Both native Node 26.15.0 and Intel Node 22.24.0 under Rosetta passed 714 core tests, 665 mod tests and 154 plugin tests. One Linux-only test skipped per run. The sandbox blocked process inspection on the first mod run. The rerun passed outside the sandbox. All 150 repeated signal checks passed, as did the plugin suite on native Node 22.24.0. Verified both workflow matrices against the previous YAML. Fresh installs run on [GitHub Actions](https://github.com/skyam25/herdr-workspaces/actions/workflows/ci.yml).

## Workspace panel simplification

December 24, 2026 on macOS 27.3.1, Herdr 0.1.21 and Node 26.15.0. See the [design decisions](WORKSPACE-PANEL.md#simplification-pass), [dialog tests](../mods/test/project.test.mjs), [header simulations](../mods/test/simulate.test.mjs) and [paired Rex scenarios](../core/test/continuity-probe.mjs). All 665 mod tests and six project and continuity checks passed. One initial simulation still expected instructions in the collapsed header. Updated it to verify both states. All 105 [native state checks](../mods/test/forced-check.mjs) passed. The four updated files were installed. The installed panel matched the checkout and both passed the native checker with the existing reload timer warning. Inspected the live sidebar with Herdr’s screenshot command. The workspace panel was closed, so verification of its interactions used simulated actions and synthetic native states. No live gestures, agent launches, permission changes or user workspace edits.

## Project continuity follow-up

December 24, 2026 on macOS 27.3.1 and Node 26.15.0. [Scenario results and timings](CONTINUITY-BENCHMARK.md) cover three benchmark passes, two fresh agent pickups, [paired comparisons and replay](../core/test/continuity-probe.mjs), 714 core passes, 663 mod passes and 154 plugin passes. One Linux-only skip. Private pasteboard, process and native checks passed after sandbox restrictions blocked the first attempt. The installed panel matched the checkout and passed with a reload timer warning. Synthetic state only. No live model launches, real history connections, manual gestures or remote edits. Regenerate any outstanding Tidy proposal before review. See [panel recommendations](WORKSPACE-PANEL.md) for remaining work.

## Project continuity compared with Rex

December 24, 2026 on macOS 27.3.1 and Node 26.15.0. The [comparison and reproduction steps](REX-CONTINUITY-REVIEW.md) cover 446 passing Herdr checks, 27 passing Rex checks and three [diagnostics](../core/test/continuity-probe.mjs) with private fake desktop state and synthetic evidence. Corrected a diagnostic that looked for JSON errors on stderr. No live agent runs, desktop gestures or external edits.

Fix the Tidy replay first. A refreshed packet allowed an old proposal to overwrite a corrected note and report it as current. A history snapshot retained the correction. Registered Codex sessions were searchable but absent from Tidy, and the artifact scan missed loose meeting notes. The review proposes folder opt-ins, catch-up and source checks. No product changes or installation.

## Opening HTML from a Mac terminal

December 21, 2026 on macOS 27.3.1, Herdr 0.1.21 and Node 26.15.0. The full mod suite passed, including all 17 [Viewer tests](../mods/test/view.test.mjs). The sandbox blocked the native checker. Both the source and installed Viewer passed outside it. Only the [link handler](../mods/hws-view/link.js) was installed. The running hws layout reported the same two remote connection timeouts.

A simulated click through the installed handler produced a single `/usr/bin/open` call with the absolute path of the [sample HTML file](../surface/app/src/renderer/index.html). Launch Services identified Safari for that path. The photographed project was absent on this Mac. No live pointer click, browser launch or Linux desktop test.

Added the shortcut hint to the [focused local terminal header](../mods/hws-pane/main.js). All 637 mod tests passed, including the [pane checks](../mods/test/pane.test.mjs). Native checks passed for both source mods and the installed header. A live window capture confirmed the hint next to the folder in a Codex pane. The cropped header is in `.herdr-workspace/reviews/2026-12-21-html/header.png` locally. Narrow panes and a live Claude Code pane were not visually checked.

## Optional browser previews

December 19, 2026 on Apple silicon, macOS 27.2.1, Node 26.15.0, Herdr Desktop 0.1.21 and hc 0.1.23. The [browser command](../core/commands/browser.js) uses [herdr-web-browser v1.10.1](https://github.com/MattJColes/herdr-web-browser/releases/tag/v1.10.1) and Chrome for Testing 159.0.8154.112 on this Mac. The [guide](GUIDE.md#optional-browser) covers setup and shared sign-ins. Installed the browser controls and merged the agent menu changes without changing shortcuts, layout, logins or global agent instructions.

The CLI suite passed 692 tests with the Linux Trash check skipped. All 634 mod tests passed after rerunning six sandbox-blocked process and pasteboard checks. All 101 native states and controls behaved as expected. The three installed HWS mods passed validation with timer warnings in panel and work. Upstream passed 106 unit and four headless tests. See the [placement tests](../core/test/browser.test.js), [agent menu tests](../mods/test/actions.test.mjs) and [output tests](../mods/test/work.test.mjs).

A pseudo-terminal test with real Chrome and fake desktop commands covered local HTML, a loopback server, pane reuse and a parked Chat with another tab selected. A live background Herdr tab opened the browser beside a disposable cat terminal and returned the expected page snapshot. Herdr wrapped cat in a login shell, so the test checked its foreground process. Closing the test tab released the page. Local evidence is in `.herdr-workspace/reviews/2026-12-19-browser/integration.md`. Live Chat, agent sends, pointer interactions, Linux and performance remain untested.

## Workspace creation in the sidebar

December 18, 2026 on macOS 27.2.1, Node 26.15.0 and Herdr 0.1.21. The [sidebar simulations](../mods/test/simulate.test.mjs) reproduced the first space appearing in Other spaces before the manifest existed. After the [sidebar changes](CONTRACT.md#spaces-sidebar-section) all 631 mod tests passed, including first creation with a slow archive lookup, adopting a space, additions finishing out of order, abandoned requests, remote rows and failure recovery. Native checks passed for hws-new, hws-panel, hws-spaces and hws-actions with a panel reload timer warning. Tests used fake desktop commands. No live workspace creation, agent launch or pointer automation.

All 101 [native states and controls](../mods/test/forced-check.mjs) behaved as expected. Only the six changed mod files were installed after comparing their previous versions with the checkout. All six matched after copying. The installed mods passed native validation and the running window kept its layout, space, tab and focused pane. The same two remote connection timeouts remained. The local layout and actions menu have unrelated differences and were left alone.

## Read-only scratch review and throwaway activity

December 17, 2026 on macOS 27.2.1, Node 26.15.0, Herdr 0.1.21 and herdr-core 0.1.23. The [CLI](../core/commands/scratch.js) and [panel](../mods/hws-panel/sections.js) use an on-demand [read-only review](GUIDE.md#review-scratch-storage). No real workspaces were scanned for cleanup. After the review fixes, the full CLI suite passed 685 tests with one Linux-only Trash check skipped and all 626 mod tests passed. All 101 [native states and controls](../mods/test/forced-check.mjs) behaved as expected. [Panel simulations](../mods/test/simulate.test.mjs) used fake desktop commands.

Two independent Antigravity CLI reviews used a separate named Herdr core with temporary state and only the relevant source excerpts and tests. The first socket path exceeded macOS limits. A shorter temporary state path worked. The first panel review timed out after four minutes. A focused retry succeeded. Local transcripts are in `.herdr-workspace/reviews/2026-12-17-scratch/`.

- The CLI review identified ambiguous and unverifiable Codex logs that could still permit automatic closure, and path aliases that could make a file appear to duplicate itself. The fixes defer closure on conflicting logs, resolve relative paths and compare file identities. The [retirement tests](../core/test/retired.test.js) and [scratch tests](../core/test/scratch-review.test.js) passed all 44 checks after these changes.
- The same review flagged unnecessary reads. The scanner now skips external writers, prepares filename variants once and stops checking references at the limit. Only old, unselected throwaways with quiet live spaces need a Codex lookup.
- The panel review found that incomplete reports and empty errors could break the view, and an invalid relative path could escape scratch. [Report validation](../mods/hws-panel/context.js) now checks groups, totals and relative paths before displaying results. The panel supplies a fallback error and normalizes trailing slashes.

All 21 focused native panel states passed again after those fixes. The installed module matched the checkout. Native checks reported the usual reload timer warning and the app retained the two existing remote connection errors. No live Finder actions or visual inspection of the populated panel.

## Workspace panel and scratch folders

December 17, 2026 on macOS 27.2.1, Node 26.15.0 and Herdr 0.1.21. All 623 mod tests passed, including [file previews, folding, opening scratch and handling missing paths](../mods/test/simulate.test.mjs). The first run exposed outdated header and order expectations. The sandbox blocked private pasteboard and process tests, which passed on rerun. The [panel](../mods/hws-panel/main.js) passed native validation with a reload timer warning.

The [native state checks](../mods/test/forced-check.mjs) exposed a throwaway fixture that expanded the superseded list before the panel initialized it. The other 99 states and controls behaved as expected. The corrected fixture passed on its own. The installed panel matched the checkout and passed validation. The running window retained its layout and focus, with the same two remote connection timeouts. Its active space was outside a workspace, so the live flyout was not visually checked.

The CLI checks passed 118 tests with one Linux-only skip across [scratch](../core/test/scratch.test.js), [places](../core/test/places.test.js), [throwaway expiry](../core/test/retired.test.js), [lifetime](../core/test/lifetime.test.js), [archive](../core/test/archive.test.js) and [lifecycle](../core/test/lifecycle.test.js). These used isolated workspaces. Finder and Linux file-manager launches were simulated.

## Sidebar ordering

December 16, 2026 on macOS 27.2.1, Node 26.15.0 and Herdr 0.1.21. The CLI suite passed 677 tests with one Linux-only Trash skip. The [space tests](../core/test/spaces.test.js) cover both directions, workspace boundaries, Tasks and archive restoration with fake Herdr. All 617 mod tests passed, including [drag cancellation and menus](../mods/test/simulate.test.mjs) and [agent order, Chat, pins and navigation](../mods/test/shell.test.mjs).

The sandbox blocked process lookup tests and stalled the first native check. Rechecked outside the sandbox. All 99 [forced states and controls](../mods/test/forced-check.mjs) behaved as expected. Both mods passed native validation before and after installation with reload timer warnings. All five installed files matched the checkout. Herdr kept its layout and focus, with the same two existing remote connection timeouts. The [ordering controls](GUIDE.md#reorder-the-sidebar) were tested with simulated gestures. No live pointer interaction or changes to the user's sort choice.

## Cockpit-style docking

December 14, 2026 on Apple silicon, macOS 27.2.1, Herdr 0.1.21 and Node 26.15.0. [Docking](GUIDE.md#dock-a-surface-on-macos) is opt-in for one agent window. The CLI suite passed 675 tests with one Linux-only Trash skip, including [recipient validation](../core/test/surface.test.js) and [host lifecycle](../core/test/dock.test.js). All 611 mod checks passed, including [agent, Chat and palette simulations](../mods/test/dock.test.mjs). Both changed mods passed native validation with a panel reload timer warning. All 96 [forced states and controls](../mods/test/forced-check.mjs) behaved as expected.

The [Swift helper](../surface/dock.swift) identified the covered 1972 × 1230 Herdr window in a read-only sample. The [isolated Electron fixture](../surface/test/verify-dock.cjs) placed a real 616 × 1184 window against a simulated frame, resized to 504 × 1184, hid it and restored the original 600 × 540 bounds, renderer ID and unsaved text. No live layout changes, pointer automation or agent messages. Live focus, palette behavior, mixed-scale displays, full-screen fallback and Linux remain unverified.

The sandbox blocked the Swift cache, scratch lock and directory events. Rechecked outside the sandbox. A static API test rejected an import alias. Under load the first file update could race the watcher. Removed the alias, tracked the replaced file directly and tested repeated reports followed by real expiry. The final suites passed. The [comparison](BROWSER-COMPARISON.md#dock-implementation-and-remaining-checks) lists the remaining live checks.

## Navigation, recall and browser comparison

December 14, 2026 on Apple silicon, macOS 27.2.1, Node 26.15.0 and Herdr 0.1.21. All 608 [mod checks](../mods/test/) passed, including [navigation, rapid input and search](../mods/test/navigation.test.mjs). The CLI suite passed 671 tests with one Linux-only Trash skip. All 26 [session](../core/test/session.test.js), [review](../core/test/review.test.js) and [context](../core/test/context.test.js) checks passed again after adding paired previews. These used synthetic sessions and fake delivery. The initial header tests exposed a misplaced search button. A search fixture expected the assistant to win a tie that belongs to the prompt. Both were corrected. macOS blocked the sandboxed native check. Both changed mods passed native checks outside the sandbox with a reload timer warning for the panel. All 95 [forced states and controls](../mods/test/forced-check.mjs) behaved as expected.

The [browser comparison](BROWSER-COMPARISON.md) covers the [driver](../surface/app/scripts/verify-web.mjs) and its 18 passing checks with cached Chromium build 1255. Playwright's expected build 1259 was absent. The first tab test needed an explicit browser context. The rerun verified [drawing](../surface/evidence/browser-comparison/after-stroke.png) and [pinned feedback](../surface/evidence/browser-comparison/page-pinned.png). Direct rendering measured 45.4 fps and the JPEG stream delivered 29.7 fps before presentation. No third-party mods installed, live agent sends, live Herdr focus checks, WebKit or Linux checks.

## Portable installation

December 14, 2026 on Apple silicon, macOS 27.2.1, Node 26.15.0. All three [opt-in installation tests](../core/test/codex-registration.test.js) passed with separate home directories, including a checkout with spaces and shell punctuation. The [mod suite](../mods/test/) passed 597 tests. During a concurrent run, [the SIGTERM test](../plugin/tests/ask-hook.test.mjs) passed its assertions but teardown hit ENOTEMPTY when the final fake hc wrote its log. Added bounded retries to the test cleanup. On rerun, all 153 [plugin tests](../plugin/tests/) passed and 669 [CLI tests](../core/test/) passed with one Linux-only Trash check skipped. No live credentials, existing hooks or trust settings were used for setup tests.

## Local rollout and smoke checks

December 14, 2026 on macOS 27.2.1, Node 26.15.0, Herdr 0.1.21, hc 0.1.23 and Codex CLI 0.177.4. The [installer](../mods/install.sh) updated ten files across three mods. All 13 installed mods passed their native check with reload warnings about timers and pending tasks. The running window reported zero errors and kept the hws layout. All 103 source files across the three mods matched. The [CLI suite](../core/test/) passed 666 checks with one Linux-only skip, plus the new [Codex registration integration test](../core/test/codex-registration.test.js).

The installed Codex hook command registered two mock terminals in one folder, skipped an outside start and a child, and preserved both identities on resume and compaction. The installed CLI selected the expected mock terminal. With 200 synthetic tasks, including 50 reports of 4,000 characters, the full task list returned 247,645 bytes and the counts response returned 110 bytes. All four totals and all 200 topic links matched. This measures response size only. Tested the [hook](../plugin/hooks/codex-start.mjs) directly with simulated events and an isolated workspace. After the sandboxed check could not start, Codex `hooks/list` outside the sandbox confirmed the user-level SessionStart hook was enabled and untrusted. Automatic dispatch awaits [personal review in /hooks](https://developers.openai.com/codex/hooks/). No live provider messages were sent and no existing agent was restarted.

## Linked work and condensed chat

December 14, 2026 on Apple silicon, macOS 27.2.1, Node 26.15.0, Herdr 0.1.21, hc 0.1.23 and Codex CLI 0.177.4. The [worked example](LINKED-WORK.md) covers task and decision citations, worker runs and the optional Codex hook.

| Check | Result | Evidence |
| --- | --- | --- |
| CLI | 666 passed, Linux-only Trash check skipped | [Overlapping dispatch, delivery and resume](../core/test/todo.test.js), [workspace boundaries, direct links and ambiguous IDs](../core/test/context.test.js), [session recall](../core/test/session.test.js), [output sources](../core/test/output-add.test.js) |
| Mods | 597 passed | [Panel navigation](../mods/test/simulate.test.mjs), [14 chat items to three expandable sections and back](../mods/test/condensed.test.mjs), [task dialog](../mods/test/work.test.mjs) |
| Plugin | 153 passed | [Claude compact and optional Codex start hooks](../plugin/tests/plugin.test.mjs) |
| Native checks | Three changed mods passed. All 93 [forced states and controls](../mods/test/forced-check.mjs) behaved as expected, including the new list and detail views | [Panel](../mods/hws-panel/sections.js), [Tasks and Outputs](../mods/hws-work/main.js), [Chat](../mods/hws-chat/main.js) |

Initial failures exposed inherited session variables, invalid fixture headers and outdated command and placeholder assertions. Corrected those and reran. The sandbox blocked private pasteboard and process tests and stalled a native check. Stopped the stalled validation after the checks passed outside the sandbox. Herdr emitted reload warnings about pending timers and async work. The forced-state harness removed its generated test copies.

Tests used synthetic projects, mock terminals and hook inputs. No live provider messages, hook installation, GUI interaction, deployment or performance benchmarks. Claude CLI and local transcripts were unavailable. The separate Surface editor suite was not run. Check actual provider registration and pane focus in a disposable live workspace before release.

## Workspace and chat review

On macOS 27.2.1, Apple silicon and Node 26.15.0, all 408 panel and Tasks simulations passed. Separate in-memory probes reproduced duplicate worker starts and resumes, a task reply targeting a shell, a Codex link opening Claude and a generated summary appearing as a user turn. See the [review and evidence](WORKSPACE-CHAT-REVIEW.md) for scenarios, archived workspace patterns and proposed fixes. No runtime changes. Live sessions and window behavior remain untested. Claude CLI and local Claude transcripts were unavailable.

## Release checks for v0.5.22

Checked the [December 12 code](https://github.com/skyam25/herdr-workspaces/commit/8bad3568b1dadc12188e40c641d81b687e680f4a) with the plugin version bump on Apple silicon, macOS and Node 26.15.0. See [test commands](../CLAUDE.md#commands) and [GitHub Actions](https://github.com/skyam25/herdr-workspaces/actions).

| Suite | Local result |
|---|---|
| CLI | 657 passed. The Linux-only Trash test was skipped on macOS. |
| Claude plugin | 151 passed |
| Mods | 593 passed. The sandbox blocked the Codex process lookup tests on the first run. |
| Surface | 1,282 passed across 130 files. TypeScript passed. The sandboxed run was stopped after repeated CLI timeouts. |

The mod and Surface results are from reruns with access to local processes and sockets. Live Herdr interaction and a multi-day session remain untested for this release. The [December 12 review](HERDR-REVIEW.md) records the previous integration checks and remaining memory questions.

### Dependency follow-up

Updated Pixel and its native packages to 0.4.23. The host uses React 19.2.9 to satisfy Pixel's `~19.2.0` peer range. The editor uses React 19.3.1. Both production audits were clear. The v0.5.22 editor audit reported a [moderate glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) through the standalone packaging tools.

On the same Mac, all five zoom checks passed. The [isolated terminal driver](../surface/test/verify.py) passed [28 checks in seven full-frame scenarios and four more with patched frames](../surface/evidence/pixel-0.4.23.json). These covered sketch delivery, new and edited notes, page comments, an ended recipient, and saving on hangup and termination. Patched mode repeated the new-note scenario. The driver used a fake `hws` and separate data, socket and evidence paths.

### After v0.5.22 — standalone packaging removal

Removed the Agent Brief macOS packager, signing configuration, local installer and release scripts. The [Herdr build](../.github/workflows/release.yml) still produces the Surface archive. The [lockfile](../surface/app/pnpm-lock.yaml) no longer includes electron-builder or glob 7.

On Apple silicon with Node 26.15.0, pnpm 12.29.0 and Pixel 0.4.23, the frozen install, TypeScript check, production build and all 1,282 editor tests passed. The full pnpm audit reported no known vulnerabilities. The first sandboxed install retry failed to reach the registry. The successful run reused the normal pnpm store.

- The [window driver](../surface/app/scripts/verify-window.mjs) passed all 30 checks with isolated data and a fake CLI. Two simultaneous notes retained distinct owners and drafts. Pop in, reopening a draft, review pins, switching modes and moving work passed.
- A separate cold start through [run.sh](../surface/run.sh) opened a note and a sketch in different test workspaces with the same `HWS_HOME`. Both socket listeners belonged to one Herdr Surfaces process. Closing the note kept the sketch on the same process. Closing the sketch stopped the host. See the [window client](../surface/window-client.cjs) and [group lifetime](../surface/window-group.cjs).
- These checks did not use live agent sessions or visually inspect the Dock and Cmd-Tab. Independent state roots and Pixel panes have separate hosts.

## Priority manual checks

- [ ] Open seven files in Viewer, return to the first, and verify its preview reloads and its tab state survives.
- [ ] Start a review from Chat. Change the receiving session before pressing Done. Check that the surface keeps the work and offers standalone actions.
- [ ] Keep Chat, Viewer and multiple tabs open for several days. If panels fail together, capture the first error and `herdr-app status` before opening a new tab.
- [ ] Check drawing, typing and scrolling in a live Herdr window on Linux.

## Earlier verification

- A real Claude session knew its workspace from the plugin.
- Done sent a sketch to that session, and Claude read it.
- Done collapsed the surface pane and returned focus to the terminal.
- The launcher, the workspace panel and a standalone note rendered correctly.
- Closing a throwaway asked first, and Trash used the real macOS Trash.

## Decisions

| Topic | Decision |
|---|---|
| Starting work | The launcher offers New terminal, New workspace, Throwaway, Find past work, New sketch and New note |
| Folders | Agents start in the existing project folder. A separate home is optional. Otherwise workspace files use a dedicated directory under `.herdr-workspace/` |
| Context rules | `CLAUDE.md` in the parent folder holds them. Claude Code already reads it |
| Custom instructions | Each workspace has its own, and agents get them at session start |
| Manifest | Archiving a kept workspace preserves its manifest for Restore |
| Done | Verifies the original agent, delivers with `hc send` and closes the window or pane on success |
| Standalone | Shows Open terminal and Copy link in place of Done |
| Throwaway | Asks Keep or Trash on close when there are files or artifacts. Eligible throwaways expire after 24 idle hours. Retired records last 30 days |
| Studio | Removed. New sketch and New note cover the need |
| Rendering | A surface shows in a pane through Pixel or in its own window, and Pop out and Pop in move it between the two. All surfaces open in windows by default and share one Herdr Surfaces app. Pop in returns to the owning tab. A native GPUI board was rejected as too costly |
| Context lifecycle | Working context stays messy in the stream. A tidy pass the person triggers rewrites one current note and demotes the rest. `docs/CONTRACT.md` holds the Tidy section |
| Places | `hws` speaks in roles (`current`, `notes`, `artifacts`, `scratch`, `decisions`, `history`, `meetings`). Folder names belong to the user and live in the manifest `places` map |
| Tidy | `hws tidy start` opens a Claude tab on a packet. The agent writes a proposal and opens it in a page. Done delivers feedback to the agent, which runs `hws tidy apply`. Only `hws` writes the note |
| Freshness | Counted from the stream against `current.covers`, never from the clock. Only non-draft artifacts, commits and Done cards move the ring, because sessions and drafts are exploring |
| Decisions and history | The note holds what is true now. `decisions.md` keeps each decision and what replaced it. Each pass saves the old note and adds to `updates.md` |
| Names | A person reads Tasks for the kanban and Sketch for a `board` surface. The CLI and manifest keep `board` and `todo` |
| Tasks and Agent Brief | Tasks shows only `hws` cards and never runs `agent-brief` |
| Spaces list | `hws-spaces`, a copy of Herdr's `spaces`, hides the spaces a workspace already lists and titles the rest Other spaces |
| Plain space on a workspace's folder | `hws space match` finds the workspace. The panel offers Add this space to NAME and session start tells the agent once |
| Moving a space | A right-click on a space's sidebar row opens the space menu. Move to workspace… lists every open workspace and New workspace from this space…, which runs `hws new workspace --space S`. A drag between the two sidebar lists is left out, because they are separate mods |
| Throwaway scratch | Shells start in `<state>/workspaces/<id>/scratch`. Keep moves it under `~/Documents/Herdr Workspaces/<name>/`, Trash and purge trash it |
| Agent Brief panel | Retired on this Mac on 2026-11-17. Its plugin, CLI link and app are gone. Herdr Workspaces carries what agents still need |
| Agent Brief replacements | `hws output add` replaces `declare_output`. The plugin's `PostToolUse` hook and `hws output touch` replace its write hook, so Outputs lists touched documents again. `hws ask` and the `questions` surface replace `ask_questions`. `hws surface cli` replaces the `agent-brief` CLI on a surface. `hws outline new` and `hws review X.outline.md` carry outlines. The plugin owns the `sketch-board`, `wireframe`, `outline-first`, `behavior-review` and `feedback-items` skills |
| Dropped with Agent Brief | Talk dictation, pictures in the chat, `/mode`, `/grill`, `/apply-feedback` from the browser extension, initiatives and the Brief pane. The current note and tidy cover initiatives, and Outputs and Tasks cover the Brief pane |
| App copy | `surface/app` leads for the board, Write and Review inside Herdr |
| Outputs | Read from `.feedback/outputs/<session>.json` through `hws`. The Agent Brief app is not needed |

## Manual checks and engineering backlog

### 1. Test by hand

Unchecked items still need confirmation. Historical measurements below are specific to the versions listed.

- [x] Draw on a board and judge the lag. Pixel lagged, and a real window felt much better, so boards moved to a window.
- [ ] Click the Done button.
- [ ] Press ⌘Enter on the physical keyboard. Herdr or Ghostty may claim it first.
- [ ] Record Talk and annotate.
- [ ] Open a `page` surface and pin a comment on an HTML file.
- [ ] Open the new form and the Instructions dialog, and check their sizes.
- [ ] Press Open terminal and Copy link on a standalone surface.
- [ ] Run Promote on a throwaway.
- [ ] Reboot or kill a kept workspace's agents, then run `hws resume`.
- [ ] Open Find past work, type a search, and reopen a row with the pointer and with Enter.
- [ ] Reopen a finished sketch from its Workspace panel row. Check its drawing and pins load, draw more, press Done, and check the old row folds under Superseded.

Section 9 records the Pixel frame measurements. Sketches open in windows by default.

### 2. Turn it on

- [x] Add the bindings from `mods/keys.example.json` to `~/.config/herdr-app/keys.json`.
- [x] Enable the plugin for every session, through the local marketplace in `.claude-plugin/`.
- [x] Add a Workspaces section to the sidebar of the `hws` layout.
- [ ] Click the section's +, New workspace, a row and the panel button with a real pointer.
- [x] Make the `keys.json` test in `mods/test/simulate.test.mjs` independent of the real file.

### 3. Close the input gaps

These earlier observations concern input in a Pixel pane. Recheck each against the current build before changing the host.

| Gap | Smallest fix |
|---|---|
| Herdr takes ⌘1-4, ⌃1-9, ⌘F, ⌘D and ⌘B first | Give the surface its own key map on chords Herdr leaves free |
| Image paste does nothing | Map macOS Ctrl+V to `webContents.paste()` through Pixel's `onKey` |
| Finder drops do not reach the page | Add a drop path, or accept a pasted path |
| Shift-drag is taken for text selection | Ask Herdr for a per-terminal passthrough, or add a toolbar toggle |
| Microphone needs wiring | Grant audio through `onPermissionRequest`, then test it |
| Native tooltips, menus and file dialogs have no window | Replace them with page DOM |
| Draft reordering by drag fails offscreen | Keep the Alt+arrow path, or use pointer drags |

### 4. Check the transition from Agent Brief

- [ ] Check projects for stale Agent Brief instructions with `hws migrate agent-brief`. Review the [migration guide](GUIDE.md#moving-off-agent-brief) before importing or removing anything.
- [x] Move Outputs and Tasks into Herdr and hide the Board chip in the note footer in panes.

### 5. Reduce the cost per surface

- [ ] Try Pixel's `examples/daemon`, where one Electron process serves many terminals. Pop-outs share a process. Each Pixel pane still runs separately.
- [ ] Let two surfaces share one board safely. Today each surface has its own data folder.

### 6. Tidy

- [x] Take General, App and Deliverable out of the panel. They only change how a workspace is described to agents, and `hws set --kind` still changes them.
- [ ] Check that removing an already archived workspace retains kept files. Archiving must preserve state for Restore.
- [x] Add `install.sh`, `hws doctor`, CI and a release workflow.
- [ ] Confirm that Pixel draws correctly in a real Herdr window on Linux. CI covers the install and tests but has no Herdr window.
- [ ] Report to terminal-browser that its `ls` and `action` commands assume Ghostty inside Herdr app.

### 7. Later

- [x] Add an orchestrator that runs a space's board, using `hc run` children.
- [x] Decide whether this replaces the Agent Brief panel or runs beside it. Decided for this Mac under Agent Brief panel in Decisions. The work Mac still needs the same installs.
- [ ] Open Outputs in the real window, declare a page with `hws output add`, and click it. Only fakes have run `hws outputs`.
- [ ] In a Herdr Claude session, write a Markdown file and check that it shows under Touched with `created · 1 write`. Then try Review, Open as note and Copy path from its `···` actions. Only fakes have run the write hook.
- [ ] Answer a round from `hws ask` in a real pane and press Done.
- [ ] Draw on a sketch with `hws surface cli --type board -- draw`, and edit an outline with `hws surface cli --type page -- outline apply`.

### 8. Finish the chat flip

- [ ] Test the composer, Send and the model picker with a real keyboard and pointer.
- [ ] Type `/exit` in a real chat and check the chat and its terminal close. Type `/clear` and check the old conversation goes at once. Only the simulator has run them.
- [x] Add the `PermissionRequest` hook so permissions and questions arrive as cards.
- [ ] Confirm a real Claude session fires that hook and honours a card's answer. Only fakes have run it.
- [ ] Press Cmd+V on a real screenshot and confirm the tile appears. The clipboard reader is tested, the keypress is not.
- [x] Make the attach button work on macOS.
- [ ] Verify the Codex log fallback in a live chat. When the app-server owns the log, only a unique session matching the folder and start time should be used.
- [x] Show flipped agents in the sidebar's Agents list and tab status.
- [x] Make `hws surface open` work for a flipped agent.
- [ ] Revisit the iOS shell around a web client.

### 9. Move surfaces to a native web view

See the [December 12 review](HERDR-REVIEW.md) for Pixel 0.4.11, the browser measurements and the long-session memory fixes.

Pixel streams frames through the terminal. Early tests showed a full-window board at 1–2 fps ([herdr-app #498](https://github.com/herdrdev/herdr-app/issues/498)). A web view draws directly, and mods cannot host one today.

- [x] Serve board surfaces over loopback behind `HWS_SURFACE_WEB=1`. `node scripts/verify-web.mjs` in `surface/app` checks WebKit and Chromium.
- [ ] Ask on [#853](https://github.com/herdrdev/herdr-app/issues/853) whether the official browser mod can load a local app. This decides the host. #218 was closed as not planned on 2026-11-05.
- [x] Serve page surfaces over loopback, one port per project folder. `node scripts/verify-web.mjs` pins a comment in WebKit and Chromium and checks the review and its picture.
- [ ] Give a dev server's page the overlay in a web view, and give feedback workspace snapshots a picture there.
- [ ] Test notes, Talk and the microphone in WebKit.
- [ ] Replace the remaining Electron APIs in `src/main`, so the host is a plain Node process.
- [ ] Revisit a board inside the pane if Herdr ships a browser mod that can load a local app. Patching Herdr is ruled out.
- [ ] Add the host address to the manifest through `hws`.

The current host uses Pixel 0.4.23 with patched frames. `surface/still.cjs` suppresses idle animation. Whole-pane repaints still cost a full frame.

Measured on 2026-12-04 in a separate Herdr 0.1.20 window of 1994 by 1211 points, with a page that draws its frame number as a barcode 30 times a second. `herdr-app shot` ran about 20 times a second, so 20 a second means the pane kept up with every shot.

| Case | Pixel 0.2.10 | Pixel 0.3.17 |
|---|---|---|
| Small region changing, full frames | 4.9 a second, 23 of 199 blank | 4.9 a second, 13 of 188 blank |
| Small region changing, `patched` | 21 a second, 0 blank | 19 a second, 0 blank |
| Page scrolling, full frames | 4.6 a second, 7 of 179 blank | 4.6 a second, 7 of 178 blank |
| Page scrolling, `patched` | 4.8 a second, 12 of 188 torn | 20 a second, 0 blank |
| Whole page repainting, `patched` | | 5 a second, 0 blank |

- Herdr 0.1.19 fixed #500. Patches and typed text land on the same pixels as a full frame.
- Pixel 0.3 moves scrolled content in place with a placement offset, in place of sending it again. Pixel 0.2.10 can't, so it only gains for small changes.
- A whole-pane repaint still shows about 5 frames a second under #498. Boards stay in a window.
- Pixel holds inline frames to about 3 MB a second, and `PIXEL_RENDER_SCALE=1` does not help.
- A window draws at full speed, so `hws surface pop` moves any surface between a pane and a window.

- [x] Stop the caret blink, transitions and hover sweeps in a pane. In the pty an idle note went from 2 whole-pane resends a second to none.
- [ ] Open a note and a page in the real window and confirm an idle pane no longer flickers. Only the pty has shown it.
- [x] Draw the page at 30 frames a second in a pane, through `PIXEL_FPS` in `surface/run.sh`. Pixel's CPU use fell from 54% of a core to 28% while a page scrolled, and the pane showed the same 5 frames a second.
- [x] Set `TERMINAL_BROWSER_PRESENT=patched` in `surface/run.sh`, with Pixel 0.3.17 and Herdr 0.1.19 or newer. Typing and scrolling in a pane went from 5 frames a second to 20 or more.
- [ ] Type in a note and scroll a page in a pane in the real window, and decide whether notes open in a pane again.
- [ ] Watch Herdr [#704](https://github.com/herdrdev/herdr-app/pull/704). It holds images through an update and takes frames in shared memory, and Pixel uses both with no change here. [#508](https://github.com/herdrdev/herdr-app/pull/508), which held the old image during an update, closed unmerged on 2026-11-12.

### 10. Test the new UI homes by hand

`docs/CONTRACT.md` describes these under UI homes.

- [ ] Open the `+` menu from a Terminal pane and a Chat pane, and check its height.
- [ ] Confirm Review a page opens after the macOS chooser takes focus.
- [ ] Start an orchestrator from a real Board with cards that overlap and cards that don't.
- [ ] Open the Board from the Tasks button and return with it.
- [ ] Drag a to-do between columns. Nothing has confirmed hover and release order during a real press.
- [ ] Add, edit, send and archive a to-do in the dialog.
- [ ] Press Done on a surface opened from a flipped agent.
- [ ] Count flipped agents in the status bar, and verify that `agent.next` and `agent.prev` skip them while their sidebar rows focus Chat.

### 11. Test the context lifecycle by hand

Initial automated checks used fixtures on November 9.

- [x] Open the workspace panel on this repo and read the header line. It should say "No current note yet" until a pass runs. `hws tidy status --line` said that on 2026-11-09, and the first pass wrote a proposal with a note, 17 cards to archive and one artifact superseded.
- [ ] Press Open note. The note should open in its own window. Check its path against `hws place current`. A tidy pass rewrites that entire file.
- [ ] Press Tidy. A terminal should open below the panel, ask anything unclear, write a proposal and open it in a page. Press Done and check the note, the Trash and the archived cards.
- [ ] Read the Not in the note yet rows after a commit and after a card moves to Done.
- [ ] Create a workspace with Workspace files in set to a subfolder, then finish a note and a board and check they land in `notes/` and `artifacts/`.
- [ ] Close a kept workspace, then open Find past work in the launcher and restore it.
- [ ] Press Workspace in the top bar, then right-click another workspace in the sidebar and press Open panel. The panel should open beside a terminal in each case.
- [ ] Edit a Places row, clear one, and press Suggest from folder.
- [ ] Open a throwaway, make a scratch file, close it, and check the Keep or Trash dialog lists the scratch folder.
- [ ] Start a Claude session in a kept workspace and check the current note, later decisions and task availability in the session-start text.
- [ ] Judge how Current lines wrap and where the cite chips sit in a narrow pane.
- [ ] Decide whether the stage pill should change the stage.

### 12. Test the review changes by hand

Built 2026-11-09 by four Opus workers against fakes, then installed. The lead saw each of these draw in the real window, and nobody has clicked them.

- [ ] Press Add this space to NAME in the panel of a plain space on a workspace's folder, and check the space moves under the workspace.
- [ ] Start a Claude session in such a space and read the session-start sentence.
- [ ] Open the stage menu and the `···` menu in the panel header, and check where each popup lands.
- [ ] Press the Tasks line in the panel, and Add tasks on a workspace with no Board.
- [ ] Press Archive done in Tasks and confirm.
- [ ] Drag a space in Other spaces while workspace spaces are hidden.
- [x] Make the Tasks badge in the tab bar follow the workspace on screen. `hws.tasks.waiting` is a count per space, written by the sidebar and the Tasks pane.

### 13. Test the review loop by hand

Initial automated checks used fixtures on November 9.

- [ ] In a kept workspace, ask an agent in a Terminal pane to show an HTML page for review. `hws review FILE` should open a review window and track the file in Artifacts.
- [ ] Flip the same agent to Chat and ask again. The existing window should come forward. Press Pop in to move it beside Chat, then verify a fresh review with `--in-pane` starts there.
- [ ] Pin a comment and press Done. The pane should close, and the prompt's last line should ask for `hws review` again.
- [ ] Let the agent change the page and reopen it. The earlier comment should be gone.
- [ ] Open the Workspace panel. The page's row should show `1 feedback`, unfold the round, and read it in the panel.
- [ ] Open a page from the panel with no agent in the space, comment, and press Copy link twice. Verify the first link, edit the review, then check the second link includes the updated work.
- [ ] Confirm a parked agent keeps a `herdr.space` or `where` label. Without one, `hws` falls back to the tab the agent was recorded in.

### 14. Test moving a space by hand

Built 2026-11-09 against fakes, then installed. The window reported no errors, and nobody has clicked any of it.

- [ ] Right-click a space in Other spaces. The menu should show Rename, the worktree items in a repo, Move to workspace… and Close, and be as tall as its items.
- [ ] Choose Move to workspace… and click a workspace. The space should leave Other spaces and appear under that workspace.
- [ ] Choose New workspace from this space…. The form should start with the space's name and folder, and Create should list the space as a workspace without opening another space.
- [ ] Right-click a space under a workspace with two spaces. Take out of NAME should make it a plain space, and Move to workspace… should leave out its own workspace.
- [ ] Right-click a workspace's only space. The menu should show neither move item.
- [ ] Press Make this space a workspace… in the panel of a plain space.

### 15. Test the UI review fixes by hand

Built 2026-11-09 by six Opus workers against fakes, after a review of the live window. Nobody has clicked any of it.

- [ ] Read the Workspaces list. Each workspace should show a letter tile in its space's colour, every name should start at the same x, and a workspace with one space should list that space indented under it.
- [ ] Select the last workspace in the list. Its rows should stay on screen, and Other spaces and Agents should keep at least 90px each.
- [ ] Right-click a workspace row and choose Add space… and Add tasks.
- [ ] Hover a space row under a workspace with two spaces. The minus should show only on that row.
- [ ] Move a card to Waiting on you. Its count should show on the sidebar's Tasks row and on the tab bar's Tasks button, and the button should follow the space on screen.
- [ ] Open the Waiting on you card whose session has ended. The dialog should offer Move to To do in place of Reply.
- [ ] Read the Tasks heading, the buttons, a Done card and an empty column.
- [ ] Open the Workspace panel on a kept workspace with a separate home, and on a plain space with one matching workspace.
- [ ] Read the Agents list with agents in two spaces, and the tab names of unnamed Claude tabs.
- [ ] Open the launcher and the `+` menu on a plain space. Neither should offer Orchestrate this space.
- [ ] Open a standalone note and read the line under its title. It should name Open terminal and Copy link.
- [ ] Check the header's copyable terminal address independently of the tab title.
- [ ] Right-click the only space in a workspace and verify that it cannot be moved out, as in section 14.

### 16. Test pop out and pop in by hand

Built 2026-11-12 by three Opus workers against fakes. The lead ran `hws surface pop` against a separate Herdr window. Nobody has pressed the buttons in the real one.

- [ ] Ask an agent to run `hws review FILE --in-pane`, press Pop out in the pane, and check the window opens with the same comments. Press Pop in and check the pane returns beside that agent.
- [ ] Open a note from the `+` menu. It should open in a window. Type, press Pop in, and check the text is there in the pane.
- [ ] Pop a page out from a flipped agent, then pop it in. The pane should split beside the chat pane.
- [ ] End the owning terminal while its window is open, then press Pop in. The surface should open as a tab.
- [ ] Choose Move into a pane in the `+` menu right after typing in a window, and close a note's pane right after typing. The host saves on a hangup, which the pty and a signal test showed, so nothing typed should be lost.
- [ ] Read the pane header button with a note window and a page window open. It should say note or page, not sketch.
- [ ] Narrow a pane below 460 px and check the bar keeps the Pop out icon, the mic and Done on one line.

### 17. Regression checklist from Herdr 0.1.16

Built 2026-11-15 against fakes, after Herdr 0.1.16 and core 0.1.21. `hws-tabs`, `hws-agents` and `hws-spaces` at the time matched Herdr 0.1.16's originals plus the changes in `mods/NOTICE.md`.

- [ ] Flick the trackpad over the tab bar. It should move one tab per short swipe.
- [ ] Open enough tabs to overflow the bar, then select the last. It should scroll into view.
- [ ] Move a card to Waiting on you. The Dock icon should show the count, and clear at zero.
- [ ] Switch between a workspace's space and a plain space. The window title should read the workspace's name, then Herdr.
- [ ] Drag an artifact title from the panel and a file row from Outputs into a Claude terminal. Each should type its path without Enter.
- [ ] Start an Orchestrator and a Tidy tab from the panel. The screen should stay put with no flash to the new tab.
- [ ] Flip a zoomed agent to Chat and back. The keyboard should land in the agent's pane.
- [ ] Check whether the new menu bar takes ⌘Enter before a surface does.
- [ ] Decide on Cmd+A. Herdr 0.1.16 binds it to `terminal.select_all` by default, and a page surface in a pane runs inside a terminal, so the binding would take Cmd+A from the page's text fields. `keys.json` leaves it out for now.
- [ ] Run `herdr-app check` on each mod and confirm no "runs for real" warning.
- [ ] Open a workspace's Tasks space. Its Workspace board tab now shows in the tab bar like any tab.
- [ ] Read the Agents list in priority order. Check that the title comes first and the space is omitted when every agent is in one space.
- [ ] After the next Herdr update, run `hws doctor`, then `node mods/sync-forks.mjs --merge`, and judge how much was left to resolve by hand.
