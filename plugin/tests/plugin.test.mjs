import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOOK = join(ROOT, "hooks", "session-start.sh");
const STOP_HOOK = join(ROOT, "hooks", "stop.sh");
const SUMMARY = join(ROOT, "scripts", "workspace-summary.sh");

const LINE = "This session is in the app workspace checkout demo at /tmp/checkout.";
const MANIFEST = '{"version":1,"name":"checkout demo","kind":"app"}';
const FOLDER = "/tmp/checkout";
const STDIN = JSON.stringify({ session_id: "sess-1", hook_event_name: "SessionStart", cwd: FOLDER });

const PLACES = {
  current: `${FOLDER}/docs/NEXT-STEPS.md`,
  artifacts: `${FOLDER}/docs`,
  scratch: `${FOLDER}/.herdr-workspace/checkout-1234/scratch`,
  decisions: null,
  history: null,
  meetings: null,
};
const PLACES_SENTENCE =
  "Artifacts land in docs/, drafts in .herdr-workspace/checkout-1234/scratch/, the current note is docs/NEXT-STEPS.md.";
const FRESHNESS = "Current is 3 sessions and 2 artifacts behind, last tidied Nov 3.";

// A fake `hws tidy status --json` body with the given places and line.
function status({ places = PLACES, writers = {}, line = FRESHNESS, tidiedAt = null } = {}) {
  const body = { tidiedAt, stage: null, behind: { sessions: 3, artifacts: 2, commits: 0, cards: 0 }, items: [], live: false, places, writers, line };
  return `echo '${JSON.stringify(body)}'`;
}

const REGISTER = `bin register --terminal t13 --session sess-1 --folder ${FOLDER} --json`;
const WORKSPACE_CALLS = [REGISTER, "bin artifact scan --json", "bin current --line", "bin decision list --json", "bin tidy status --json"].sort();
const NOTE_RULE_TEXT = "load the herdr-workspaces:tidy skill";

let dir;
let home;
let nodeBin;
let log;

// Links node alone into its own folder, so PATH cannot reach a real hws beside it.
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hws-plugin-"));
  home = join(dir, "home");
  nodeBin = join(dir, "node-bin");
  log = join(dir, "calls.log");

  mkdirSync(join(home, ".local", "bin"), { recursive: true });
  mkdirSync(nodeBin);
  symlinkSync(process.execPath, join(nodeBin, "node"));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

// Writes a stub hws that logs its arguments, then runs the case body for its subcommand.
function stub(
  folder,
  {
    register = "echo '{}'",
    current = `echo '${LINE}'`,
    json = `echo '${MANIFEST}'`,
    tidy = ":",
    scan = ":",
    decisions = ":",
    match = ":",
  } = {},
) {
  mkdirSync(folder, { recursive: true });
  const path = join(folder, "hws");

  writeFileSync(
    path,
    `#!/bin/bash
echo "$(basename "$(dirname "$0")") $*" >> "${log}"
case "$1 $2" in
  "current --line") ${current} ;;
  "current --json") ${json} ;;
  "tidy status") ${tidy} ;;
  "artifact scan") ${scan} ;;
  "decision list") ${decisions} ;;
  "space match") ${match} ;;
  register*) ${register} ;;
esac
`,
  );
  chmodSync(path, 0o755);
}

function homeStub(options) {
  stub(join(home, ".local", "bin"), options);
}

function run(script, { input = STDIN, terminal = "t13", path = `${nodeBin}:/usr/bin:/bin`, bundle, platform = "darwin" } = {}) {
  const env = { HOME: home, PATH: path, HWS_PLATFORM: platform };
  if (terminal) env.HC_TERMINAL_ID = terminal;
  if (bundle) env.__CFBundleIdentifier = bundle;

  const started = Date.now();
  const result = spawnSync("/bin/bash", [script], { env, input, encoding: "utf8" });

  return { ...result, elapsed: Date.now() - started };
}

// Sorted, because the hook runs its calls in parallel.
function calls() {
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").sort() : [];
}

function assertSilent(result) {
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "");
}

const HERDR_APP = "dev.herdr.app";
const NOTE_EDITOR =
  "To show the person a Markdown file to read or edit, run `hws surface open --type note --file F --terminal $HC_TERMINAL_ID`, then end the turn. It opens in a Herdr note window, in a workspace or not. When you want their comments on something you wrote, run `hws review FILE` instead. Never open the file with `open`, VS Code or another editor.";
const OUTPUTS =
  "When the person asks for a doc, brief, report, spec, page or deck, run `hws output add --title T --path P --status drafting` as you start it, and run it again with `--status ready` when it is done. Use `--url U` in place of `--path` for a web document. The work then shows under Outputs in Herdr's right panel. Outputs already lists every document you write as touched, so declare only the deliverable the person asked for. Never declare code, config or tests.";

// Every Herdr app terminal ends with these three paragraphs, in a workspace or not.
const ASK =
  "When a request leaves real choices open and the answers would change what you build, run `hws ask` with 1 to 8 questions as JSON on stdin or with `--file`, then end the turn. Each question is `{id, text, kind, options}`, where kind is `options` for 2 to 4 short choices, `select` for up to 6 or `text` for an open answer. The answers arrive as your next prompt.";
const PASTE =
  "When the person asks for text to paste somewhere else, such as a message, an email or a post, write it to a Markdown file instead of printing it, and open it with `hws surface open --type note --file F --terminal $HC_TERMINAL_ID`, then end the turn. In a workspace, put the file in `hws place scratch`. The note's Copy button copies it as rich text. When they ask for changes, edit the same file, because the open note reloads it.";
const DIAGRAM =
  "When the person asks for a diagram, a flowchart, a system or architecture diagram, or a drawing on a whiteboard or canvas, load the herdr-workspaces:sketch-board skill and draw it on a Herdr sketch. Write a flowchart or a sequence diagram as a Mermaid file, and `hws surface cli --type board -- draw --mermaid FILE` lays it out as shapes the person can move and mark up. Never publish it as a Claude artifact or a web page unless the person names one, and never put Mermaid in a note, because a note shows it as code.";
// The test PATH holds no hws, so the hook says how to reach it.
const HWS_PATH = "`hws` is not on this session's PATH, so run it as `~/.local/bin/hws`.";
const HERDR_TAIL = `${NOTE_EDITOR}\n\n${PASTE}\n\n${DIAGRAM}\n\n${OUTPUTS}\n\n${ASK}\n\n${HWS_PATH}`;
const WORKSPACE_OUTPUTS =
  "When the person asks for a doc, brief, report, spec, page or deck, write it as a Markdown or HTML file in this workspace's artifacts place, docs/. This workspace keeps its work on disk, so do this even when a document connector such as Claude Docs or Google Docs is available. Make a web document only when the person names one, such as a Claude Doc. Run `hws output add --title T --path P --status drafting` as you start it, and run it again with `--status ready` when it is done. Use `--url U` in place of `--path` for a web document. That lists it under Outputs in Herdr's right panel and tracks it in this workspace. Outputs already lists every document you write as touched, so declare only the deliverable the person asked for. Never declare code, config or tests.";
const DECISIONS_TEXT = "offer to log it, and on their yes run `hws decision add --title X --why Y`";
const RECALL_TEXT = "run `hws session search WORDS`, then `hws session read SESSION --turns N`";
const TERMINAL =
  "This session runs in the Herdr terminal t13, and the person sees that address in this pane's header. When the person names a terminal by an address such as `t7`, or `machine/t7` on another machine, it is a herdr-core address. Pass it straight to `hc read`, `hc send` or `--terminal`, and run `hc ls` to list every live terminal. A tab name is not an address, because one tab can hold several terminals. `hc --skill` prints the full hc manual. The older `herdr` command, `HERDR_ENV` and pane ids belong to the Herdr TUI and do not work here.";

function contextOf(result) {
  assert.equal(result.status, 0);
  return JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
}

function assertTaskList(context) {
  for (const text of ["in Tasks", "`hws todo list --json`", '`hws todo add --title="..."`', "lands unassigned", "unless asked"]) {
    assert.ok(context.includes(text), text);
  }
}

const GUARD = join(ROOT, "hooks", "guard-note.sh");

function writeTo(file) {
  return JSON.stringify({ tool_name: "Write", tool_input: { file_path: file }, cwd: FOLDER });
}

describe("current note guard", () => {
  const NOTE = `${FOLDER}/docs/NEXT-STEPS.md`;

  function stubPlace(body) {
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    const path = join(home, ".local", "bin", "hws");
    writeFileSync(path, `#!/bin/bash\n${body}\n`);
    chmodSync(path, 0o755);
  }

  it("denies a write to the current note and names the way forward", () => {
    stubPlace(`echo '${JSON.stringify({ role: "current", path: NOTE, writer: null })}'`);
    const output = JSON.parse(run(GUARD, { input: writeTo(NOTE) }).stdout).hookSpecificOutput;

    assert.equal(output.hookEventName, "PreToolUse");
    assert.equal(output.permissionDecision, "deny");
    assert.match(output.permissionDecisionReason, /hws tidy start --here/);
  });

  it("resolves a relative path against the session folder", () => {
    stubPlace(`echo '${JSON.stringify({ role: "current", path: NOTE, writer: null })}'`);
    assert.match(run(GUARD, { input: writeTo("docs/NEXT-STEPS.md") }).stdout, /deny/);
  });

  it("allows every other file", () => {
    stubPlace(`echo '${JSON.stringify({ role: "current", path: NOTE, writer: null })}'`);
    assertSilent(run(GUARD, { input: writeTo(`${FOLDER}/docs/other.md`) }));
  });

  it("allows the note when another tool owns it", () => {
    stubPlace(`echo '${JSON.stringify({ role: "current", path: NOTE, writer: "pmos" })}'`);
    assertSilent(run(GUARD, { input: writeTo(NOTE) }));
  });

  it("allows the write when hws fails or no terminal is set", () => {
    stubPlace("exit 1");
    assertSilent(run(GUARD, { input: writeTo(NOTE) }));
    assertSilent(run(GUARD, { input: writeTo(NOTE), terminal: "" }));
  });
});

describe("session-start hook", () => {
  it("registers the session and returns the line as context", () => {
    homeStub();
    const result = run(HOOK);

    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), {
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: LINE },
    });
    assert.deepEqual(calls(), WORKSPACE_CALLS);
  });

  it("adds the places and freshness sentences after the line", () => {
    homeStub({ tidy: status() });

    const [first, rule] = contextOf(run(HOOK)).split("\n\n");
    assert.equal(first, `${LINE} ${PLACES_SENTENCE} ${FRESHNESS}`);
    assert.ok(rule.includes(NOTE_RULE_TEXT));
    assert.ok(rule.includes("Never rewrite the current note yourself"));
  });

  it("lists what the workspace tracks and counts what it does not", () => {
    const tracked = [
      { id: "a1", type: "link", title: "Live story", path: "https://claude.ai/artifact/x", status: "current" },
      { id: "a2", type: "file", title: "Old", path: "/w/old.html", status: "superseded" },
    ];
    const candidates = [{ kind: "file", path: "/w/deck.pptx" }, { kind: "link", url: "https://claude.ai/artifact/y" }];
    homeStub({ tidy: status(), scan: `echo '${JSON.stringify({ tracked, candidates, more: 1 })}'` });

    const context = contextOf(run(HOOK));
    assert.ok(context.includes("- Live story (link, id a1): https://claude.ai/artifact/x"));
    assert.ok(!context.includes("/w/old.html"));
    assert.ok(context.includes("3 existing files and links look like this workspace's work"));
  });

  it("gives no note rule outside a kept workspace", () => {
    homeStub({ tidy: status({ places: { current: null, artifacts: null, scratch: null } }) });
    assert.ok(!contextOf(run(HOOK)).includes(NOTE_RULE_TEXT));
  });

  it("keeps the task list paragraph after the new sentences", () => {
    homeStub({ tidy: status() });

    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));
    assert.ok(context.startsWith(`${LINE} ${PLACES_SENTENCE} ${FRESHNESS}\n\n`));
    assertTaskList(context);
  });

  it("names only the places that are set", () => {
    homeStub({ tidy: status({ places: { ...PLACES, artifacts: null, current: "/elsewhere/CURRENT.md" }, line: "" }) });

    assert.equal(
      contextOf(run(HOOK)).split("\n\n")[0],
      `${LINE} Drafts land in .herdr-workspace/checkout-1234/scratch/, the current note is /elsewhere/CURRENT.md.`,
    );
  });

  it("gives the freshness line alone when no place is set", () => {
    homeStub({ tidy: status({ places: { current: null, artifacts: null, scratch: null } }) });
    assert.equal(contextOf(run(HOOK)), `${LINE} ${FRESHNESS}`);
  });

  for (const [name, tidy] of [
    ["status prints nothing", ":"],
    ["places and line are empty", status({ places: {}, line: "" })],
    ["places is null and line is missing", `echo '{"places":null}'`],
    ["status fails", "echo oops >&2; exit 1"],
    ["status prints malformed JSON", "echo '{not json'"],
  ]) {
    it(`leaves out the new sentences when ${name}`, () => {
      homeStub({ tidy });
      assert.equal(contextOf(run(HOOK)), LINE);
    });
  }

  it("skips tidy status outside a workspace", () => {
    homeStub({ current: ":", tidy: status() });

    assertSilent(run(HOOK));
    assert.deepEqual(calls(), [REGISTER, "bin current --line", "bin space match --json"].sort());
  });

  const matchBody = (...names) =>
    `echo '${JSON.stringify({ space: "sp1", folder: FOLDER, candidates: names.map((name, index) => ({ id: `w${index}`, name, folder: FOLDER, home: null })) })}'`;

  it("names the workspace that owns this folder when the space is not in it", () => {
    homeStub({ current: ":", match: matchBody("checkout demo") });

    assert.equal(
      contextOf(run(HOOK, { bundle: HERDR_APP })),
      `${TERMINAL}\n\n${HERDR_TAIL}\n\n` +
      'This folder belongs to the Herdr workspace "checkout demo", but this space is not part of it, so its instructions and task list do not apply here. The person can add this space from the Workspace panel. Mention this only if the person asks about the workspace, its task list or its notes, and do not act on it yourself.',
    );
    assert.deepEqual(calls(), [REGISTER, "bin current --line", "bin space match --json"].sort());
  });

  it("names up to three owning workspaces and counts the rest", () => {
    homeStub({ current: ":", match: matchBody("one", "two", "three", "four") });

    const context = contextOf(run(HOOK));
    assert.ok(context.startsWith('This folder belongs to the Herdr workspaces "one", "two", "three" and 1 more, but this space is not part of any of them, so their instructions'), context);
    assert.ok(!context.includes("four"));
  });

  it("joins two owning workspaces with and", () => {
    homeStub({ current: ":", match: matchBody("one", "two") });
    assert.ok(contextOf(run(HOOK)).startsWith('This folder belongs to the Herdr workspaces "one" and "two", but'));
  });

  for (const [name, match] of [
    ["has no candidates", matchBody()],
    ["fails", "echo oops >&2; exit 1"],
    ["prints malformed JSON", "echo '{not json'"],
  ]) {
    it(`stays silent outside a workspace when space match ${name}`, () => {
      homeStub({ current: ":", match });
      assertSilent(run(HOOK));
    });
  }

  it("stays silent when space match hangs, within the hook's budget", () => {
    homeStub({ current: ":", match: "sleep 8" });
    const result = run(HOOK);

    assertSilent(result);
    assert.ok(result.elapsed < 5000, `took ${result.elapsed}ms`);
  });

  it("skips space match inside a workspace and when current fails", () => {
    homeStub({ match: matchBody("checkout demo") });
    assert.equal(contextOf(run(HOOK)), LINE);
    assert.ok(!calls().includes("bin space match --json"));

    rmSync(log, { force: true });
    homeStub({ current: "echo oops >&2; exit 1", match: matchBody("checkout demo") });
    assertSilent(run(HOOK));
    assert.ok(!calls().includes("bin space match --json"));
  });

  it("never calls hws place, which creates folders", () => {
    homeStub({ tidy: status() });
    run(HOOK);

    assert.ok(!calls().some((call) => call.startsWith("bin place")));
  });

  it("returns the line when tidy status hangs", () => {
    homeStub({ tidy: "sleep 8" });
    const result = run(HOOK);

    assert.equal(contextOf(result), LINE);
    assert.ok(result.elapsed < 4000, `took ${result.elapsed}ms`);
  });

  it("adds the task list paragraph after the line in a Herdr app terminal", () => {
    homeStub();
    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));

    assert.ok(context.startsWith(`${LINE}\n\n`));
    assertTaskList(context);
  });

  it("leaves out the task list paragraph when the workspace has no Tasks", () => {
    const line = `${LINE} It has no Tasks, so it has no task list for cards.`;
    homeStub({ current: `echo '${line}'` });
    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));

    assert.ok(context.startsWith(`${line}\n\n`));
    assert.ok(!context.includes("`hws todo add"));
  });

  it("teaches the review command after the task list in a Herdr app terminal", () => {
    homeStub();
    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));

    assert.ok(context.endsWith("To get the person's comments on a page or document you wrote, run `hws review FILE` with an .html or .md file, then end the turn. It opens in a window tied to this agent, and their comments arrive as your next prompt. Never open it with --standalone, because that surface has no agent to answer. When the person only wants to read or edit a Markdown file, open it in a note instead." + `\n\n${HERDR_TAIL}`));
    assert.ok(!contextOf(run(HOOK)).includes("hws review"));
  });

  it("sends a requested document to the artifacts place in a kept workspace", () => {
    homeStub({ tidy: status() });
    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));

    assert.ok(context.includes(WORKSPACE_OUTPUTS));
    assert.ok(!context.includes(OUTPUTS));
  });

  // A kept workspace whose current note is a real file under the test folder.
  function withNote(text, more = {}) {
    const current = join(dir, "CURRENT.md");
    if (text !== null) writeFileSync(current, text);
    return { current, tidy: status({ places: { ...PLACES, current }, ...more }) };
  }

  const NOTE_HEAD = "This workspace's current note follows. It says where the work stands, so start from it, and trust the work itself where the two differ.";

  it("starts a session from the current note, placed before the rules", () => {
    const note = "# Current\n\n## Goal\n- Customers get a receipt [file:README.md]\n\n## Now\n- Notes open in their own window";
    const { tidy } = withNote(`${note}\n`);
    homeStub({ tidy });
    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));

    assert.ok(context.includes(`${NOTE_HEAD}\n\n${note}\n\n${TERMINAL}`));
    assert.ok(!context.includes("The note continues"));
  });

  it("says nothing about a note that is not written yet", () => {
    const { tidy } = withNote(null);
    homeStub({ tidy });
    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));

    assert.ok(!context.includes("current note follows"));
    assert.ok(!context.includes("says where the work stands"));
  });

  it("cuts a long note at a line and keeps the whole context under Claude Code's limit", () => {
    const lines = Array.from({ length: 400 }, (_, i) => `- line ${i} of a note that runs far past what a session start can carry`);
    const { tidy, current } = withNote(lines.join("\n"));
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, type: "file", title: `Document ${i}`, path: `${FOLDER}/docs/a-long-folder-name/document-number-${i}.md`, status: "current" }));
    homeStub({ tidy, scan: `echo '${JSON.stringify({ tracked: many, candidates: [] })}'` });
    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));

    assert.ok(context.length <= 10000, String(context.length));
    assert.ok(context.includes(`${lines[0]}\n${lines[1]}`));
    const shown = context.slice(context.indexOf(NOTE_HEAD), context.indexOf("The note continues"));
    assert.ok(shown.trimEnd().endsWith("can carry"));
    assert.ok(context.includes(`The note continues in ${current}.`));
    assert.ok(context.includes(ASK));
  });

  it("names the decisions in force that a tidied note may not list yet", () => {
    const day = (ms) => {
      const date = new Date(ms);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    };
    const tidiedAt = Date.now() - 3 * 86400000;
    const log = {
      path: "/d/decisions.md",
      writer: null,
      decisions: [
        { id: "D-001", decidedAt: day(tidiedAt - 5 * 86400000), title: "Receipts use PDF", replacedBy: null },
        { id: "D-002", decidedAt: day(tidiedAt), title: "Receipts use HTML", replacedBy: "D-003" },
        { id: "D-003", decidedAt: day(Date.now()), title: "Receipts use plain text", replacedBy: null },
      ],
    };
    const decisions = `echo '${JSON.stringify(log)}'`;

    const tidied = withNote("# Current", { tidiedAt });
    homeStub({ tidy: tidied.tidy, decisions });
    const later = contextOf(run(HOOK, { bundle: HERDR_APP }));
    assert.ok(later.includes(`Decisions in force that the note may not list yet, from the decision log:\n- D-003 · ${day(Date.now())} · Receipts use plain text\n\n`));
    assert.ok(!later.includes("D-001"));
    assert.ok(!later.includes("D-002"));

    const unwritten = withNote(null);
    homeStub({ tidy: unwritten.tidy, decisions });
    const all = contextOf(run(HOOK, { bundle: HERDR_APP }));
    assert.ok(all.includes(`Decisions in force, from the decision log:\n- D-003 · ${day(Date.now())} · Receipts use plain text\n- D-001 · `));
    assert.ok(!all.includes("D-002"));
  });

  it("keeps the plain outputs paragraph when another tool writes the artifacts place", () => {
    homeStub({ tidy: status({ writers: { artifacts: "pmos" } }) });
    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));

    assert.ok(context.includes(OUTPUTS));
    assert.ok(!context.includes("artifacts place"));
  });

  it("teaches the decision log and session recall in a kept workspace", () => {
    homeStub({ tidy: status({ places: { ...PLACES, decisions: `${FOLDER}/decisions` } }) });
    const context = contextOf(run(HOOK));

    assert.ok(context.includes(DECISIONS_TEXT));
    assert.ok(context.includes("do not save the decision to your own memory files"));
    assert.ok(context.includes(RECALL_TEXT));
  });

  it("leaves out the decision rule when another tool writes the log or the place is unset", () => {
    homeStub({ tidy: status({ places: { ...PLACES, decisions: `${FOLDER}/decisions` }, writers: { decisions: "pmos" } }) });
    assert.ok(!contextOf(run(HOOK)).includes(DECISIONS_TEXT));

    homeStub({ tidy: status() });
    assert.ok(!contextOf(run(HOOK)).includes(DECISIONS_TEXT));
  });

  it("gives no decision or recall rule outside a kept workspace", () => {
    homeStub({ tidy: status({ places: { current: null, artifacts: null, scratch: null } }) });
    const context = contextOf(run(HOOK, { bundle: HERDR_APP }));

    assert.ok(!context.includes(DECISIONS_TEXT));
    assert.ok(!context.includes(RECALL_TEXT));
    assert.ok(context.includes(OUTPUTS));
  });

  it("says how to reach hws only when the session's PATH lacks it", () => {
    homeStub();
    assert.ok(contextOf(run(HOOK, { bundle: HERDR_APP })).endsWith(HWS_PATH));

    const onPath = join(dir, "on-path");
    stub(onPath);
    const context = contextOf(run(HOOK, { bundle: HERDR_APP, path: `${onPath}:${nodeBin}:/usr/bin:/bin` }));
    assert.ok(!context.includes("not on this session's PATH"));
    assert.ok(!context.includes("~/.local/bin/hws"));
  });

  it("never mentions Agent Brief", () => {
    homeStub();
    assert.ok(!contextOf(run(HOOK, { bundle: HERDR_APP })).includes("Agent Brief"));
  });

  it("leaves out the outputs paragraph in another app's terminal", () => {
    homeStub({ current: ":", match: matchBody("checkout demo") });
    assert.ok(!contextOf(run(HOOK, { bundle: "com.apple.Terminal" })).includes("hws output add"));
  });

  it("teaches only the Herdr app paragraphs outside a workspace in a Herdr app terminal", () => {
    homeStub({ current: ":" });
    assert.equal(contextOf(run(HOOK, { bundle: HERDR_APP })), `${TERMINAL}\n\n${HERDR_TAIL}`);
  });

  it("names this terminal's address right after the workspace line", () => {
    homeStub();
    assert.ok(contextOf(run(HOOK, { bundle: HERDR_APP, terminal: "t9z" })).startsWith(`${LINE}\n\nThis session runs in the Herdr terminal t9z,`));
  });

  it("leaves out the note editor in another app's terminal", () => {
    homeStub({ current: ":", match: matchBody("checkout demo") });
    assert.ok(!contextOf(run(HOOK, { bundle: "com.apple.Terminal" })).includes("hws surface open"));
  });

  it("leaves out the paragraph in another app's terminal", () => {
    homeStub();
    assert.equal(contextOf(run(HOOK, { bundle: "com.apple.Terminal" })), LINE);
  });

  it("treats a terminal id as Herdr on Linux, where no bundle id exists", () => {
    homeStub();
    const context = contextOf(run(HOOK, { platform: "linux" }));

    assert.ok(context.startsWith(`${LINE}\n\n`));
    assertTaskList(context);
  });

  it("stays silent in a Herdr app with no terminal id", () => {
    homeStub();
    assertSilent(run(HOOK, { bundle: HERDR_APP, terminal: "" }));
  });

  it("stays silent and skips hws with no terminal id", () => {
    homeStub();
    assertSilent(run(HOOK, { terminal: "" }));
    assert.deepEqual(calls(), []);
  });

  it("stays silent in a normal terminal, where the line is empty", () => {
    homeStub({ current: ":" });
    assertSilent(run(HOOK));
  });

  it("stays silent when hws is missing", () => {
    assertSilent(run(HOOK));
  });

  it("stays silent when node is missing", () => {
    homeStub();
    assertSilent(run(HOOK, { path: "/usr/bin:/bin" }));
    assert.deepEqual(calls(), []);
  });

  it("still returns the line when register fails", () => {
    homeStub({ register: `echo '{"error":"no such terminal"}'; exit 1` });
    const result = run(HOOK);

    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.additionalContext, LINE);
    assert.deepEqual(calls(), WORKSPACE_CALLS);
  });

  it("stays silent when current fails", () => {
    homeStub({ current: "echo oops >&2; exit 1" });
    assertSilent(run(HOOK));
  });

  it("stops waiting on a hung hws", () => {
    homeStub({ register: "sleep 8", current: "sleep 8" });
    const result = run(HOOK);

    assertSilent(result);
    assert.ok(result.elapsed < 5000, `took ${result.elapsed}ms`);
  });

  for (const [name, input] of [
    ["malformed JSON", "{not json"],
    ["empty stdin", ""],
    ["a JSON null", "null"],
    ["no session id", '{"cwd":"/tmp"}'],
    ["a non-string session id", '{"session_id":42}'],
  ]) {
    it(`stays silent and skips hws on ${name}`, () => {
      homeStub();
      assertSilent(run(HOOK, { input }));
      assert.deepEqual(calls(), []);
    });
  }

  it("prefers ~/.local/bin over PATH", () => {
    homeStub();
    stub(join(dir, "elsewhere"));
    run(HOOK, { path: `${join(dir, "elsewhere")}:${nodeBin}:/usr/bin:/bin` });

    assert.deepEqual(new Set(calls().map((call) => call.split(" ")[0])), new Set(["bin"]));
  });

  it("falls back to PATH", () => {
    stub(join(dir, "elsewhere"));
    const result = run(HOOK, { path: `${join(dir, "elsewhere")}:${nodeBin}:/usr/bin:/bin` });

    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.additionalContext, LINE);
    assert.deepEqual(new Set(calls().map((call) => call.split(" ")[0])), new Set(["elsewhere"]));
  });

  it("sets a timeout above the script's own limits", () => {
    const config = JSON.parse(readFileSync(join(ROOT, "hooks", "hooks.json"), "utf8"));
    const [hook] = config.hooks.SessionStart[0].hooks;

    assert.equal(hook.timeout, 6);
    assert.match(hook.command, /\$\{CLAUDE_PLUGIN_ROOT\}/);
  });
});

describe("stop hook", () => {
  const stopInput = (message) => JSON.stringify({ hook_event_name: "Stop", last_assistant_message: message });

  function expectCapture() {
    const dir = join(home, ".local", "state", "herdr-workspaces", "capture");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "t13"), "");
  }

  it("skips a terminal with nothing to report", () => {
    homeStub();
    assertSilent(run(STOP_HOOK, { input: stopInput("Changed the token check") }));
    assert.deepEqual(calls(), []);
  });

  it("copies the closing message to the board", () => {
    homeStub();
    expectCapture();
    const result = run(STOP_HOOK, { input: stopInput("-Changed the token check") });

    assertSilent(result);
    assert.deepEqual(calls(), ["bin todo capture --terminal t13 --text=-Changed the token check --json"]);
  });

  it("does nothing without a message or outside Herdr", () => {
    homeStub();
    expectCapture();
    assertSilent(run(STOP_HOOK, { input: JSON.stringify({ hook_event_name: "Stop" }) }));
    assertSilent(run(STOP_HOOK, { input: stopInput("done"), terminal: null }));
    assertSilent(run(STOP_HOOK, { input: "not json" }));
    assert.deepEqual(calls(), []);
  });

  it("sets a timeout above the script's own limits", () => {
    const config = JSON.parse(readFileSync(join(ROOT, "hooks", "hooks.json"), "utf8"));
    const [hook] = config.hooks.Stop[0].hooks;

    assert.equal(hook.timeout, 5);
    assert.match(hook.command, /stop\.sh/);
  });
});

describe("workspace summary", () => {
  it("prints the manifest in a workspace", () => {
    homeStub();
    const result = run(SUMMARY);

    assert.equal(result.status, 0);
    assert.equal(result.stdout.trim(), MANIFEST);
  });

  it("explains a session outside Herdr", () => {
    assert.match(run(SUMMARY, { terminal: "" }).stdout, /not running in a Herdr terminal/);
  });

  it("explains a normal terminal", () => {
    homeStub({ current: ":" });
    assert.match(run(SUMMARY).stdout, /normal Herdr tab/);
  });

  it("explains a missing hws", () => {
    assert.match(run(SUMMARY).stdout, /not installed/);
  });

  for (const [name, options] of [
    ["the line", { current: "exit 1" }],
    ["the manifest", { json: "exit 1" }],
  ]) {
    it(`explains a failure reading ${name}`, () => {
      homeStub(options);
      const result = run(SUMMARY);

      assert.equal(result.status, 0);
      assert.match(result.stdout, /could not read/);
    });
  }
});

it("skips inventory on compaction while retaining workspace and decision context", () => {
  homeStub({ tidy: status() });
  const context = contextOf(run(HOOK, { input: JSON.stringify({ ...JSON.parse(STDIN), source: "compact" }) }));
  assert.match(context, /hws context/);
  assert.ok(context.includes(FRESHNESS));
  assert.deepEqual(calls(), WORKSPACE_CALLS.filter((cmd) => !cmd.includes("artifact scan")));
});

it("the optional Codex hook registers a root thread only in a Herdr terminal", () => {
  homeStub();
  const runEvent = (event, terminal = "t13") => {
    const result = spawnSync(process.execPath, [join(ROOT, "hooks", "codex-start.mjs")], {
      env: { HOME: home, PATH: nodeBin + ":/usr/bin:/bin", HC_TERMINAL_ID: terminal },
      input: JSON.stringify({ ...JSON.parse(STDIN), ...event }), encoding: "utf8",
    });
    assertSilent(result);
  };
  runEvent({ agent_id: "child" });
  runEvent({ hook_event_name: "SubagentStart" });
  runEvent({}, "");
  assert.deepEqual(calls(), []);
  runEvent({ source: "resume" });
  assert.deepEqual(calls(), [`bin register --tool codex --terminal t13 --session sess-1 --folder ${FOLDER} --json`]);
});
