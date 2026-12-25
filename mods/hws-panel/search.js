import { focused, openOverlay, run, spaces } from "herdr";
import { initPicker } from "./picker.js";
import { hws, message, submitDialog } from "./hws.js";
import { openCite } from "./cites.js";

export function openSearch(workspace, space) {
  openOverlay({ mod: "hws-panel", kind: "dialog", modal: true, width: 620, height: 560,
    props: { view: "search", members: workspace?.spaces, workspace: workspace?.id, name: workspace?.name, space } });
}

const labels = { space: "Space", decision: "Decision", card: "Task", artifact: "Artifact", session: "Conversation" };

function result(item) {
  const { kind, id, turn, tool, related } = item;
  const label = tool === "codex" ? "Codex" : tool === "claude" ? "Claude" : labels[kind];
  return { ...item, name: item.title, label: item.readOnly ? label + " · History" + (turn ? " · " + turn : "") : turn ? label + " · " + turn : label,
    key: [kind, tool, id, turn].join("-"), detail: item.detail || id,
    preview: [item.preview || item.detail, related?.length && "Related work · " + related.join(" · ")].filter(Boolean).join("\n") };
}

export function initSearch(view, cx, p) {
  let request = 0;
  const select = (row, cx) => {
    if (row.kind === "decision" || row.readOnly) {
      view.detail = row.readOnly ? { ...row, detail: row.preview || row.detail } : row;
      cx.notify();
      return;
    }
    submitDialog(view, row.key, async () => {
      const workspace = (await hws(["list"])).find(w => w.id === p.workspace && w.spaces.includes(p.space));
      if (!workspace || focused()?.space !== p.space) throw new Error("The workspace changed. Search again.");
      if (row.kind === "space") {
        if (!workspace.spaces.includes(row.id) || !spaces().some(s => s.id === row.id)) throw new Error("That space has closed.");
        run("space.select", { id: row.id });
        return;
      }
      await openCite({ kind: row.kind, value: row.id, tool: row.tool }, { workspace, space: p.space, target: null });
    }, cx);
  };
  // Keep at most one CLI transcript scan running per dialog. Replace any
  // pending query as the person types and ignore the old result.
  let scanning = false;
  let pending = null;
  const drain = async cx => {
    if (scanning) return;
    scanning = true;
    try {
      while (pending) {
        const { id, query } = pending;
        pending = null;
        try {
          const answer = await hws(["search", "--workspace", p.workspace, "--", query]);
          if (id !== request) continue;
          if (answer?.workspace !== p.workspace || !Array.isArray(answer.items)) throw new Error("Search returned an incomplete result.");
          const members = spaces().filter(s => p.members?.includes(s.id) && (s.name || s.id).toLowerCase().includes(query.toLowerCase()));
          view.rows = [...members.map(s => result({ kind: "space", id: s.id, title: s.name || s.id, detail: s.folder })), ...answer.items.map(result)];
        } catch (e) {
          if (id === request) view.problem = message(e);
        }
        if (id === request) { view.loading = false; cx.notify(); }
      }
    } finally { scanning = false; }
  };
  const search = (query, cx) => {
    const id = ++request;
    view.rows = [];
    view.detail = null;
    if (!p.workspace) { view.problem = "Open a workspace to search its history."; return; }
    view.loading = true;
    pending = null;
    view.delay?.cancel();
    view.delay = cx.timer.after(query ? 280 : 0, cx => {
      pending = { id, query };
      cx.spawn(drain);
    });
  };
  initPicker(view, cx, p.name ? "Search · " + p.name : "Search workspace", "Conversations, tasks, decisions and artifacts", select, search);
}
