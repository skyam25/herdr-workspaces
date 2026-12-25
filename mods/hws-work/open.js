// Opens outputs and agent sessions. A page stays tied to its agent, local files open in Viewer,
// and URLs open in the browser. An output's row actions also open Markdown as a note.

import { checking, exec, home, panes, run, spaces, terminals, window } from "herdr";
import { locateTerminal, opensAsPage, outputTarget, surfaceArgs } from "./data.js";

let found = null;

async function runHws(args) {
  // hws prunes as it runs, so `herdr-app check` never starts it.
  if (checking()) throw new Error("hws does not run during a check.");
  for (const bin of found ? [found] : [`${home()}/.local/bin/hws`, "hws"]) {
    try {
      const r = await exec(bin, [...args, "--json"]);

      // The `hws` script starts through `env`, which exits 126 or 127 when node is missing.
      if (r.code !== 126 && r.code !== 127) {
        found = bin;
        return r;
      }
    } catch {
      // Exec rejects when the program is missing, so the next candidate gets a turn.
    }
  }
  throw new Error("Could not run hws. Expected it at ~/.local/bin/hws or on PATH.");
}

function hwsError(r) {
  try {
    return JSON.parse(r.stdout).error ?? null;
  } catch {
    return r.stderr.trim().split("\n")[0] || null;
  }
}

// Resolves with the parsed output of `hws <args> --json` and throws hws's own message on failure.
export async function hws(args) {
  const r = await runHws(args);
  if (r.code !== 0) throw new Error(hwsError(r) || `hws ${args.slice(0, 2).join(" ")} failed.`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

// A surface opens in its agent's tab, so that tab must be showing to see it.
function showPane(tab, pane) {
  const owner = spaces().find((s) => s.tabs.some((x) => x.id === tab));
  if (owner && !owner.active) run("space.select", { id: owner.id });
  const active = (owner ?? spaces().find((s) => s.active))?.tabs.find((x) => x.active)?.id;
  if (tab && tab !== active) run("tab.select", { id: tab });
  if (pane) run("pane.focus", { pane });
}

// Selects the agent's tab when another is active, then focuses its terminal or chat pane.
export function focusAgent(agent) {
  showPane(agent.tab, agent.chatPane);
  if (!agent.chatPane) run("pane.focus", { terminal: agent.address });
}

// A worker has no pane until one is opened, so peek stands in for focus.
export function openSession(address) {
  const seat = locateTerminal({ panes: panes(), terminals: terminals() }, address);
  if (seat) focusAgent({ address, ...seat });
  else run("terminal.peek", { terminal: address });
}

// Check ownership on every open. A pane can outlive its original agent.
async function openDocument(agent, target, type) {
  const result = await hws(surfaceArgs(agent, target, type));
  if (result?.warning) throw new Error(result.warning);
  if (result?.pane) {
    const pane = panes().find((p) => p.pane === result.pane);
    showPane(pane?.tab ?? agent.tab, result.pane);
  }
}

const isUrl = (ref) => /^[a-z][a-z0-9+.-]*:/i.test(ref);

// Throws with a message to show when the output does not open.
export async function openOutput(agent, folder, ref, action = "open") {
  const target = outputTarget(ref, folder);
  if (action === "browser") {
    const result = await hws(["browser", target, "--terminal", agent.address, ...(agent.chatPane ? ["--chat-tab", agent.tab] : [])]);
    showPane(result.tab, result.pane);
    return;
  }
  if (opensAsPage(ref) && (action === "review" || /\.html?$/i.test(ref))) return openDocument(agent, target, "page");
  if (isUrl(ref)) {
    const r = await exec(window()?.platform === "linux" ? "xdg-open" : "open", [target]);
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `Could not open ${ref}`);
    return;
  }
  const args = ["view", ...(agent?.address ? ["--terminal", agent.address] : []), target];
  const r = await runHws(args);
  if (r.code !== 0) throw new Error(hwsError(r) || `Could not open ${ref}`);
}

// Throws with a message to show when the note does not open.
export async function openNote(agent, folder, ref) {
  return openDocument(agent, outputTarget(ref, folder), "note");
}
