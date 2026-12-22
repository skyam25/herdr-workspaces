# Herdr Workspaces guide

What Herdr Workspaces adds to Herdr, how agents learn to use it, and how to move off Agent Brief. See [installation](../README.md#install) and the [command reference](CONTRACT.md#cli-hws).

## What it is

- Typed workspaces for the Herdr desktop app. A workspace groups one or more Herdr spaces, a folder, an optional task list and the work that comes out of it.
- Sketches, notes, review pages and questions open in separate windows. On macOS they share one Herdr Surfaces icon. Pop in returns a surface to its agent’s tab beside the terminal or chat. Done sends the result to that agent.
- One place for an agent's output. Notes, sketches, reviews and registered files land in named places and show in the Workspace panel.
- A current note per workspace, kept fresh by a tidy pass the person starts.

## Pieces

| Piece | Lives in | Does |
|---|---|---|
| `hws` | `bin/hws`, `core/` | The only writer of workspace manifests. Every mod, surface and hook calls it |
| Mods | `mods/`, installed into Herdr | Workspaces sidebar, Workspace panel, Tasks, Outputs, Chat, Viewer, pane header and New menu |
| Surface app | `surface/app` | Draws sketches, notes, review pages, outlines and questions, in a pane through Pixel or in its own window |
| Claude plugin | `plugin/` | Session-start text, write hooks, skills and `/workspace` |

## What the person sees

| Where | Shows |
|---|---|
| Sidebar, Workspaces | Each workspace, its spaces and open windows, plus Unfiled work |
| Workspace panel | Scratch folder, notes, artifacts, open surfaces, related work, current note, recent activity, agents and file locations. An artifact's `···` menu marks it superseded or stops tracking it, and an ended session's `×` removes it from the workspace |
| Right panel, Outputs | Each agent's declared deliverables, then touched documents, with Review, Open as note and Copy path |
| Tasks | A full-width board in its own space. Choose **Add tasks** to create one. The badge counts cards waiting on you |
| Viewer | One pane per Herdr tab with separate file tabs for images, Markdown, PDFs, Office documents and code |
| Pane header | The terminal's address, such as `t94`, which a click copies. Chat or Terminal for an agent, and Resume or Show for its windows |
| Surfaces | Sketch, note, review page, outline, questions. Done delivers, Pop out and Pop in move them, and Save keeps one from expiring |

### Reorder the sidebar

- In **Agents**, click the sort icon and choose **Manual by space**. Drag an unpinned agent up or down within its space. The line shows where it will land. This works in standalone spaces too. Switch back to **Priority** or **Grouped by space** at any time. Your manual order stays saved.
- In **Workspaces**, drag a space within its workspace or right-click it and choose **Move up** or **Move down**. Tasks stays first. Each space keeps its tabs, agents and panes, and the workspace remembers the order when you archive and restore it.

## Where work goes

The launcher asks for **Claude runs in**, the existing folder where shells start. **Workspace files in** is optional. If you choose a different existing folder, the workspace uses `CURRENT.md`, `notes/`, `artifacts/`, `scratch/`, `decisions/` and `history/` there by default. Otherwise each workspace gets its own directory under `.herdr-workspace/` in the project. Changing the folder later leaves existing files where they are.

Run `hws place notes` or `hws place artifacts` from a workspace terminal to find the actual paths. Expand **Where files go** in the Workspace panel to override individual paths.

### Find scratch files

In **Workspace**, look for **Scratch folder** under the workspace name. Hover over the path for the full location. Click **Open** to see the folder in Finder or your Linux file manager. **Create & open** creates a missing folder on demand. Hover over the label for the cleanup policy.

- In a kept workspace, ordinary scratch files stay until you remove them. Archiving preserves them. Unsaved drafts have their own timer.
- An unselected, unused throwaway can close after 24 hours of inactivity. Herdr moves its remaining managed scratch files to Trash 30 days after closure. Choose **Keep** when closing to move them to Documents, or **Trash** to discard them immediately.

### Review scratch storage

Select **Review…** beside **Scratch folder** or run `hws scratch review` from a workspace terminal. This takes a read-only snapshot. Select a file to reveal it in Finder or your Linux file manager. Use **Refresh** to check again.

- **Suggested cleanup** lists older copies that match a saved artifact byte for byte, and older Python cache files whose source is present. Both must be at least 30 days old.
- **Needs review** includes files that could be unique, such as screenshots and logs. Incomplete checks move suggestions here too.
- **Protected** excludes recent work, drafts, notes, diagrams and files linked to workspace records from suggestions. This label applies only to the review. The usual draft and throwaway expiry rules still apply.

### Find and keep work

**Notes** and **Artifacts** show the five newest current or draft items in each list. Select **Show N more** to see the rest or click the heading to fold the list.

- **Save** a sketch, note or review to keep its work. **Keep** retains an individual delivery after Done. For Unfiled work, select a workspace when prompted.
- A temporary delivery stays while its owner terminal is live. For an unsaved draft, the window or pane must also close before the countdown starts. The first eligible prune starts a seven-day clock by default. A later prune moves expired work to the Trash. The [lifetime rules](CONTRACT.md#lifetime) cover exceptions and the `recentDays` setting.
- **Archive** keeps a workspace's tasks, artifacts and session records. Use **Archived** in the sidebar or **Find past work…** in the launcher to restore it. [Throwaways](CONTRACT.md#temporary-throwaways) use a separate scratch folder and expiry schedule.

## Link work across spaces and sessions

Keep one workspace for a shared outcome. Use spaces for different sets of tabs. Add `[topic:guest-checkout]` to task notes, current-note lines and decisions that contribute to the same outcome. Add a specific reference like `[decision:D-002]` to show why a task exists. **Workspace → Related work** shows questions first. Select a row to inspect its direct links and use Back to retrace them. Opening a session is a separate action.

See [Following related work](LINKED-WORK.md) for a checkout example, a research project, and optional Codex registration. Chat folds completed activity into expandable rows. Find reveals the underlying messages. Nothing is deleted or sent to a provider to summarize.

## What an agent gets

### Where its instructions come from

| Source | When | Says |
|---|---|---|
| [Optional Codex hook](LINKED-WORK.md#optional-codex-registration) | After `hws codex install-hook` and review in `/hooks` | Registers the root session in a Herdr terminal. Adds no instructions or skills. |
| Session-start hook | Every Claude session in a Herdr terminal | The workspace, where files land, how fresh the note is, its own terminal address and how to reach another, the task list when the workspace has Tasks, and how to review, write notes, draw a diagram on a sketch, declare outputs and ask questions. In a kept workspace it also carries the current note's text and the decisions logged since, and says that a requested document is a file in the artifacts place, where a decision is logged and how to recall an earlier session |
| `herdr-workspace` skill | The person mentions a workspace, tasks, a surface or review | Full command reference |
| Feature skills | On matching requests | `sketch-board`, `wireframe`, `outline-first`, `behavior-review`, `feedback-items`, `tidy`, `orchestrate` |
| Delivered prompts | Each Done | What the person did and the `hws` command to run next |
| `hws surface cli` help | When the agent asks | Verb usage, written as `hws surface cli` lines |
| Project `CLAUDE.md` | Every session in that project | The project's own rules |

### Viewing files and collecting feedback

Sketches, notes, reviews and questions open in their own windows by default. Use `--in-pane` with `hws surface open`, `hws review`, `hws ask` or HTML via `hws view` to start beside the terminal. Opening the same file for the same agent brings its existing surface forward. A different agent gets a warning and the original recipient keeps the review.

On macOS, **⌘-click** a local `.html` or `.htm` path in a Herdr terminal to open it just like `open ./page.html`. This uses your Mac’s default app for HTML files. Use a full path or include a directory like `./` so Herdr can detect the link.

Use `hws view FILE...` from a Herdr shell to read files. HTML opens an interactive review unless you pass `--raw`. Markdown opens in Viewer from both Outputs and terminal links. Choose **Review** for feedback or **Open as note** from the Outputs menu for editing. **Switch to Review** and **Switch to Note** save pending edits and keep the same draft. In a narrow review, use **Comments** to open the side panel. Pinning a comment opens it automatically.

Viewer remembers zoom, pan and Markdown mode for each tab. Use the arrow keys to switch, X to close a tab and Escape to close Viewer. A code link with a line number selects the line.

An agent runs `hws review` or `hws ask` from its own Herdr terminal. Both commands require a verified agent. Done shows the receiving terminal. If the original agent has exited or changed sessions, the work stays available through **Copy link** and **Open terminal**. If that terminal has left the tab or you selected the file with the picker, a new review opens standalone. You can keep editing after copying a link and copy a new link for the updated work.

### Dock a surface on macOS

This experimental option needs a windowed Herdr, the updated `hws` layout and a working `/usr/bin/swift` from Xcode or its Command Line Tools. Run `hws update` from a clean installation checkout on `main`. It installs the mods and layout, replacing any local edits to their installed copies. Herdr reloads them automatically. If Herdr Surfaces was already running, save your work and quit it once so the next surface loads the updated host.

1. Open a sketch, note, review or question window for an agent. Return to that agent’s terminal or Chat.
2. Open **+** and choose **Dock** followed by the surface title. An untitled sketch reads **Dock sketch**.
3. Drag the divider to resize the right side. Changing tabs, spaces or agents hides the surface and frees the space. Returning to the owner brings it back.
4. Choose **Undock** above the surface to restore the same window. Undock before choosing another surface.

The dock positions one native window over the reserved area. It can briefly disappear while you move Herdr or open a menu. If the window cannot be identified reliably, the tracker stops or the session changes, the surface returns to a separate window. **Pop in** is still available for a regular pane. Delivery uses the original session checks in either mode.

### Commands agents use

| Need | Command |
|---|---|
| Show a page or document for comments | `hws review FILE` |
| Show images, HTML, Markdown, PDFs or docs inside Herdr | `hws view FILE...` |
| Let the person read or edit Markdown | `hws surface open --type note --file F --terminal $HC_TERMINAL_ID`. The file must exist |
| Paste-ready text, such as a message or email | Write a Markdown file, then open it as a note |
| Ask a round of questions | `hws ask --file Q.json` |
| Write a requested document | A Markdown or HTML file in the workspace's artifacts place, even when a document connector is available |
| Write a note or finding to keep | A Markdown file in the workspace's notes place. The workspace tracks it as it is written, and the panel lists it under Notes |
| Declare a deliverable | `hws output add --title T --path P --status drafting\|ready`. A kept workspace also tracks it as an artifact |
| Log a decision the person confirms | `hws decision add --title X --why Y` |
| Follow a topic or inspect a task's sources | `hws context --ref topic:guest-checkout`, `hws context --ref card:ID` |
| Search across work | **Workspace → Search workspace…** or `hws search WORDS` finds conversations, tasks, decisions and tracked artifacts. Select a result for a preview. Enter opens it |
| Recall an earlier session | `hws session search WORDS`, then `hws session read SESSION --turns N` |
| Draw a diagram the person asks for | A Mermaid file on a sketch, with `hws surface cli --type board -- draw --mermaid FILE`. Never a Claude artifact, and never Mermaid in a note |
| Draw on or read a sketch | `hws surface cli --type board -- draw\|read\|png\|snap ...` |
| Outline before writing | `hws outline new`, `hws review X.outline.md`, `hws surface cli --type page -- outline ...` |
| Feedback items and behavior rules | `hws surface cli --type page -- feedback\|behavior ...` |
| Reopen earlier work | `hws review ARTIFACT`, `hws surface open --type board --artifact A`, `hws surface resume --id S` |
| Update the current note | Load `herdr-workspaces:tidy`. Never rewrite the note directly |
| Keep delivered work, or save a surface | `hws artifact keep A`, `hws surface save --id S` |
| Stop tracking work, or a session, when the person asks | `hws artifact untrack A`, `hws agent remove --session S` |
| Reach a terminal the person names, such as `t7` | `hc read T`, `hc send T "text"`, `--terminal T`. `hc ls` lists them |

After opening a review or question round, check the command's result. End the turn when the surface is ready for feedback. The answer arrives as the next prompt. If the command reports a recipient conflict, explain it to the person. The other session still owns that surface.

## Moving off Agent Brief

### Run the helper

```sh
hws migrate agent-brief            # report only
hws migrate agent-brief --import   # keep old boards and drafts as Unfiled work
hws migrate agent-brief --apply    # uninstall and move the rest to the Trash
```

- The report lists the plugin, CLI link, app, data, caches and inbox, checks that Herdr Workspaces is installed, and lists stale instructions with their replacements.
- `--apply` refuses while the app runs. Everything it removes goes to the Trash.
- `hws doctor` warns while any part of Agent Brief is still installed.

### What replaces what

| Agent Brief | Herdr Workspaces |
|---|---|
| `declare_output` | `hws output add` |
| Touched files in the Brief pane | The output-touch hook and Outputs' Touched group |
| `ask_questions` | `hws ask` |
| `agent-brief draw`, `read`, `png`, `snap` | `hws surface cli --type board -- VERB` |
| `agent-brief outline`, `feedback`, `behavior` | `hws surface cli --type page -- VERB` |
| `agent-brief note`, `open --note` | A Markdown file opened as a note |
| `agent-brief open --output`, Review | `hws review FILE` |
| Initiatives | The workspace's current note and the tidy pass |
| Brief pane | Outputs and Tasks |
| `.feedback/` files in projects | Unchanged. Herdr reads the same formats |

### Dropped

- Talk dictation into the prompt
- Pictures in the chat (`show_image`)
- `/mode` and `/grill`
- `/apply-feedback` from the browser extension
- The floating board outside Herdr
- The iPad hand-off

### Check project instructions

- Search `CLAUDE.md`, `AGENTS.md` and `.claude/` in each project for `agent-brief`, `Agent Brief`, `declare_output`, `ask_questions` and `show_image`. The helper's report lists them.
- Replace each with the command from the table above, or delete it. The session-start hook already teaches the Herdr commands, so a project rarely needs to repeat them.
- Keep project rules about the project. Leave review, notes, outputs and questions to the hook and skills, so one update reaches every project.

## Testing against another Herdr core

- `hws` refuses to run when `HC_SESSION` names a core other than `default` and `HWS_HOME` is not set.
- A second Herdr instance starts its terminals with a clean environment, so export `HWS_HOME` in each terminal before an agent starts there.

## Known gaps

- Codex agents get no session-start text or skills, because both come from the Claude plugin. A Codex agent learns `hws` only from card prompts and delivered prompts.
- Surfaces need a Herdr terminal. A Claude session in another terminal gets none of this.
- Recall and tidy read Claude Code's transcripts, which Claude Code deletes after `cleanupPeriodDays`, 30 by default. `hws doctor` notes a short period.
- See [open manual checks](NEXT-STEPS.md) and [the long-session review](HERDR-REVIEW.md) for live-window coverage and remaining gaps.


## Moving between agents and reviews

With the Workspaces sidebar visible, open the command palette and choose **Jump to the next agent or task board needing attention**, **Switch agent or waiting task board**, or **Go back** and **Go forward** in workspace history. Use the [optional keys](../mods/keys.example.json) for frequent jumps. Chat and Terminal agents both participate. History skips closed panes.

Session recall covers Claude and registered Codex sessions. Add `--tool codex` or `--tool claude` to `hws session read` if the id is ambiguous. Codex recall needs a local transcript and includes messages only.

In Chat, choose **+ → Review last reply** to comment on several passages and return them together with Done. Like **Write a note from last reply**, this leaves a Markdown copy under Herdr's `data/hws-actions`.

For a tracked Markdown or HTML file up to 512 KiB, choose **Save** before **Done** to keep a comparison copy with the review. Expand the artifact's feedback count and choose **Changes since this review**. It compares the file on disk at Done with today's file. Earlier feedback stays on its original round.
