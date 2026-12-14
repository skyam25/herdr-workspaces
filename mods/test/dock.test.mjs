import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { setup, mount, hwsCalls } from "./harness.mjs";
import { SurfaceDock, dockView } from "../hws-panel/dock.js";

const layout = () => JSON.parse(readFileSync(new URL("../layouts/hws.json", import.meta.url)));
const owner = { terminal: "t1", overlay: "menu", boards: [{ id: "s1", type: "board", open: true }] };
const expected = JSON.stringify({ id: "s1", terminal: "t1", state: "ready", token: "abc" });
const request = () => ({ id: "s1", space: "spc1", tab: "tb1", terminal: "t1", at: Date.now() });
function fixture() {
  const H = setup({
    layout: layout(), sharedValues: {}, sharedSets: [], notices: [], writes: [],
    window: { platform: "macos", visible: true, active: true, titlebar: "none" },
    terminals: [{ address: "t1", state: "live" }, { address: "t90", state: "live" }],
    hws: { "surface dock": { path: "/mock/dock.json", expected, pid: 123, host: "t90" } },
    other: () => ({ code: 0, stdout: JSON.stringify({ tab: "tb1", space: "spc1", overlays: H.covers ?? [] }) }),
  });
  globalThis.window = { viewport_size: () => ({ width: 1500, height: 900 }) };
  return H;
}

test("Dock is opt-in for open windows in the macOS layout and offers an exit", async () => {
  const H = fixture();
  const menu = await mount("hws-actions", owner);
  assert.match(menu.text(), /Dock sketch/);
  await menu.click("dock-s1");
  const [{ key, value }] = H.sharedSets;
  assert.equal(key, "hws.dock");
  assert.deepEqual(value, { ...request(), at: value.at, title: "sketch" });
  H.sharedValues[key] = value;
  assert.match(menu.text(), /Undock sketch/);
  const slot = await mount("hws-panel", { view: "dock" });
  await slot.click("undock");
  assert.deepEqual(H.sharedSets.at(-1), { key, value: null });
  H.window.platform = "linux";
  assert.equal((await mount("hws-actions", owner)).has("dock-s1"), false);
  H.window.platform = "macos";
  H.layout.children.pop();
  assert.equal((await mount("hws-actions", owner)).has("dock-s1"), false);
  assert.deepEqual(hwsCalls(H), []);
});

test("slot follows the agent across Chat, hides for overlays and other tabs, and releases on session change", async () => {
  const H = fixture();
  H.sharedValues["hws.dock"] = request();
  const dock = new SurfaceDock();
  const slot = H.layout.children.at(-1);
  dock.observe({ timer: { every: () => ({ cancel() {} }) } });
  const last = () => JSON.parse(H.writes.at(-1).text);
  await dock.tick();
  assert.equal(H.writes[0].expected, expected);
  assert.equal(last().frame, null);
  assert.deepEqual(H.runs.at(-1), { name: "layout.show", args: { id: "surface-dock" } });
  slot.hidden = false;
  dockView({}).node.handlers.on_size_change({ width: 510, height: 900 });
  await dock.tick();
  const frame = { width: 1500, height: 900, slot: 510, header: 42 };
  assert.deepEqual(last().frame, frame);
  assert.equal(H.writes.at(-1).expected, H.writes[0].text);
  H.covers = ["palette"];
  dock.inspected = 0;
  await dock.tick();
  assert.equal(last().frame, null);
  H.covers = [];
  H.focused.tab = "tb2";
  await dock.tick();
  assert.equal(H.runs.at(-1).name, "layout.hide");
  H.focused.tab = "tb1";
  H.panes[0] = { pane: "p1", tab: "tb1", mod: "hws-chat" };
  H.terminals[0].labels = { "herdr.chat": "p1" };
  await dock.tick();
  assert.deepEqual(last().frame, frame);
  H.terminals[0].foreground = { pid: 456 };
  await dock.tick();
  assert.equal(last().state, "release");
  assert.equal(H.sharedSets.at(-1).value, null);
  assert.match(H.notices.at(-1).body, /session ended/);
});

test("a check, stale request or unverified owner cannot command a surface", async () => {
  const H = fixture();
  H.sharedValues["hws.dock"] = request();
  H.checking = true;
  const dock = new SurfaceDock();
  dock.observe({});
  assert.equal(dock.timer, undefined);
  H.checking = false;
  dock.observe({ timer: { every: () => ({ cancel() {} }) } });
  H.sharedValues["hws.dock"].at -= 20000;
  await dock.tick();
  assert.deepEqual(hwsCalls(H), []);
  H.sharedValues["hws.dock"] = request();
  H.hws["surface dock"] = { fail: "Wrong recipient" };
  await dock.tick();
  assert.match(H.notices.at(-1).body, /Wrong recipient/);
  assert.deepEqual(H.writes, []);
});
