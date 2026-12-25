// The + menu on agent panes and in the chat composer. It starts boards, notes and page
// reviews glued to an agent, lists the agent's windows, and reaches the chat's file picker,
// the Tasks tab and the right panel.
// Props: { terminal, chat?, pane?, space?, cwd?, lastReply?, boards? }. docs/CONTRACT.md lists the rows.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { window, layout, focused, panes, props, theme, closeOverlay, exec, appHome, writeTextFile, shared, setShared, run } from "herdr";
import { hws, submitDialog, problemLine } from "./hws.js";
import { openBoard } from "./board.js";

const BOARD_LIST = "hws-pane.boards";
const KINDS = { board: { name: "sketch", icon: "sketch" }, note: { name: "note", icon: "write" }, page: { name: "page", icon: "review" }, questions: { name: "questions", icon: "review" } };

const dropFromList = (id) => setShared(BOARD_LIST, (shared(BOARD_LIST) ?? []).filter((b) => b.id !== id));
const markSaved = (id) => setShared(BOARD_LIST, (shared(BOARD_LIST) ?? []).map((b) => (b.id === id ? { ...b, saved: true, expiresAt: null } : b)));

// A questions surface can't be saved.
const canSave = (board) => !board.saved && board.type !== "questions";

// One shell runs the chooser and the open, because the popup can close while the chooser has
// focus and an exec already started keeps running. Error -128 means the person cancelled.
const chooseThenRun = (types, prompt, command) => `
if [ "$(uname -s)" = Darwin ]; then
  f=$(osascript -e activate -e 'POSIX path of (choose file of type {${types}} with prompt "${prompt}")' 2>&1)
  if [ $? -ne 0 ]; then
    case "$f" in *-128*) exit 0 ;; esac
    echo "Couldn't open the file chooser." >&2
    exit 1
  fi
else
  f=$(python3 -I "${appHome()}/mods/hws-actions/pick-files.py" "${prompt}") || { echo "Couldn't open the file chooser." >&2; exit 1; }
  f=$(printf '%s\n' "$f" | head -n 1)
  [ -n "$f" ] || exit 0
fi
h="$HOME/.local/bin/hws"
[ -x "$h" ] || h=hws
exec "$h" ${command} "$@"
`;

const reviewPage = () => chooseThenRun('"html", "htm", "md"', "Review a page", 'surface open --type page --file "$f"');

function showPanel(view) {
  run("layout.select", { stack: "panel-body", child: view });
  run("layout.show", { id: "panel" });
}

export default class Actions extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.at = 0;
    this.busy = null;
    this.problem = null;
  }

  // A flipped agent has no pane, so its surface splits beside the chat.
  owner() {
    const p = props();
    return ["--terminal", p.terminal, ...(p.chat ? ["--beside-pane", p.pane, "--space", p.space] : [])];
  }

  openSurface(type, extra = []) {
    return hws(["surface", "open", "--type", type, ...extra, ...this.owner()]);
  }

  openBrowser() {
    const { terminal, chat, pane } = props();
    const tab = chat && panes().find((p) => p.pane === pane)?.tab;
    return hws(["browser", "--terminal", terminal, ...(tab ? ["--chat-tab", tab] : [])]);
  }

  async fromReply(text, type) {
    const dir = `${appHome()}/data/hws-actions`;
    await exec("mkdir", ["-p", dir]);
    const file = `${dir}/reply-${Date.now()}.md`;
    await writeTextFile(file, text, null);
    await this.openSurface(type, ["--file", file, ...(type === "page" ? ["--title", "Review reply"] : [])]);
  }

  async reviewPage() {
    const r = await exec("sh", ["-c", reviewPage(), "hws-actions", ...this.owner(), "--json"]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "Couldn't open that page.");
  }

  // The list refreshes when a terminal changes, and discarding a draft changes none.
  async discardBoard(id) {
    await hws(["surface", "discard", "--id", id]);
    dropFromList(id);
  }

  // Saving changes no terminal, so the list takes the new state at once.
  async saveBoard(id) {
    await hws(["surface", "save", "--id", id]);
    markSaved(id);
  }

  // A window in a pane leaves the list, because the list holds only windows and drafts.
  async moveIntoPane(id) {
    await hws(["surface", "pop", "--id", id, "--to", "pane"]);
    dropFromList(id);
  }

  dockRow(b, title) {
    const slot = layout()?.children?.at(-1);
    if (!b.open || window()?.platform !== "macos" || slot?.id !== "surface-dock" || slot.content?.props?.view !== "dock") return [];
    const dock = shared("hws.dock");
    if (dock && dock.id !== b.id) return [];
    const terminal = props().terminal;
    return [{ id: `dock-${b.id}`, name: `${dock ? "Undock" : "Dock"} ${title}`, icon: "pane", work: () => {
      const { space, tab } = focused();
      setShared("hws.dock", dock ? null : { id: b.id, terminal, space, tab, title, at: Date.now() });
    } }];
  }

  // An untitled window carries its type as its title. A person reads a board as a sketch.
  boardRows(boards) {
    return boards.flatMap((b, i) => {
      const type = KINDS[b.type] ? b.type : "board";
      const kind = KINDS[type];
      const title = !b.title || b.title === type ? kind.name : b.title;
      return [
        { id: `board-${b.id}`, name: `${b.open ? "Show" : "Resume"} ${title}`, icon: kind.icon, divided: i === 0, work: () => hws(["surface", "resume", "--id", b.id]) },
        ...this.dockRow(b, title),
        ...(canSave(b) ? [{ id: `save-${b.id}`, name: `Save ${title}`, icon: "save", work: () => this.saveBoard(b.id) }] : []),
        ...(b.open
          ? [{ id: `pop-${b.id}`, name: `Move ${title} into a pane`, icon: "pane", work: () => this.moveIntoPane(b.id) }]
          : [{ id: `discard-${b.id}`, name: `Discard ${title}`, icon: "close", work: () => this.discardBoard(b.id) }]),
      ];
    });
  }

  items() {
    const p = props() ?? {};

    // Tasks exists only inside a workspace, so a plain space has nothing to orchestrate.
    const inWorkspace = (shared("hws.workspace.spaces") ?? []).includes(p.space);

    return [
      { id: "sketch", name: "Sketch", icon: "sketch", work: () => this.openSurface("board") },
      { id: "write", name: "Write a note", icon: "write", work: () => this.openSurface("note") },
      ...(p.lastReply ? [
        { id: "write-reply", name: "Write a note from last reply", icon: "reply", work: () => this.fromReply(p.lastReply, "note") },
        { id: "review-reply", name: "Review last reply", icon: "review", work: () => this.fromReply(p.lastReply, "page") },
      ] : []),
      { id: "review", name: "Review a page…", icon: "review", work: () => this.reviewPage() },
      { id: "browser", name: "Open browser", icon: "browser", work: () => this.openBrowser() },
      ...(p.chat ? [{ id: "attach", name: "Attach file…", icon: "attach", work: () => setShared("hws-chat.attach", { pane: p.pane, at: Date.now() }) }] : []),
      { id: "tasks", name: "Tasks", icon: "tasks", divided: true, work: openBoard },
      { id: "outputs", name: "Outputs", icon: "outputs", work: () => showPanel("outputs") },
      ...(p.space && p.cwd && inWorkspace ? [{ id: "orchestrate", name: "Orchestrate this space", icon: "orchestrate", divided: true, work: () => hws(["orchestrator", "start", "--space", p.space, "--folder", p.cwd]) }] : []),
      ...this.boardRows(p.boards ?? []),
    ];
  }

  choose(item, cx) {
    submitDialog(this, item.id, item.work, cx);
  }

  onKey(e, cx, list) {
    if (e.key === "down") this.at = (this.at + 1) % list.length;
    else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
    else if (e.key === "enter") this.choose(list[this.at], cx);
    else if (e.key === "escape") closeOverlay(props()?.overlay);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  row(t, item, i) {
    const name = this.busy === item.id ? `${item.name.replace("…", "")}…` : item.name;
    return v_flex()
      .when(Boolean(item.divided), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
      .child(
        h_flex()
          .id(item.id)
          .h(31)
          .px(8)
          .gap(9)
          .rounded(7)
          .items_center()
          .text_color(t.foreground)
          .cursor_pointer()
          .when(i === this.at, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.choose(item, cx))
          .child(svg(`mods/hws-actions/${item.icon}.svg`).size(14).flex_none().text_color(t.muted))
          .child(div().flex_1().truncate().child(name)),
      );
  }

  render() {
    const t = theme();
    const list = this.items();
    return v_flex()
      .id("hws-actions")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKey(e, cx, list))
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(13)
      .children(list.map((item, i) => this.row(t, item, i)))
      .when(Boolean(this.problem), (el) => el.child(div().px(8).pt(5).pb(3).child(problemLine(t, this.problem))));
  }
}
