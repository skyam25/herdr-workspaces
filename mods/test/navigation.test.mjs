import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { setup, mount, settle } from "./harness.mjs";
import { Navigation } from "../hws-panel/navigation.js";
globalThis.localStorage = { getItem: () => null, setItem() {} };

function world() {
  const H = setup({
    spaces: [{id:"s", name:"Web", tabs:[{id:"a"},{id:"b"},{id:"c"}]}],
    focused: {space:"s", tab:"a", pane:"p1"},
    panes: [{pane:"p1", tab:"a", terminal:"t1"}, {pane:"p2", tab:"b", mod:"hws-chat"}, {pane:"p3", tab:"c", mod:"hws-work"}],
    agents: [{address:"t1", pane:"p1", tab:"a", space:"s", title:"Review login", status:"done"}],
    terminals: [{address:"t2", state:"live", labels:{"herdr.chat":"p2"}, status:"blocked", title:"Fix signup"}],
    hws: {list:[]}, sharedValues: {}, sharedSets: [],
    layout: {id:"panel", hidden:false, children:[{id:"panel-body", active:"outputs", children:[{id:"outputs"},{id:"files"}]}]},
  });
  return H;
}
const state = {workspaces:[{id:"w",name:"Project",board:{space:"s",tab:"c"}}], waiting:{w:2}};
const fresh = () => new Navigation(state, {spawn() {}});
const cx = {timer:{after(ms, fn){ fn(cx); }}};

test("the Workspaces block hears palette commands and jumps to a blocked chat", async () => {
  const H = world();
  let command;
  H.nextCommand = () => new Promise(resolve => { command = resolve; });
  const block = await mount("hws-panel",{view:"sidebar"});
  block.render();
  command("attention");
  await settle();
  assert.deepEqual(H.runs.at(-1), {name:"pane.focus", args:{pane:"p2"}});
  assert.equal(H.overlays.length, 0);
});

test("switcher filters by space and title, wraps and revalidates before opening", async () => {
  const H = world();
  fresh().command("switcher", cx);
  const picker = await mount("hws-panel", {...H.overlays[0].props,overlay:"o"});
  assert.deepEqual(picker.view.rows.map(r => r.key), ["t2","board:w","t1"]);
  await picker.key("up");
  assert.equal(picker.view.at, 2);
  picker.view.inputs.query.type("web SIGN",picker.cx);
  assert.equal(picker.view.at, 0);
  assert.match(picker.text(), /Fix signup/);
  H.terminals.length = 0;
  picker.view.inputs.query.submit(picker.cx);
  assert.match(picker.text(), /closed or changed/);
  assert.deepEqual(H.runs, []);
  await picker.key("escape");
  assert.deepEqual(H.closed, ["o"]);
});

test("waiting boards precede completed agents, blocked children promote their parent", () => {
  const H = world();
  H.focused = {pane:"p2",tab:"b",space:"s"};
  const nav = fresh();
  nav.command("attention", cx);
  assert.equal(H.runs.at(-1).args.pane, "p3");
  H.terminals.push({address:"child", state:"live", status:"error", parent:"t1"});
  nav.command("attention", cx);
  assert.equal(H.runs.at(-1).args.pane, "p1");
});

test("history skips closed panes, restores Outputs and clears forward after a new visit", () => {
  const H = world();
  const nav = fresh();
  nav.observe();
  nav.observe();
  H.focused = {pane:"p2",tab:"b",space:"s"};
  nav.observe();
  H.focused = {pane:"p3",tab:"c",space:"s"};
  nav.observe();
  H.panes.splice(1,1);
  const timer = [];
  const delayed = {timer:{after:(_, fn) => timer.push(fn)}};
  nav.step("back",delayed);
  assert.equal(H.runs.at(-1).args.pane,"p1");
  H.focused = {pane:"p1",tab:"a",space:"s"};
  while(timer.length) timer.shift()(delayed);
  assert.deepEqual(H.runs.at(-2), {name:"layout.select",args:{stack:"panel-body",child:"outputs"}});
  assert.equal(nav.forward.length,1);
  H.layout.hidden = true;
  nav.observe();
  assert.equal(nav.forward.length,0);
  for(let i=0;i<80;i++) { H.layout.hidden = !H.layout.hidden; nav.observe(); }
  assert.equal(nav.back.length,50);
});

test("history restores a still-open Viewer file, then skips it when closed", () => {
  const H = world();
  H.panes[0] = {tab:"a",pane:"p1",mod:"hws-view"};
  const entry = {tabs:[{path:"a.md"},{path:"b.md"}],active:"a.md",seq:10};
  H.sharedValues["hws-view.tabs"] = {a:entry};
  const nav = fresh();
  nav.observe();
  entry.active = "b.md";
  nav.observe();
  nav.step("back",cx);
  assert.equal(H.sharedSets.at(-1).value.a.active,"a.md");
  entry.active = "a.md";
  entry.tabs.pop();
  H.runs.length = 0;
  nav.step("forward",cx);
  assert.equal(H.runs.length,0);
});

test("flipped lookup stays identical to the Agents list", () => {
  const source = name => readFileSync(new URL("../hws-" + name + "/flipped.js", import.meta.url),"utf8");
  assert.equal(source("panel"),source("agents"));
});

test("workspace search previews matches and opens through the provider-specific session path", async () => {
  const H = world();
  H.hws.list = [{id:"w",spaces:["s"]}];
  H.hws.search = {workspace:"w",items:[{kind:"session",id:"same",title:"Sign in",tool:"codex",turn:2,detail:"Try again",related:["Login card"]}]};
  const picker = await mount("hws-panel",{view:"search",workspace:"w",space:"s",overlay:"o"});
  picker.view.inputs.query.type("sign in",picker.cx);
  await picker.fireTimer(280);
  assert.match(picker.text(), /Related work · Login card/);
  picker.view.inputs.query.submit(picker.cx);
  await settle();
  assert.deepEqual(H.calls.at(-1).args, ["session","open","--space","s","--session","same","--tool","codex","--json"]);
  assert.deepEqual(H.closed, ["o"]);
});

test("a slow search cannot replace the latest query or start concurrent scans", async () => {
  const H = world();
  const waiters = [];
  H.exec = async (_bin, args) => new Promise(resolve => waiters.push(() => resolve({
    code: 0, stdout: JSON.stringify({workspace:"w",items:[{kind:"session",id:"a",title:args.at(-2),detail:"preview"}]}),
  })));
  const m = await mount("hws-panel",{view:"search", workspace:"w", space:"s"});
  const type = async q => {
    m.view.inputs.query.type(q, m.cx);
    await m.fireTimer(280);
  };
  await type("first");
  await type("second");
  await type("last");
  assert.equal(waiters.length, 1);
  waiters.shift()();
  await settle();
  assert.equal(m.view.rows.length, 0);
  assert.equal(waiters.length, 1);
  waiters.shift()();
  await settle();
  assert.equal(m.view.rows[0].name, "last");
});

test("attention cycles through three blocked agents and does not revisit a read chat", () => {
  const H = world();
  const nav = fresh();
  H.agents[0].status = "blocked";
  H.agents.push({address:"t4",pane:"p4",space:"s",tab:"a",status:"blocked"});
  H.panes.push({pane:"p4",tab:"a",terminal:"t4"});
  H.focused = {pane:"p4",tab:"a",space:"s"};
  nav.command("attention",cx);
  assert.equal(H.runs.at(-1).args.pane, "p2");
  H.focused = {pane:"p2",tab:"b",space:"s"};
  H.terminals[0].status = "done";
  H.terminals[0].turn = 2;
  nav.observe();
  H.focused = {pane:"p4",tab:"a",space:"s"};
  nav.command("switcher",cx);
  assert.equal(H.overlays[0].props.rows.find(r=>r.key === "t2").status, "idle");
});
