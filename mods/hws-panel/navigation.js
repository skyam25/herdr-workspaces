// The existing Workspaces block owns a window-local trail. No focus poller,
// kept overlay, subprocess or write to disk on each navigation.
import { agents, checking, focused, layout, nextCommand, openOverlay, panes, run, setShared, shared, spaces, terminals } from "herdr";
import { Flipped } from "./flipped.js";
import { findNode } from "./sidebar.js";

const VIEWERS = "hws-view.tabs";
const LIMIT = 50;
const priority = { blocked: 0, waiting: 1, done: 2, working: 3, idle: 4 };

export function destinations(flipped, boards) {
  const visible = agents();
  const known = new Set(visible.map(a => a.address));
  const live = panes();
  const owners = spaces();
  const focus = focused();
  const all = terminals();
  const chats = flipped.list(live, all, owners, focus).filter(a => !known.has(a.address));
  const rows = [...visible, ...chats].map(a => ({
    key: a.address, pane: a.pane, space: a.space, tab: a.tab, status: a.status,
    name: a.title || a.pane_name || a.tab_name || a.address,
    detail: [a.space_name, a.program?.name, a.flipped && "Chat", a.address].filter(Boolean).join(" · "),
  }));
  // A blocked child without its own pane needs attention at its parent.
  const byAddress = new Map(rows.map(row => [row.key, row]));
  const parents = new Map(all.filter(t => t.state === "live").map(t => [t.address, t.parent]));
  for (const t of all) {
    if (!parents.has(t.address) || !["blocked", "error"].includes(t.status?.state ?? t.status)) continue;
    let id = t.address;
    const seen = new Set();
    while (id && !seen.has(id) && !byAddress.has(id)) {
      seen.add(id);
      id = parents.get(id);
    }
    if (id && byAddress.has(id)) byAddress.get(id).status = "blocked";
  }
  for (const b of boards) {
    const pane = live.find(p => p.mod === "hws-work" && p.tab === b.tab);
    if (pane) rows.push({ ...b, pane: pane.pane });
  }
  for (const row of rows) row.current = row.pane === focus?.pane;
  return rows.sort((a, b) => (priority[a.status] ?? 4) - (priority[b.status] ?? 4));
}

export function waitingBoards(state) {
  const counts = shared("hws.tasks.waiting");
  return (state.workspaces ?? []).flatMap(w => {
    const count = counts?.[w.board?.space] ?? state.waiting[w.id];
    if (!w.board || !(count > 0)) return [];
    return [{ key: "board:" + w.id, name: w.name, detail: count + " waiting on you · Tasks",
      status: "waiting", space: w.board.space, tab: w.board.tab }];
  });
}

export function visit(row) {
  if (focused()?.space !== row.space) run("space.select", { id: row.space });
  if (focused()?.tab !== row.tab) run("tab.select", { id: row.tab });
  run("pane.focus", { pane: row.pane });
}

function location(flipped) {
  const f = focused();
  if (!f?.pane) return null;
  const tree = layout();
  const panel = findNode(tree, "panel");
  const side = panel && !panel.hidden ? findNode(panel, "panel-body")?.active : null;
  const live = panes();
  const pane = live.find(p => p.pane === f.pane);
  if (!pane) return null;
  // Keep the same read/unread semantics as the Agents rail even if a chat
  // was visited with the pointer rather than the switcher.
  if (flipped && pane.mod === "hws-chat") flipped.list(live, terminals(), spaces(), f);
  const file = pane.mod === "hws-view" ? shared(VIEWERS)?.[f.tab]?.active : null;
  const related = pane.mod === "hws-panel" ? shared("hws.related") : null;
  return { pane: f.pane, tab: f.tab, space: f.space, side: side ?? null, file: file ?? null,
    ref: related?.pane === f.pane ? related.ref : null };
}

const same = (a, b) => a?.pane === b.pane && a.tab === b.tab && a.space === b.space &&
  a.side === b.side && a.file === b.file && a.ref === b.ref;

function present(place, live) {
  if (!live.some(p => p.pane === place.pane && p.tab === place.tab)) return false;
  return !place.file || shared(VIEWERS)?.[place.tab]?.tabs?.some(t => t.path === place.file);
}

function restore(place) {
  if (focused()?.pane !== place.pane) return;
  const tree = layout();
  const body = findNode(tree, "panel-body");
  if (body && !place.side) run("layout.hide", { id: "panel" });
  else if (body?.children?.some(c => c.id === place.side)) {
    run("layout.select", { stack: "panel-body", child: place.side });
    run("layout.show", { id: "panel" });
  }
  if (place.file) {
    const viewers = shared(VIEWERS);
    const entry = viewers?.[place.tab];
    if (entry?.tabs?.some(t => t.path === place.file) && entry.active !== place.file) {
      setShared(VIEWERS, { ...viewers, [place.tab]: { ...entry, active: place.file, seq: Math.max(Date.now(), (entry.seq ?? 0) + 1) } });
    }
  }
  if (panes().some(p => p.pane === place.pane && p.mod === "hws-panel")) {
    setShared("hws.related", { pane: place.pane, ref: place.ref, at: Date.now() });
  }
}

export class Navigation {
  constructor(state, cx, openSearch) {
    this.openSearch = openSearch;
    this.state = state;
    this.flipped = new Flipped();
    this.back = [];
    this.forward = [];
    this.current = null;
    this.landing = null;
    if (checking()) return;
    cx.spawn(async cx => {
      for (;;) this.command(await nextCommand(), cx);
    });
  }

  observe() {
    const here = location(this.flipped);
    if (!here || this.landing) return;
    if (same(this.current, here)) return;
    if (this.current) {
      this.back.push(this.current);
      if (this.back.length > LIMIT) this.back.shift();
      this.forward.length = 0;
    }
    this.current = here;
  }

  command(cmd, cx) {
    if (cmd === "search") {
      const space = focused()?.space;
      return this.openSearch(this.state.workspaces?.find(w => w.spaces.includes(space)), space);
    }
    if (cmd === "back" || cmd === "forward") return this.step(cmd, cx);
    if (cmd !== "switcher" && cmd !== "attention") return;
    const boards = waitingBoards(this.state);
    const rows = destinations(this.flipped, boards);
    if (cmd === "attention") {
      const at = rows.findIndex(r => r.current);
      const first = rows.find(r => !r.current && priority[r.status] <= priority.done);
      // Walk equals in order instead of bouncing between the first two.
      const next = first && (rows.slice(at + 1).find(r => r.status === first.status) ?? first);
      if (next) return visit(next);
    }
    openOverlay({ mod: "hws-panel", kind: "dialog", modal: true, width: 540, height: 440,
      props: { view: "switcher", rows, boards } });
  }

  step(direction, cx) {
    this.observe();
    const from = this[direction];
    const to = direction === "back" ? this.forward : this.back;
    const live = panes();
    while (from.length) {
      const target = from.pop();
      if (!present(target, live) || same(this.current, target)) continue;
      if (this.current) to.push(this.current);
      this.current = this.landing = target;
      visit(target);
      // hws-tabs restores a space's own panel first. A second jump or a
      // manual focus change must win over this delayed panel restoration.
      cx.timer.after(180, cx => {
        if (this.landing !== target) return;
        restore(target);
        cx.timer.after(80, () => {
          if (this.landing !== target) return;
          this.landing = null;
          if (focused()?.pane === target.pane) this.current = location();
          else this.observe();
        });
      });
      break;
    }
  }
}
