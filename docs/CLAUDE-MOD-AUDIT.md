# Claude mod transition audit

Audit of what Herdr Workspaces does today, and how much of it could run as a Claude Code mod. Written 2026-12-07 against Herdr Workspaces 0.5.21, Herdr 0.1.20 and Claude Code 2.1.339. The mod facts come from this build's `plugin-authoring` reference and its `claude-code.d.ts`. That API is early access and changes between releases.

## 1. Verdict

- A Claude mod can carry the agent-facing half. Hooks, panels, Outputs, Tasks, questions, delivery on Done and the orchestrator all have a native home.
- A mod cannot carry the window-manager half. It lives inside one Claude session, and it has no call that lists, opens or switches sessions, tabs, terminals or windows.
- About 70% of the mod code retires instead of porting. The chat flip and the three forks exist to patch Herdr's shell, and Claude Code needs neither.
- `hws` and the surface app stay as they are. Each needs a second host adapter beside the Herdr one.
- No surface has a web view. Sketches, the note editor and page review keep running in the surface app's window or a browser tab. The terminal has an image path that could replace Pixel in a pane, and it is untested here.

## 2. How it is built today

### 2.1 Pieces

| Piece | Size | Job | Tied to Herdr through |
|---|---|---|---|
| `hws` CLI, `core/` | 7,700 lines | Only writer of manifests. Workspaces, places, artifacts, to-dos, tidy, outputs, recall | `core/herdr.js`, 227 lines, which runs `herdr-app ls`, `herdr-app do` and `hc` |
| Herdr mods, `mods/` | 22,900 lines | Sidebar, Workspace panel, Tasks, Outputs, pane header, launcher, chat | The GPUI mod runtime, `panes()`, `terminals()`, `spaces()`, `shared()`, layout blocks |
| Surface app, `surface/app` | 51,300 lines | Draws sketch, note, page, outline and questions | Pixel frames in a pane, `hc run --bg` to start a window host, `hc send` on Done |
| Claude plugin, `plugin/` | 5 hooks, 8 skills, 1 command | Tells each session its workspace, guards the note, records writes, shows permission cards | `HC_TERMINAL_ID` and the `herdr.chat` label |

### 2.2 What Herdr supplies

| Herdr part | Used for |
|---|---|
| Spaces, tabs, panes | A workspace is a group of spaces. A surface splits a pane beside its agent |
| Terminal addresses, `hc send`, `hc get`, `hc label`, `hc run --bg` | Owner of a surface, Done delivery, liveness, parked agents, orchestrator workers |
| Mod runtime | Every panel, menu, badge and dialog |
| Terminal image protocol | Pixel streams a headless page into a pane |
| Window chrome | Dock badge, window title, command palette, key bindings |

### 2.3 Mod code by fate

| Mods | Lines | Why they exist |
|---|---|---|
| `hws-chat`, `hws-chat-models`, `hws-chat-image` | 13,500 | A chat view over a terminal agent |
| `hws-tabs`, `hws-agents`, `hws-spaces` | 1,700 | Forks that count parked agents and hide workspace spaces |
| `hws-pane` | 700 | Chat or Terminal switch, address chip, window buttons |
| `hws-panel`, `hws-work`, `hws-new`, `hws-actions`, `hws-brief` | 7,000 | The product's own views |

## 3. What a Claude mod is

| Fact | Detail |
|---|---|
| Package | A Claude plugin folder whose `hooks/hooks.json` names one TypeScript module under `modules`. The same folder still loads `skills/` and `commands/` |
| Shape | `register(on)` adds hooks of the form `($, e, next)`. A hook answers, rewrites what it passes to `next`, or acts on the result |
| Sandbox | No Node and no DOM. `$.fs`, `$.process`, `$.http` (TCP and Unix sockets), `$.store`, `$.state` and `$.clock` reach outside |
| Events | `tool.call`, `tool.run`, `prompt.submit`, `prompt.context`, `prompt.compose`, `session.start`, `session.end`, `session.append`, `turn.complete`, `ui.render`, `command.run` and the settings hooks as `classic.*` |
| Actions | `$.prompt.submit`, `$.prompt.fill`, `$.session.append`, `$.session.send`, `$.agent.spawn`, `$.tool.register`, `$.command.register`, `$.model.complete` |
| Places to draw | A pane beside the transcript, a band above the prompt, a status line, toasts, tool rows, command output, the desktop right-click menu |
| Elements, every surface | `Box`, `Text`, `Button`, `Input`, `Select`, `Link`, `Code`, `Markdown`, `Progress` |
| Elements, terminal only | `Image`, `Raster`, and `Client` with pointer and key events |
| Elements, desktop | `Svg`, `Client`, `Shader`. Mobile and VS Code get `Svg` and no `Client` |
| Scope | One session, with its subagents and teammates. `$.ui.view` switches among those only |
| Checks | `claude plugin validate` reads the source. `claude plugin test` mounts panes per surface against mocks |

### 3.1 Limits that shape the port

- No element embeds a web page on any surface.
- A terminal pane docks at 45% of the width at most. A pane the person did not ask for waits until the terminal has 144 columns.
- A mod cannot open a terminal, a tab, a window or another session.
- A child started with `$.process.spawn` dies when the module reloads or the session ends.
- `Input` holds plain text. `$.ui.copy` copies plain text.
- A changed system prompt section waits for a new thread. New context mid-thread goes in as a new row with `$.session.append`.

## 4. Transition map

Verdicts: **Moves** ports with the same behaviour. **Reshaped** ports with a different form. **Stays** runs unchanged outside the mod. **Retires** has no job left. **No** has no mod equivalent.

### 4.1 Claude plugin

| Today | As a mod | Verdict |
|---|---|---|
| Session-start hook prints workspace, places, note and command text | A `prompt.context` block built from `hws current`, `hws tidy status` and the note file | Moves |
| `guard-note` denies `Write` to the current note | `on('tool.call', { tool: 'Write' })` returning `{ deny }`, with a `.catch` that also denies | Moves |
| `output-touch` starts bash and Node after each document write | The same `tool.call` hook after `next`, calling `hws output touch` once | Moves |
| `stop` copies a closing message onto finished cards | `turn.complete` | Moves |
| `ask-hook` shows a flipped agent's permission requests as chat cards | Claude Code draws its own | Retires |
| Eight skills and `/workspace` | Same files in the same plugin | Stays |
| Agents learn `hws review`, `hws ask` and `hws output add` from prose | `$.tool.register` can offer them as real tools | Reshaped, optional |

### 4.2 Panels and lists

| Today | As a mod | Verdict |
|---|---|---|
| Workspace panel: note, freshness, artifacts, agents, open surfaces, places | A pane of `Markdown` and `Button` rows, fed by `hws … --json` through `$.process.run` | Moves |
| Panel popups, the stage menu and `···` menus | `Select` and inline action rows | Reshaped |
| Outputs: declared and touched files with Review, Open as note, Copy path | A pane list. Copy path uses `$.ui.copy` | Moves |
| Dragging an output row into a terminal types its path | A press calls `$.prompt.fill` with `mode: 'insert'` | Reshaped |
| Tasks: full-width kanban with drag between columns | A pane list grouped by column, moved with `Select`. Drag needs a `Client` module | Reshaped |
| Tasks badge and Waiting on you count | `$.ui.status`, or a band row | Reshaped |
| Dock badge | No Dock from a mod | No |
| Launcher and `+` menu for new sketch, note, review | Slash commands from `$.command.register`, and desktop `ContextMenu` rows | Moves |
| Launcher for new terminal, new space, new throwaway tab | No call opens a terminal or session | No |
| Command palette entries and `keys.json` | Slash commands and `Button` hotkeys | Reshaped |
| Workspaces sidebar as navigation between workspaces and spaces | A pane can list workspaces. Selecting one cannot switch anything | No |
| Space menu, move space, add space, unread marks, Other spaces | No spaces exist | Retires |
| Pane header address chip | `$.session.id()` identifies the session | Retires |
| Pane header Resume and Show for open windows | A band row with one `Button` per window | Moves |

### 4.3 Surfaces

| Today | As a mod | Verdict |
|---|---|---|
| Surface app in its own window | Unchanged. The mod starts the host detached, where `hws` uses `hc run --bg` today | Stays |
| Web host on loopback behind `HWS_SURFACE_WEB=1` | Unchanged. The pane shows a `Link` to the address | Stays |
| Page in a pane through Pixel | Terminal only: a keyed `Image` fed by `$.ui.blit`, with a `Client` forwarding pointer and keys. The types use this case as their example, a pane with id `browser` fed from shared memory | Spike first |
| Page in a pane on desktop, VS Code or mobile | No `Image` and no web view there | No |
| Done runs `hc send T` and types the prompt into the terminal | The mod hears Done and calls `$.prompt.submit`. Nothing is typed into a pty | Moves, better |
| Done collapses the pane and refocuses the terminal | `$.ui.close` | Moves |
| Owner is a terminal address, never guessed | Owner is the session id, exact by construction | Moves |
| `hws surface cli` drives a surface over its socket | Unchanged | Stays |
| Questions round from `hws ask` | A pane dialog of `Input`, `Select` and `Button`. `$.ui.ask` covers one question of 2 to 4 options | Moves |
| Note, read only | `Markdown` in a pane | Moves |
| Note editor, rich-text Copy, Talk | Surface window only | Stays |
| Sketch drawing | Surface window only | Stays |
| Sketch preview beside the chat | `Image` from `hws surface cli -- png` in a terminal, `Svg` on desktop | Reshaped |
| Pop out and Pop in | Pop in exists only where the terminal image pane does | Partly |

### 4.4 Agents and lifecycle

| Today | As a mod | Verdict |
|---|---|---|
| Chat and Terminal flip, chat composer, model picker, image paste | Claude Code's own desktop, web and mobile views | Retires |
| Forks of `tabs`, `agents` and `spaces`, `sync-forks.mjs`, `mods/upstream/` | Nothing to fork | Retires |
| Orchestrator tab with `hc run --bg` workers, one terminal per card | `$.agent.spawn` workers in the session, watched with `$.ui.view`. `turn.complete` carries each worker's `agentId` | Reshaped |
| Tidy pass in its own terminal pane | `hws tidy start --here` already exists. A `/tidy` command or a spawned agent runs it | Moves |
| Recall with `hws session search` and `hws session read` | Unchanged | Stays |
| Reaching another agent with `hc send t7` and `hc read t7` | `$.session.send` to a session id. No call reads another session's screen | Partly |
| Remote terminals such as `machine/t7` | None | No |
| Archive, unarchive, resume and reopen, which reopen spaces and run `claude --resume` in tabs | A mod cannot open sessions | No |
| Prune and throwaway expiry, keyed on live spaces | `hws prune` needs a new liveness source | No, as built |
| Throwaway Keep or Trash on close | A `/close` command with `$.ui.ask`. Whether `session.end` can ask is unchecked | Reshaped |
| Codex agents | A mod reaches Claude Code only | No |

### 4.5 `hws` core

| Part | Change |
|---|---|
| Manifest, places, artifacts, decisions, to-dos, tidy, outputs, recall, Trash | None |
| `core/herdr.js` | Gains a sibling adapter for a host with no spaces |
| Owner fields | A surface and an agent record a session id beside the terminal address |
| `hws surface done` | Writes the delivery where the mod can read it, in place of `hc send` |
| `hws new workspace`, `hws space *`, `hws archive`, `hws prune` | Need a path that opens and lists nothing in Herdr |

## 5. What does not move

1. Navigation across sessions. The sidebar, spaces, tabs and the one-window view of every agent belong to the host app.
2. Opening things. New terminal, new space, resume and unarchive all start terminals, and a mod starts none.
3. A web page inside the conversation window. Only a terminal can show one, as streamed pixels.
4. Full-width layouts. The Tasks board becomes a list in a docked pane.
5. Anything for Codex.
6. Remote machines and reading another agent's terminal.
7. The Dock badge.

## 6. What improves

- The product works in any terminal, in the desktop app and in VS Code. Today a Claude session outside a Herdr terminal gets none of it.
- Done submits a prompt through the engine. The `hc send` path, which a plain shell runs as a command, goes away.
- No forks to merge after each Herdr update, and no `engines.herdr` floor.
- Hooks run in process. A document write no longer starts bash and Node.
- A panel redraws at once when one of the mod's own hooks changes a value. A change made outside the session still needs a poll.
- A pane also draws in Claude's mobile app, with no pairing code of ours.

## 7. Unknowns to settle first

| Question | How to settle it |
|---|---|
| Does an `Image` pane beat Pixel's 20 frames a second, and its 5 on a full repaint? | Spike in Ghostty with a page that draws a frame counter. Herdr's own terminal takes inline bytes only until herdr-app #704 lands |
| Can one `hooks.json` hold both command hooks and `modules`? | `claude plugin validate plugin/` |
| Does `$.process` run in a desktop app session? Its doc says CLI only | One `$.process.run(['hws', '--version'])` there |
| How does the mod hear Done? | A follower child on `$.process.spawn` that prints one line per delivery, or a poll of the host's socket with `$.http.fetch` |
| Do managed settings on the work Mac allow a user mod? | Load the mod there before building on it |
| Does a docked pane at 45% width hold the Workspace panel's rows? | Mount it in `claude plugin test` at 80 and 144 columns |

## 8. Suggested order

1. Add a hooks module to `plugin/` and port the four command hooks. No UI changes, and the Herdr mods keep working.
2. Add the Outputs and Workspace panes behind `/workspace`.
3. Give `hws` a session owner and deliver Done with `$.prompt.submit`. Surfaces open in their window or a browser tab.
4. Add the Tasks pane and run the orchestrator on `$.agent.spawn`.
5. Spike the terminal image pane.

Both hosts call the same `hws`, so the Herdr mods and the Claude mod can run side by side through every step.
