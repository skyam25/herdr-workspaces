import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { openSync, closeSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transcriptArgs, transcriptKind } from "../hws-chat/core/transcripts.js";
import { setup, mount } from "./harness.mjs";
import Chat from "../hws-chat/main.js";

function fixture(t, kind) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "hws-chat-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, XDG_DATA_HOME:home, PI_CODING_AGENT_DIR:home, OPENCODE_DB:"opencode.db" };
  const term = { state: "live", address: "host/t1", status: { app: kind }, foreground: { name: kind, pid: process.pid, cwd: "/repo", argv: [kind] } };
  const run = (flags=[], revision="") => {
    term.foreground.argv = [kind, ...flags];
    const out = execFileSync("python3", transcriptArgs(kind, term, revision), { env, encoding:"utf8" });
    return JSON.parse(out || "null");
  };
  return { home, run, term };
}

test("Pi selects one branch, strips private thinking and skips unchanged reads", t => {
  const { home, run } = fixture(t, "pi");
  const dir = join(home, "sessions/--repo--");
  mkdirSync(dir, { recursive:true });
  const timestamp = new Date().toISOString();
  const lines = [
    { type:"session", id:"pi-one", cwd:"/repo", timestamp },
    { type:"message", id:"q", message:{role:"user", content:"question"}, timestamp },
    { type:"message", id:"a", parentId:"q", message:{role:"assistant", content:"abandoned"}, timestamp },
    { type:"message", id:"b", parentId:"q", message:{role:"assistant",content:[{type:"thinking",thinking:"hidden"},{type:"text",text:"reply"}]},timestamp }
  ].map(x=>JSON.stringify(x)).join("\n");
  writeFileSync(join(dir,"first.jsonl"), lines);
  const result = run();
  assert.deepEqual(result.items.map(x=>x.text),["question","reply"]);
  assert.equal(run([],result.revision).unchanged,true);
  writeFileSync(join(dir,"second.jsonl"),lines.replace("pi-one","pi-two"));
  assert.equal(run(),null);
  assert.equal(run(["--session","pi-one"]).items.length,2);
  assert.equal(run(["--continue"]),null);
});

for (const v2 of [false,true]) test("OpenCode reads "+(v2?"session_v2":"legacy")+" text in order, without child sessions", t => {
  const { home, run } = fixture(t, "opencode");
  mkdirSync(join(home,"opencode"));
  execFileSync("python3",["-I","-c",`
import sqlite3,sys,json
with sqlite3.connect(sys.argv[1]) as db:
    db.execute("create table ${v2?"session_v2":"session"}(id, directory, parent_id, time_created)")
    db.executemany("insert into ${v2?"session_v2":"session"} values(?,?,?,?)", [("s","/repo",None,0),("child","/repo","s",5)])
    db.execute("create table ${v2?"session_message":"message"}(id, session_id, type, time_created, seq, data)")
    db.execute("create table ${v2?"session_part":"part"}(id, message_id, type, ordinal, data)")
    for i,role in enumerate(["user","assistant"]):
        db.execute("insert into ${v2?"session_message":"message"} values(?,?,?,?,?,?)",(i,"s",role,i,i,json.dumps(dict(role=role,content=[dict(type="text",text="0"),dict(type="text",text="2")]))))
        if role=="user" and ${v2?"True":"False"}: continue
        for k,kind in enumerate(["text","reasoning","text"]):
            db.execute("insert into ${v2?"session_part":"part"} values(?,?,?,?,?)",(k,i,kind,k,json.dumps(dict(type=kind,text=str(k)))))
`,join(home,"opencode/opencode.db")]);
  const data = run(["--session","s"]);
  assert.deepEqual(data.items.map(x=>[x.kind,x.text]),[["user","0\n2"],["agent","0\n2"]]);
  assert.equal(run(["-s","child"]),null);
  assert.equal(run(["--continue"]),null);
});

test("OpenCode follows the selected Herdr record across resumed tabs in the same folder", t => {
  const { home, run, term } = fixture(t, "opencode");
  mkdirSync(join(home, "opencode"));
  execFileSync("python3", ["-I", "-c", `
import sqlite3,sys,json
with sqlite3.connect(sys.argv[1]) as db:
    db.execute("create table session_v2(id, directory, parent_id, time_created)")
    db.execute("create table session_message(id, session_id, type, time_created, seq, data)")
    db.execute("create table session_part(message_id, type, ordinal, data)")
    for sid in ["ses_one","ses_two","ses_empty"]:
        db.execute("insert into session_v2 values(?,?,null,0)", (sid,"/repo"))
        if sid != "ses_empty":
            db.execute("insert into session_message values(?,?,'user',1,1,?)", (sid,sid,json.dumps(dict(text=sid))))
`, join(home, "opencode/opencode.db")]);
  term.records = {
    ses_one: { app: "opencode", title: "One" },
    ses_two: { app: "opencode", title: "Two" },
    ses_empty: { app: "opencode", title: "Empty" },
  };
  term.status = term.records.ses_two;
  const second = run(["--continue"]);
  assert.deepEqual(second.items.map(x => x.text), ["ses_two"]);
  // A shared DB write should not resend the entire conversation. An edit
  // of the selected message, even with the same length and ID, must show.
  const edit = sid => execFileSync("python3", ["-I", "-c", `
import sqlite3,sys,json
with sqlite3.connect(sys.argv[1]) as db:
    db.execute("update session_message set data=? where session_id=?", (json.dumps(dict(text="changed")),sys.argv[2]))
`, join(home, "opencode/opencode.db"), sid]);
  edit("ses_one");
  const refreshed = run([], second.revision);
  assert.equal(refreshed.unchanged, true);
  assert.ok(refreshed.revision && !refreshed.items);
  assert.deepEqual(run([], refreshed.revision), { unchanged: true });
  edit("ses_two");
  const edited = run([], refreshed.revision);
  assert.equal(edited.items[0].text, "changed");
  term.status = term.records.ses_one;
  assert.deepEqual(run(["--session", "ses_two"], edited.revision).items.map(x => x.id), ["opencode-ses_one"]);
  term.status = term.records.ses_empty;
  assert.deepEqual(run().items, []);
  term.foreground.cwd = "/another-folder";
  assert.equal(run(), null);
});

test("OpenCode reveals after the split and keeps the list stable through refreshes of the same session", async () => {
  const status = { app: "opencode", title: "Review", state: "working" };
  const term = { address: "host/t1", state: "live", status, records: { ses_a: status },
    foreground: { name: "opencode", pid: 15, cwd: "/repo", argv: ["opencode"] } };
  const H = setup({ panes: [{ pane: "p1", terminal: term.address }], hc: () => ({ code: 0, stdout: JSON.stringify(term) }) });
  let snapshot = { revision: "one", items: [{ id: "a", kind: "agent", text: "Visible reply" }] };
  H.other = () => snapshot ? { code: 0, stdout: JSON.stringify(snapshot) } : { code: 1, stdout: "" };
  const chat = await mount("hws-chat", { terminal: term.address });
  const { view, cx } = chat;
  H.listRange = () => ({ start: 0, end: 0 });
  const split = chat.render();
  split.node.handlers.on_size_change({ width: 450, height: 600 }, cx);
  await chat.fireTimer(0);
  assert.equal(view.revealed, false);
  H.panes = [{ pane: "p2", mod: "hws-chat" }];
  H.listRange = (_, count) => ({ start: 0, end: count });
  chat.render().node.handlers.on_size_change({ width: 900, height: 600 }, cx);
  await chat.fireTimer(0);
  assert.equal(view.revealed, true);
  assert.match(chat.text(), /Visible reply/);
  assert.equal(view.heightsFor, 900);
  const measured = view.measureGen;
  await chat.fireTimer(1500);
  assert.equal(view.measureGen, measured, "a recovered list keeps its measurements");

  const items = view.conv.items;
  let redraws = 0;
  cx.notify = () => redraws++;
  snapshot = null;
  await view.locate(cx);
  assert.equal(view.conv.items, items);
  snapshot = { unchanged: true, revision: "two" };
  await view.locate(cx);
  assert.equal(view.snapshotRevision, "two");
  assert.equal(redraws, 0);
  snapshot = null;
  await view.locate(cx);
  await view.locate(cx);
  assert.equal(view.conv.items, items);
  // A tab switch, even with a matching title, invalidates the old list immediately.
  term.records = { ses_b: status };
  await view.locate(cx);
  assert.match(chat.text(), /OpenCode history unavailable/);
  assert.doesNotMatch(chat.text(), /Visible reply/);
});

test("OpenCode home → submit → saved conversation keeps the first bubble until the log catches up", async () => {
  const term = { address: "host/t1", state: "live", title: "OpenCode", status: { app: "opencode", state: "idle" },
    foreground: { name: "opencode", pid: 15, cwd: "/repo", argv: ["opencode"] } };
  const H = setup({ hcCalls: [], hc: () => ({ code: 0, stdout: JSON.stringify(term) }) });
  const chat = await mount("hws-chat", { terminal: term.address });
  assert.match(chat.text(), /What would you like OpenCode to do\?/);
  assert.match(chat.text(), /Message OpenCode/);
  assert.ok(!H.calls.some(c => c.command === "python3"));

  chat.view.box.set_value("First question");
  chat.view.box.submit(chat.cx);
  await chat.settle();
  assert.deepEqual(H.hcCalls.filter(a => a[0] === "send"), [["send", term.address, "First question"]]);
  await chat.view.locate(chat.cx);
  assert.match(chat.text(), /First question/);
  assert.equal(chat.view.pending[0].delivered, true);

  term.status = { app: "opencode", title: "First", state: "working" };
  term.title = "OC | First";
  term.records = { ses_first: term.status };
  H.other = () => ({ code: 0, stdout: JSON.stringify({ revision: "one", items: [
    { id: "q", kind: "user", text: "First question", at: Date.now() },
    { id: "a", kind: "agent", text: "First reply", at: Date.now() }
  ] }) });
  await chat.view.locate(chat.cx);
  assert.equal(chat.view.pending.length, 0);
  const messages = chat.view.rows().filter(x => ["user", "agent", "pending"].includes(x.kind));
  assert.deepEqual(messages.map(x => x.text), ["First question", "First reply"]);
  assert.match(chat.text(), /First reply/);

  // The same process can switch to a different session between render and Send.
  term.records = { ses_other: term.status };
  chat.view.deliver({ id: "next", text: "Follow up", files: [] }, chat.cx);
  await chat.settle();
  assert.match(chat.view.pending[0].failed, /session changed/);
  assert.equal(H.hcCalls.filter(a => a[0] === "send").length, 1);
  assert.ok(!H.hcCalls.some(a => a[0] === "read"));
});

test("OpenCode with duplicate tab titles offers Terminal instead of guessing or drawing the TUI", async () => {
  const status = { app: "opencode", title: "Review", state: "idle" };
  const term = { address: "host/t1", state: "live", status, records: { ses_a: status, ses_b: status },
    foreground: { name: "opencode", pid: 15, cwd: "/repo", argv: ["opencode", "-s", "ses_a"] } };
  const H = setup({ hcCalls: [], hc: () => ({ code: 0, stdout: JSON.stringify(term) }) });
  const chat = await mount("hws-chat", { terminal: term.address });
  assert.match(chat.text(), /OpenCode history unavailable/);
  assert.ok(chat.clickable("chat-open-terminal"));
  assert.ok(!H.calls.some(c => c.command === "python3"));
  assert.ok(!H.hcCalls.some(a => a[0] === "read"));
});

test("Antigravity renders only user and displayed assistant fields from the locked DB", t => {
  const {home, run} = fixture(t,"agy");
  const key = "12345678-1234-1234-1234-123456789abc";
  const base = join(home,".gemini/antigravity-cli");
  mkdirSync(join(base,"conversations"),{recursive:true});
  execFileSync("python3",["-I","-c",`
import sqlite3,sys
with sqlite3.connect(sys.argv[1]) as db:
    db.execute("create table steps(idx,step_type,step_payload,metadata)")
    db.executemany("insert into steps values(?,?,?,?)",[(0,14,bytes.fromhex("9a0103120171"),None),(1,15,bytes.fromhex("a201060a01611a0178"),None),(2,15,b'bad',None)])
`,join(base,"conversations",key+".db")]);
  assert.equal(run(), null);
  mkdirSync(join(base,"presence"));
  const lock=join(base,"presence",key+".lock");
  writeFileSync(lock,"");
  // Keep the lock in this process's descriptor list during discovery.
  const fd=openSync(lock,"r");
  try { assert.deepEqual(run().items.map(x=>x.text),["q","a"]); }
  finally { closeSync(fd); }
});

test("all three agents get the Chat switch, an agent label on a shell cannot authorize a send",async ()=>{
  for (const app of ["antigravity","agy","pi","opencode"]) {
    setup({panes:[{pane:"p1",terminal:"host/t1",app,program:{key:app}}]});
    assert.ok((await mount("hws-pane",{pane:"p1"})).has("ph-mode-p1-chat"));
    assert.equal(transcriptKind({status:{app},foreground:{pid:2,name:"bash"}}),null);
  }
});

test("an agy session without saved steps shows just its own terminal, then switches to messages",async ()=>{
  const H = setup({hcCalls:[]});
  H.hc = args => ({stdout:"screen",code:0});
  H.other = () => ({code:0,stdout:""});
  const chat=Object.assign(Object.create(Chat.prototype),{addr:"host/t1", machine:"host", phase:"finding",pending:[]});
  const t={foreground:{name:"agy",pid:1,argv:["agy"]}};
  await chat.readTranscript("agy",t,{notify(){}});
  assert.deepEqual(H.hcCalls,[["read","host/t1"]]);
  assert.equal(chat.conv.items[1].code,"screen");
  H.other=()=>({code:0,stdout:JSON.stringify({revision:"one",items:[{kind:"agent",text:"reply"}]})});
  await chat.readTranscript("agy",t,{notify(){}});
  assert.equal(chat.conv.items[0].text,"reply");
  assert.equal(chat.placeholder(),"Message Antigravity");
});
