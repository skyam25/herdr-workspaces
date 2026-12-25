import assert from "node:assert/strict";
import test from "node:test";
import { hwsCalls, mount, setup } from "./harness.mjs";
import { backlogRow } from "../hws-panel/context.js";

const p = { overlay: "o1", name: "Launch", workspace: "spc1", space: "spc1", folder: "/launch", files: ["/work"], history: [] };
const commands = H => hwsCalls(H).map(c => c.args);

test("file, history and startup changes save independently in one visit", async () => {
  const reply = { workspace: p.workspace, files: ["/work"], history: ["/launch"], startup: false };
  const H = setup({ hws: { connect: reply } });
  const m = await mount("hws-panel", { ...p, view: "connections" });
  assert.deepEqual(commands(H), []);
  await m.click("history");
  assert.match(m.text(), /Files · On.*Codex history · Off.*Files · Off.*Codex history · On/);
  assert.equal(m.view.values.folder, "");
  assert.equal(m.clickable("history"), false);
  H.hws.connect = { ...reply, files: ["/work", "/launch"] };
  await m.click("files-1");
  H.hws.connect = { ...reply, files: ["/launch"] };
  await m.click("files-0");
  H.hws.connect = { ...reply, files: ["/launch"], startup: true };
  await m.click("startup");
  assert.match(m.text(), /Files · Off.*Files · On.*Share brief at startup · On/);
  assert.deepEqual(commands(H), [
    ["--folder", "/launch", "--history", "on"], ["--folder", "/launch", "--files", "on"],
    ["--folder", "/work", "--files", "off"], ["--startup", "on"],
  ].map(args => ["connect", "--workspace", p.workspace, ...args, "--json"]));
  assert.deepEqual(H.closed, []);
  await m.click("cancel");
  assert.deepEqual(H.closed, ["o1"]);
});

test("a connected project is not offered twice and a failed change leaves its last known state", async () => {
  const H = setup({ hws: { connect: { fail: "Folder missing" } } });
  const m = await mount("hws-panel", { ...p, folder: "/work", view: "connections" });
  assert.equal(m.view.values.folder, "");
  await m.click("files-0");
  assert.match(m.text(), /Files · On.*Folder missing/);
  assert.deepEqual(H.closed, []);
});

test("catch-up keeps engine models separate and sends focus only on launch", async () => {
  for (const save of [true, false]) {
    const H = setup({ hws: { "catch-up": {} } });
    const m = await mount("hws-panel", { ...p, view: "catch-up", settings: { models: { pi: "pi-model" } } });
    assert.match(m.text(), /Brief only/);
    m.view.inputs.focus.type("Saturday", m.cx);
    assert.equal(m.has("tool-pi"), false);
    await m.click("customize");
    await m.click("tool-pi");
    await m.click("mode-review");
    assert.deepEqual(commands(H), []);
    assert.match(m.text(), /Pi · pi-model.*Start review/);
    await m.click(save ? "save-default" : "start-review");
    if (save) {
      assert.deepEqual(H.closed, []);
      assert.match(m.text(), /Defaults saved/);
      assert.equal(m.view.values.focus, "Saturday");
    }
    assert.deepEqual(commands(H), [["catch-up", "--workspace", p.workspace, "--tool", "pi", "--mode", "review",
      "--model", "pi-model", ...(save ? ["--save"] : ["--open", "--space", p.space, "--focus", "Saturday"]), "--json"]]);
  }
});

test("a context switch prevents launch and historical links never resume a terminal", async () => {
  const H = setup();
  const m = await mount("hws-panel", { ...p, view: "catch-up" });
  H.focused.space = "other";
  await m.click("start-review");
  assert.match(m.text(), /active space changed/);
  assert.deepEqual(commands(H), []);
  assert.deepEqual(H.closed, []);
  const { cite } = backlogRow({ kind: "session", source: "history", tool: "codex", id: "historical" });
  m.view.citeAction(cite, { id: p.workspace }, m.cx);
  await m.settle();
  assert.deepEqual(commands(H)[0].slice(0, 3), ["session", "read", "historical"]);
  assert.equal(commands(H).length, 1);
});

test("opening a suggested workspace skips the board and keeps the current space independent", async () => {
  const candidate = { id: "work", name: "Launch", spaces: ["board", "project"], board: { space: "board" } };
  const H = setup({ hws: { list: [candidate], "space match": { candidates: [candidate] } },
    spaces: ["spc1", "board", "project"].map(id => ({ id, name: id, tabs: [] })) });
  const m = await mount("hws-panel", {});
  assert.match(m.text(), /Launch.*Open.*Add this space/);
  assert.equal(m.text().split("Launch").length, 2);
  await m.click("open-work");
  assert.deepEqual(H.runs, [{ name: "space.select", args: { id: "project" } }]);
  assert.ok(commands(H).every(args => args[0] === "list" || args[1] === "match"));
});

test("preview puts changed inputs and cited suggestions before excerpts and leaves private URLs out", async () => {
  const { evidenceLines } = await import("../hws-panel/project.js");
  const text = evidenceLines({
    history: { represented: 1, threads: 3, warnings: [], excerpts: [{ role: "user", session: "draft", turn: 5, text: "Early" }] },
    warnings: [], decisions: [], cards: [], duplicates: [],
    sources: [{ category: "Deck", path: "slide", affected: true, reviewInputs: [{ path: "PRD" }] }],
    suggestions: [{ text: "Limit 28", path: "meeting-185", line: 3 }],
    links: [{ id: "A", shared: true, title: "Runbook", url: "https://secret" }],
  }).join(" ");
  assert.match(text, /1 of 3.*slide\s+Changed · PRD.*Unconfirmed suggestions.*Limit 28 · meeting-185 line 3.*unverified.*Runbook.*draft · turn 5/);
  assert.doesNotMatch(text, /secret/);
});

test("saving settings keeps one-time focus and starts nothing until the briefing action", async () => {
  const H = setup({ hws: { "catch-up": {} } });
  const m = await mount("hws-panel", { ...p, view: "catch-up" });
  m.view.inputs.focus.type("Privacy", m.cx);
  await m.key("tab");
  assert.equal(H.focusCalls.at(-1), "Optional topic for this session");
  await m.click("customize");
  await m.click("tool-opencode");
  await m.click("save-default");
  assert.equal(commands(H).length, 1);
  assert.equal(commands(H)[0].includes("--open"), false);
  assert.equal(commands(H)[0].includes("--focus"), false);
  await m.click("customize");
  assert.match(m.text(), /OpenCode.*provider may receive.*Start briefing/);
  assert.equal(m.has("tool-pi"), false);
  await m.click("start-review");
  assert.deepEqual(commands(H)[1], ["catch-up", "--workspace", p.workspace, "--tool", "opencode", "--mode", "brief",
    "--open", "--space", p.space, "--focus", "Privacy", "--json"]);
  assert.deepEqual(H.closed, ["o1"]);
});
