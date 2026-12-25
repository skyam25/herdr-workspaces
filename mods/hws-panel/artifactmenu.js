// The "..." menu on an artifact row. It holds every way to open it other than the companion, and how the workspace tracks it.

import { div } from "gpui-kit";
import { openOverlay, props } from "herdr";
import { hws, problemLine, submitDialog } from "./hws.js";
import { copy } from "./clipboard.js";
import { openExternally, revealLabel, revealPath } from "./cites.js";
import { popupHeight, popupMenu } from "./rowmenu.js";

const MOD = "hws-panel";
const MENU_WIDTH = 210;

// The same form `hws link` prints.
const linkFor = (path) => (/\s/.test(path) ? `@"${path}"` : `@${path}`);

function externalItem({ type, path }) {
  if (type === "board") return { id: "external", label: "Open sketch", file: `${path}/sketch.png` };
  if (/\.html?$/i.test(path)) return { id: "external", label: "Open in browser", file: path };
  return { id: "external", label: "Open in default app", file: path };
}

// Keep makes a round-trip kept work. The panel's manifest watch shows the change.
const keepItems = (artifact) => (artifact.transient ? [{ id: "keep", label: "Keep", run: () => hws(["artifact", "keep", artifact.id]) }] : []);

// A file or link stays where it is when the workspace stops tracking it. A bundle hws wrote goes to the Trash.
function trackingItems({ id, type, status }) {
  const isSuperseded = status === "superseded";
  const pointer = type === "file" || type === "link";
  return [
    { id: "status", label: isSuperseded ? "Mark current" : "Mark superseded", run: () => hws(["artifact", "set", id, "--status", isSuperseded ? "current" : "superseded"]) },
    { id: "untrack", label: pointer ? "Stop tracking" : "Move to Trash", run: () => hws(["artifact", "untrack", id]) },
  ];
}

function menuItems(artifact) {
  // Workspace artifacts have no guaranteed recipient. Keep them in a tab of their own.
  const preview = artifact.type === "link" ? /^https?:\/\//i.test(artifact.path) : artifact.type === "file" && /\.html?$/i.test(artifact.path);
  const browser = preview ? [{ id: "browser", label: "Open in Herdr Browser", run: () => hws(["browser", artifact.path, "--standalone"]) }] : [];
  if (artifact.type === "link") {
    return [
      { id: "external", label: "Open in browser", run: () => openExternally(artifact.path) },
      ...browser,
      { id: "copy", label: "Copy link", run: () => copy(artifact.path) },
      ...keepItems(artifact),
      ...trackingItems(artifact),
    ];
  }
  const external = externalItem(artifact);
  return [
    { id: external.id, label: external.label, run: () => openExternally(external.file) },
    ...browser,
    { id: "reveal", label: revealLabel(), run: () => revealPath(artifact.prompt ?? artifact.path) },
    { id: "copy", label: "Copy for Claude", run: () => copy(linkFor(artifact.prompt ?? artifact.path)) },
    ...keepItems(artifact),
    ...trackingItems(artifact),
  ];
}

export function openArtifactMenu({ id, type, path, prompt, transient, status }) {
  const artifact = { id, type, path, prompt, status: status ?? "current", ...(transient ? { transient: true } : {}) };
  openOverlay({ mod: MOD, kind: "popup", width: MENU_WIDTH, height: popupHeight(menuItems(artifact).length), props: { artifact, view: "artifact-menu" } });
}

export function renderArtifactMenu(t, view) {
  const { artifact, overlay } = props();
  // Keep the popup alive to explain a missing optional browser.
  if (view.problem) return div().size_full().bg(t.popover).p(10).child(problemLine(t, view.problem));
  const items = menuItems(artifact).map(({ id, label, run }) => id === "browser"
    ? { id, label: view.busy ? "Opening…" : label, submit: (_e, cx) => submitDialog(view, id, run, cx) }
    : { id, label, open: () => run().catch(() => {}) });
  return popupMenu(t, items, overlay);
}
