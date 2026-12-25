# Herdr Workspaces

Keep a project's terminals, agent sessions, tasks and files together in [Herdr](https://herdr.dev). Ask an agent to show you a draft, pin comments on the page, then press **Done** to send them back to the session that opened it. When you return later, the workspace keeps a current note, decisions and links to earlier sessions.

[Guide](docs/GUIDE.md) · [Command reference](docs/CONTRACT.md#cli-hws) · [Releases](https://github.com/skyam25/herdr-workspaces/releases)

## Install

Use macOS or Linux with Herdr 0.1.19 or newer, Git, Node.js 20 or newer, npm and Claude Code. Make sure `herdr-app`, `hc` and `claude` are on your PATH. CI checks installation and tests on both platforms. Drawing in a live Herdr window on Linux still needs verification.

```sh
git clone https://github.com/skyam25/herdr-workspaces.git ~/.local/share/herdr-workspaces
sh ~/.local/share/herdr-workspaces/install.sh
```

Keep the checkout in place. The installer links `~/.local/bin/hws` to it, installs the Herdr mods, Pixel and the Claude Code plugin, prepares the surface app and runs `hws doctor`. It verifies a prebuilt archive for the matching `surface/app` tree when available. Otherwise npm fetches the pinned pnpm version for a local build.

- If your shell can't find `hws`, add `~/.local/bin` to your PATH.
- If you use Codex in Herdr, run `hws codex install-hook` once per account and review the new SessionStart hook with `/hooks` in Codex. [Codex setup](docs/LINKED-WORK.md#optional-codex-registration) is optional. The standard installer leaves Codex settings alone.
- The first install switches an open Herdr window to the `hws` layout. If Herdr was closed, open it and run `herdr-app do layout.switch --name hws`. Use `--name main` to switch back. Later installs keep your choice.
- Start a new Claude Code session or run `/reload-plugins` in an existing one. Herdr loads the layout and mods without a restart.

## Try a workspace

1. Click **+** beside **Workspaces** and choose **New workspace…**. Pick an existing project folder under **Claude runs in**. Leave **Workspace files in** blank to keep workspace files under `.herdr-workspace/`, or choose a separate existing folder.
2. Start Claude Code in the new space and run `/workspace` to see its context. Switch between **Chat** and **Terminal** in the pane header. That switch also works with Codex, Antigravity CLI, Pi and OpenCode. [Right-click a message to copy a link](docs/GUIDE.md#chat-and-links). The session hook and bundled skills come from Claude Code.
3. Ask the agent to draft a Markdown file and open it with `hws review`. Pin a comment and press **Done**. If the original session can no longer be verified, use **Copy link** or **Open terminal** to pass on the work.
4. Open **Workspace** to see the agent log, notes and artifacts. Choose **Add tasks** for a shared task board. Use **Tidy** to review a proposed update to the current note and decision log.

To start from an existing space, right-click its row and choose **Move to workspace…**. For a quick experiment, choose **Throwaway** in the launcher. **Find past work…** brings back archived workspaces and recently closed throwaways.

Add `[topic:guest-checkout]` to task notes to connect work across agents. Open **Workspace → Related work** to follow links to decisions, files and sessions. See the [worked example](docs/LINKED-WORK.md).

## Read, review and keep work

| Goal | How |
|---|---|
| Open a local web page on Mac | ⌘-click a path like `./preview.html` in a Herdr terminal. It opens in your default app for HTML files. |
| Read files side by side with a terminal | Run `hws view README.md package.json` from this checkout in Herdr. Viewer opens both files in tabs. You can also Cmd-click a Markdown or code path in a terminal. |
| Review HTML | `hws view page.html` opens an interactive page. Use `hws view --raw page.html` to inspect its source in Viewer. |
| Preview a dev server | With the [optional browser](docs/GUIDE.md#optional-browser), run `hws browser localhost:3000` or choose **Open browser** in an agent’s **+** menu. |
| Comment on a draft or edit it | In **Outputs**, click a Markdown file to read it. Choose **Review** for comments or **Open as note** to edit. |
| Sketch or take notes | Use the agent pane's **+** menu to send the result back to that agent. The launcher's **New sketch** and **New note** open standalone. |
| Pick up an earlier session | Choose **Search workspace…** in Workspace or use `hws search WORDS` to find Claude and Codex conversations, tasks, decisions and artifacts. |

Sketches, notes, reviews and questions open in windows by default. On macOS they share one **Herdr Surfaces** entry in the Dock and Cmd-Tab. Use App Exposé to see the individual windows. Each keeps its own draft and recipient. **Pop in** moves a surface beside its terminal or chat. **Pop out** returns it to a window.

On macOS, try [docking a surface](docs/GUIDE.md#dock-a-surface-on-macos) from the agent’s **+** menu. Choose **Dock** next to an open surface to keep it on the right while you work with that agent. **Undock** restores its previous window size and position.

Use **Save** on a sketch, note or review before pressing **Done**, or choose **Keep** on a delivered artifact to retain it. By default, eligible unsaved drafts and temporary deliveries go to the Trash seven days after pruning first finds them without a live owner. See [what expires](docs/CONTRACT.md#lifetime) and [how throwaways differ](docs/CONTRACT.md#temporary-throwaways).

## Update and troubleshoot

Run `hws update` with the installation checkout clean and on `main`. It pulls with fast-forward only and reinstalls components when needed. Run `hws doctor` to check the install, versions and layout. Delivery failures are logged in `~/.local/state/herdr-workspaces/delivery.log` by default.

- [Suggested key bindings](mods/keys.example.json) go in `~/.config/herdr-app/keys.json`.
- [Moving off Agent Brief](docs/GUIDE.md#moving-off-agent-brief) starts with the read-only `hws migrate agent-brief` report.
- [Development and tests](CLAUDE.md#commands) covers the CLI, plugin, mods, surface app and terminal driver.

## License

[MIT](LICENSE). See [third-party notices](mods/NOTICE.md) for the imported mods and their licenses.
