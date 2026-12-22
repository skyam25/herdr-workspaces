// Herdr terminal link handler for hws-view.
// On macOS, Cmd-clicking HTML uses the system HTML app. Explicit reviews stay in Herdr.
// Cmd-clicking an image, Markdown, PDF, Office doc or text/code file opens it in a reusable
// tabbed hws-view pane beside the clicked terminal.

import { exec, focused, notify, panes, run, setShared, shared, window as win } from "herdr";
import { SHARED_TABS, fileName, kindOf, mergeTabs } from "./files.js";
import { openPageSurface } from "./open.js";

function publishTabs(tab, path, line, terminal, reuse) {
  const all = shared(SHARED_TABS);
  const map = all && typeof all === "object" && !Array.isArray(all) ? all : {};
  const prior = reuse ? map[tab]?.tabs ?? [] : [];
  const next = mergeTabs(prior, [path], path, line, terminal);
  const entry = { ...next, seq: Math.max(Date.now(), (map[tab]?.seq ?? 0) + 1) };
  setShared(SHARED_TABS, { ...map, [tab]: entry });
  return entry;
}

export async function handleLink(click) {
  const link = click?.link;
  const source = click?.source ?? {};
  if (link?.kind !== "file" || !link.path || source.machine) return "pass";

  const path = link.path;
  const line = link.line ?? null;

  const terminal = source.terminal ?? null;
  if (kindOf(path) === "html") {
    try {
      if (win()?.platform === "macos") {
        // Only pass Herdr's resolved local path, never the terminal text or OSC 8 URI.
        if (!path.startsWith("/")) return "pass";
        const result = await exec("/usr/bin/open", [path]);
        if (result.code !== 0) throw new Error(result.stderr.trim() || "macOS could not open the page.");
      } else {
        await openPageSurface(path, { terminal, space: source.space ?? null });
      }
      return "handled";
    } catch (error) {
      const message = String(error?.message ?? error ?? "");
      if (/no file at/i.test(message)) return "pass";
      notify({ title: `Couldn't open ${fileName(path)}`, body: message, level: "error" });
      return "handled";
    }
  }

  const tab = source.tab ?? focused()?.tab ?? "default";
  const existing = panes().find((p) => p.mod === "hws-view" && p.tab === tab);
  publishTabs(tab, path, line, terminal, Boolean(existing));

  if (existing) {
    run("pane.focus", { pane: existing.pane });
    return "handled";
  }

  const viewerProps = { tab, files: [path], terminal, ...(line ? { line } : {}) };
  if (source.pane) {
    run("pane.split", { direction: "right", pane: source.pane, mod: "hws-view", props: viewerProps });
  } else {
    run("tab.new", { name: fileName(path), ...(source.space ? { space: source.space } : {}), mod: "hws-view", props: viewerProps });
  }
  return "handled";
}
