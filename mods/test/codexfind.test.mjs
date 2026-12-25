import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIND, findArgs } from "../hws-chat/core/chat-log.js";

const hasSqlite = spawnSync("sqlite3", ["-version"]).status === 0;

function check(name, makeRows, expected) {
  test(name, { skip: !hasSqlite }, async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), "hws-codex-")));
    const work = join(home, "work");
    mkdirSync(join(home, ".codex"), { recursive: true });
    mkdirSync(work);

    const inserts = makeRows(work, Date.now()).map(([path, cwd, originator, at]) => `insert into threads values('${path}','${cwd}','${originator}',${at});`).join("");
    execFileSync("sqlite3", [join(home, ".codex/state_5.sqlite"), `create table threads(rollout_path, cwd, originator, created_at_ms);${inserts}`]);

    const agent = spawn("sleep", ["30"], { cwd: work, stdio: "ignore" });
    try {
      await new Promise((r) => setTimeout(r, 150));
      const found = execFileSync("sh", ["-c", FIND, "chat", "codex", String(agent.pid)], { encoding: "utf8", env: { ...process.env, HOME: home, CODEX_HOME: join(home, ".codex") } }).trim();
      assert.equal(found, expected);
    } finally {
      agent.kill();
      rmSync(home, { recursive: true, force: true });
    }
  });
}

check("one session in the folder since the process began is the match", (cwd, now) => [["/log/new.jsonl", cwd, "codex-tui", now]], "/log/new.jsonl");
check("no session yet waits", () => [], "pending");
check("an older session doesn't count", (cwd, now) => [["/log/old.jsonl", cwd, "codex-tui", now - 3600000]], "pending");
check("a session from another folder doesn't count", (_cwd, now) => [["/log/x.jsonl", "/elsewhere", "codex-tui", now]], "pending");
check("a session from another Codex app doesn't count", (cwd, now) => [["/log/x.jsonl", cwd, "codex_vscode", now]], "pending");
check("two candidates show nothing rather than guess", (cwd, now) => [["/log/a.jsonl", cwd, "codex-tui", now], ["/log/b.jsonl", cwd, "codex-tui", now]], "");

const hasPython = spawnSync("python3", ["-I", "-c", "import sqlite3"]).status === 0;
test("shared Codex daemon on a host without the sqlite3 command", { skip: !hasPython }, async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "hws-daemon-")));
  const work = join(home, "project's folder");
  const db = join(home, ".codex/state_5.sqlite");
  const state = join(home, "state");
  mkdirSync(join(state, "terminal-sessions"), { recursive: true });
  mkdirSync(join(home, ".codex"));
  mkdirSync(work);
  const agent = spawn("sleep", ["60"], { cwd: work, stdio: "ignore" });
  const peer = spawn("sleep", ["60"], { cwd: work, stdio: "ignore" });
  t.after(async () => {
    for (const child of [agent, peer]) {
      if (child.exitCode !== null || child.signalCode !== null) continue;
      const done = new Promise((resolve) => child.once("exit", resolve));
      child.kill();
      await done;
    }
    rmSync(home, { recursive: true, force: true });
  });
  await Promise.all([agent, peer].map(child => new Promise(resolve => child.once("spawn", resolve))));
  // Simulate another codex process sharing this cwd. A DB client failure must not mean pending.
  writeFileSync(join(home, "pgrep"), `#!/bin/sh\n[ "$1" = -x ] && echo ${peer.pid}\n`, { mode: 0o755 });
  writeFileSync(join(home, "sqlite3"), "#!/bin/sh\nexit 127\n", { mode: 0o755 });
  const env = { ...process.env, PATH: home + ":" + process.env.PATH, HOME: home, HWS_HOME: state, CODEX_HOME: join(home, ".codex") };
  const lookup = (title = "Fix reports | project") => execFileSync("sh", ["-c", FIND, ...findArgs("codex", agent.pid, { address: "server/t2c", title })], { cwd: work, env, encoding: "utf8" }).trim();
  const rows = (...threads) => execFileSync("python3", ["-I", "-c", `
import json,sqlite3,sys
with sqlite3.connect(sys.argv[1]) as db:
    db.execute("create table if not exists threads(id, name, thread_source, originator, cwd, created_at_ms, rollout_path)")
    db.execute("delete from threads")
    db.executemany("insert into threads values (?,?,?,?,?,?,?)",json.loads(sys.argv[2]))
`, db, JSON.stringify(threads)]);
  const now = Date.now();
  const row = (id, name, dt = 0, source = "user") => [id, name, source, "codex-tui", work, now + dt, "/" + id + ".jsonl"];
  const main = row("root", "Fix reports");
  const other = row("other", "Fix reports later", 60000);
  rows(main, other, row("guardian", "Fix reports", 0, "subagent"));
  assert.equal(lookup(), "/root.jsonl");
  assert.equal(lookup("Fix reports"), "/root.jsonl");
  assert.equal(lookup("Fix reports later | project"), "");
  assert.equal(lookup("Fix report | project"), "");
  assert.equal(lookup(""), "");
  rows(main, row("duplicate", "Fix reports"));
  assert.equal(lookup(), "");
  rows(other);
  assert.equal(lookup(), "");
  rows(main, row("old", "Resumed", -86400000));
  const register = (pid, id) => writeFileSync(join(state, "terminal-sessions/t2c.json"), JSON.stringify({ pid, id, folder: work, tool: "codex" }));
  register(agent.pid + 1, "old");
  assert.equal(lookup(), "/root.jsonl");
  register(agent.pid, "old");
  assert.equal(lookup(), "/old.jsonl");
  register(agent.pid, "missing");
  assert.equal(lookup(), "");
});
