# Herdr Workspaces contract

Shared interfaces for the four parts. Change this file only through the lead.

## Model

| Term | Meaning |
|---|---|
| Workspace | One or more separate Herdr spaces with one manifest. Its spaces share instructions, an optional Board, Outputs and surfaces. Kinds are `general`, `app`, `deliverable`, `throwaway` |
| Kept kind | `general`, `app` or `deliverable`. A setting inside the workspace that tells agents what kind of work it is |
| Normal terminal | A plain Herdr tab. No manifest |
| Surface | A board, note, page or round of questions, shown in a Herdr pane through Pixel or in its own window. Pop out and Pop in move it between the two |
| Glued surface | A surface tied to a verified agent. Done checks the original recipient before sending |
| Standalone surface | A surface with no terminal. Offers Open terminal and Copy link, and its note source line and page comment line name those two buttons in place of Done |
| Artifact | A tracked file, link or bundle of work from a surface |
| Tasks | What a person sees of a workspace's Board, its one kanban. The CLI and manifest say `board` and `todo` |
| Sketch | What a person sees of a `board` surface |

## Rules

- The workspace owns the artifact. The terminal that opened a surface owns the reply.
- A surface knows its workspace and its terminal, and never guesses either.
- If the owning terminal has ended, Done acts like standalone.
- Done writes the artifact. Successful delivery closes the window or pane. Standalone surfaces stay open for edits.
- Closing a kept workspace archives its manifest. Restoring it brings back the saved spaces, tasks and artifacts.
- Work stays while a window, a live owner terminal, Save or Keep holds it. See [Lifetime](#lifetime).
- A closed throwaway with work or a transcript leaves a retired record unless the user chose Trash.
- Only `hws` writes the manifest. Every other part calls `hws`.
- No background jobs and no notifications. Pruning runs inside `hws` commands. The Dock badge is a count, not a notification, and the Workspaces section sets it.
- Mods never run `hws` or `hc` during `herdr-app check`. `checking()` is true then, and `hws` would prune for real.
- User work moves to the desktop Trash. On Linux, `hws` falls back to `gio trash` when `/usr/bin/trash` is absent. A failed move reports an error and leaves the work in place.

## Paths

| Thing | Location |
|---|---|
| State root | `$HWS_HOME`, default `~/.local/state/herdr-workspaces`. A core other than `default` never gets the default, under [CLI](#cli-hws) |
| Install version | `<state root>/install-version`, a hash of the git trees at the repo root except `.github`, `.gitignore`, `CLAUDE.md`, `LICENSE`, `README.md`, `bin`, `core` and `docs` |
| Manifest | `<root>/workspaces/<spaceId>/workspace.json` |
| Surface data | `<root>/workspaces/<spaceId>/surfaces/<surfaceId>/` |
| Surface socket | `/tmp/hws-<surfaceId>.sock`, kept short for the Unix limit |
| Kept artifacts | `<notes place>/<title>-<artifactId>/` for a note's Done bundle, `<artifacts place>/<title>-<artifactId>/` for other Done bundles and `<artifacts place>/<file name>` for `hws artifact add`, default place `<folder>/.herdr-workspace/<name>-<id tail>/artifacts/` |
| Kept scratch | `<scratch place>`, default `<folder>/.herdr-workspace/<name>-<id tail>/scratch/` |
| Throwaway scratch | `<root>/workspaces/<spaceId>/scratch/`, which is also the throwaway's `folder` |
| Throwaway artifacts | `<root>/workspaces/<spaceId>/artifacts/<artifactId>/` |
| Round-trip artifacts of a kept workspace | `<root>/workspaces/<spaceId>/artifacts/<artifactId>/` |
| Kept throwaway work | `~/Documents/Herdr Workspaces/<name>/<artifactId>/` and `.../<name>/scratch-<id tail>/`, written by `hws close --keep` |
| Standalone artifacts | `<root>/standalone/artifacts/<artifactId>/` |
| Retired throwaways | `<root>/retired/<spaceId>.json` |
| Tidy packet | `<root>/workspaces/<spaceId>/tidy/packet.json` |
| Settings | `<root>/settings.json`, which may hold `places`, the default place map for kept workspaces |

Standalone surfaces with no workspace use the workspace id `standalone`.

## workspace.json, version 1

```json
{
  "version": 1,
  "id": "spc...",
  "name": "checkout demo",
  "kind": "app",
  "folder": "/Users/me/Projects/checkout",
  "instructions": "Text the user wrote for agents, or empty",
  "createdAt": 1794126748609,
  "stage": "discovery",
  "places": { "current": "docs/NEXT-STEPS.md", "artifacts": "docs", "decisions": { "path": "decisions", "writer": "pmos" } },
  "current": {
    "tidiedAt": 1794000000000,
    "covers": { "sessionsThrough": 1794000000000, "artifactsThrough": 1794000000000, "commit": "2a12556" }
  },
  "tidy": { "terminal": "t12", "startedAt": 1794000000000, "packet": "<root>/workspaces/<spaceId>/tidy/packet.json" },
  "spaces": ["spc...", "spd..."],
  "board": { "space": "spe...", "tab": "tb..." },
  "tabs": [{ "tabId": "tb...", "name": "Plan or null", "role": "plan or null" }],
  "terminals": [
    { "terminal": "t13", "tabId": "tb...", "sessionId": "uuid or null", "role": "planner or null" }
  ],
  "agents": [
    { "session": "uuid", "tool": "claude", "folder": "/abs or null", "terminal": "t13 or null", "role": "planner or null", "firstSeen": 1794200000000, "source": "hook" }
  ],
  "surfaces": [
    {
      "id": "s1a2b3",
      "type": "board",
      "title": "flow",
      "terminal": "t13 or null",
      "pane": "p...",
      "socket": "/tmp/hws-s1a2b3.sock",
      "pid": 123
    }
  ],
  "artifacts": [
    {
      "id": "a9f8e7",
      "type": "board",
      "title": "flow",
      "path": "absolute artifact folder",
      "prompt": "absolute path to prompt.md",
      "fromTerminal": "t13 or null",
      "createdAt": 1794126748609,
      "status": "current",
      "supersedes": null
    }
  ]
}
```

`id` is the founding space's id and never changes, even after that space moves, closes or leaves. A workspace made with `--space` from a space whose id already named a workspace takes a generated id, `ws` and twelve hex digits. `spaces` lists every space in the workspace and sets the sidebar order of its working spaces. Archive and restore preserve their order. A manifest without it has only `id`. `board` is the workspace's Board space and its Board tab, absent until someone adds a Board.

| Field | Meaning |
|---|---|
| `stage` | `discovery`, `deciding`, `building` or `settled`. Optional. Set with `hws set --stage` |
| `storeName` | The name the default place folders were built from. Set by the first rename of a kept workspace, because `.herdr-workspace/<name>-<id tail>/` holds the name |
| `archived` | `{ at, spaces: [{ name, folder, board, tabs: [{ name, folder, session: { tool, id } or null }] }] }`. Set by `hws archive`, removed by `hws unarchive`. `spaces` at the top level is empty while it is set |
| `places` | Role to place map. Optional. Holds only roles set with `hws set --place` |
| `current.tidiedAt` | When the last tidy pass was applied. Absent until the first |
| `current.covers` | The newest stream item each source had absorbed at that pass. Any key may be null |
| `tidy` | The tidy pass `hws tidy start` opened. Absent when none was started |
| `terminals[].role` | `tidy` on the terminal `hws tidy start` opened. Freshness leaves its session out |
| `terminals[].tool` | Provider of the saved session. Defaults to `claude` for older records |
| `artifacts[].sessions` | Optional distinct `{tool, id}` entries from explicit output declarations. Moving the artifact to a different workspace clears these references |
| `terminals[].sessionId` | The terminal's latest registered session. A new session on the same terminal replaces it |
| `agents` | Every agent session the workspace has seen, oldest first. Entries are only ever added. A session sits in each workspace that logged it. Absent on manifests written before the log, which read their `terminals[].sessionId` values as entries with `source` `terminal` |
| `agents[].source` | `hook` from `hws register`, `space` when a space carried it in, `manual` from `hws agent add`, `terminal` for a session read from an older manifest |
| `agents[].role` | The terminal's role when the session registered. `tidy` keeps the session out of freshness |
| `agents[].folder` | Where the session started, so the provider can resume it there. Null when unknown, and the transcript is then looked up under the workspace folder |
| `agents[].transcript` | The transcript's absolute path, when it is not where `folder` puts it. Absent otherwise |
| `agents[].dropped` | `true` once `hws agent remove` took the session out of what the workspace counts. The entry stays, so a later `hws register` of the same session leaves it out. `hws agent add` clears it |
| `surfaces[].spaceId`, `surfaces[].tabId` | The original Herdr space and tab, when known. Pop in follows the live owner if it moves |
| `surfaces[].recipient` | The agent tool, foreground PID and registered provider session ID when known. A missing or changed identity prevents delivery |
| `surfaces[].originPane` | The pane selected when a standalone surface opened, if known. This records placement only and never authorizes delivery |
| `surfaces[].file` | The file a note or page shows, or the drawing a reopened sketch started from. Absent otherwise |
| `surfaces[].reopens` | On a reopened sketch, the id of the artifact its next Done bundle replaces. Absent otherwise |
| `surfaces[].saved` | True once `hws surface save` saved it. Absent otherwise |
| `surfaces[].expiresAt` | When prune moves it to the Trash, written when prune first finds it closed, unsaved and without a live owner. Absent while held |
| `surfaces[].sessionFolder` | On a note or page with a local file, the [session folder](#host-environment) its host was given. Each write of the record works it out again, so a moved surface gets its new workspace's. Absent otherwise |
| `artifacts[].role` | `tidy` on a review saved from the tidy terminal, or on any surface showing a file from the workspace's `tidy/` folder. `feedback` on the Done bundle of any other page that shows a file. `answers` on the Done bundle of a round from `hws ask`. Freshness and `hws artifact scan` leave all three out, and the panel lists none as an artifact of its own. Absent on other artifacts |
| `artifacts[].transient` | True on a round-trip. Absent on kept work |
| `artifacts[].expiresAt` | On a round-trip, when prune moves it to the Trash, written once its `fromTerminal` is gone. Absent otherwise |
| `artifacts[].file` | On a `feedback` round, the absolute path of the file the page showed. Absent otherwise |
| `artifacts[].reviewOf` | On a `feedback` round, the id of the `file` artifact that tracked that file at Done, or null when none did. Absent otherwise |
| `artifacts[].status` | `draft`, `current` or `superseded`. Done writes `current`. A record without it reads as `current` |
| `artifacts[].supersedes` | The id of the artifact this one replaces, or null. Absent reads as null |
| `artifacts[].type` | `board`, `note`, `page` or `questions` from Done, `file` or `link` from `hws artifact add` |
| `untracked` | Paths and links the person stopped tracking with `hws artifact untrack`. The write hook, `hws output add`, `hws artifact scan` and the tidy packet leave them alone. `hws artifact add` and `hws review` of one track it again and take it off the list. Absent when empty |
| `artifacts[].inPlace` | True on a file registered with `--in-place`, which `hws` never moves. Absent otherwise |
| `artifacts[].url` | The address of a `link` artifact. Absent otherwise |

### Places

`hws` speaks in roles. Folder names belong to the user.

A kept workspace has two folders. `folder` is where its agents run, which sets where tabs start, which transcripts belong to it and which `CLAUDE.md` applies. `home` is where its files live, and is absent when it matches `folder`. Relative place paths resolve against `home`. With a `home` of its own the defaults are plain names inside it, so a workspace at `/product/05-projects/project1` holds:

| Path | Holds |
|---|---|
| `CURRENT.md` | The latest state, rewritten by each tidy pass |
| `notes/` | Written notes, one folder each, named `<title>-<id>` |
| `artifacts/` | Boards, reviews and registered files, named the same way |
| `decisions/decisions.md` | Each decision and what replaced it |
| `history/` | Earlier notes, `updates.md` and archived docs |
| `scratch/` | Working files, and unsent drafts under `drafts/` |

Notes and artifacts reach the note through a tidy pass. Each new or edited one appears under Not in the note yet until a pass folds it in. A throwaway and a surface with no workspace keep everything in the state root.

| Role | Holds | Default for a kept workspace |
|---|---|---|
| `current` | The current note | `.herdr-workspace/<name>-<id tail>/CURRENT.md` |
| `notes` | Done bundles from a note surface | `.herdr-workspace/<name>-<id tail>/notes/` |
| `artifacts` | Done bundles from boards and pages, and registered files | `.herdr-workspace/<name>-<id tail>/artifacts/` |
| `scratch` | Working files, and unsent drafts under `drafts/` | `.herdr-workspace/<name>-<id tail>/scratch/` |
| `decisions` | Decision log, `decisions.md` inside the folder. A path ending in `.md` names the file itself | `.herdr-workspace/<name>-<id tail>/decisions/` |
| `history` | Earlier notes, `updates.md` and demoted docs | `.herdr-workspace/<name>-<id tail>/history/` |
| `meetings` | Transcribed meeting notes | Unset |

- A role resolves from the manifest, then from `settings.json` `places`, then from the default above.
- Workspaces that share a folder never share a current note. A kept workspace without its own home that tidied into `<folder>/CURRENT.md` before this default keeps that file. Each prune pins it as the `current` place of the workspace in that folder that tidied last, and drops `current` from the others, so their next pass gathers their whole stream.
- The `settings.json` map applies to every kept workspace without its own entry for that role.
- A throwaway has only `artifacts` and `scratch` under `<root>/workspaces/<spaceId>/`. Standalone has only `artifacts`. Neither reads `settings.json` or accepts `--place`.
- A place is a path string or `{ "path": "...", "writer": "name" }`. Paths are relative to the workspace folder, absolute, or start with `~/`.
- A writer other than `hws` makes the place read-only to `hws`. Done refuses to land there and `hws place` creates nothing there.
- Changing a place moves no files. It changes where new things land.

## Project evidence and catch-up

Use these commands inside a workspace terminal or pass `--workspace W`. Use `--json` for structured output. Connection settings and catch-up defaults belong to a kept workspace. A matching folder is a suggestion only. Moving a space never enables discovery or startup sharing.

| Command | Behavior |
|---|---|
| `hws connect` | Returns workspace ID, file roots, exact history roots, excluded IDs and startup status. The optional manifest fields are `organizedFolders`, `historyFolders`, `historyExcluded` and `autoContext`. All start empty or off. |
| `hws connect --folder DIR [--files on\|off] [--history on\|off]` | Set either or both independently. Files include eligible descendants. Codex history uses the exact working directory. Use `--folder DIR --disconnect` to remove both permissions for that root. Existing registrations and explicitly tracked artifacts remain. |
| `hws connect --exclude ID` or `--include ID` | Exclude or restore a thread for folder discovery. History references have `readOnly: true` and grant no resume or delivery rights. |
| `hws connect --startup on\|off` | Request a brief for verified agent startup through the Codex or Claude hook. The verified registration must match a live terminal, provider and folder. Ordinary Claude plugin instructions remain independent. |
| `hws recall [--focus TEXT]` | Read selected Codex excerpts, with thread, turn or anchor, role, coverage and warnings. At most 40 threads, the last 100 messages within 256 KiB each, and eight excerpts up to 480 characters each before ellipses. Use `session read` for the original. |
| `hws sources` | Return source versions, references, changed inputs, suggestions with line numbers, possible duplicates and warnings. Reads tracked files and connected roots on demand. Stores input baselines at `<root>/workspaces/<id>/source-links.json`. Affected status is separate from artifact status. |
| `hws sources --file DECK --input PRD [--section TEXT]` | Record a dependency between listed files. After reviewing changes use `hws sources --ack DECK --version V` with the exact reported version. Missing inputs block acknowledgement. |
| `hws artifact add --url URL --shared [--scope TEXT]` | Identify a shared original. Scope implies shared. Its content stays unverified. Catch-up lists its label and scope without fetching the page. |
| `hws brief [--focus TEXT]` | Return a brief under 6,000 UTF-8 bytes with references and working note text. No transcript excerpts. HTTP links in the brief text are masked. |
| `hws catch-up [--focus TEXT]` | Local preview. JSON adds the current note, active decisions and cards, links, sources, suggestions, duplicates and selected history. No engine launches. |
| `hws catch-up --config` or `--save` | Inspect or save defaults under manifest `catchUp` with `tool`, `mode` and per-tool `models`. Focus is never saved. |
| `hws catch-up --open [--space S] [--focus TEXT]` | Preflight the executable, then open one tab in a local working space in this workspace. The board is excluded. No provider fallback. The selected engine may send evidence to its provider. |

For catch-up, choose `--tool codex|claude|pi|opencode`, `--mode brief|review` and an optional `--model ID`. Defaults are Codex and brief. An empty model clears an override. OpenCode uses its own model settings. Launch overrides apply once. The tab receives `HWS_CATCH_UP_WORKSPACE`, `HWS_CATCH_UP_MODE`, `HWS_CATCH_UP_FOCUS`, `HWS_CATCH_UP_TOOL`, `HWS_CATCH_UP_MODEL` and `HWS_TIDY_GUIDE`. Brief mode restricts CLI changes and permits registration. It provides no OS-level isolation. Review uses the Tidy workflow and requires fresh approval when evidence changes.

## CLI: `hws`

Node 20 or newer, ESM, no runtime dependencies. Entry is `bin/hws`.

Every command accepts `--json`. Success exits 0. Failure prints `{"error":"..."}` under `--json`, or the message on stderr, and exits 1. Bad usage exits 2.

When `HC_SESSION` names a Herdr core other than `default` and `HWS_HOME` is not set, every command exits 1 and changes nothing. That core's terminals are not the default one's, so its hooks and commands must not file their sessions in the default state root. Help still prints.

| Command | Result |
|---|---|
| `hws doctor [--record]` | Checks Node, `herdr-app`, `hc`, the `~/.local/bin/hws` link, installed mods and layout against this checkout, the layout the window shows, Pixel, the surface build and the Claude plugin, and counts the commits on GitHub's `main` that the checkout lacks. `Herdr app` fails when `herdr-app --version` is older than `engines.herdr` in the checkout's `package.json`. It compares the install version with the recorded one, and each fork's saved Herdr original with the one Herdr ships now. A fork that differs gets a note by version. A newer Herdr suggests `sync-forks.mjs --merge`, an older Herdr suggests updating Herdr, and the same version suggests restarting Herdr. `Agent Brief` names any of its plugin enabled or installed, its `~/.local/bin/agent-brief` link and its app, and suggests `hws migrate agent-brief`. Being behind, a stale install, a fork that differs, Agent Brief left installed, or a window on another layout prints a `note` and never fails. `--record` writes the install version once every other check passes, or removes it when tracked files have uncommitted changes. Only `install.sh` passes `--record`, after a run that skipped and failed nothing. No answer from GitHub skips that check. Prints `{ok,checks:[{name,ok,detail,fix}]}` and exits 1 when any check fails. A `Claude transcripts` note says when Claude Code's `cleanupPeriodDays` in `<claude home>/settings.json` is unset or under 365, because recall and the tidy pass read transcripts that Claude Code deletes after that many days, 30 by default |
| `hws update` | Pulls `main` with `--ff-only`, then runs `install.sh --force` with its output on stderr when the checkout's install version differs from `<state root>/install-version` or that file is missing. Prints `{updated,from,commit,installed}`, or `{updated:false,commit}` when the pull found nothing and the install is current. Fails with no change on another branch or with uncommitted changes to tracked files. When `herdr-app` is older than the pulled checkout's `engines.herdr`, it keeps the pull, installs nothing and fails, so the installed mods keep loading until Herdr is updated. A failed install records nothing, so the next `hws update` installs again |
| `hws migrate agent-brief [--import] [--apply] [--scan DIR]...` | Reports what the retired Agent Brief app and plugin left on this Mac, whether Herdr Workspaces is ready, and stale instructions with their replacements. Changes nothing without a flag. `--import` files old boards and drafts as Unfiled artifacts. `--apply` uninstalls the plugin and moves the rest to the Trash. Prints `{agentBrief,herdrWorkspaces,instructions,imported,skipped,actions,guide}`. See [Moving off Agent Brief](#moving-off-agent-brief) |
| `hws new terminal [--folder F]` | Opens a normal tab. No manifest |
| `hws new workspace --name N --folder F [--home H] [--kind K] [--tabs Plan,Build] [--instructions X]` | F must exist. Creates one space and the manifest, and remembers F as the parent folder. The space has one unnamed tab unless `--tabs` names some. Each tab starts a shell in F. K defaults to `general` |
| `hws new workspace --name N --folder F --space S [--home H] [--kind K] [--instructions X]` | Makes the workspace from the open local space S and opens nothing. S keeps its name, tabs and terminals. A plain space's cards become the workspace's Board. A space leaving another workspace brings its terminal records and leaves its cards there, and fails when it is that workspace's last space or its Board space. `--tabs` with `--space` exits 2 |
| `hws board add [--workspace W]` | Adds W's one Board space, or finds it, and prints `{workspace,space,tab}`. W defaults to the current workspace. A new Board space is named `Tasks` |
| `hws board open --space S` | Finds the Board of S's workspace and prints `{workspace,space,tab}`, with null `space` and `tab` when it has none. Prints `{"workspace":null}` for a plain space. Never creates a Board |
| `hws space add --workspace W [--name N] [--folder F]` | Opens a new space in W. F defaults to W's folder |
| `hws space move --space S --workspace W` | Moves an open local space into W. A plain space's cards join W's Board. A space leaving another workspace leaves its cards there. Fails when S is that workspace's last space or its Board space |
| `hws space reorder --workspace W --space S` with `--before T` or `--after T` | Places S immediately before or after T. Both must be distinct working spaces in the same unarchived workspace W. Keeps the Board slot, global Herdr order and selection unchanged. Returns `{workspace, spaces}` |
| `hws space remove --space S` | Takes S out of its workspace and leaves it open as a plain space. Its cards stay on the Board. Fails on the workspace's last space or its Board space |
| `hws space match [--space S]` | Prints `{ space, folder, candidates: [{ id, name, folder, home }] }`. Candidates are the open kept workspaces S is not in whose `folder` or `home` equals S's folder or holds it, deepest first. A workspace rooted at the home directory or `/` matches only that exact folder. Paths compare after resolving links. A member space, a remote space and a space with no folder give no candidates. S defaults as it does for `hws todo`. Writes nothing |
| `hws set [--workspace W] [--name N] [--kind K] [--instructions X] [--stage S] [--home H] [--place ROLE=PATH ...] [--writer ROLE=NAME ...]` | Changes a workspace's name, instructions and stage, or a kept workspace's kind and places. `--home H` changes where a kept workspace's files live. H must exist, an empty value clears `home`, and no files move. `--name` also renames any space that carries the old name, moves no files and keeps the default place folders where they were. An empty name exits 2. An unknown role or stage exits 2. `--place ROLE=` drops the role from the manifest. A new path keeps the role's writer. `--writer` needs the role to have a manifest path, and `--writer ROLE=hws` clears it |
| `hws tidy status [--workspace W] [--line]` | Prints how far the current note is behind the stream. See [Tidy](#tidy) |
| `hws tidy start [--workspace W] [--pane P]` | Writes the packet and opens the pass in a terminal pane, or asks the live pass to read the packet again. See [Tidy](#tidy) |
| `hws decision add --title X --why Y [--scope TEXT] [--decided-at YYYY-MM-DD] [--cites A,B] [--replaces D-001,D-002] [--workspace W]` | Appends a decision to the log and marks what it replaces. Prints `{ id, decidedAt, title, replaces }`. Fails when another tool writes the `decisions` place, or when `--replaces` names a decision that is gone or already replaced |
| `hws decision list [--workspace W]` | Prints `{ path, writer, decisions }`, each decision `{ id, decidedAt, title, replacedBy }`. Another tool's log has no entries |
| `hws tidy start --here [--workspace W]` | Writes a fresh packet for the agent in this terminal to work from and prints its path. Records no pass, so it opens no terminal and `hws tidy stop` has nothing to end. Fails when another terminal runs a pass |
| `hws tidy apply --file PROPOSAL [--skip current,decisions,demote,artifacts,cards] [--workspace W]` | Applies an accepted proposal, stamps `current` and clears `tidy`. See [Tidy](#tidy) |
| `hws tidy stop [--workspace W]` | Clears `tidy` and ends its terminal. Prints `no tidy pass is running` when none is recorded |
| `hws place ROLE [--workspace W]` | Prints the absolute path for ROLE, or nothing when unset. `--json` prints `{role,path,writer}`. Creates the `scratch`, `artifacts` and `notes` folders on first use when `hws` is their writer, never the others |
| `hws parent` | Prints the folder new work starts in: the last used, else `~/Projects`, else home |
| `hws scratch review [--workspace W]` | Read-only [scratch review](#scratch-review). Does not create folders, update the manifest or run prune |
| `hws new throwaway [--name N]` | Creates a throwaway with one tab running `claude` in its scratch folder. The space opens on a shell in the parent folder, which closes once the tab is open |
| `hws current [--terminal T] [--line]` | The manifest for T, default `$HC_TERMINAL_ID`. `--line` prints one line for agents followed by the workspace instructions, or nothing outside a workspace. A workspace with no `board` adds the sentence `It has no Tasks, so it has no task list for cards.` to that line. `--line --json` prints `{ line, tasks }`, where `tasks` is whether the workspace has a `board` |
| `hws list [--archived]` | Every open manifest, each with `dir` set to its state folder. `dir` is not stored in the manifest. `--archived` lists only archived workspaces |
| `hws codex install-hook` | Explicit opt-in. Adds a SessionStart command for this checkout to `$CODEX_HOME/hooks.json` (default `~/.codex/hooks.json`). Skips a matching script, preserves other hooks, and refuses malformed JSON, conflicting Herdr paths and nonregular files. Prints `{ path, changed }` with `--json`. Leaves trust to Codex and the user |
| `hws register --terminal T --session S [--tool claude\|codex] [--role R] [--folder F]` | Records the session in `<state root>/terminal-sessions/` even outside a workspace. Stores `id`, optional `folder`, `tool` for Codex and foreground `pid` when available. In a workspace it updates the terminal and logs the provider and ID once |
| `hws context [--workspace W] [--space S] [--ref TYPE:ID]` | Read-only. Returns `{workspace, entries}`. Each linked entry has a stable reference within this snapshot, a title, applicable status and detail, and `related` edges with `ref` and `reason`. With a reference it returns the named item followed by direct neighbors with their reason. Unknown or ambiguous references fail. Current-note line references change on edit |
| `hws session open --session ID [--tool claude\|codex] [--space S]` | Resolves a workspace session, saved task or declared output source. Requires a provider if ambiguous. Serializes by workspace, provider and ID. Focuses the verified live terminal or chat, peeks a background worker, or opens a provider-specific resume tab and records it. An unverified live target or unavailable core blocks the open. Returns `{terminal}` |
| `hws agents [--workspace W] [--context]` | With `--context` also includes the linked entries under `context`, or `contextError` if unavailable. Prints `{ workspace, agents }`, without the sessions `hws agent remove` dropped, each entry as stored plus `title`, `activeAt` (the transcript's modified time), `status` and `alsoIn`. `status` is `active` while the entry's terminal still runs that session and `ended` otherwise. `alsoIn` lists `{ id, name }` for every other workspace whose log holds the session. Active entries come first, then the rest newest first |
| `hws agents --session S` | Prints `{ session, workspaces }`, every workspace whose log holds S. Needs no calling terminal |
| `hws agent add --session S [--folder F] [--tool claude\|codex] [--workspace W]` | Logs a session started outside the workspace's terminals, with `source` `manual`. A Claude session is looked up at F, then by id under every Claude project folder, and its folder is read from the transcript's `cwd`. It fails when no transcript is found. A Codex session needs `--folder` and is not checked. Logging a known session changes nothing and prints `existing: true` |
| `hws agent remove --session S [--workspace W]` | Takes a session out of what the workspace counts, by setting `dropped` on its entry. S is an id or the start of one. `hws agents`, freshness, the tidy packet and `hws session` then leave it out, and its transcript stays where it is. Fails on a session the workspace does not count. Prints `{ workspace, session, dropped }` |
| `hws search [WORDS...] [--workspace W]` | Returns `{workspace,items}` with up to 30 matching task, decision, artifact and session records followed by up to 30 matching conversation turns. Without words, shows recent records without reading turns. An item carries kind, id, title, detail and date when available. Session hits include tool, turn number when applicable and up to three linked task or artifact titles. Searches tracked metadata and conversation text on demand |
| `hws session read SESSION [--tool claude\|codex] [--workspace W] [--turns LIST] [--tools]` | Reads a workspace session by exact id or unique prefix. Use `--tool` to disambiguate providers. A turn groups one prompt and its replies. `--turns` takes positive numbers or ranges such as `1,4-6`. Invalid ranges exit 2. Returns `{session,tool,workspace,title,transcript,count,turns:[{n,at,prompt,reply,wrote,tools}]}`. The text view labels each speaker and shows local time. Claude includes written paths and optional tool summaries under `--tools`. Codex reads message text only. Unknown, ambiguous or missing transcripts fail |
| `hws session search WORDS... [--workspace W]` | Matches every word across a prompt and reply, ignoring case. Includes registered sessions and read-only matches from explicitly connected Codex folders. Leaves out Tidy and dropped sessions. Returns `{workspace,query,matches:[{session,tool,title,turn,at,role,snippet}],more}`, newest turn first, at most 30. The side with most matches supplies the snippet, with ties going to the user. No words exits 2. Codex requires a unique local rollout in `sessions` or `archived_sessions` under the Codex home, with a matching session header. Search skips missing or ambiguous transcripts |
| `hws artifact changes ROUND [--workspace W]` | Compares a saved feedback round's source copy with the same tracked file on disk. Returns `{id,changed,diff,truncated}` with a unified diff up to 24,000 characters. Missing sources, modified comparison copies and untracked files fail |
| `hws outputs --terminals T1,T2` | Read-only. Prints `{ agents }`, one `{ terminal, session, folder, file, outputs }` per terminal in the order given. See Outputs under Right panel |
| `hws output add --title T (--path P \| --url U) [--status drafting\|ready]` | Declares a deliverable in the calling agent's outputs file, as Agent Brief's `declare_output` does. In a kept workspace it also tracks the file or link as an artifact. See [Declaring an output](#declaring-an-output) |
| `hws output touch --path P [--origin created\|edited]` | Records a document the calling agent wrote as a `detected` output, as Agent Brief's write hook did. The plugin's write hook runs it, and `hws --help` leaves it out. See [Recording a write](#recording-a-write) |
| `hws outline new TITLE... [--target P] [--path X.outline.md] [--kind document\|page] [--terminal T]` | Writes a new outline file and prints its path on the first line. Needs no surface. See [Outlines](#outlines) |
| `hws surface open --type board\|note\|page [--title X] [--file F] [--terminal T [--beside-pane P --space S] \| --standalone] [--in-pane \| --window]` | Starts the host and records the surface. The title is `--title` on one line, else the file name, else the type. New surfaces open in their own windows. Use `--in-pane` to split beside T or open a standalone tab. `--window` and `--in-pane` choose the place, and both together exit 2. For an agent flipped to Chat, `hws` reads the chat pane from T's `herdr.chat` label and finds the space as `hws todo` does, then from the tab T was recorded in. `--beside-pane` and `--space` name the pane P and space S outright, and fail unless T's `herdr.chat` label equals P. One file is one surface per workspace. A shell or unidentified process provides placement only and opens a standalone surface. A conflicting recipient returns `focused: false` and `warning` without raising the other session’s window. A mode conflict asks the person to switch in the editor. A matching file already open in a pane gets the focus, and one already open in a window is raised, whatever the flags say. The result then has `focused: true`, and `raised` for a window. A file whose window is closed starts again on the same data in the place the flags or the default give. A `--file` that is a local path must exist, or the command exits 1 with `no file at PATH. Write it first, then open it` and opens nothing |
| `hws surface open --type board (--artifact A \| --file F) [--title X] [--terminal T [--beside-pane P --space S] \| --standalone] [--in-pane \| --window]` | Reopens a finished sketch on a board. A is a board artifact in an open workspace, and F is an `.excalidraw` file. F inside a board artifact's bundle reopens that artifact. The surface lives in the artifact's workspace, else the caller's, tied to T as any surface is, and records `reopens` and `file`. The title defaults to the artifact's title, else the file name without `.excalidraw`. See [Reopened sketches](#reopened-sketches) |
| `hws review FILE\|ARTIFACT [--title X] [--terminal T] [--in-pane \| --window]` | Opens an `.html` or `.md` file in a review window tied to T, default `$HC_TERMINAL_ID`. Use `--in-pane` to split beside T. ARTIFACT is the id of a `file` artifact or of a feedback round. A kept workspace first tracks an untracked file where it sits, as `--in-place` does, except an `.outline.md` or `.feedback.md` file, which is never tracked. An `.outline.md` file opens in Write's outline view. Prints the surface with `file` and `artifact`, the tracking artifact's id or null. A recipient conflict returns a warning. An active note requires Switch to Review. Only a matching review tells the agent to end the turn. Requires a verified agent |
| `hws view FILE... [--terminal T] [--in-pane \| --window] [--raw]` | Opens one or more local files inside Herdr. `.html`/`.htm` files open in the interactive page review surface (unless `--raw`), glued to T (default `$HC_TERMINAL_ID`) or standalone when no terminal is present, in a window unless `--in-pane` is given. Images, Markdown, PDFs, Office docs and text/code files open in the reusable tabbed `hws-view` pane beside T (or the focused pane), adding tabs to an already-open `hws-view` pane in that tab. Prints `{files, pages, viewer}` |
| `hws browser [URL\|FILE] [--terminal T [--chat-tab TAB] \| --standalone]` | Opens or focuses the [optional browser](GUIDE.md#optional-browser) beside T (default `$HC_TERMINAL_ID`). Without a terminal or with `--standalone`, uses the focused local pane. Accepts HTTP(S) without embedded credentials, loopback addresses with optional ports and existing local HTML files. No argument preserves the current page. JSON returns `{pane, tab, terminal, owner, url, reused}` |
| `hws ask [--title X] [--file Q.json] [--terminal T] [--in-pane \| --window]` | Opens a questions window tied to T, default `$HC_TERMINAL_ID`. Use `--in-pane` to split beside T. Reads the round from `--file`, else from stdin. The title defaults to `Questions`. A bad round exits 2 and names the field. Prints the surface with `asked`, `kept` and `dropped`, and text that tells the agent to end the turn and says how many answers stayed and left. See [Questions](#questions). Requires a verified agent |
| `hws surface mode --id S --to note\|page` | Internal command for the Markdown editor. After saving pending edits, changes how Done files the work in place, keeping the draft, host and recipient |
| `hws surface focus --id S` | Shows the surface's owning terminal, or its chat pane when flipped, and brings Herdr forward. Fails when that terminal has ended |
| `hws surface list` | Windows and drafts, oldest first, as `[{id,type,title,terminal,tabId,workspace,open,saved,expiresAt}]`. Leaves out a closed window with no work, no Save and no live owner |
| `hws surface save --id S [--workspace W] [--off]` | Saves a surface from expiry. See [Lifetime](#lifetime) |
| `hws surface resume --id S` | Brings an open window forward, or starts a closed one again on the same id, data and file |
| `hws surface dock --id S --terminal T` | Internal layout handshake. Checks an open window and the original agent against T. Returns `{path, expected, pid, host}` for the mod to claim the current host. Running this alone leaves the window in place |
| `hws surface pop --id S [--to window\|pane]` | Moves a surface between a pane and its own window, and picks the other place without `--to`. Prints `{id,shown,moved}` with `host` or `pane`. See [Pop out and pop in](#pop-out-and-pop-in) |
| `hws surface discard --id S` | Moves a draft's data to the Trash and drops its record. Fails while the window is open |
| `hws surface done --id S --bundle DIR` | Moves DIR under the workspace's `artifacts` place and records it with status `current`. Successful delivery closes the pane or window. Standalone surfaces keep their record. Fails and leaves DIR when another writer owns that place. See [Delivery on Done](#delivery-on-done) |
| `hws surface socket [--terminal T] [--title X]` | Prints the socket of that terminal's surface. Agents drive a surface with `hws surface cli` |
| `hws surface cli [--terminal T] [--title X] [--type board\|note\|page] -- VERB [ARGS...]` | Runs the surface's copy of the Agent Brief CLI on the newest open surface of T that matches, as that surface's stand-in session. See [Surface CLI](#surface-cli) |
| `hws surface move --id S --workspace W` | Moves a surface's record and data folder to W and keeps its id. W `standalone` takes it out of every workspace. An open window ends and starts again on the moved data, and its drafts link into W's drafts place. A `questions` surface keeps no drafts, so it gets no folder there. Prints `{id,from,workspace,moved,restarted}`. Fails on a surface in a pane, an archived W and an unknown W. A surface already in W prints `moved: false` |
| `hws surface targets [--id S]` | Prints `{current,suggested,workspaces}`. `current` is S's workspace, or null without `--id`. `suggested` is the workspace of the selected space when it differs from `current`, else null. `workspaces` lists each open workspace as `{id,name,kind}` |
| `hws unfiled` | Prints `{surfaces,artifacts}` for work in no workspace, newest first. Each surface is `{id,type,title,file,state,saved,expiresAt}`, where `state` is `open`, `draft` or `pane`. A closed window with no work, no Save and no live owner, and a closed pane, are left out. Each artifact is `{id,type,title,path,createdAt,transient,expiresAt}` |
| `hws artifact list [--workspace W]` | Artifacts, including those of retired throwaways when W is absent. The text gives one line per artifact with its id, type, status, title and path, separated by tabs. A missing status reads as `current` |
| `hws artifact set ID [--status draft\|current\|superseded] [--supersedes ID]` | Changes an artifact in an open workspace and prints its record. Needs one of the two flags. `--supersedes` must name another artifact of the same workspace, and an empty value clears it |
| `hws artifact add --file F [--title X] [--workspace W]` | Registers F as an artifact with type `file` and status `current`, and prints its record. `path` and `prompt` are the file. A file inside the `artifacts` place stays where it is. Any other file moves to `<artifacts place>/<file name>`, and the command fails when that name is taken or another writer owns the place. The title defaults to the file name |
| `hws artifact add --file F --in-place [--title X] [--workspace W]` | Kept workspaces only. Registers F where it is, anywhere on disk, with `inPlace: true`. Registering the same path again returns the first record with `existing: true` |
| `hws artifact add --url URL [--title X] [--workspace W]` | Kept workspaces only. Registers a web document with type `link`. `path`, `prompt` and `url` hold the URL. Registering the same URL again returns the first record |
| `hws artifact scan [--workspace W]` | Prints `{tracked, candidates, more}`. `candidates` lists what W does not track, each with an `origin`: `output` for a file or link one of W's sessions declared with `hws output add`, `place` for a document that sits loose in the `artifacts` or `notes` place when `hws` writes it, `folder` for an output file under the home, and `linked` for a file a document there links to. A web document a document names has none. A bundle folder, a side file and a declared file that is gone are left out, and the first origin in that order wins for one path. Writes nothing |
| `hws artifact move ARTIFACT --workspace W` | Moves an artifact's record to W, or out of every workspace with `standalone`. A bundle `hws` wrote moves under W's `artifacts` place, or `notes` for a note in a kept workspace, and its prompt points at the new folder. A tracked file or link stays where it is. A `supersedes` or `reviewOf` that names an artifact left behind becomes null |
| `hws artifact keep ARTIFACT [--workspace W]` | Makes a round-trip kept work and gives it a home in the workspace folder. See [Lifetime](#lifetime) |
| `hws artifact trash ARTIFACT` | Moves an unfiled artifact's bundle to the Trash and drops its record. Fails on an artifact in a workspace |
| `hws artifact untrack ARTIFACT` | Stops tracking an artifact of a workspace and drops its record. A `file` or `link` stays where it is and joins `untracked`. Any other type is a bundle `hws` wrote, which goes to the Trash. Artifacts that named it in `supersedes` or `reviewOf` lose that link. Fails on an unfiled artifact, which has `hws artifact trash`. Prints `{ id, workspace, untracked, trashed, path }` |
| `hws link ARTIFACT` | Prints `@<absolute prompt.md path>`, ready to paste into Claude |
| `hws todo list\|add\|edit\|move\|send\|archive` | To-dos for a workspace, or for a space outside one. See [To-dos](#to-dos-hws-todo) |
| `hws artifact terminal ARTIFACT` | Opens a new tab running `claude` with that artifact's prompt |
| `hws promote [--workspace W] --name N --folder F [--kind K]` | Makes a throwaway a kept workspace. Artifacts move into the kept `artifacts` place and scratch contents into the kept `scratch` place, both resolved as for any kept workspace. It refuses before moving anything when a place has another writer or the scratch place already holds a name. The emptied scratch folder stays for live shells. W defaults to the current workspace |
| `hws close [--workspace W] [--keep\|--trash]` | On a kept workspace, archives it, as `hws archive` does. On an archived one, removes it for good. Otherwise closes every space in W, the caller's own last. A throwaway with artifacts or scratch files and no flag returns `{"decision":"needed","artifacts":[...],"scratch":PATH\|null}` and closes nothing. `--keep` moves artifacts and the scratch folder under `~/Documents/Herdr Workspaces/<name>/`. `--trash` sends both to the Trash and leaves no retired record |
| `hws archive [--workspace W]` | Closes every space in a kept workspace and keeps its manifest, with its to-dos, artifacts and places. Saves each space's name and folder, and each tab's name, folder and agent session, in `archived`. Ends window hosts and flipped agents. Refuses a throwaway and an archived workspace |
| `hws unarchive --workspace W` | Reopens the saved spaces with new space ids, resumes each saved agent session, makes a new Tasks space if the workspace had one and selects the first space. `id` stays. A tab whose folder is gone falls back to its space's folder and then the workspace's. Fails and changes nothing when the workspace folder is gone |
| `hws resume [--workspace W]` | Runs the saved provider’s resume command in shell panes whose recorded session lost its process |
| `hws prune` | Drops closed spaces from manifests, archives a kept workspace with no open space, removes a throwaway's manifest with no open space, expires idle throwaways and purges old retired records. Prints `{pruned,expired,skipped}`. Does nothing when the Herdr window does not answer or lists no local space |
| `hws find [TEXT...]` | Archived workspaces and retired throwaways, newest first. An archived one has `archived: true`. TEXT must match every word in the name, instructions, a session title, a last prompt or an artifact title |
| `hws reopen ID` | Restores an archived workspace, as `hws unarchive` does. For a retired throwaway, opens it in a new space, with one tab per session using its saved provider, and removes its record. The tabs start in the record's `folder`, which `hws` makes again when it sits under the state root. The record's `scratch` becomes the manifest's `scratch` place |

## Delivery on Done

1. The host writes a bundle folder with `prompt.md` and any `images/`.
2. It calls `hws surface done --id S --bundle DIR`.
3. `hws` moves the bundle and rewrites paths inside `prompt.md`. In a kept workspace, a saved note goes to `notes` and other saved bundles go to `artifacts`. Unsaved deliveries are round-trips under the state root. See [Lifetime](#lifetime).
4. Before sending, `hws` checks that the original agent tool and foreground PID still match, including the registered session for Claude when known. If it cannot verify the recipient, it keeps the work and offers standalone actions. For a verified owner, `hws` runs `hc send T "<prompt.md text>"`. On success it drops the surface record and returns focus to the terminal or its chat. The pane or window closes.
5. For standalone, or a terminal that ended, `hws` records the artifact and prints `{"standalone":true,"artifact":"...","link":"@..."}`. The host then shows Open terminal and Copy link. The pane or window keeps its record, so a later edit can file another bundle. If delivery fails or the terminal has ended, the record drops its terminal so a later Copy link cannot retry delivery.

`prompt.md` names Herdr as the place and names only `hws` commands. The text comes from `surface/app/src/server/bundle.ts` and the prompt helpers in `surface/app/src/shared/`.

| Bundle | Ask line |
|---|---|
| Sketch | `Sketch from the Herdr sketch "X".` A sketch with pins leads with `comments.md` and `Feedback on the sketch "X" from Herdr, ...`. `comments.md` names elements as `hws surface cli --type board -- read` lists them |
| Page or file | `Review of F from Herdr, ...`, `Comments on F from Herdr, ...` or `My edited copy of F from Herdr. ...` |
| Unedited file | `I reviewed F in Herdr and changed nothing.` |
| Note with no file | Asks the agent to write the revised text to a Markdown file and open it with `hws surface open --type note --file F --terminal $HC_TERMINAL_ID` |
| Behavior decisions | Names `hws surface cli --type page -- behavior` |
| File with an outline | Names `(outline-first)` and `hws surface cli --type page -- outline apply`, and says the person accepts the direction in Herdr |
| Feedback decisions | Starts with `@<output>.feedback.md`, then `Feedback decisions on F from Herdr, ...`, and names `hws surface cli --type page -- feedback done`. Done sends it while the Feedback view shows unsent decisions, and then reads `Done · N decisions`. See [Done claims](#done-claims) |

### Done claims

A view on show can claim Done, so Done sends what that view holds. Outside a surface, a Feedback view's claim turns Send into Send decisions. The newest claim wins, and `surface/app/src/renderer/footer-send.ts` holds them.

| View | Claims Done | Label |
|---|---|---|
| Feedback | While it holds unsent decisions and its session can take them | `Done · N decisions` |
| Questions | Always, so Done with nothing answered can say so | `Done · N answers`, or `Done` before the first answer |

### Feedback rounds

A page that shows a file is a round of feedback on that file. Tidy reviews are the exception.

| Item | Behaviour |
|---|---|
| Saved comparison | For a saved review of a tracked local Markdown or HTML file up to 512 KiB, Done tries to store the file as it then exists on disk in `review-source.txt` in the bundle, with its SHA-256 in `sourceHash`. Missing or oversized sources do not prevent delivery. Unsaved reviews keep no comparison copy. A change warns that earlier comments may be stale |
| Record | `type: page`, `role: feedback`, `title: Feedback on <surface title>`, `file`, and `reviewOf` |
| `reviewOf` | The `file` artifact whose path is the file, compared after resolving links. `hws review` tracks the file first, so its rounds always have one |
| Prompt | Before a live terminal gets it, `prompt.md` gains a last line. It asks the agent to run `hws review <file>` after changing the page. An `.outline.md` round gains none, because the outline view reloads as the agent changes the file |
| Freshness, scan, session start | Leave rounds out, because a round is a message and not work that landed |
| Panel | Lists a round under the artifact it reviews. See [Workspace panel](#workspace-panel-hws-panel) |

### Questions

`hws ask` opens a `questions` surface. It records no `file`, and `hws surface open` refuses the type.

| Item | Behaviour |
|---|---|
| Round | `[{id, text, kind, options?}]`, or `{questions: [...]}`, with 1 to 8 questions. `id` is unique and `text` is the question. `kind` is `options` (buttons), `select` (a dropdown) or `text` (a free answer). `options` lists 2 to 4 distinct choices for `options` and 2 to 6 for `select`, and a `text` question takes none. Strings are trimmed |
| Other | Each `options` and `select` question ends with Other…, which opens a field for the person's own words |
| Data folder | `hws` writes `questions.json` as `{questions}` and an empty `answers.json` before the host starts. The host rewrites `answers.json` whole as `{answers: {<id>: {answer, other?}}}`. The page sends a change at most every 300 ms while the person types, and at once when a field loses focus or Done is pressed |
| One per terminal | A terminal's rounds share one surface id per workspace. A new round ends the open one, keeps its answered questions that the new round does not ask again, and puts them first |
| Eight at most | The new questions always stay. Kept answers fill the room left up to 8, newest first, and `dropped` counts the older ones that left |
| Failed open | A round that fails to open exits 1 and leaves the earlier round's record, questions and answers as they were, so the next `hws ask` still keeps them |
| Done | Refused with `Answer a question first, then press Done.` until one question has an answer. Then delivers the prompt below and closes the pane, as other surfaces do. Done reads `Done · N answers` once N questions have one |
| Record | `type: questions`, `role: answers`, titled as the surface |
| Draft | A closed window with an answer stays a draft. One with none stays while its owner lives, as [Lifetime](#lifetime) says |

The prompt has one line per question, in the round's order. A typed answer to a choice question ends with `(their own words)`. Lines after the first of a multi-line answer are indented by two spaces.

```text
Answers to your questions:
- Who reads it?: Engineers
- Which format?: A one-pager (their own words)
- When is it due?: (no answer)
```

### Reopened sketches

`hws surface open --type board --artifact A` puts a finished sketch back on a board to keep drawing.

| Item | Behaviour |
|---|---|
| Source | `board.excalidraw` in A's bundle, or the `.excalidraw` file F. It must parse as a scene with `elements`. A board artifact with no drawing, another artifact type, an archived workspace and any other file fail |
| Workspace | The one that holds A. A plain F lands where any surface would |
| Terminal | `--terminal T`, default `$HC_TERMINAL_ID`, or `--standalone`. Neither exits 2, so no terminal is guessed |
| Superseded A | Opens the newest artifact down A's `supersedes` chain that is not itself superseded, and the text's first line says `A is superseded, so this opens its newest version B`. The surface records `reopens: B` and `--json` adds `newestOf: A`. A with no such version in its workspace opens itself |
| One surface | A's surface id comes from its artifact id, and F's from its path. A surface whose `reopens` is A counts as A's too. An open one gets the focus or is raised, and a closed draft starts again on its own edits |
| Seed | Otherwise `hws` copies the drawing to `<data folder>/seed/board.excalidraw`, with `comments.json`, `comments.md` and `notes.md` from A's bundle when they exist. The host loads the seed into its board on start, deletes it and writes `<data folder>/seeded.json` as `{board, elements, comments}`. `elements` lists each live element as `id:version`, sorted, with a missing version read as 1, and `comments` is what it saved, or null. The host deletes `seeded.json` at the first save of that board whose elements or comments differ from it. The source is only read |
| Comments | From `comments.json`, which a sketch's Done bundle writes beside `comments.md`, else read back from `comments.md` |
| Done | Delivers and files a new bundle as any board does. The new artifact gets `supersedes: A`, A becomes `superseded`, and the surface's `reopens` moves to the new id, so a second press replaces the first. An A no longer in the surface's workspace gives `supersedes: null` and changes nothing |
| Close early | While `seeded.json` exists, `hws` counts its board's drawing and comments as no work, so the window is parked like an empty one and goes once its owner ends. Once the host has deleted it, the window stays as a draft |

The board takes its name from the title, with characters other than letters, digits, spaces, dots, dashes and underscores turned into spaces.

### Clearing what was delivered

The host keeps a sent draft until `hws surface done` succeeds, so a refused bundle loses nothing.

| Case | Behaviour |
|---|---|
| Before the call | The host writes `<data folder>/handed-off.json` with the draft's id and revision |
| `hws` fails | The host removes that file and keeps the draft |
| `hws` succeeds, pane stays open | The host deletes the draft, removes the file, pushes `sent` to the page, and opens the file again. The page drops the delivered comments and keeps any added since |
| `hws` succeeds, pane closes | Closing the pane ends the host. The next host on that data folder finds the file at start and deletes the draft |
| Draft edited after the Send | It stays, because that text did not go out |
| A standalone press with nothing new | Acts on the artifact the last press saved |

A file opens as the same surface each time, so this is what keeps delivered comments off the page when it opens again.

## Scratch review

`hws scratch review --json` returns `{workspace,root,exists,scannedAt,bytes,groups,warnings,items}`. Each group (`suggested`, `review`, `protected`) has `count` and `bytes`. Each regular file has a relative `path`, logical `size`, `modifiedAt` in milliseconds, `group` and `reason`. Items sort largest first. A missing scratch directory reports zero files. The review refuses a symbolic link as the scratch directory and skips links and special files inside it.

The review checks filenames against workspace instructions, current note, decision log, tasks, surfaces, text artifacts, output records and available Claude and verified Codex transcripts. Filename matches can protect extra copies. It returns no source text. The scan stops at 5,000 entries, 32 directory levels, 64 MiB of file reads and a bounded number of string comparisons. Warnings suppress all cleanup suggestions.

Only a Python bytecode cache with its source present or a byte-identical copy of a current, nontransient file artifact outside scratch (up to 16 MiB) qualifies. Both require 30 days since modification. Tracked paths, references, drafts, notes, diagram sources, recent files, hidden files, hard links and places another tool writes are protected. Everything else goes to manual review. No review result changes retention.

## Lifetime

Work stays while something holds it. Unheld work sits in Recently closed, then goes to the desktop Trash after `recentDays` days. `recentDays` is a positive number in `settings.json`, default 7.

| Holder | Holds |
|---|---|
| An open window or pane | Its surface |
| A live owner terminal | Its surfaces, open or closed, empty or not, and the round-trip artifacts it sent |
| Save | A surface, until Discard |
| Keep | An artifact, for good |

### Surfaces

| State | Rule |
|---|---|
| Open | Its window's host or its pane is live |
| Parked | Closed, not saved, and its owner terminal is live. `hws surface list` lists it even when empty, so the pane header offers Resume |
| Saved | `saved: true`. Never expires. Once it is closed and its owner has ended, prune files its work in the workspace and drops the record. See [Saved surfaces](#saved-surfaces) |
| Recently closed | Closed, not saved, and its owner has ended or it has none. The first prune to see this writes `expiresAt`, `recentDays` days on. One with no work is dropped at once |
| Expired | `expiresAt` has passed. Prune moves its data folder and linked drafts to the Trash and drops the record |

- A pane surface whose pane has closed counts as closed.
- An owner is live when `hc get` reports it live. A flipped agent counts, because its terminal still runs.
- A surface that is held again, by Resume, Save or a live owner, loses `expiresAt`.
- A `questions` surface cannot be saved.

### Artifacts

| Kind | Rule |
|---|---|
| Round-trip | `transient: true`. Every Done bundle from an unsaved surface. Prune writes `expiresAt`, `recentDays` days on, once `fromTerminal` is no longer live, or at once when it is null. When it passes, the bundle goes to the Trash and the record goes |
| Kept | No `transient`. A Done bundle from a saved surface, an artifact `hws artifact keep` marked, a filed saved surface, and every artifact recorded before round-trips existed. Never expires |

- In a kept workspace a round-trip lands under the state root, at `<root>/workspaces/<spaceId>/artifacts/<artifactId>/`, so the workspace folder holds only kept work. Elsewhere it lands where any bundle does.
- Freshness, `hws artifact scan` and the tidy packet leave round-trips out, as they leave out feedback rounds.
- Prune trashes only a bundle under the state root. A round-trip found anywhere else loses `transient` instead.
- An archived workspace's artifacts never expire, because prune skips archived workspaces.

### Saved surfaces

A saved surface that is closed and has lost its owner gets a home in its workspace. Prune does this, in this order.

1. Each board in `<data folder>/boards/` with a drawing or comments becomes a kept `board` artifact. Its bundle holds `board.excalidraw`, `comments.json` and `notes.md` when they exist, and a `prompt.md` that reads `Sketch "T", saved from Herdr.` and links them.
2. Each draft in `<data folder>/drafts/` with a non-empty body becomes a kept `file` artifact, `<slug of title>.md`.
3. A reopened sketch's board artifact gets `supersedes` and marks the one it reopened `superseded`, as Done does.
4. The data folder and linked drafts go to the Trash, because the folder also holds the window's browser data. The record goes.

Bundles land where a kept Done bundle would, under `<artifacts place>/<title>-<artifactId>/` in a kept workspace. A failure leaves the record for the next prune.

### Commands

| Command | Behaviour |
|---|---|
| `hws surface save --id S [--workspace W] [--off]` | Sets `saved` and clears `expiresAt`. A standalone surface needs W and moves there first, as `hws surface move` does, so it fails on a surface in a pane. `--off` clears `saved`. Refuses a `questions` surface. Prints `{id,saved,workspace}` |
| `hws artifact keep ARTIFACT [--workspace W]` | Clears `transient` and `expiresAt`. A bundle under the state root moves to the workspace's artifacts place, or its notes place for a note in a kept workspace, as `<title>-<artifactId>`, and paths in `prompt.md` are rewritten. An unfiled artifact needs W and moves there first, as `hws artifact move` does. A throwaway's artifact stays under the state root, because closing the throwaway asks about it. Prints the record |

### What the lists show

| List | Adds |
|---|---|
| `hws surface list` | `saved`, and `expiresAt` or null while held. Lists a window that is open, holds work, is saved or has a live owner |
| `hws unfiled` | On surfaces, `saved` and `expiresAt`. A closed window with no work whose owner is live reads `draft`. On artifacts, `transient` and `expiresAt` |

### Where the person sees it

| Where | Shows | Runs |
|---|---|---|
| Surface bar, before the mic | Save, or Saved with a check once saved. Hidden on `questions` and in a web view. Its tooltip says unsaved work goes to the Trash `recentDays` days after its terminal ends | `hws surface save --id S`, and `--off` on Saved |
| Surface bar, Unfiled | Save opens the move menu, titled Save to a workspace. A pick saves pending work as Pop does | `hws surface save --id S --workspace W`, which moves and saves |
| `+` menu | Save `<title>` per unsaved entry in `boards` that is not `questions` | `hws surface save --id S` |
| Workspace panel, Artifacts and Notes | A round-trip row reads `Round-trip` in dim text after its title, or `Trash in N days` once it has `expiresAt`. Its menu adds Keep | `hws artifact keep A` |
| Workspace panel, Open now | `Saved` in dim text on a saved surface, `Trash in N days` on one with `expiresAt` | |
| Unfiled dialog | `Trash in N days` on rows with `expiresAt`. Save… on a surface and Keep… on a round-trip open the move dialog | `hws surface save --id S --workspace W`, `hws artifact keep A --workspace W` |

N rounds up, and reads `Trash today` under one day.

Keep in the artifact menu runs `hws artifact keep A`, and the panel's manifest watch shows the change. In the Unfiled dialog a round-trip's detail starts with `Round-trip` or `Trash in N days` in place of `saved`. Save… is off for a surface in a pane, as Move… is.

## Temporary throwaways

Throwaways close themselves when idle and stay findable afterwards. `prune` does the work, and the sidebar's `hws list` runs it every 60 seconds.

| Stage | When | Effect |
|---|---|---|
| Expire | 24 hours after the last activity | The space closes and a retired record is written |
| Purge | 30 days after the close | Artifacts and the scratch folder under the state root go to the Trash and the record goes. Kept artifacts, kept scratch and transcripts stay |

Scratch file edits do not reset the idle clock. Last activity is the newest of `createdAt` and the transcript modification times of workspace sessions. A Codex session uses a unique rollout under `sessions` or `archived_sessions` in the Codex home with a matching `session_meta` ID. A Claude session uses its recorded transcript or `<claude home>/projects/<folder with symbols as dashes>/<sessionId>.jsonl`. The Claude home is `CLAUDE_CONFIG_DIR` or `~/.claude`.

Expiry skips a throwaway in any of these cases.

- It is the selected space, or the window does not report a selected space.
- A matching Codex rollout is ambiguous, unreadable or has an unverified header. A missing local rollout contributes no timestamp.
- A listed agent's status is anything but idle. `done` means an answer nobody has seen.
- A listed terminal without an agent is running something other than a shell.
- A flipped agent's status is anything but idle.
- A surface has its own window open.

Every close of a throwaway writes the record, whether by expiry, `hws close` or Herdr's own UI. A throwaway with no transcript, no artifacts and no file in its scratch folder has no record, and its scratch folder goes. The record keeps the scratch path, and the scratch files stay until purge. `hws close --trash` sets `discarded` on the manifest, which suppresses the record even if the closing process ends with the space.

```json
{
  "version": 1,
  "id": "spc...",
  "name": "throwaway-1c26",
  "folder": "/Users/me/.local/state/herdr-workspaces/workspaces/spc.../scratch",
  "scratch": "/Users/me/.local/state/herdr-workspaces/workspaces/spc.../scratch",
  "createdAt": 1794126748609,
  "closedAt": 1794226748609,
  "sessions": [{ "sessionId": "uuid", "activeAt": 1794200000000, "title": "Fix login", "lastPrompt": "why does login fail" }],
  "artifacts": []
}
```

`folder` is where the sessions started, so `claude --resume` works there. `scratch` is where the scratch files are, which differs from `folder` after `--keep`. Records written before scratch folders have the parent folder and no `scratch`.

`sessions` is newest first. `title` and `lastPrompt` come from undocumented transcript lines, `ai-title` and `last-prompt`. When `last-prompt` has no text, `lastPrompt` is the newest typed user message, up to 2,000 characters.

The launcher's Find past work dialog calls `hws find -- TEXT` as you type and `hws reopen ID` on a row.

## Tidy

A tidy pass rewrites a kept workspace's current note from the stream gathered since the last pass. `hws` gathers and applies. A Claude session with the `herdr-workspaces:tidy` skill reads and proposes.

### Current note

Five fixed headings, short lines, a cite at the end of each line. The pass rewrites the whole note. An agent may add one dated line under Decisions in force after the person confirms a decision mid-session.

```markdown
# Current

## Goal
- Customers get a receipt they can keep [file:README.md]

## Now
- Sketches and notes open in their own window [commit:ba7d965]

## Decisions in force
- 2026-11-04 Studio is removed, board and note cover it [card:17]

## Open questions
- Should partial refunds list only the returned items? [artifact:a1]

## Next
- Pick a panel treatment [file:docs/panel-options.md]
```

Cite tokens are `[topic:slug]`, `[decision:D-001]`, `[card:ID]`, `[session:ID]`, `[commit:SHA]`, `[artifact:ID]` and `[file:PATH]`. The panel turns each into an action.

Related work derives links on demand from current-note lines, decision text, task notes and reports, saved worker sessions, runs, replacements, reviews and output declarations. A topic accepts 1–64 letters, digits, dots, underscores or hyphens. Files link only to tracked artifacts by exact resolved path. Replaced decisions and archived cards remain navigable. Session IDs are scoped by workspace and provider. Shared agents do not spread topics between unrelated tasks. The [guide](LINKED-WORK.md) covers navigation and the optional Codex SessionStart hook.

### Decision log and history

The note holds only what is true now. Two files keep how it got there.

`<decisions place>/decisions.md` gains one entry per decision, oldest first. Only `hws` writes it. Replacing a decision adds one line under the old heading and changes nothing else in that entry.

```markdown
## D-001 · 2026-11-04 · Email receipts use PDF

Replaced by D-002.

PDFs print cleanly.

[card:17]

## D-002 · 2026-11-08 · Email receipts use HTML

Replaces D-001.

PDFs fail on the cafe's older phones.

[card:21]
```

`decidedAt` is the day the decision was made, taken from the source. Each `hws tidy apply` also writes to the `history` place, unless another tool writes it.

| File | Holds |
|---|---|
| `current-YYYY-MM-DD.md` | The note this pass replaced. A taken name gains `-2`, `-3` and so on |
| `updates.md` | One entry per pass, newest first, with the summary, decisions, status changes, moved files and archived cards |

### Freshness

Counted on read against `current.covers`.

| Source | Behind when |
|---|---|
| Sessions | A registered or discovered session is new or changed against `sessionVersions` (provider, id, modified time). Older coverage uses `sessionsThrough` for Claude and includes Codex on the first pass. The reviewer is excluded from its own packet. Missing or ambiguous evidence can produce warnings |
| Artifacts | `createdAt` is after `artifactsThrough`, or the file changed after it, which sets `editedAt`. An artifact with a `role` is left out, which covers tidy reviews and feedback rounds |
| Commits | In `git log covers.commit..HEAD` in the workspace folder, limited to `home` when the workspace has one of its own. With no `covers.commit`, every commit since the workspace's `createdAt`. A commit is left out when each of its files sits under the `scratch`, `current`, `decisions` or `history` place or belongs to a tracked artifact, because the artifact already counts |
| Cards | A Done card on the workspace's task list that is not archived |

- With no `current`, every item is behind and `tidiedAt` is null.
- `landed` counts what has actually landed, which is non-draft artifacts, commits and cards, plus their `total`. Sessions and draft artifacts stay in `behind` and `items`, and never move the ring or the sentence.
- A folder outside git, or a `covers.commit` git cannot find, counts zero commits. `git` in the status says which.

### `hws tidy status [--workspace W] [--line]`

```json
{
  "tidiedAt": 1794000000000,
  "stage": "deciding",
  "behind": { "sessions": 3, "artifacts": 2, "commits": 0, "cards": 1 },
  "items": [{ "kind": "session", "id": "uuid", "title": "session title or null", "at": 1794000000000, "path": "/abs/transcript.jsonl" }],
  "git": { "repo": true, "head": "sha", "base": "sha or null", "baseFound": true },
  "live": { "terminal": "t12", "startedAt": 1794000000000, "packet": "/abs/packet.json" },
  "places": { "current": "/abs/CURRENT.md", "artifacts": "/abs/...", "scratch": "/abs/...", "decisions": "/abs/decisions", "history": null, "meetings": null },
  "writers": { "current": null, "artifacts": null, "scratch": null, "decisions": "pmos", "history": null, "meetings": null },
  "line": "Current is 3 sessions, 2 artifacts and 1 card behind, last tidied Nov 3"
}
```

- Status changes nothing on disk. It resolves places without creating the folders `hws place` would create.

- A session's `title` is its first typed prompt when that has real words. A prompt of only an `@path`, a path, a file name or an image marker has none, and the title is then the transcript's first `ai-title`, else the first prompt with real words, else null. The packet's `since.sessions[].title` follows the same rule.
- `items` lists sessions, artifacts, commits and cards in that order, each newest first. `kind` is `session`, `artifact`, `commit` or `card`. `id` is the session id, artifact id, commit sha or card id. `path` is the transcript or artifact folder, and null for commits and cards.
- `live` is the manifest's `tidy` while its terminal is live, and null otherwise.
- `places` maps every role to its absolute path, or null when unset, as in the packet. `writers` maps every role to its writer, or null when `hws` writes it.
- `record` holds `decisions` as `{ path, inForce, replaced }` once the log has an entry, and `updates` as the path of `updates.md` once it exists. Each is null otherwise, and `record` is null for a throwaway.
- An artifact item carries `edited: true` when its file changed after the last pass.
- `line` is the sentence `--line` prints. It is null for a throwaway.
- Without `--json`, prints the sentence below.
- `--line` prints one sentence, `{"line":...}` under `--json`. It prints nothing for a terminal outside a workspace, a throwaway or standalone. W defaults to the calling terminal's workspace.

| State | Sentence |
|---|---|
| No `current` and no note file | `No current note yet` |
| No `current`, with a note file | `Current note not tidied yet` |
| Something landed | `Current is 2 artifacts and 1 card behind, last tidied Nov 3`. Zero sources, sessions and drafts are left out. The year follows the day when it is not this year |
| Only sessions or drafts behind | `Nothing has landed since Nov 3` |
| Nothing behind | `Current is up to date, last tidied Nov 3` |

### `hws tidy start [--workspace W] [--pane P]`

1. Fails on a throwaway or standalone, which have no current note.
2. Writes the packet below.
3. With no live pass, starts `claude` with the orchestrator's Models setting and the first prompt `Use the herdr-workspaces:tidy skill. The packet is at <packet>.` With `--pane P` it splits a terminal below P, and the panel passes its own pane. From a terminal in W it splits to that terminal's right. Each pane starts in W's folder and takes the focus, so the person can answer the agent's questions there. With neither, it opens a `Tidy` tab in W's first space other than the Board and the window keeps its selection.
4. Records that terminal in `terminals` with role `tidy`, and sets `tidy`.
5. With a live pass, opens nothing and runs `hc send <terminal> "The workspace changed. Read the tidy packet again at <packet>"`.

Prints `{ terminal, started, packet }`.

### Packet

```json
{
  "version": 1,
  "workspace": "sp...",
  "revision": "packet digest",
  "folder": "/abs/folder",
  "stage": "discovery, deciding, building, settled or null",
  "places": { "current": "/abs/CURRENT.md", "artifacts": "/abs/...", "scratch": "/abs/...", "decisions": null, "history": null, "meetings": null },
  "writers": { "current": null, "artifacts": null, "scratch": null, "decisions": null, "history": null, "meetings": null },
  "instructions": "workspace instructions",
  "current": { "path": "/abs/CURRENT.md", "exists": true, "hash": "sha256 hex or null", "tidiedAt": null, "covers": null },
  "live": {
    "artifacts": [{ "id": "a1", "title": "...", "path": "/abs", "status": "current", "createdAt": 0, "modifiedAt": 0 }],
    "decisions": { "path": "/abs/decisions.md", "writer": null, "inForce": [{ "id": "D-001", "decidedAt": "2026-11-04", "title": "..." }] },
    "cards": [{ "id": "t1", "title": "...", "column": "todo" }]
  },
  "since": {
    "sessions": [{ "id": "uuid", "transcript": "/abs/path.jsonl", "modifiedAt": 0, "title": "session title or null" }],
    "artifacts": [{ "id": "a1", "title": "...", "path": "/abs", "status": "current", "createdAt": 0 }],
    "commits": [{ "sha": "...", "subject": "...", "at": 0 }],
    "cards": [{ "id": "...", "title": "...", "notes": "...", "note": "...", "report": "...", "replies": [], "updatedAt": 0 }]
  },
  "candidates": [{ "kind": "file", "path": "/abs", "title": null, "foundIn": null, "origin": "folder", "modifiedAt": 0 }, { "kind": "link", "url": "https://claude.ai/artifact/x", "title": null, "foundIn": "README.md" }],
  "cutoff": { "sessionsThrough": 0, "artifactsThrough": 0, "commit": "HEAD sha or null" }
}
```

- `since` holds exactly the items `hws tidy status` counts as behind.
- `candidates` is the list `hws artifact scan` prints, so each one carries its `origin`. The tidy skill registers an `output` or `place` candidate as the workspace's own work and asks before it registers any other.
- `live.artifacts` lists every artifact not superseded and with no `role`, so a pass can catch an old one that a new decision contradicts.
- `cutoff` is taken when the packet is written. The time keys hold that moment, and `commit` holds HEAD. Work that lands during the pass stays in the next backlog.
- `current.hash` is the sha256 of the note file, or null when the file does not exist.

### Proposal

The tidy agent writes `proposal.json` beside the packet.

```json
{
  "version": 1,
  "workspace": "sp...",
  "packet": "/abs/packet.json",
  "revision": "copy the packet revision exactly",
  "summary": "One paragraph for the person",
  "current": "Full text of the new current note",
  "decisions": [{ "title": "Email receipts use HTML", "why": "PDFs fail on older phones", "decidedAt": "2026-11-08", "cites": ["card:t1"], "replaces": ["D-001"] }],
  "demote": [{ "path": "/abs/docs/panel-options.md", "to": "history", "reason": "Decided Nov 8" }],
  "artifacts": [{ "id": "a1", "status": "superseded", "supersedes": null }],
  "cards": ["c1"]
}
```

| Field | Rule |
|---|---|
| `version` | 1 |
| `workspace`, `packet`, `summary`, `current` | Text. Use the canonical packet path. |
| `revision` | Required. Copy the revision of the reviewed packet. Older proposals must be regenerated and reviewed. |
| `decisions[]` | Optional. `title` and `why` are text. `decidedAt` is `YYYY-MM-DD`. `cites` and `replaces` are optional arrays of text |
| `demote[]` | `path` is absolute or relative to the workspace folder. `to` is `history` or `trash`. `reason` is optional text |
| `artifacts[]` | `id` and a `status` from the three. `supersedes` is an id, null, or absent to leave it unchanged |
| `cards[]` | Card ids |

A shape error exits 2 and names the field, such as `proposal demote[0].to must be history or trash`.

### `hws tidy apply --file PROPOSAL [--skip current,decisions,demote,artifacts,cards] [--workspace W]`

W defaults to the proposal's `workspace`, and the two must match. The tidy agent runs apply after Done brings the person's verdict. No surface runs it. Done on an unedited page sends `I reviewed proposal.md in Herdr and changed nothing.`, which counts as acceptance. Done on an edited page sends the edited copy, and the agent carries the changes into `proposal.md` and `proposal.json` before it opens the page again.

Every check runs before the first write. Apply exits 1 and changes nothing when any of these holds.

- The packet belongs to another workspace, has changed, or has been consumed by apply or stop. Each new packet has a nonce and revision even when its path is reused.
- Reviewed inputs such as decisions, tasks, connected source versions or a cited conversation changed. The packet contains input fingerprints, source evidence, warnings and open card details.
- A replacement crosses decision scopes or repeats an already replaced decision. Scope is optional single-line text of up to 160 characters on direct and proposed decisions.
- The `current` place resolves to a path other than the packet's `current.path`.
- The note's sha256 differs from the packet's `current.hash`. A null hash requires the note to still be missing.
- `current` is not skipped and another writer owns the `current` place.
- A demotion is missing, is or holds the current note, is the workspace folder or outside it, sits under a place another writer owns, is or holds any set place, or overlaps another demotion.
- A `history` demotion is already under the `history` place, or another writer owns that place.
- An artifact id is not in W, or `supersedes` names itself or an id not in W.
- A card is not on W's task list, or has left Done.
- A decision replaces one that is gone or already replaced, or another tool writes the `decisions` place and the proposal has decisions.

Then, for each part not skipped:

1. `current` saves the old note to the `history` place, then writes the new one to the `current` place through a temporary file and a rename, with a final newline.
2. `decisions` appends each entry to the log and marks what it replaces.
3. `demote` sends `trash` demotions to the desktop Trash. A `history` demotion moves to `<history place>/<name>`, or to the Trash when `history` is unset. A taken name gains `-2`, `-3` and so on before the extension. The history folder is created when needed.
4. `cards` archives each card through the task list's own locked write. The person accepted the proposal, so cards marked as theirs archive too.
5. `artifacts` sets each `status`, and `supersedes` when the proposal gives it.

Apply then adds an entry to `updates.md`, whatever was skipped.

Apply clears `tidy` and consumes the revision. When writing the current note it sets `current.tidiedAt` to now and `current.covers` to the packet's `cutoff`. Skipping current preserves prior coverage. A filesystem failure during a multi-file apply can leave partial changes.

```json
{
  "wrote": "/abs/CURRENT.md or null when skipped",
  "demoted": [{ "path": "/abs/docs/plan.md", "to": "/abs/docs/history/plan.md" }, { "path": "/abs/docs/scrap.md", "to": "trash" }],
  "artifacts": [{ "id": "a1", "status": "superseded", "supersedes": null }],
  "archived": ["c1"],
  "skipped": ["cards"]
}
```

A second apply of the same proposal fails on the hash, because the note has changed.

### `hws tidy stop [--workspace W]`

Clears `tidy`, then ends its terminal with `hc kill` when that terminal is live. The record clears first because the tidy agent may run stop from that terminal. Prints `{ stopped: true, terminal }`, or `{ stopped: false, terminal: null }` and `no tidy pass is running` when none is recorded. Fails when the terminal stays live after the kill.

## Host environment

`hws surface open` starts the host with these set.

| Variable | Value |
|---|---|
| `HWS_HOME` | State root |
| `HWS_SURFACE_ID` | Surface id |
| `HWS_WORKSPACE_ID` | Space id, or `standalone` |
| `HWS_WORKSPACE_NAME` | Workspace name, empty when standalone |
| `HWS_TERMINAL` | Owning terminal, empty when standalone |
| `HWS_SURFACE_TYPE` | `board`, `note`, `page` or `questions` |
| `HWS_SURFACE_TITLE` | Title. `run.sh` sets it as the terminal title, which the pane header shows |
| `HWS_SURFACE_FILE` | File for a page or note, else empty |
| `HWS_SURFACE_SAVED` | `1` on a saved surface, else empty |
| `HWS_RECENT_DAYS` | `recentDays` from settings |
| `HWS_FOLDER` | Workspace folder, else `$HOME` |
| `HWS_SESSION_FOLDER` | Session folder for a note or page with a local file, by the table below. Empty for a board, questions, a URL or no file, so the host keeps its work folder |
| `COMPANION_SOCKET` | The surface socket |
| `COMPANION_DATA_DIR` | The surface data folder |

The host's start script is `surface/run.sh`.

The host registers a stand-in session `surface-<surface id>` on the surface socket. Its folder decides what project-relative paths mean on that socket. `hws` works it out with `projectRootFor` in `core/artifacts.js`.

| Surface | Session folder |
|---|---|
| Board, or note with no file | `<data folder>/work` |
| File inside `HWS_FOLDER`, which is not the home folder, on a path with no dot folder | `HWS_FOLDER` |
| Any other file | The file's folder |

The host takes the session folder from `HWS_SESSION_FOLDER` when it is set and not empty, and works it out from the table above otherwise.

The first page to load opens the surface's file with `POST /open`. The host's state then names the file as `/open` did, so a later page, such as a reload or a second web view, opens it itself.

## Surface CLI

`hws surface cli [--terminal T] [--title X] [--type K] -- VERB [ARGS...]` runs `surface/app/bin/agent-brief.mjs`, the surface's copy of the Agent Brief CLI, with Node. `HWS_SURFACE_CLI` names another script, for tests.

| Item | Behaviour |
|---|---|
| Surface | The newest surface of T, default `$HC_TERMINAL_ID`, whose title is X and type is K when given, whose window is open or which has a pane, and whose socket exists |
| Environment | `COMPANION_SOCKET` is the surface socket and `CLAUDE_CODE_SESSION_ID` is `surface-<id>`, so session verbs act on the surface's stand-in session. `HWS_SURFACE_CLI_CWD` marks a run under a surface, and only its presence counts. `HWS_SESSION_FOLDER` names the surface's session folder, or is empty for a surface with no file |
| Pass-through | Everything after `--` reaches the CLI unchanged, `--json` and `--help` included. stdin, stdout, stderr and the exit code are the CLI's own |
| Failures | No `--`, no verb or a bad flag exits 2. No matching open surface, or no built CLI, exits 1 with the reason |
| Paths | The paths `outline`, `feedback` and `behavior` send to the app count from the current folder, which is the one `hws` ran in. That covers outline paths, `--path`, `--target`, feedback outputs and behavior prototypes. Each is then made relative to the [session folder](#host-environment), taken from `HWS_SESSION_FOLDER`, else from the app's record of the session, and one outside it exits 2. Both sides resolve symlinks first. Files the CLI reads itself, such as `--ops`, `--items` and `--file`, count from the current folder too. Without `HWS_SURFACE_CLI_CWD` a relative path passes as it is |
| Text | With `HWS_SURFACE_CLI_CWD` set, help, hints and errors name `hws surface cli -- VERB`, with `--type board` before `--` for board verbs and `--type page` for `outline`, `feedback` and `behavior`. `surface/app/cli/command.ts` builds each line. A closed socket exits 3 with `The surface is not running.`, `hws surface list` and `hws surface resume --id S`. `status` prints `Surface running`. Without it the CLI names `agent-brief` and Agent Brief |

| Verbs | Surface | State |
|---|---|---|
| `status`, `sessions`, `boards`, `read`, `png`, `draw`, `snap`, `update`, `delete` | Board | Works. Without `--board` they act on the board the surface shows. `png` writes under the shell folder's `.feedback/boards/` |
| `draw --mermaid FILE` | Board | Sends the file's Mermaid text, or the first `mermaid` block of a Markdown file, and the sketch lays it out with Excalidraw's converter. A flowchart or a sequence diagram becomes shapes whose nodes keep their Mermaid ids, restyled as Claude's elements. Any other kind becomes one picture, with a warning. The diagram lands at 0,0 on an empty board, or 80 px below what the board holds. Text Mermaid cannot parse exits 1 and changes nothing. A missing or empty file, or `--file` with `--mermaid`, exits 2 |
| `open [--board B] [--prompt X]`, `open --output F [--feedback]` | Any | Works, and changes what that surface shows |
| `outline list\|show\|apply` | Page on an `.outline.md` file, or any surface whose session folder holds the outline | Works. Write's outline view reloads live |
| `outline new` | Any | Works, and opens the outline in that surface. `hws outline new` makes one before any surface exists |
| `feedback list\|graph\|show\|round\|catalog\|add\|log\|change\|done\|related\|workspace\|snap` | Page on the output, or any surface whose session folder holds it | Works. Review's Feedback tab shows the items |
| `behavior show\|update\|export` | Page on the prototype | Works. Review's Behavior tab shows beside the page |
| `show` | Any | Exits 2 and names `snap FILE` on a board and `hws review FILE` |
| `output` | Any | Exits 2 and names `hws output add` |
| `note`, `open --note` | Any | Exit 2, because a surface keeps no saved notes. They name `hws surface open --type note --file F` |
| `initiative`, `open --initiative` | Any | Exit 2, because a surface keeps no initiatives. They name `hws current --line` |

### Outlines

`hws outline new` writes `# TITLE`, a blank line, `Target: P` when given, and `Kind: K`, as `hws surface cli -- outline new` does through the surface.

| Item | Behaviour |
|---|---|
| Paths | `--target` and `--path` count from the current folder |
| File | `--path`, else the target with `.outline.md` for its extension, else the title as a slug in the current folder. It must end in `.outline.md` and must not exist |
| Target line | The target relative to the folder a surface on the outline would use, found from T's workspace as in [Host environment](#host-environment). A target outside that folder exits 1 |
| Kind | `document` by default, or `page` |
| Result | Prints the path, then a line naming `hws review` to show it. `--json` prints `{path,title,target,kind,root}` |
| Surface | `hws review X.outline.md` shows Write's outline view, with Pop out and the workspace chip but no Done. Its Generate and Ask buttons deliver to the owning terminal as Done does |

### Declaring an output

`hws output add` writes the same record Agent Brief's `declare_output` writes, so Outputs lists it.

| Item | Behaviour |
|---|---|
| Session | `$CLAUDE_CODE_SESSION_ID`, else the session registered for `$HC_TERMINAL_ID`. Neither exits 2 |
| Folder | The registered session's folder when its id matches, else the current folder |
| File | `<folder>/.feedback/outputs/<session>.json`, version 1. Records and fields `hws` does not know are kept. A missing or blank file starts fresh. A file that is not JSON, or not version 1 with an `outputs` array, exits 1 and stays as it was |
| `--path` | Counts from the current folder and must lie inside the folder, else it exits 1. The record's `ref` is relative to the folder, and `kind` comes from the extension: `markdown`, `html`, `pdf`, `docx`, `pptx`, `xlsx` or `other` |
| `--url` | An http or https link, with `ref` and `url` both the link and `kind` `artifact` |
| Upsert | A record with the same `ref` keeps its place and other fields, write times included, and takes the new `title`, `status`, `tier: declared` and `declaredAt` |
| `.gitignore` | `<folder>/.feedback/.gitignore` holding `*` is written when missing |
| Tracking | When the calling terminal is in a kept workspace, the file or link is also tracked as an artifact where it sits, as `hws review` tracks a file. A new record is `draft` while the output is `drafting` and `current` once it is `ready`. A record that already tracks it stays as it is, except that a `draft` becomes `current` on `ready`. A file is tracked only once it exists. A file in the `scratch`, `history` or `decisions` place, the current note and an `.outline.md` or `.feedback.md` file are never tracked. A failure here never fails the declaration |
| Result | Prints the record and `artifact`, the tracking artifact's id or null. A Markdown or HTML file's text names the `hws review` line that shows it, and a tracked one adds `NAME tracks it as artifact ID.` |

### Recording a write

`hws output touch` writes the record Agent Brief's write hook wrote, so Outputs lists the documents a session touched beside the ones it declared. Session, folder, file and `.gitignore` follow `hws output add`.

| Item | Behaviour |
|---|---|
| Document | `--path` counts from the current folder. It must lie inside the session folder, outside any `.feedback`, `.claude` or `node_modules` folder, and end in `.md`, `.markdown`, `.mdx`, `.html`, `.htm`, `.pdf`, `.docx`, `.pptx` or `.xlsx`, in any case. Anything else exits 0 and writes nothing |
| New record | `{ ref, kind, tier: detected, origin, firstWriteAt, lastWriteAt, writes: 1 }`. `ref` and `kind` follow `hws output add` |
| Later write | Sets `lastWriteAt` and adds 1 to `writes`. `origin` and `firstWriteAt` keep their first values, so `created` sticks only on a first write |
| Declared | A declared record stays declared, keeps its place and gains `origin`, the write times and `writes` |
| `--origin` | `created` or `edited`, default `edited`. Anything else exits 2 |
| Tracking | In a kept workspace, a document that sits directly in the `notes` or `artifacts` place, when `hws` writes that place, is also tracked where it sits as a `file` artifact titled with its file name. It is a `draft` while its output is declared as `drafting`, else `current`. A file already tracked, a file in a bundle folder and an `.outline.md` or `.feedback.md` file are left alone. Tracking never fails the record |
| Result | Prints nothing. `--json` prints `{ session, folder, file, output, artifact }`, with `artifact` the tracking artifact's id or null, and `file` and `output` null for a path that is not a document. An outputs file that does not read as version 1 exits 1 and stays as it was |

## In a pane

Pixel sends changed regions and reuses scrolled content. Repainting the whole page still requires a full frame, so a pane suppresses idle animation. `surface/still.cjs` holds the rules, and a surface in its own window or a web view has none of them.

| Rule | Applies to |
|---|---|
| The caret stays solid | The app's page and every review page |
| Transitions finish at once | The app's page |
| `prefers-reduced-motion` reads `reduce` | The app's page and every review page |
| A hover reaches the page after the pointer rests for 90 ms. A press, a drag and a wheel turn arrive at once | Every page |
| The note footer's Board chip and Open board are hidden, because a surface has no boards of its own | Notes |
| The page draws at most 30 times a second, set by `PIXEL_FPS` in `surface/run.sh` | Every page |
| Pixel sends only the changed region and moves scrolled content in place, set by `TERMINAL_BROWSER_PRESENT=patched` in `surface/run.sh` | Every page |
| Pixel's macOS global scroll helper is disabled via `NATIVE_SCROLL_HELPER=/dev/null` in `surface/run.sh` and `surface/host.cjs`, so each pane takes only its own terminal wheel events and two panes cannot cross-scroll | Every page |

## Own window

New sketches, notes, review pages and questions open in ordinary windows by default. `hws` sets `HWS_SURFACE_WINDOW=1` and `HWS_SURFACE_OWNER`, a label naming the owning terminal, and starts the host with `hc run --bg` in a terminal with no pane. The window draws the page directly, with no Pixel stream. The surface record has `pane: null`, `host`, that terminal's address, and `file` when the surface shows one.

Closing a window ends its client after saving pending edits. A closed window with a drawing, comments, a note or an answer stays in the manifest as a draft, with its data folder. A reopened sketch's drawing and comments count only once the host has deleted `seeded.json`. A closed window with no work stays parked while its owner lives. [Lifetime](#lifetime) says when each goes. Done delivers, shows the owning terminal and closes the window. Closing the workspace kills the host and moves drafts to the Trash.

A running host raises its window on `POST /open`. The Window menu's Keep on Top floats it on request.

On macOS the host runs as Herdr Surfaces. `surface/window-app.sh` builds `surface/node_modules/.herdr-surfaces/Herdr Surfaces.app` on first use, from Pixel with Herdr's icon, no `LSUIElement` and a local signature. A new Pixel version rebuilds it. All windows under the same `HWS_HOME` share one Electron process, one Dock icon and one Cmd-Tab and App Exposé group beside Herdr. Each detached terminal runs `surface/window-client.cjs` and holds a private socket connection to the app. The app routes commands by window and keeps separate browser sessions, data folders and surface sockets. It quits after the last client closes. A window stays on the Space it opened on. A failed build falls back to Pixel, whose window has no Dock icon.

| Where | Shows | Action |
|---|---|---|
| Pane header, beside Chat \| Terminal | Resume or Show, then sketch, note or page, for the agent's newest window, with +N for others. A failure toasts `Sketch didn't open`, with the kind that failed | `hws surface resume` |
| `+` menu | Resume or Show per window, Move into a pane for an open one, Discard for a draft | `hws surface resume`, `hws surface pop --to pane`, `hws surface discard` |
| Workspace panel, Open now | Every window and draft in that workspace. An untitled one reads sketch, note or page | `hws surface resume` |
| Sidebar, Unfiled | Every window, draft and saved artifact in no workspace | `hws surface resume`, `hws surface move`, `hws artifact move` |
| Sidebar, workspace row | A window glyph and the count of that workspace's open windows | `hws surface resume` for each |

`hws-pane` runs `hws surface list` when the set of live terminals changes and at least every 60 seconds, one header copy at a time, and shares the result as `hws-pane.boards`. The list holds note and page windows as well as boards.

### Docking on macOS

The last block of the `hws` root row is `surface-dock`, initially hidden. The agent’s menu shares one `hws.dock` request with `{id, terminal, space, tab, title, at}`. The Workspaces sidebar rejects old requests, checks the window through `hws surface dock` and follows the focused owner, including its parked Chat pane. The block reports its measured size to the sidebar in memory. A different owner hides the block. Herdr overlays, a hidden app or an unmeasured block suspend presentation.

The macOS host puts a random token in `dock.json` in the surface data directory. The mod replaces the file only against its last snapshot. It reports the viewport, slot width and header height, or a null frame while hidden, refreshing roughly once a second. A release or 3.5 seconds without a fresh report restores the normal window and rotates the token. The temporary Swift helper reads on-screen window metadata only during docking and stops on release. The window returns to its old bounds if the tracked Herdr window changes identity, tracking fails or geometry cannot be reconciled. The host keeps its original browser partition, renderer, socket and recipient. No new manifest fields.

## Pop out and pop in

A surface keeps its id, data folder, title, file and owning terminal when it moves. A move ends the old client or pane host before reusing its surface socket and data folder. Other windows stay open.

| Control | Where | Runs |
|---|---|---|
| Pop out | Left end of the surface's bar, in a pane | `hws surface pop --id S --to window` |
| Pop in | Left end of the surface's bar, in a window | `hws surface pop --id S --to pane` |
| Move `<title>` into a pane | The `+` menu, per open window | `hws surface pop --id S --to pane` |

Neither button shows in a web view. The bar saves pending work, then starts `hws` in its own process group, as Done does. A save that fails shows `Could not save before moving`, and nothing moves. The `+` menu row saves nothing first, and relies on the host saving as it quits. Below 460 px the buttons keep their icon and drop their label. A workspace chip follows Pop, then the owning terminal's name, and the mic and Done stay at the right end. A surface in its own window has no title strip, because the native title bar shows the title.

### Workspace chip

The chip names the workspace from `HWS_WORKSPACE_NAME`, with a folder icon, or reads Unfiled with a tray icon when the name is empty. A web view shows no chip.

| Where | Chip |
|---|---|
| Own window | Opens the move menu |
| Pane | A label only. Its tooltip says to pop the surface out to move it |

The move menu opens upward and reads `hws surface targets --id S`. It lists Suggested first when `suggested` is set, then every other open workspace, then Unfiled when the surface is in a workspace. A pick saves pending work, as Pop does, then runs `hws surface move --id S --workspace W`, which ends this window and starts it again in W. A failure shows `Could not move` with the reason, and the window stays.

`hws surface pop` works in this order.

| Move | Steps |
|---|---|
| To a window | Closes the pane. Waits up to 3 s for the pane's terminal to end, then runs `hc kill` and waits 2 s more. Starts the window host and writes `pane: null`, `host` and `pid` |
| To a pane | Finds the place first, so a failure leaves the window open. A live owner gets a split to the right of its pane, or of its chat pane when flipped. A standalone surface returns beside its recorded pane if still listed in the original tab. Otherwise, a standalone surface or one whose owner ended gets a new tab in the original space when available, or the selected space. Then it ends the window's host the same way, starts the pane host, writes `pane` and `pid`, and removes `host`. The new pane gets focus |
| Already there | Focuses the pane or raises the window, and prints `moved: false`. A closed window starts again |

| Exit | Message |
|---|---|
| 2 | A missing `--id`, or `--to must be window or pane` |
| 1 | `no surface S`, `surface S has no open pane`, or `the old host in T did not end` |

The command finishes after its caller dies, because the host that asks for a move is the one it ends.

A host in a pane or a window treats SIGHUP and SIGTERM as a normal quit. It writes pending board, note and comment edits to disk and then exits, in about a tenth of a second and never later than 9 seconds. `hc kill` and a closed pane both hang up first, so only SIGKILL loses the last half second of edits.

## Web host

Setting `HWS_SURFACE_WEB=1` shows a surface in any web view in place of Pixel. Without it the host opens no TCP port.

| Item | Behaviour |
|---|---|
| Listener | `127.0.0.1` on a free port |
| Address | Written to `$COMPANION_DATA_DIR/web-url`, mode 600, as `http://127.0.0.1:<port>/#t=<token>` |
| Page and assets | Served without the token |
| `/api/*` | Needs `Authorization: Bearer <token>` |
| Every request | Must name this server in `Host`. `/api/*` also refuses a foreign `Origin` |
| `POST /api/invoke`, `POST /api/send` | Body is `{channel, args}`. Only channels the main process registered are accepted |
| `GET /api/events` | Server-sent events, each `{channel, args}` |
| Encoding | `shared/web-wire.ts`, which keeps bytes and undefined arguments |

A review page loads in a frame from a second loopback server, because a web view cannot load the Electron review scheme. `src/main/review-web.ts` holds it.

| Item | Behaviour |
|---|---|
| Listener | `127.0.0.1` on a free port per project folder, so each folder is its own origin. The first review of a folder starts its port |
| Address | `http://127.0.0.1:<port>/<path>`. HTML gets the overlay script, as on the scheme. Dot segments and paths outside the folder answer 404 |
| Every request | Must name this server in `Host`. A `Sec-Fetch-Site: cross-site` request answers 403. Only GET and HEAD |
| Framing | `frame-ancestors` names the surface's own origin, and `Cross-Origin-Resource-Policy` is `same-site`. Open the surface at the `127.0.0.1` address it writes, because `localhost` is another site |
| Pictures | A web view cannot be captured, so a pinned or moved comment's picture comes from the file, loaded fresh in an offscreen window at 1280 by 800 and cropped around the element |

A dev server's page loads as it is, with no overlay and no pictures, because main cannot reach into a web view's frames. A feedback item's workspace snapshot has no picture in a web view.

## Moving off Agent Brief

`hws migrate agent-brief` finds each part below. `docs/GUIDE.md` explains the move for people.

| Part | Where | Present when |
|---|---|---|
| Plugin enabled | `<claude home>/settings.json` | `enabledPlugins["agent-brief@agent-brief"]` is true |
| Plugin installed | `<claude home>/plugins/installed_plugins.json` | `plugins` holds `agent-brief@agent-brief` |
| Plugin marketplace | `<claude home>/plugins/known_marketplaces.json` | It holds the key `agent-brief` |
| Plugin cache | `<claude home>/plugins/cache/agent-brief` | The folder exists |
| CLI link | `~/.local/bin/agent-brief` | Anything is there, even a broken link |
| App | `/Applications/Agent Brief.app` | The bundle exists. It runs while `ps` lists `Agent Brief.app/Contents/MacOS/Agent Brief` |
| Data, Old data | `~/Library/Application Support/Agent Brief` and `.../AgentBrief` | The folder exists. The report counts `boards/*.excalidraw` and `drafts/*.json` |
| Preferences | `~/Library/Preferences/com.agentbrief.app.plist` | The file exists |
| Cache | `~/Library/Caches/` `com.agentbrief.app`, `com.agentbrief.app.ShipIt` and `agent-brief-app-updater` | The folder exists |
| Feedback inbox | `~/Downloads/feedback-inbox` | The folder exists |

The Claude home is `CLAUDE_CONFIG_DIR` or `~/.claude`.

The report also checks that Herdr Workspaces is ready.

- `~/.local/bin/hws` exists.
- `herdr-app --version` answers, or `/Applications/Herdr.app` exists.
- Every `hws-*` mod in the checkout has a folder under `<HERDR_APP_HOME or ~/.config/herdr-app>/mods`.
- `enabledPlugins["herdr-workspaces@herdr-workspaces"]` is true.

### Stale instructions

The scan reads these files and never changes them.

- `<claude home>/CLAUDE.md`, `<claude home>/settings*.json`, and every file under `<claude home>/skills`, `agents` and `commands`
- `CLAUDE.md`, `AGENTS.md` and every file under `.claude/` in each open workspace's folder, the remembered parent folder and each `--scan DIR`
- Only `.md`, `.json`, `.sh`, `.mjs` and `.js` files under a folder. It skips `node_modules`, `.git`, `worktrees`, files over 1 MiB and this checkout. A folder whose `.claude` is the Claude home reads only the files in the first item

| Reference | Replacement |
|---|---|
| `declare_output`, `agent-brief output` | `hws output add` |
| `ask_questions` | `hws ask` |
| `show_image`, `agent-brief show` | Name the file, or `hws review` an `.md` that embeds it |
| `feedback_latest` | `hws review FILE` |
| `agent-brief draw`, `read`, `png`, `snap`, `update`, `delete`, `boards`, `status` | `hws surface cli --type board -- VERB` |
| `agent-brief outline`, `feedback`, `behavior` | `hws surface cli --type page -- VERB` |
| `agent-brief note`, `agent-brief open --note` | A Markdown file and `hws surface open --type note --file F --terminal $HC_TERMINAL_ID` |
| `agent-brief open --output` | `hws review FILE` |
| `agent-brief open` otherwise | `hws surface open --type board --terminal $HC_TERMINAL_ID` |
| `agent-brief handoff` | Nothing, so delete the line |
| `agent-brief initiative`, `agent-brief open --initiative` | The workspace's current note and `herdr-workspaces:tidy` |
| Any other `mcp__agent-brief__` tool | The matching `hws` command in `docs/GUIDE.md` |
| `agent-brief@agent-brief` | `herdr-workspaces@herdr-workspaces` |
| `Agent Brief`, case-sensitive | Herdr Workspaces, or delete the line |

A verb matches only after `agent-brief` and a space, so a file name such as `agent-brief.md` never matches. Each finding is `{file,line,term,replacement}`, once per term on a line.

### Import

`--import` reads `boards/` and `drafts/` in both data folders before anything moves.

- Each `boards/<name>.excalidraw` becomes a `board` artifact in the standalone store, titled `<name>`. Its bundle holds `board.excalidraw`, `comments.json` from `<name>.comments.json`, `notes.md` from `<name>.notes.md`, and a `prompt.md` that links them. `hws surface open --type board --artifact A --standalone` reopens it.
- Each `drafts/<id>.json` with a non-empty `body` becomes a `file` artifact at `<standalone artifacts>/<slug of title>.md`. The title is the draft's `title`, else its first line with words, else its id. A titled draft gets a `# title` heading unless the body opens with one. Pasted pictures go inline as data URLs.
- Each record carries `importedFrom`, the source path. A source that any manifest or retired record already names is skipped, so a second import adds nothing.
- An invalid scene, an unreadable draft and an empty draft are skipped with a reason. An outline draft is empty, because its text lives in its outline file.
- `createdAt` is the board file's modified time, or the draft's own `createdAt`.

### Apply

`--apply` runs these steps in order and prints each one.

1. While the app runs, it asks it once to quit with `osascript -e 'tell application "Agent Brief" to quit'` and waits up to 10 seconds. If the app still runs, the command exits 1 and changes nothing.
2. `--import`, when given.
3. `claude plugin uninstall agent-brief@agent-brief` when the plugin is enabled or installed, and `claude plugin marketplace remove agent-brief` when the marketplace is known. A failure or a missing `claude` is printed, and the rest still runs.
4. The `agent-brief` link goes when it is a symlink whose target holds `Agent Brief.app` or `agent-brief`. Any other file there stays, and the output says so.
5. The app, both data folders, the preferences, the caches, the plugin cache and the feedback inbox go to the Trash in one call. A data folder that held boards or drafts names how many, and says `--import` would have kept them when it did not run.

The command exits 1 when any step failed. The report printed afterwards shows what is left. Stale instructions stay for the person to edit.

## External commands

Binaries resolve from `HWS_HERDR_APP`, default `herdr-app`, and `HWS_HC`, default `hc`. `HWS_CLAUDE`, `HWS_GIO` and `HWS_CHECKOUT` override `claude`, `gio` and the checkout that `hws doctor` inspects. `HWS_PLATFORM` overrides the platform the plugin hooks see. `HWS_TRASH` and `HWS_OSASCRIPT` override `/usr/bin/trash` and `/usr/bin/osascript`. `HWS_PS` overrides `/bin/ps`, `HWS_APPLICATIONS` overrides `/Applications`, and `HWS_QUIT_WAIT_MS` shortens the wait for Agent Brief to quit. Tests point these at fakes.

macOS trashes with `/usr/bin/trash` or Finder. Linux trashes with `gio trash`. A failed trash stops the command and leaves the files in place.

| Need | Command |
|---|---|
| Spaces, tabs, terminals | `herdr-app ls` prints `{"spaces":[{id,name,folder,tabs:[{id,name,terminals:[{terminal,pane,status,app}]}]}],"recent":[...]}` |
| New space | `herdr-app do space.new --name N --folder F [--argv JSON]` prints `{space,tab,terminal}` |
| New tab | `herdr-app do tab.new --name N --space S --folder F [--argv JSON]` prints `{space,tab,terminal}` |
| Open without showing | `--focus false` on `space.new` and `tab.new`, for a tab the person did not ask to see. Herdr before 0.1.16 rejects the flag, so `hws` opens the tab plainly and selects the person's space and tab again |
| Split | `herdr-app do pane.split --direction right --pane P --argv JSON` prints `{pane,terminal}` |
| Close and focus | `herdr-app do pane.close --pane P`, `herdr-app do pane.focus --terminal T` |
| Close a space | `herdr-app do space.close --id S --confirmed true` |
| Rename | `herdr-app do tab.rename --id T --name N` |
| Send | `hc send T TEXT` |
| Terminal alive | `hc get T` prints JSON. A finished terminal has `exit_code` or an error |

`herdr-app do` prints `{"error":"..."}` and exits 1 on failure.

## Workspaces sidebar section

The `hws` layout has a `workspaces` block that runs `hws-panel` with `{"view":"sidebar"}`.

| Action | Result |
|---|---|
| Heading + | `mod.open` for `hws-new` |
| Unfiled row, first in the list, shown while `hws unfiled` lists anything | Opens the [Unfiled dialog](#unfiled-and-move-dialogs). Shows an inbox glyph in the tile's place and the count of unfiled surfaces and artifacts |
| New workspace row, shown when there are none | Opens the workspace form |
| Workspace row | `space.select` for its showing space, else its first. Draws a letter tile in the colour `space.colors` holds for the workspace id or its first space, else one picked from its name. Carries the highlight when no shown child row is the active space |
| Chevron, shown when the workspace has a child row | Folds or unfolds its child rows. The choice is remembered. Its slot stays empty otherwise, so every name starts at the same x |
| Space row, shown for each non-Board space unless folded | `space.select` for that space. A right-click opens the [space menu](#space-menu) |
| Drag a space onto another working space in the same workspace | An accent line marks the insertion point above a higher row or below a lower one. Release runs `hws space reorder`. Dropping elsewhere cancels |
| Tasks row, the Board space listed first and with no minus | `space.select` for the Board space, then `tab.select` for its Board tab. Shows the Waiting on you count when it is above zero |
| Minus on a space row, shown while the pointer is over the row and the workspace has two or more non-Board spaces | `hws space remove` |
| Panel button on the current workspace | `mod.open` for `hws-panel` |
| Window count on a workspace row, shown while it has open windows | A window glyph and the count of open windows that `hws surface list` gives the workspace, before the status dot. Its tooltip reads `N open windows`. A click runs `hws surface resume --id` for each of them and leaves the space as it was |

The section reloads with `hws list` when the spaces change and every 60 seconds. The 60-second reload runs while the window is hidden too, because the Dock badge still shows. Each reload sets `shared("hws.workspace.spaces")` to the sorted ids of every space in an open workspace, Board spaces included, only when the list changes. Each reload also runs `hws tidy status --workspace W` for every kept workspace. Each full reload also runs `hws unfiled` and `hws surface list`, and a failure of either counts as nothing. Each full reload runs `hws todo list --space <Board space> --counts` for every workspace with a Board and counts the unarchived cards in `waiting`, and a failure counts as zero. It sets `shared("hws.tasks.waiting")` to an object that maps every space of each such workspace, the Board space included, to that count, only when the map changes. It sets the Dock badge with `setBadge` to the total of those counts, one per workspace, and clears it at zero. It sets the window title with `setWindowTitle` to the name of the workspace that holds the shown space, Board spaces included, and gives the title back to Herdr on a space outside every workspace. Each is set only when it changes. A workspace row shows its most urgent status, a freshness ring for a kept workspace and how many commits its folder is ahead of its upstream. The ring's tooltip is the status `line`. A kept workspace with no `tidiedAt` shows a dim unwritten ring, which is neither behind nor stale. A throwaway, or a failed status, shows no ring. Space rows show each space's status. The active space row is highlighted, its workspace row shows full-strength text and tile with no background, and other workspace rows are muted. Tabs appear only in the top bar. Hovering a workspace row shows a + that runs `hws space add --workspace W`, unfolds the workspace and reloads. Herdr shows the new space at once. Right-clicking a workspace row opens a menu with Open panel, Add space…, Add tasks when it has no Board, Rename and Archive, or Close in place of Archive for a throwaway. Add space… opens the dialog for `hws space add` and `hws space move`. Add tasks runs `hws board add --workspace W`, then shows Tasks. Open panel selects the workspace's space and splits the panel beside a terminal on its shown tab, or focuses a panel already there. Archive, Close, Restore and Remove each ask first in a dialog. `hws list --archived` fills a folded Archived row at the end of the list. Clicking an archived workspace offers Restore, and its right-click menu has Restore, Rename and Remove, which runs `hws close`. The section sizes its block with `layout.resize`, growing until the other sidebar blocks reach their fixed size or `min`, measured against the window height in Herdr's `window.json`, or up to 480px of rows when that file cannot be read, and then scrolling. Dragging the divider below the section holds the block at that height in either direction, and the list scrolls when its rows overflow. Dropping the divider within 10px of the rows' height lets the block fit its rows again. The held height is kept in `localStorage` under `sidebar.workspaces.cap`. The scrollbar shows only while the rows overflow. The section shows only the + when the sidebar is narrower than 160px. The launcher offers Orchestrate this space only when the active space's id is in `hws.workspace.spaces`, and its dialog fits its rows.

## Space menu

A right-click on a local space's row opens `hws-panel` as a popup with `{"view":"space-menu","space":S}`. A row under a workspace adds `workspace`, `workspaceName` and `canLeave`, which is true when the workspace has two or more spaces besides Tasks. Optional `above` and `below` hold the adjacent working space IDs. The Tasks row has no menu, and a remote space keeps Herdr's own menu.

| Item | Shown | Runs |
|---|---|---|
| Mark as unread | The space has no mark | Adds the space to `hws.space.unread` |
| Mark as read | The space has a mark | Removes the space from `hws.space.unread` |
| Rename | Always | `space.rename` |
| New worktree, Open worktree | The space's folder is in a git repo | Herdr's `worktree` dialog |
| Remove worktree | The folder is a linked worktree | Herdr's `worktree` dialog |
| Move up, Move down | A working space exists in that direction | `hws space reorder` with `--before` the row above or `--after` the row below |
| Move to workspace… | A plain space, or `canLeave` | Opens the move dialog |
| Take out of NAME | `canLeave` | `hws space remove --space S`. A failure shows as a notification |
| Close | Always | `space.close` |

### Unread marks

- `shared("hws.space.unread")` maps a space id to `{away}`. A value that is not an object counts as no marks.
- Mark as unread sets `away` to false on the shown space and true on any other.
- Each draw of the Workspaces section settles the marks and writes only on change.
  - A marked space off screen gets `away: true`.
  - A marked space on screen with `away: true` loses its mark.
  - A mark whose space has closed drops once a local space is listed.
- A marked space shows the Done status, unless its own status is blocked. The workspace row's most urgent status counts it.
- `hws-spaces` draws the status dot on a marked row, and on its rail number.

The move dialog is `hws-panel` with `{"view":"move-space","id":S,"name":N,"folder":F}`. It runs `hws list` and `hws space match --space S`, and lists every open workspace but the space's own, with the workspaces that hold its folder first. A click runs `hws space move --space S --workspace W`, and a failure shows in the dialog. Its last row, New workspace from this space…, opens the workspace form with `{"step":"workspace","space":{id,name,folder}}`. That form starts with the space's name and folder, and Create adds `--space S` to `hws new workspace`. The folder is the live folder of the space's first terminal, else the folder the space was made in.

## Spaces sidebar section

The `spaces` block runs `hws-spaces`, a copy of Herdr's `spaces`.

Herdr can open a local space before `hws` saves its workspace. For New workspace, Throwaway, Add space, Add tasks, Restore and Reopen, the launcher and panel use `shared("hws.workspace.opening")` to keep the new row out of Other spaces during that gap. Each request records the local ids already present and the requested name when specified. On success it switches to the new ids returned by `hws`. The Workspaces block immediately reads `hws list`, publishes membership before loading archived rows or status details, and clears confirmed requests. An older response cannot replace newer membership. A failed command releases its request. Each phase expires after ten seconds if interrupted.

| Item | Behaviour |
|---|---|
| Hidden | Local spaces in `hws.workspace.spaces` or being opened for a workspace. Remote spaces always show |
| Unset keys | Hide nothing |
| Heading | `Other spaces` while a local space has confirmed membership, else `Spaces` |
| Every local space hidden | The heading and + remain |
| Drag, worktree order, rail numbers | Count hidden spaces too, matching `space.move` and `space.select:N` |
| Worktree whose checkout is hidden | Shows as a plain row |
| Divider | A top border, as Agents and the footer draw, with 8px above the heading |
| Unread mark | A space in `hws.space.unread` shows a Done dot, or Blocked when its agents are. See [Unread marks](#unread-marks) |

## Command palette

The mods declare palette entries in `mod.json`. Search by title to find Viewer or browse the Workspaces group for the other commands.

| Entry | Mod | Command |
|---|---|---|
| New workspace, throwaway, sketch or note… | `hws-new` | `mod.open {name: "hws-new"}` |
| Show or hide the workspace panel | `hws-panel` | `mod.open {name: "hws-panel"}` |
| Show or hide Outputs | `hws-brief` | `mod.open {name: "hws-brief"}` |
| Flip the agent between chat and terminal | `hws-pane` | `hws-pane.toggle` |
| Open file in Viewer | `hws-view` | `tab.new {mod: "hws-view", props: {pick: true}}` |

## Hidden window

Timed reloads skip their turn while `window().visible` is false, and the next turn after the window shows runs as usual. Folder watches still fire while hidden.

| Paused | Keeps running |
|---|---|
| The workspace panel's 20-second refresh | The sidebar's 60-second reload, for the Dock badge |
| Tasks and Outputs' 10-second poll | `hws-pane`'s sweep that ends agents whose chat pane closed |
| `hws-pane`'s `hws surface list` | |
| The chat's task reload and CLI status read | |
| An Assistant chat's `herdr-task list` | |

## Chat and Terminal flip

A task label (`herdr.task` or `hws.todo`) identifies the first launch brief at the beginning of the log. For `hws.todo`, the generated worker text and a title must also match. The title previews the expandable brief. A contiguous sequence of at least three progress and completed tool rows, including at least one update, can fold immediately before a final answer. Codex supplies message phases. Claude uses explicit `tool_use` and `end_turn` stop reasons. Marked failures, open calls, helper steps, questions, missing phases, artifacts and other message types break a sequence. Find shows the source messages. This changes rendering only.

The `hws` layout uses the `hws-pane` header. Claude Code, Codex, Antigravity CLI, Pi and OpenCode panes get a Chat | Terminal switch.

Antigravity, Pi and OpenCode use a read-only Python 3 snapshot on the agent's machine. Chat displays up to 200 recent messages within 512,000 bytes of text. Antigravity uses the CLI's open presence lock and saved text steps. Pi follows the current branch of the selected JSONL session, scanning up to 8 MiB from its tail. Both show the current terminal screen when no conversation can be read.

OpenCode's idle home screen opens an empty Chat with the composer ready. Chat matches the root OpenCode status title to a unique `ses_` record in `hc get --json` and reads that top-level session in the same directory from SQLite, including the [session_v2 schema](https://github.com/anomalyco/opencode/blob/dev/packages/core/src/session/sql.ts). The reported session takes priority over launch arguments. With no session records, Chat checks `-s` or `--session`. Without a selector, Pi and OpenCode require a unique candidate for the folder since launch with no detected peer in that folder.

OpenCode refreshes the list only when the visible messages change. Chat keeps the last successful snapshot through two failed reads if the reported session ID, foreground PID and directory still match. If the failure persists or OpenCode records are ambiguous, Chat offers Open terminal. Sends recheck the foreground PID and agent, and for OpenCode the reported session. Model selection, rewind and fork stay in the terminal.

Right-clicking a message passes the row text and its machine and working directory to `hws-links`. The virtual list identifies the row, so the menu offers all destinations in it. Expanded remote replies show named file destinations in individual rows after their Markdown paragraph. A path row opens the menu for that exact target. URL and path previews wrap independently of the original clipboard value. The layout tries `hws-view` then `hws-links` for terminal links. The latter handles remote file and HTTP(S) destinations. The header's **Links** reads the named terminal's visible screen only on request. The [mount configuration](GUIDE.md#chat-and-links) maps machine names to absolute `remote` and `local` roots. Open requires a mounted local root, a regular file, a supported extension and no symlink or traversal. HTTP(S) opens in the local browser.

For a remote HTTP(S) preview on `localhost`, IPv4 loopback, `0.0.0.0`, `[::]` or `[::1]`, the menu resolves the selected machine using `hc machine ls --json` and `ssh -G`. It skips custom transports and proxy routes. A single TCP connection checks the selected port from this computer on selection or retry. The check sends no HTTP request or URL data. A reachable destination offers remote Open and Copy actions with only the host replaced. The original URL remains available for forwarded ports. A failed check offers guidance and retry. Ordinary web links, local sessions and file paths skip this check.

Chat looks for the rollout held open by the Codex process or its children first. When a shared daemon owns the file, Chat queries Codex's state database on the agent's machine. With Python 3 and its SQLite module, it checks for a recent Codex registration matching the terminal and foreground PID. A registered session can predate the process. Without a registration, a shared folder or multiple candidate threads require a unique top-level thread name matching the terminal title in that folder. The thread must have started between two seconds before and five seconds after process launch. Chat leaves ambiguous matches unopened. On hosts with only the SQLite command, the fallback still requires one Codex process in the folder and a single candidate since launch.

On macOS, the focused local terminal shows “⌘-click .html to open in browser” in the header’s spare space. The hint is static and does not read terminal output.

Every terminal pane's header shows its terminal's address after the name, such as `t94` or `machine/t7`, in the monospace font. A chat pane's header shows its parked agent's address. A click copies the address to the clipboard and toasts `Copied t94`. A mod pane with no terminal shows none. One tab can hold several terminals, so the address names a terminal where a tab name cannot.

| Step | Command |
|---|---|
| Flip the focused pane | `herdr-app do hws-pane.toggle` |
| To chat | `pane.split --mod hws-chat --props {"terminal":T}`, `pane.swap --pane <agent pane> --target <chat pane>`, `hc label T herdr.chat=<chat pane>`, `terminal.park --terminal T` |
| To terminal | `terminal.keep --terminal T --place right`, `hc label T herdr.chat=`, `pane.swap --pane <chat pane> --target <new pane>`, `pane.close --pane <chat pane>` |

- The core label `herdr.chat` names the chat pane that shows a parked agent.
- A parked agent has no pane, so `herdr-app ls` lists no terminal for it and `pane.focus --terminal T` fails.
- `hws-pane` ends a parked agent once its chat pane has gone.
- The narrow Agents rail numbers only agents with a pane, in the order `setAgentOrder` gives `agent.next`, `agent.prev` and `agent.select {index}`. A flipped agent's row shows no number.
- A flip keeps every pane's size. Herdr gives a closed pane's width to its left neighbor, so the new pane moves left of the old one first.

### Permission hook

`plugin/hooks/ask-hook.sh` runs on Claude Code's `PermissionRequest` event and shows a flipped agent's requests as cards in `hws-chat`.

The hook acts only when all three hold. Otherwise it exits at once with empty stdout, and Claude shows its own prompt.

- `__CFBundleIdentifier` is `dev.herdr.app`.
- `HC_TERMINAL_ID` is set.
- `hc get T --json` shows a non-empty `herdr.chat` label.

Files live in `<app home>/data/chat-asks`. `<id>` is `<terminal>.<unix seconds>.<hook pid>`, and the app home is `HERDR_APP_HOME` or `~/.config/herdr-app`.

| File | Written by | Holds |
|---|---|---|
| `req/<id>.json` | Hook | The request from stdin, unchanged. The chat drops it once the pid is dead |
| `ans/<id>.json` | Chat | Decision JSON from `core/asks.js`, which the hook prints as it is. An empty file means no decision |
| `end/<id>` | Either | One line saying how the ask closed, kept for 24 hours |
| `open/<terminal>` | Chat | Touched every few seconds, removed when the chat closes |

The hook never decides by itself. It prints nothing, removes its request file and leaves an `end` line in these cases.

| Event | `end` line |
|---|---|
| 30 minutes pass with no answer | `No answer in 30 minutes; it waits in the terminal` |
| The label clears, the flag goes, or the flag is older than 30 seconds | `Chat closed; it waits in the terminal` |
| The terminal ends | `Agent stopped` |
| Claude's status goes from blocked to working, idle or done | `Answered in the terminal` |
| Claude stops the hook with a signal | `Declined or interrupted in the terminal` |

The `timeout` in `hooks.json` is 1830 seconds, 30 seconds above the give-up. `HWS_ASK_WAIT_MS` shortens the wait for tests.

## UI homes

Each region of the `hws` layout has one job.

| Region | Job | Holds |
|---|---|---|
| Left sidebar | Navigate | Workspaces (`hws-panel`), Other spaces (`hws-spaces`), Agents (`hws-agents`, includes flipped agents). An Agents row in the priority or pinned view leads with its title and names its space after it, dim. The space truncates first and is left out when every agent is in one space |
| Tab bar | Switch tabs, open Tasks, toggle the right panel | `hws-tabs`, with Tasks and Workspace, a divider, then Outputs, Files, Changes. A tab nobody named, or one named after its program, reads its agent's title |
| Pane header | Act on this agent | `hws-pane` `+`, always visible on agent and chat panes |
| Chat composer | Act on this agent while typing | The same menu, plus Attach file |
| Own window, or a pane beside the agent | Do the work | New surfaces open in their own windows. Pop out and Pop in move one between the two |
| Board | Plan and dispatch work | Full-width kanban, `hws-work` with `{"view":"tasks"}`. One Board space per workspace. A plain space has none |
| Right panel | See what the work produced | Files, Changes, Outputs |
| Workspace panel | Read and keep the workspace's context | `hws-panel`, a pane beside the terminal. The top bar's Workspace button, the sidebar row's panel icon and `mod.open:hws-panel` toggle it. The sidebar row's right-click menu opens it |
| Viewer pane & link handler | Open local files from terminal links, `hws view FILE...`, Outputs or the command palette (`Open file in Viewer`) | On macOS, Cmd-clicking a local `.html` or `.htm` terminal link runs `/usr/bin/open` with the resolved path as one argument. Remote and unresolved links pass through. Linux Ctrl-click and `hws view` keep HTML in interactive review. Other supported file links open in one reusable `hws-view` pane per tab. See `link_handlers` in `mods/hws-view/mod.json` |

Viewer keeps up to six loaded previews per pane. Other tabs stay listed and reload from disk when selected. Viewer remembers the terminal that most recently opened each file. Review uses that terminal only while it is available in the same tab, including in Chat. Files opened with the picker and files whose owners have left the tab open standalone reviews.

For Chat, `hws view` uses the `herdr.tab` label or the agent's recorded tab. If the specified terminal or its tab cannot be located, the command fails. A CLI request for an existing Viewer names both its tab and pane so a replacement pane ignores the old request.

`hws browser` uses the same terminal placement. For parked terminals, the menus can supply `--chat-tab` if `herdr.tab` is absent. The live `herdr.chat` label supplies the pane. Browser finds `herdr-web-browser` in `~/.local/bin`, then on PATH. `HWS_WEB_BROWSER` overrides the executable path. It navigates with `--owner OWNER open URL` and splits to the right with `--owner OWNER view`. Reuse requires a live matching view in the same tab. The owner is the terminal address or, for standalone previews, `hws:TAB` with `--close-on-exit`. Previews create no surface or artifact and do not send feedback.

### Agent order

The Agents sort menu offers Priority (default), Grouped by space and Manual by space. Manual sets `agents.sort` to `manual`. Dragging an unpinned top-level agent onto another in its space moves the row and its children to that position. Pinned agents remain first. Grouped by space uses tab order regardless of manual sorting.

`hws-agents` saves the terminal addresses in `localStorage` under `order.<space id>`. New addresses follow the saved ones in tab order. Chat and Terminal use the same address. `setAgentOrder` follows the displayed order for agents with terminal panes. Dragging leaves the tab order, pane layout and focus alone.

### Workspace panel: `hws-panel`

The visible Workspaces sidebar handles these palette commands. The optional bindings in [keys.example.json](../mods/keys.example.json) leave the Chat toggle alone.

| Command | Behavior |
|---|---|
| `hws-panel.attention` | Focus another blocked agent first, then a board with waiting tasks, then a completed agent. With none, open the switcher |
| `hws-panel.switcher` | Filter agents and waiting boards by title, address, space or status. Includes parked Chat agents. Up and Down change selection. Enter opens the choice after checking the pane still exists |
| `hws-panel.back`, `hws-panel.forward` | Walk up to 50 visits in this window, skipping closed panes and files. Restore the Files, Changes or Outputs panel, a Viewer selection or a Related work item. History resets on reload |
| `hws-panel.search` | Search the current workspace, including its open spaces and paired prompt and reply previews. Enter jumps to a space, reads a decision excerpt, opens an artifact or task, or calls `hws session open` with the provider and session ID. Search also opens from the Workspace header |


Each section is a function in `mods/hws-panel/sections.js` that takes `{ t, host, workspace, target, now }`, so a pane, popup or window can host it. `target` is the agent last focused in the space, and actions that need one are off without it.

| Workspace | Sections, top to bottom |
|---|---|
| Reading a document | Back, its title, Show in Finder for local files and the rendered text, in place of every other section. History rows, and Open note with no agent, open here |
| Kept | Header, Notes when present, Artifacts, Open now, Related work, Current note, Not in the note yet, Agents, History, Where files go. A selected Related work detail moves to the top of the body |
| Throwaway | Header, Record, Open now once something is open |
| Plain space | Up to three suggestions, each showing its name and path once. Open switches to an available working space on this machine, skipping the board. Only a single match gets a filled Open button. Add this space and Create workspace here… stay secondary. |

The kept workspace header shows its name, stage and menu, then freshness and note actions. Search…, Local preview and Catch me up… share a row. A Tasks row appears only with a board. Details starts collapsed beside the project path and Folders… and resets on space change. Tidy is the only filled header action. Throwaways keep their scratch, instructions and search controls visible.

Reads, on each `hws list` refresh:

- A kept workspace runs `hws tidy status --workspace W` and reads `line`, `live`, `places` and `writers` from it. It then reads the file at `places.current`.
- A kept workspace with a Board runs `hws todo list --space <Board space> --counts` beside the status call. Nothing else waits for it, and a failure leaves out the counts.
- Any workspace runs `hws agents --workspace W` beside the status call. A kept workspace adds `--context` to load Related work. Nothing else waits for it, and a failure keeps the last answer.
- A plain space runs `hws space match --space S`. A failure counts as no candidates.
- When status fails, `hws place current --workspace W` supplies the note's path, and Not in the note yet shows the failure.
- The panel checks the scratch path with `test -d`. A kept workspace uses `places.scratch` from status. A throwaway uses its saved scratch override on reopen, otherwise its manifest `folder`. The header shows this path once. The sidebar runs no `git` in a throwaway's folder.
- Refresh never runs `hws place scratch`, `notes` or `artifacts`, which can create folders.
- The Keep or Trash dialog lists `artifacts` from `hws close`, then a Scratch folder line when `scratch` is set.

| Control | Result |
|---|---|
| Stage button | A small button that opens a menu of discovery, deciding, building and settled, which runs `hws set --workspace W --stage S`. Reads Set stage with no stage. A throwaway shows a dim Throwaway label in its place, which does nothing |
| `···` beside the name | Opens the workspace menu with Rename and Archive, or Rename and Close for a throwaway. Each asks first in a dialog |
| Local preview | Opens a local reader with coverage, changed inputs, decisions, proposed changes, excerpts and sources. No agent launch |
| Folders… | Files and Codex history show independent On or Off states per folder. Startup sharing applies to the workspace. Each change saves immediately and the dialog stays open. Disconnecting both keeps the row available until Done |
| Catch me up… | Shows mode, focus, current engine and provider disclosure. Agent settings… reveals engine and model choices. Save defaults excludes focus and keeps the dialog open. Start briefing or Start review opens the selected agent |
| Details | Reveals project and scratch paths, instructions and optional task setup for a kept workspace |
| Instructions… | Beside the first line of the instructions. Reads Add instructions… when empty. Opens the instructions dialog |
| Header path | Beside Details when collapsed. The folder with `~`, truncated in the middle so its last folder stays visible. With a separate home, two lines, `Runs in F` and `Files in H`, each truncated once in the middle |
| Scratch folder | Shows the path with `~`. Hover over the path for its full name or the label for retention. Open runs `open` on macOS or `xdg-open` on Linux. For a missing writable folder in a kept workspace, Create & open runs `hws place scratch --workspace W` and opens the returned path. No action for an unavailable path |
| Review… beside Scratch folder | Runs the read-only [scratch review](#scratch-review) on demand. Groups show counts and sizes. Open a group for reasons and modification ages, 25 files at a time. Select a file to reveal it. Refresh rescans and Back returns to the panel |
| Section headings | Notes and Artifacts show counts including superseded items. Each list previews its five newest current or draft items, with separate controls for more items and superseded work. Notes, Artifacts, Current note and Not in the note yet fold independently. Changing spaces resets these choices |
| Freshness ring and sentence | Ring from `landed.total`: fresh at zero, behind up to five, stale above. Exploring alone never moves it. The sentence is `line`, or the same sentence built locally when `line` is null. With no `tidiedAt`, a dim unwritten ring |
| Open note | Appears once the current note is written. `hws surface open --type note --file <places.current> --terminal T`. With no T, reads the note in the panel |
| Tidy, or Tidy again with a live pass | The header's one filled button, beside the sentence. `hws tidy start --workspace W --pane <this panel's pane>` |
| Tasks line | Under the freshness line for a kept workspace with a Board. `N to do · N in progress · N waiting on you`, zeros left out, or Nothing open. Shows Tasks the way the `[card:ID]` chip does, without opening a card |
| Add tasks | Inside Details when there is no Board. Runs `hws board add --workspace W`, then shows Tasks |
| Add this space | On a plain space. Runs `hws space move --space S --workspace W`, then reloads |
| Create workspace here… | On a plain space. Opens the workspace form with the space, as the move dialog's last row does |
| History rows | Decision log and Updates read in the panel |
| Current note | The first 24 non-blank lines of the note, and a button that shows the rest in place. Each cite becomes a chip. The note's own `# Current` title is left out. With no note, says what the note is and where Tidy writes it |
| `[card:ID]` chip | Shows the Board, then opens `hws-work` with `{view:"todo",space,id}` as a dialog |
| `[session:ID]` chip | Calls `hws session open`. An explicit provider can be included, as in `[session:codex:ID]` |
| `[topic:slug]`, `[decision:D-001]` chips | Show the linked item in Related work. Back follows the navigation history |
| `[commit:SHA]` chip | Copies the sha with `pbcopy` |
| `[artifact:ID]` and `[file:PATH]` chips | A `.md`, `.markdown`, `.html` or `.htm` file opens in the companion with `hws surface open --type page`, tied to T when there is one and `--standalone` otherwise, so it can take comments. A board reopens on a board for editing with `hws surface open --type board --artifact A`, with `--terminal T` and the chat pane flags as a page gets them, or `--standalone`. When hws answers that the sketch has no drawing to reopen, the board opens its `comments.md`, or its sketch in the default app when it has none. Any other failure shows hws's message. Another Done bundle opens the first it has of `review.md`, `annotations.md`, `comments.md` and `prompt.md`. A file already open there gets the focus. Anything else goes to macOS `open`. A file path is relative to the workspace folder |
| Artifact title and Open | Run the `[artifact:ID]` action. A `file` artifact is the page itself, so its row opens the page |
| Dragging an artifact title | Drops its path into a terminal, the same path Copy for Claude gives. A link has no drag |
| `N feedback` on an artifact row | Shown when rounds name the artifact in `reviewOf`. Unfolds them beneath the row, newest first |
| Feedback round row | Reads the round in the panel, from the first it has of `review.md`, `annotations.md`, `comments.md` and `prompt.md`. A round whose `reviewOf` is null or gone is a row of its own at the end of Artifacts, under its title |
| Artifact `···` menu | Open in browser for HTML, Open sketch for a board, otherwise Open in default app. Then Show in Finder and Copy for Claude, which copies the `@path` from `hws link ARTIFACT` Last come Mark superseded, or Mark current on a superseded one, which runs `hws artifact set A --status S`, and Stop tracking on a file or link, or Move to Trash on a bundle, which runs `hws artifact untrack A` |
| Show in Finder, in the reader and the `···` menu | `open -R` on the file, or `xdg-open` on its folder on Linux, where the label reads Show in folder. A bundle reveals its `prompt.md` |
| Not in the note yet | The `behind` counts with zeros left out, then `items`, eight at first. Hidden when there is no backlog or live pass and status is available. A row runs its item's cite. A live pass row focuses its terminal |
| Notes | `note` artifacts, and `file` artifacts that sit directly in the resolved `notes` place, which is where an agent's written notes are tracked. Every other artifact without a role lists under Artifacts |
| Artifact status chip | Shown for `draft` and `superseded`, and left off `current`. A missing status reads as `current`. Superseded ones fold under one row |
| Open now | Shown only with a row. Sketches, notes and pages from `surfaces`, each with its type and the agent it is attached to |
| Where files go | Folded at first and on every space change. Unfolded, one sentence says that each row is the folder one kind of file is written to and that a blank row keeps the default. Then the Place fields and Suggest from folder |
| Place field | Holds the manifest's path, with the role's default as placeholder. Enter or Save runs `hws set --workspace W --place ROLE=PATH`. An emptied field shows Clear and runs `--place ROLE=`. The label's tooltip is the resolved path from `places` |
| Place another tool writes | Read only, with its path and `written by NAME`, when `writers` or the stored entry names a writer other than `hws` |
| Suggest from folder | `hc send T` with a prompt asking the agent to propose a place map and record it with `hws set --place` |
| Agents | `N running · N ended`, zeros left out. Running sessions, then the five newest ended ones and `N more`. Each row has a dot, green while running, the title on one line or `Session <id>`, a role pill, and `also in NAME` with `running` or how long ago it was active An ended row ends in a small `×` that runs `hws agent remove --session S --workspace W` |
| Agent row | The `[session:ID]` action, resuming in the session's own `folder` when it has one |
| Record session row | The `[session:ID]` action. Record lists the agent log once it loads, and the terminals' sessions before that |
| Promote… | Opens the Promote dialog |

### Unfiled and move dialogs

Both are `hws-panel` dialogs.

| Dialog | Props | Shows | Actions |
|---|---|---|---|
| Unfiled | `{"view":"unfiled"}` | `hws unfiled`, surfaces under Open and drafts, then artifacts under Saved. A surface row gives its type and `open`, `draft` or `in a pane`. An artifact row gives `saved` and its age. With nothing left it says so | Open runs `hws surface resume --id S`, or `hws surface pop --id S --to pane` for a pane, and opens an artifact as the `[artifact:ID]` chip does, so a sketch reopens on a board with `--standalone`. Move… closes this dialog and opens the move dialog. Trash runs `hws surface discard --id S` for a draft, and is off for an open window or a pane, and runs `hws artifact trash` for an artifact. The list reloads after each action, and a failure shows under it |
| Move to a workspace | `{"view":"move-item","kind":"surface"\|"artifact","id","title","from","mode"?}`. `mode` `save` heads it `Save X to a workspace` and a row runs `hws surface save --id S --workspace W`. `mode` `keep` heads it `Keep X in a workspace` and a row runs `hws artifact keep A --workspace W` | `hws surface targets`, with `--id` for a surface. Suggested holds `suggested`. The other open workspaces follow, without `current`. An Unfiled row closes the list when `current` is neither `standalone` nor null | A row runs `hws surface move --id S --workspace W` or `hws artifact move A --workspace W`, then closes. A failure stays in the dialog. Move… is off for a surface in a pane |

### New menu: `hws-actions`

A popup that the pane header and the chat composer open at the pointer.

| Prop | Meaning |
|---|---|
| `terminal` | The agent the surface attaches to. Required |
| `chat` | True when the agent is flipped to Chat |
| `pane` | The chat pane, when `chat` is true |
| `space` | The agent's space id |
| `cwd` | The agent's folder, when Herdr knows it |
| `lastReply` | The agent's last reply, when the chat has one |
| `boards` | The agent's windows and drafts from `hws surface list`, when it has any |

| Item | Shown | Action |
|---|---|---|
| Sketch | Always | `hws surface open --type board` |
| Write a note | Always | `hws surface open --type note` |
| Review last reply | `lastReply` is set | Writes a Markdown copy under Herdr's `data/hws-actions` and opens a page review addressed to the same agent. The copy stays there after Done |
| Write a note from last reply | `lastReply` is set | Writes the reply to a file, then opens it with `--type note --file F` |
| Review a page… | Always | macOS file chooser, then `--type page --file F` |
| Open browser | Always | `hws browser --terminal T`, with a tab hint in Chat |
| Attach file… | `chat` is true | `setShared("hws-chat.attach", { pane, at })` |
| Tasks | Always | Opens the Board tab |
| Outputs | Always | Selects `outputs` in `panel-body` and shows `panel` |
| Orchestrate this space | `space` and `cwd` are known, and `space` is in `hws.workspace.spaces` | `hws orchestrator start --space S --folder F`, where F is this agent's folder |
| Resume or Show `<title>` | Per entry in `boards` | `hws surface resume --id S`. An untitled window reads `sketch`, `note` or `page` |
| Dock or Undock `<title>` | Open agent window on macOS with the dock block and no other docked surface | Claim or release the right side of the window |
| Move `<title>` into a pane | Per open entry in `boards` | `hws surface pop --id S --to pane`, then the entry leaves `hws-pane.boards` |
| Discard `<title>` | Per closed entry in `boards` | `hws surface discard --id S` |

Every `hws surface open` passes `--terminal T` and no place flag. A flipped agent also passes `--beside-pane P --space S`, which the menu already knows.

### Flipped agents

A flipped agent has no pane, and `herdr-app ls` does not list chat panes. Mods find one this way:

1. Take each entry in `panes()` whose `mod` is `hws-chat`.
2. Find the live terminal in `terminals()` whose `herdr.chat` label equals that pane.
3. Its tab is the pane's `tab`. Its space is the entry in `spaces()` that holds that tab.

`hws surface open --terminal T --beside-pane P --space S` opens a window tied to the chat at P. Use `--in-pane` to split beside P. It fails unless T's `herdr.chat` label equals P. On Done, `hws` reads T's `herdr.chat` label again. It focuses that pane when the label is set and the terminal otherwise.

An agent calling `hws` knows neither P nor S, so `--terminal T` alone works too. `hws` takes P from T's `herdr.chat` label. It takes S from T's `herdr.space` label, else from a `where` label that matches one space name, else from the space that holds the tab T was recorded in. With no space it fails and asks for both flags.

### Board

A Board is a tab whose pane runs `hws-work` with `{"view":"tasks"}`.

A workspace starts with no Board. The person or an agent adds one, at most one, with `hws board add`. It is a Board space, a member of the workspace named Tasks. A Board space made earlier keeps its name. Its Board tab is named `Workspace board`, and the tab bar shows it like any other tab. Agents run in other tabs of that space. A plain space has at most one Board tab, shown in the tab bar.

| Tasks button in the tab bar | Result |
|---|---|
| The active space holds a Board that is not showing | `tab.select` |
| The space is in a workspace that has a Board elsewhere | `hws board open`, then `space.select` and `tab.select` |
| The space is in a workspace with no Board | A notification says the workspace has no tasks and points to Add tasks. Nothing is created |
| The space is plain | A notification says Tasks needs a workspace. Nothing is created |
| The Board is showing | Returns to the space the button came from, else `tab.select` on the tab shown before it |

The pane header names it Tasks. An unnamed Board tab reads Tasks in the tab bar. Tasks shows only `hws` cards. The board's heading reads `Tasks · <workspace name>`, the name taken from `hws list`, followed by `N open`, the cards in To do, In progress and Waiting on you.

| Column | Cards |
|---|---|
| To do | `column` is `todo` |
| In progress | `column` is `doing` |
| Waiting on you | `column` is `waiting` |
| Done | `column` is `done` |

- The board always shows four columns side by side, sharing the width. They scroll sideways at 200px each when they do not fit.
- Tasks never runs `agent-brief`. The quiet line under the header shows only a failed action or load.
- An empty column shows one dim line that says what lands there. An empty board's To do shows how to start instead.
- `shared("hws.tasks.waiting")` maps a space id to the number of cards in Waiting on you. After each load `hws-work` sets the count for every space in `spaces` from `hws todo list` and for its own space, keeps other spaces' entries, and writes only when the map changes. The sidebar writes the full map on its own reload. `hws-tabs` shows the count for the active space on the Tasks button, only above zero, and treats a value that is not an object as empty.

| Card | Shows | Click | Drag |
|---|---|---|---|
| To-do | Title, up to three lines of summary, a `Run by` row when `terminal` is set, one owner tag, Worktree and From tags, and Allow on a Needs your OK card in To do. In To do the owner tag is `Mine`, `Needs your OK` or `Ready`, for owner mine, unassigned or agent, and other columns show only `Mine`. The summary is `note`, then `report` on a card in Waiting on you or Done, then the first line of notes. The `Run by` row names a live session and its status, with Open. An ended one reads `Session ended`, with Resume when `session` is saved. From appears when a different session added the card. It reads `From NAME` while that terminal is live and named, and `From an agent` otherwise. A card never shows a terminal address. A Done card is compact, with its title, Open or Resume beside it, and at most one line of summary. A card in Waiting on you whose session has ended without a saved `session` shows Move to To do, which runs `hws todo move --id I --column todo --space S` | Opens the to-do dialog | Release over To do, In progress or Done |

Drag uses press and release across elements, as Herdr's tab bar does. The column under the pointer highlights during a drag, and Waiting on you never accepts a drop.

Allow runs `hws todo edit --id I --owner=agent`, which lets an orchestrator take that card. The header's label reads Orchestrating, Run finished once every card is done, or Orchestrator needs you when the orchestrator reports blocked or has reported nothing 20 seconds after it started. A blocked worker adds to the header's status. Open focuses a session with a pane and runs `terminal.peek` on a worker without one.

Adding has three routes:

- An input at the top of To do. Enter adds a card, empties the input and keeps focus.
- `+ Add` in the header opens the to-do dialog.
- Add several in the header opens a dialog with a text area. Each non-blank line becomes a card.

The to-do dialog fills the Tasks pane up to 920 by 820 px, and is never smaller than 560 by 480. Its left column holds the update, title and notes, and the notes box takes the remaining height. Its right column holds the controls. The dialog has title, notes, a column choice, an owner choice of Mine, Needs your OK or Ready (`owner` mine, unassigned or agent), Use a worktree (`worktree`), Send to, Archive and Save. Its heading line shows the card id and when it was added and updated. The dialog opens with What happened on a Done card and Latest update on any other. A Done or Waiting on you card shows `report` and then `note`, and other cards show `note` and then `report`. The text renders as markdown and scrolls when long. A card with a linked session lists Run by and Added by under Session, each by name with its status and address in dim text, and Open saves the card's edits, closes the dialog and opens that session. Each Send to row has its own Send button, and pressing it moves the card to In progress. A card in Waiting on you has a Reply box, and a Done card with a session has a Feedback box. When the card's terminal is not live and it has no saved `session`, the box is replaced by one sentence saying the session has ended and cannot be reopened, or that no session runs the card, and a Move to To do button that saves edits and runs `hws todo move --id I --column todo --space S`. Both run `hws todo reply`, which sends to a live session or reopens a closed one with the text as its next message, in a new tab, without moving the window.

The header shows `Models  <orchestrator model> → <worker model>`, which opens the Models dialog. It opens at the height of its content. A line under the heading names the recommended setup. Each role is a section with labeled rows, Model and Effort for the Orchestrator and Tool, Model and Effort for Workers, and each row is one joined control. The footer shows Use recommended, or the note `Using the recommended setup` once the choices match. The default is Opus at high effort for the orchestrator and Sonnet at medium for workers. For Codex workers the recommended model is `gpt-6.1-sol`. The header always shows what is running, what waits on you and, when nothing is ready, `N need your OK`, or `1 needs your OK` for one. The Done column header shows **Archive done** while Done has a card. It asks in place, as Stop does, then runs `hws todo archive --done --space S --json` and reloads. Moving the pointer away cancels, and a failure goes on the quiet line. **Run N ready** appears when a To do card is assigned to an agent. It runs `hws orchestrator start --space S --folder F`, which starts an orchestrator or tells the live one to read the board. Orchestration also starts from the `+` menu or the launcher. **Allow all N** appears on To do when more than one card is unassigned, and assigns each to an agent. A card or Session row whose session has ended and whose `session` is saved shows Resume, which runs `hws todo resume --id I --space S`. Header and column controls share one quiet button look, and Allow on a card is a primary button.

| While an orchestrator is live, the header shows | Action |
|---|---|
| Orchestrating | None. It is the mode's label |
| Go to | Focuses its terminal |
| Stop | Asks in place, as ending an agent does, then runs `hws orchestrator stop --space S` |

### Right panel: `hws-work`

`panel-body` has three children: `files`, `changes` and `outputs`. Outputs runs `hws-work` with `{"view":"outputs"}`. It reads the active space's Claude agents, flipped ones included, from every space of its workspace, and runs `hws outputs --terminals T1,T2 --json` with their addresses. The Agent Brief app does not need to run.

`hws outputs` binds each terminal to the session the session-start hook registered for it, and never guesses.

| Field | Value |
|---|---|
| `session` | The registered Claude or Codex session id, or null when the terminal has none |
| `folder` | The `--folder` given to `hws register`, else the folder the terminal's program runs in, else null |
| `file` | `<folder>/.feedback/outputs/<session>.json`, which `hws output add`, `hws output touch` and the Agent Brief plugin write for each session, or null |
| `outputs` | That file's records, one per `ref`, each `{ ref, kind, tier }` with `url`, `title`, `status`, `origin`, `declaredAt`, `firstWriteAt`, `lastWriteAt` and `writes` when well formed |

A missing folder or file, malformed JSON, a file whose `version` is not 1, or a session id that is not a plain file name gives an empty `outputs`. A record without a `ref`, a `kind`, or a `tier` of `declared` or `detected` is dropped, and unknown fields are left out. Any `kind` string is kept. The command exits 0 in each of these cases.

Outputs lists each agent's outputs under the agent's Herdr title or its folder's name, the agent with the newest output first. With none it says `No outputs recorded yet.` An `hws outputs` failure shows hws's message. Outputs watches the `.feedback` folder of each agent with outputs and runs `hws outputs` again on a change while it shows. A change while it is hidden waits for the 10 second poll after it shows again.

| Rows | |
|---|---|
| Declared | First, newest first. Each row shows the file name, `kind` and age |
| Touched | A folded `Touched (N)` row after the declared rows. Unfolded, it lists the `detected` records newest first, each with `created` or `edited`, the write count, such as `created · 3 writes`, and age |
| Click | A local `.html` or `.htm` output opens in a window tied to its agent with `hws surface open --type page`. A second click raises that window or focuses its pane if popped in. Other local files open in Viewer and URLs open in the browser |
| Drag | Dragging a file output's row into a terminal types its absolute path there |
| `···` or right-click | Shows the row's actions on a line below it. One row shows actions at a time, and a second press hides them |

| Action | Shown for | Does |
|---|---|---|
| Review | `.html`, `.htm`, `.md`, `.markdown` and `.mdx` | Opens a page for feedback. A normal Markdown row click opens Viewer |
| Open in Herdr Browser | Local HTML files and HTTP(S) links | Opens the preview for the output’s agent and shows its pane. The same action under Workspace → Artifacts uses `--standalone` |
| Open as note | `.md` and `.markdown` | `hws surface open --type note --file F --terminal T`, with `--beside-pane` and `--space` for a flipped agent |
| Copy path | Files | Copies the absolute path with `pbcopy`. On Linux it uses `wl-copy` under Wayland when installed, and `xclip` otherwise |
| Copy link | Links | Copies the link |

A failed action shows its message under the list. A copy shows `Copied` and what it copied.

`mod.open:hws-brief` shows or hides Outputs in the right panel.

### To-dos: `hws todo`

Only `hws` writes `<state root>/todos/<board>.json`. A workspace's board is its id, and every space in it reads and writes that board. A space outside a workspace has no Board. Cards saved for one stay in a file named by its id, or `<id>~space` when that id also names a workspace it founded and left, a name that stays once that workspace closes, and join W's Board on `hws space move`. Boards survive closing a workspace.

`--space` takes any space id and resolves to its board. `hws todo list` also prints `spaces`, the spaces that share the board. Outputs covers the agents in all of them, and Tasks names them on cards and in Send to.

```json
{ "version": 1, "space": "sp1", "items": [
  { "id": "t1a2b3", "title": "Fix login", "notes": "", "column": "todo", "terminal": null, "owner": "unassigned", "worktree": false, "note": "", "addedBy": null, "report": "", "reportFrom": null, "session": null, "archived": false, "createdAt": 1, "updatedAt": 1 }
], "orchestrator": { "terminal": "t9", "startedAt": 1 } }
```

| Command | Does |
|---|---|
| `hws todo list --counts [--space S]` | Returns `{counts, spaces, workspace, tasks}` with unarchived totals by column. Omits items, reports and orchestrator probes |
| `hws todo list [--archived] [--space S]` | Prints unarchived items, newest `updatedAt` first, `orchestrator` as `{ terminal, live }` or null, and `workspace`, the workspace id. With no `$HC_TERMINAL_ID`, a plain space prints no items and a null `workspace`, and Tasks shows that it needs a workspace. `--archived` adds archived items, which the card dialog shows read-only. `tasks` says whether the workspace has a `board` |
| `hws todo add --title X [--notes N] [--owner mine\|unassigned\|agent] [--worktree] [--space S]` | Adds to `todo`. `owner` defaults to unassigned. A caller with `$HC_TERMINAL_ID` set fails when the workspace has no `board`, because the person sees cards only in Tasks |
| `hws todo add --titles T [--space S]` | Adds one card for each non-blank line of T, and prints `{ items }`. Fails for an agent as `--title` does |
| `hws todo edit --id I [--title X] [--notes N] [--owner mine\|unassigned\|agent] [--worktree true\|false] [--space S]` | Changes the text or flags |
| `hws todo move --id I --column todo\|doing\|waiting\|done [--note X] [--report X] [--space S]` | Changes the column, and sets `note` and `report` when given. An agent cannot use `hws todo edit --owner agent` or send an unassigned card, because only the person assigns cards. A move to any column but To do from a Herdr terminal other than the orchestrator sets an empty `terminal` to that terminal. A move to To do clears `terminal` and `session`. A move to Waiting on you or Done without `--report` sets `reportFrom` to the calling terminal, and any other move clears it |
| `hws todo status [--space S]` | Prints `ready` with each card's `note`, then `inFlight` with `live`, `waiting`, `needsAllow`, `done` and `orchestrator` |
| `hws todo resume --id I [--space S]` | Uses the same session resolver as `hws session open` and records the reached terminal on this card. Requires a saved session |
| `hws todo start --ids I,J --folder D [--run ID] [--owns A,B] [--avoid C,D] [--packet-file F] [--space S]` | Reserves one to five distinct ready cards together under the board lock. Starts one worker with label `hws.todo=I,J` outside that lock. Finalizes only the matching reservation. Each card stores `run` (shared plan ID or fresh UUID), `worker` (launch UUID) and `parent` (orchestrator terminal). A Claude worker also stores its session ID, model and effort at launch |
| `hws models` | Prints `orchestrator`, `worker`, each `{ tool, model, effort }`, `catalog`, and `recommended` with the default `orchestrator` and `worker` |
| `hws models set --role orchestrator\|worker [--tool claude\|codex] --model M --effort E` | Saves a role. The orchestrator must use Claude Code |
| `hws todo capture --terminal T --text X [--space S]` | Copies X to `report` on the cards whose `reportFrom` is T, then clears it. Only cards T ran take the report. If T is a worker with no card left in progress or waiting, closes T. The plugin's Stop hook runs this with the session's closing message, only when `<state root>/capture/<T>` exists. `hws todo move` and `hws todo start` write that marker, and capture removes it once T has nothing left to report |
| `hws todo note --id I --text X [--space S]` | Sets `note`, the latest word from the worker. A Herdr terminal on a card outside To do that sets it fills an empty `terminal` |
| `hws todo next --terminal T [--space S]` | Claims the oldest To do card owned by agent, and prints it or null |
| `hws todo claim --id I --terminal T [--space S]` | Moves a To do card to `doing` and sets `terminal`. Fails when the owner is not agent or the card is not in To do |
| `hws todo send --id I --terminal T [--space S]` | Verifies a foreground agent before sending the stored brief. Records its identity and moves the card to doing |
| `hws todo reply --id I --text X [--space S]` | Rechecks the agent and saved session before a live delivery. A verified process identity is required on a card without a session. An ended saved session may reopen with X. A successful reply records the answer on this card, clears its note and moves it to doing |
| `hws todo archive --id I [--space S]` | Sets `archived`. Nothing is deleted |
| `hws todo archive --done [--space S]` | Archives every card in Done under one write and prints `{ archived: [ids] }`. A caller with `$HC_TERMINAL_ID` set leaves mine cards alone. `--id` with `--done` exits 2 |

Codex workers and resumed sessions run with `--no-daemon`, as in Herdr Chat. This keeps the calling terminal's environment local to that session. The Codex CLI must support this option.

A launch reservation sets `launch: {worker, at}` and Waiting while the worker starts. A definite failure restores the original column and note. An interrupted or uncertain launch stays visible in Waiting. After 90 seconds the person can move it back to To do after checking the named worker. An agent cannot reclaim an unresolved launch. Status checks each distinct worker once per call.

Tasks exists only inside a workspace. Every `hws todo` and `hws orchestrator` command fails on a plain space, apart from the `hws todo list` case above. The session-start hook names the task list only inside a workspace with a `board`.

`--space` defaults to the calling agent's own space, from `$HC_TERMINAL_ID`. A terminal Herdr cannot place is an error, so a card never lands on another space's board. With no `$HC_TERMINAL_ID`, it defaults to the window's selected space. Mods always pass it.

`session` is `{ tool, id, folder }`, where `tool` is `claude` or `codex`. A report or claim from an agent's own shell fills it from `CLAUDE_CODE_SESSION_ID` or `CODEX_THREAD_ID`. `hws todo send` uses the registered identity and stores the foreground tool and PID as `recipient`. A reporting Codex worker can also register its own thread ID against the foreground PID. Folder and time matching remains a fallback for passive Codex discovery only. A return to To do clears the runner and run metadata. `replies` lists each `{ question, answer, at }` from `hws todo reply`, and the dialog shows them after the update. `hws todo claim` and `next` clear `note`. `hws orchestrator start`, and `hws board add` from an agent, return the window to where it was. `report` holds what happened, up to 8000 characters. `hws todo list` leaves out `report` and `reportFrom` for a caller with `$HC_TERMINAL_ID` set unless it passes `--reports`.

A card added with `$HC_TERMINAL_ID` set is an agent's. It records `addedBy` as that terminal and starts unassigned, or mine when it passes `--owner mine`, so an orchestrator takes it only after you press Allow. `--owner agent` from an agent fails.

A card has one `owner`. `mine` is yours to track, and agents only read it. A call with `$HC_TERMINAL_ID` set that would change a mine card fails. `unassigned` is the default for every new card. `agent` cards are the only ones `next` and `claim` take. The to-do dialog sets `shared("hws.todos.changed")` after a change, and the board reloads on it.

Items written before these fields existed read `worktree` as false, `note` and `report` as empty, `replies` as empty, and `addedBy`, `reportFrom` and `session` as null. An item from before `owner` converts on read. A held item with `addedBy` becomes unassigned, a held item without it becomes mine, and any other becomes agent.

Every agent in a workspace can use the list. The session-start hook tells each Claude session in a workspace that it exists, and the `herdr-workspace` skill explains it.

### Orchestrator

Orchestration is a way of operating on the list, and is off until you start it. An orchestrator is an ordinary Claude session in a visible tab. It reads the board, decides what can run in parallel and starts workers. Nothing runs in the background.

| Command | Does |
|---|---|
| `hws orchestrator start --space S --folder F` | With none live, runs the orchestrator with the Models setting. opens an Orchestrator tab running `claude` with a first prompt that loads the `orchestrate` skill, and records its terminal. With one live, pastes a note into it to read the task list again. The first prompt ends with `Your task list is in space S.` |
| `hws orchestrator stop [--space S]` | Ends the orchestrator and its workers. A card still in `doing` whose worker has ended returns to To do, unassigned, with the note `Stopped before finishing` |
| `hws orchestrator status [--space S]` | Prints `{ terminal, live }` or null |

- The skill is `plugin/skills/orchestrate/SKILL.md`.
- The orchestrator chooses parallel or sequential from the files each card touches and the open decisions cards share.
- The orchestrator writes one run packet of workspace instructions, shared facts, file paths, output format and boundaries, and every worker in the run gets it.
- It uses a worktree only when a card has `worktree` set or the person asks. Otherwise every worker runs in the same folder and owns a separate set of files.
- Workers are `hc run --bg` children labelled `hws.todo=<id>`, so they show under the orchestrator in Agents and report to it when they end.
- Only a card owned by agent is taken.

A surface runs on this computer. The `+` menu is hidden for a remote agent, and `hws surface open` refuses a terminal whose address has a machine prefix.

## Claude Code plugin

`plugin/` holds the hooks and skills. Claude Code finds each skill at `plugin/skills/<name>/SKILL.md`, so no manifest lists them. Bump `version` in `plugin/.claude-plugin/plugin.json` when a hook or skill changes, so installs pick it up.

| Skill | Loaded | Does |
|---|---|---|
| `herdr-workspace` | When the person mentions a workspace, the task list, where files land, a surface, or looking over a page | Explains the manifest, places, the task list, `hws review` and surfaces. Says a requested document is a file in the `artifacts` place, and how to recall earlier sessions with `hws session search` and `hws session read`. Allows one dated line with a cite under Decisions in force in the current note |
| `orchestrate` | By the first prompt of `hws orchestrator start` | Runs the board |
| `sketch-board` | When the person asks for a diagram, a flowchart or a drawing on a whiteboard or canvas, or asks to draw on or read a sketch | Drives a board surface with `hws surface cli --type board` |
| `wireframe` | When the person wants a UI wireframe or mockup | Renders the wireframe DSL to SVG with `plugin/bin/wireframe-render.mjs`, and shows it through `hws review` on request |
| `outline-first` | When the person asks to outline a document or page before writing it | Creates the outline with `hws outline new`, opens it with `hws review` and edits it with `hws surface cli --type page -- outline` |
| `behavior-review` | When the person asks for behavior rules or acceptance criteria beside an HTML prototype | Edits rules with `hws surface cli --type page -- behavior` on a prototype open in `hws review` |
| `feedback-items` | When the person hands over feedback, transcripts or review notes about an output | Keeps items in `<output>.feedback.md` with `hws surface cli --type page -- feedback` |
| `tidy` | By the first prompt of `hws tidy start` | Reads the packet and each session with `hws session read`, writes `proposal.json` and `proposal.md` beside it, opens `proposal.md` with `hws surface open --type page --file F --terminal T` and ends the turn. On Done it runs `hws tidy apply --file proposal.json`, with `--skip` for parts the person turned down |

### Session start

`plugin/hooks/session-start.sh` runs on `SessionStart` when `HC_TERMINAL_ID` is set. It exits 0 on every path and prints nothing when a step fails.

In a kept workspace the hook also tells the session to use the `herdr-workspaces:tidy` skill for any update to the current note, how to recall an earlier session and where a decision goes, lists up to 12 live artifacts and counts the existing work `hws artifact scan` finds untracked. The table under step 3 lists every paragraph.

`plugin/hooks/guard-note.sh` runs on `PreToolUse` for `Write`. It denies a write to the current note when `hws` owns that place and tells the agent to run a tidy pass. `Edit` stays allowed so an agent can add one dated decision line. It exits 0 on every path, so a failed lookup allows the write.

`plugin/hooks/output-touch.sh` runs on `PostToolUse` for `Write`, `Edit`, `MultiEdit` and `NotebookEdit`, only in a Herdr app terminal, the same check `ask-hook.sh` makes. It prints nothing and exits 0 on every path. It is `async` in `hooks.json`, so Claude does not wait for it.

| Step | |
|---|---|
| Extension | The script reads stdin and stops unless the payload has a `file_path` or `notebook_path` that ends in a document extension, so a code edit starts no `node`. The extensions are the keys of `KIND_BY_EXTENSION` in `core/commands/outputs.js`, and a plugin test keeps them equal |
| Path | `tool_input.file_path`, else `tool_input.notebook_path`. A path outside the payload's `cwd`, or under `.claude/`, `.feedback/` or `node_modules/` inside it, stops here, so it starts no `hws` |
| Failure | A `tool_response` that is a string, or holds `error`, `is_error: true` or `success: false`, records nothing |
| Origin | `created` when Write's `tool_response.type` is `create`, or when Write's `originalFile` is under half the length of its `content`. Every other write is `edited` |
| Call | `hws output touch --path P --origin O`, run in the payload's `cwd` with `CLAUDE_CODE_SESSION_ID` set to its `session_id`. It gets 3 seconds and stdin gets 1, under the 5 second `timeout` in `hooks.json` |

1. Runs `hws register --terminal T --session S --folder F --json` and `hws current --line` in parallel. F is the hook's `cwd`, so Outputs finds the session's outputs file.
2. When the line is non-empty, runs `hws tidy status --json`, `hws artifact scan --json` and `hws decision list --json` in parallel. On `source: compact` it skips the artifact scan and points to `hws context` and `hws artifact scan`. It reads `places`, `tidiedAt` and `line` from the status, and never calls `hws place`, because that creates folders and a session start must not write to the person's folder.
3. Prints `additionalContext`. The first paragraph holds the line, the places sentence built from `places`, and `line`, joined by spaces, each left out when empty. The paragraphs in the table below follow in that order, each after a blank line.

| Paragraph | Printed | Says |
|---|---|---|
| Current note | In a kept workspace whose note is written | The note's text, after a sentence that tells the agent to start from it. The hook reads the file itself. The note takes what the other paragraphs leave of 9,500 characters, up to 4,000, cut at a line, and a last sentence names the file when it is cut. With under 400 characters left, one sentence tells the agent to read the file |
| Later decisions | In a kept workspace with a decision in force that the note may not list | Up to ten decisions in force, newest first, each as `D-NNN · date · title`. With a tidied note, only the ones decided on or after the day of `tidiedAt`. With no tidied note, all of them |
| Terminal | In a Herdr app terminal | This terminal's address T, and that the pane header shows it. An address the person names, such as `t7` or `machine/t7`, goes straight to `hc read`, `hc send` or `--terminal`, `hc ls` lists every live terminal, and a tab name is not an address. It points to `hc --skill` and rules out the Herdr TUI's `herdr` command, `HERDR_ENV` and pane ids |
| Note rule | In a kept workspace | Load the `herdr-workspaces:tidy` skill to update the current note or to catch up, and never rewrite the note |
| Recall | In a kept workspace | Run `hws session search WORDS`, then `hws session read SESSION --turns N`, to recall what an earlier session said. `hws agents` lists the sessions. Never parse a transcript file. A recall needs no tidy pass |
| Decisions | In a kept workspace whose `decisions` place `hws` writes | Offer to log a decision the person lands, and on their yes run `hws decision add --title X --why Y`. Never log an option still being weighed, and never save the decision to the agent's own memory files instead |
| Artifacts | In a kept workspace | Up to 12 live artifacts, and the count of work `hws artifact scan` finds untracked |
| Task list | In a Herdr app terminal, unless the first line of `hws current --line` says the workspace has no Tasks | `hws todo list --json`, `hws todo add`, and who owns a card |
| Review | In a Herdr app terminal in a workspace | `hws review FILE`, never `--standalone`, and a note when the person only wants to read or edit |
| Note | In every Herdr app terminal | `hws surface open --type note --file F --terminal $HC_TERMINAL_ID` for a Markdown file, never `open` or another editor, and `hws review` when the agent wants comments |
| Paste | In every Herdr app terminal | Paste-ready text goes to a Markdown file opened as a note |
| Diagram | In every Herdr app terminal | A requested diagram, flowchart or whiteboard drawing goes on a sketch through the `herdr-workspaces:sketch-board` skill, with `draw --mermaid FILE` for a flowchart or a sequence diagram. Never a Claude artifact or a web page unless the person names one, and never Mermaid in a note |
| Outputs | In every Herdr app terminal | `hws output add` for a requested doc, brief, report, spec, page or deck, and that touched documents are listed already, so the agent declares only the deliverable asked for. In a kept workspace whose `artifacts` place `hws` writes, the paragraph first says to write the document as a Markdown or HTML file in that place, which it names, even when a document connector such as Claude Docs or Google Docs is available, to make a web document only when the person names one, and that declaring it tracks it in the workspace |
| Ask | In every Herdr app terminal | `hws ask`, the question shape, and that the answers arrive as the next prompt |
| PATH | In a Herdr app terminal whose own PATH holds no `hws` | Run it as `~/.local/bin/hws`. `session-start.sh` looks before it adds `~/.local/bin` to its own PATH, and passes `HWS_ON_PATH=1` when it finds one |
| Owner | Outside a workspace, with a candidate | The sentence described below the places table |


| Places sentence | |
|---|---|
| Form | `Artifacts land in docs/, drafts in .herdr-workspace/x-1234/scratch/, the current note is docs/NEXT-STEPS.md.` |
| Paths | Relative to the hook's `cwd` when inside it, absolute otherwise. Folders end in `/` |
| Unset role | Its clause is left out. No clauses leaves out the sentence |

Outside a workspace, when `hws current --line` prints nothing, the hook runs `hws space match --json` in the second round. With a candidate it prints one sentence saying this folder belongs to the workspace NAME, this space is not part of it, and the person can add it from the Workspace panel. It names up to three candidates and tells the agent to mention it once and not act on it. No candidate or a failure prints nothing.

Each `hws` call gets 2 seconds and stdin gets 1. The two rounds give a worst case of 5 seconds, under the 6 second `timeout` in `hooks.json`.
