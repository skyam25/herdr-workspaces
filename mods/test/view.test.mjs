import assert from "node:assert/strict";
import { test } from "node:test";

import { SHARED_TABS, closeTab, formatBadge, formatBytes, kindOf, langOf, mergeTabs, shortTabName, stepTab } from "../hws-view/files.js";
import { handleLink } from "../hws-view/link.js";
import { inboxFile } from "../hws-view/open.js";
import { hwsCalls, mount, setup } from "./harness.mjs";

function viewWorld(overrides = {}) {
  const sharedValues = {};
  const sharedSets = [];
  const notices = [];
  const H = setup({
    sharedValues,
    sharedSets,
    notices,
    panes: [{ pane: "p1", terminal: "t1", tab: "tb1", focused: true }],
    spaces: [{ id: "spc1", machine: null, tabs: [{ id: "tb1", name: "Work", status: null }] }],
    other: (cmd, args) => {
      if (cmd === "sh" && args[2] === "hws-view-img") return { code: 0, stdout: "123-photo.jpg\t1892 1182\t420000\n", stderr: "" };
      if (cmd === "sh" && args[2] === "hws-view-doc") return { code: 0, stdout: "456-preview.png\t1200 1600\t1200000\n", stderr: "" };
      if (cmd === "sh" && args[2] === "hws-view-textutil") return { code: 0, stdout: "4096\n---HWS-VIEW-BYTES---\nExtracted doc body\nLine two", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
    ...overrides,
  });
  // Keep sharedValues live as setShared runs.
  const origPush = H.sharedSets.push.bind(H.sharedSets);
  H.sharedSets.push = (entry) => {
    H.sharedValues[entry.key] = entry.value;
    return origPush(entry);
  };
  return H;
}

test("files helpers classify images, html, markdown, office docs and code", () => {
  assert.equal(kindOf("/a/korean-white.JPG"), "image");
  assert.equal(kindOf("/a/diagram.svg"), "image");
  assert.equal(kindOf("/a/report.html"), "html");
  assert.equal(kindOf("/a/page.HTM"), "html");
  assert.equal(kindOf("/a/notes.md"), "markdown");
  assert.equal(kindOf("/a/spec.docx"), "doc-text");
  assert.equal(kindOf("/a/deck.pdf"), "doc-preview");
  assert.equal(kindOf("/a/sheet.xlsx"), "doc-preview");
  assert.equal(kindOf("/a/app.ts"), "text");
  assert.equal(formatBadge("/a/photo.jpeg"), "JPG");
  assert.equal(formatBadge("/a/notes.markdown"), "MD");
  assert.equal(langOf("/a/app.tsx"), "js");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(shortTabName("/a/korean-white-vs-camera.jpg", 22), "korean-whit…camera.jpg");
});

test("tab list helpers merge, step and close tabs cleanly", () => {
  const one = mergeTabs([], ["/a/one.jpg", "/a/two.png"], null, 12);
  assert.deepEqual(one.tabs, [{ path: "/a/one.jpg", line: null, terminal: null }, { path: "/a/two.png", line: 12, terminal: null }]);
  assert.equal(one.active, "/a/two.png");
  const dup = mergeTabs(one.tabs, ["/a/one.jpg"], "/a/one.jpg", null);
  assert.equal(dup.tabs.length, 2);
  assert.equal(dup.active, "/a/one.jpg");
  assert.equal(stepTab(dup.tabs, "/a/one.jpg", 1), "/a/two.png");
  assert.equal(stepTab(dup.tabs, "/a/one.jpg", -1), "/a/two.png");
  const closed = closeTab(dup.tabs, "/a/one.jpg", "/a/one.jpg");
  assert.deepEqual(closed, { tabs: [{ path: "/a/two.png", line: 12, terminal: null }], active: "/a/two.png" });
  assert.deepEqual(closeTab(closed.tabs, "/a/two.png", "/a/two.png"), { tabs: [], active: null });
});

test("link handler opens an image in a new hws-view split pane and reuses it on a second click", async () => {
  const H = viewWorld();
  const r1 = await handleLink({
    link: { kind: "file", raw: "/w/one.jpg", path: "/w/one.jpg" },
    source: { terminal: "t1", machine: null, cwd: "/w", pane: "p1", tab: "tb1", space: "spc1" },
  });
  assert.equal(r1, "handled");
  assert.deepEqual(H.runs.at(-1), {
    name: "pane.split",
    args: { direction: "right", pane: "p1", mod: "hws-view", props: { tab: "tb1", files: ["/w/one.jpg"], terminal: "t1" } },
  });

  // Viewer pane is now open in tb1; a second Cmd-click reuses it instead of splitting again.
  H.panes.push({ pane: "pv1", terminal: null, mod: "hws-view", tab: "tb1", focused: false });
  const r2 = await handleLink({
    link: { kind: "file", raw: "/w/two.py:42", path: "/w/two.py", line: 42 },
    source: { terminal: "t1", machine: null, cwd: "/w", pane: "p1", tab: "tb1", space: "spc1" },
  });
  assert.equal(r2, "handled");
  assert.deepEqual(H.runs.at(-1), { name: "pane.focus", args: { pane: "pv1" } });
  assert.deepEqual(H.sharedValues[SHARED_TABS].tb1.tabs, [
    { path: "/w/one.jpg", line: null, terminal: "t1" },
    { path: "/w/two.py", line: 42, terminal: "t1" },
  ]);
  assert.equal(H.sharedValues[SHARED_TABS].tb1.active, "/w/two.py");
});

test("macOS HTML links open the resolved file directly without starting a review or pane", async () => {
  const H = viewWorld({ window: { platform: "macos" } });
  const source = { terminal: "t1", machine: null, cwd: "/w", pane: "p1", tab: "tb1", space: "spc1" };
  const paths = ["/w/09-views/check-in.html", "/w/Peter's draft #1 & $(test).HTM"];
  for (const path of paths) {
    const raw = path === paths[0] ? "./09-views/check-in.html" : "file://" + encodeURI(path).replace("#", "%23");
    assert.equal(await handleLink({ link: { kind: "file", raw, path }, source }), "handled");
  }
  assert.deepEqual(H.calls, paths.map(path => ({ command: "/usr/bin/open", args: [path] })));
  assert.deepEqual(H.runs, []);
  assert.deepEqual(H.notices, []);
});

test("macOS HTML links report an opener failure once without starting a second action", async () => {
  const H = viewWorld({ window: { platform: "macos" }, other: () => ({ code: 1, stderr: "No application found.\n" }) });
  assert.equal(await handleLink({ link: { kind: "file", path: "/w/page.html" } }), "handled");
  assert.deepEqual(H.notices, [{ title: "Couldn't open page.html", body: "No application found.", level: "error" }]);
  assert.equal(H.calls.length, 1);
});

test("Linux HTML links still open the interactive page review surface", async () => {
  const H = viewWorld({ window: { platform: "linux" }, hws: { "surface open": { id: "s1", pane: "p2" } } });
  const res = await handleLink({
    link: { kind: "file", raw: "/w/preview.html", path: "/w/preview.html" },
    source: { terminal: "t1", machine: null, cwd: "/w", pane: "p1", tab: "tb1", space: "spc1" },
  });
  assert.equal(res, "handled");
  assert.deepEqual(hwsCalls(H).at(-1).args, [
    "surface", "open", "--type", "page", "--file", "/w/preview.html", "--terminal", "t1", "--json",
  ]);
});

test("link handler passes remote, missing or non-file clicks through", async () => {
  const H = viewWorld({ window: { platform: "macos" } });
  assert.equal(await handleLink({ link: { kind: "url", raw: "https://example.com", url: "https://example.com" }, source: {} }), "pass");
  assert.equal(await handleLink({ link: { kind: "file", raw: "x.png", path: null }, source: {} }), "pass");
  assert.equal(await handleLink({ link: { kind: "file", raw: "/r/a.png", path: "/r/a.png" }, source: { machine: "devbox" } }), "pass");
  assert.equal(await handleLink({ link: { kind: "file", raw: "file://host/w/page.html", path: null } }), "pass");
  assert.equal(await handleLink({ link: { kind: "file", path: "/w/page.html" }, source: { machine: "devbox" } }), "pass");
  assert.equal(await handleLink({ link: { kind: "file", path: "-a.html" } }), "pass");
  assert.deepEqual(H.calls, []);
});

test("Review follows each file's opener through links, CLI reuse and tab switches", async () => {
  const H = viewWorld({ files: { "/a.md": "a", "/b.md": "b" } });
  H.panes.push({ pane: "p2", terminal: "t2", tab: "tb1" }, { pane: "pv", mod: "hws-view", tab: "tb1" });
  const m = await mount("hws-view", { pane: "pv", tab: "tb1", terminal: "t2", files: ["/a.md"] }, H);
  const review = async (file, ...owner) => {
    await m.click("view-review");
    assert.deepEqual(hwsCalls(H).at(-1).args, ["surface", "open", "--type", "page", "--file", file, ...owner, "--json"]);
  };
  await review("/a.md", "--terminal", "t2");
  await handleLink({ link: { kind: "file", path: "/b.md" }, source: { terminal: "t1", tab: "tb1", pane: "p1" } });
  m.render();
  await m.settle();
  await review("/b.md", "--terminal", "t1");
  await m.key("left");
  await review("/a.md", "--terminal", "t2");

  H.files[inboxFile("tb1")] = JSON.stringify({ tab: "tb1", pane: "pv", terminal: "t2", files: ["/b.md"], seq: 1 });
  await m.view.readInbox(m.cx);
  await m.settle();
  await review("/b.md", "--terminal", "t2");
  H.panes[1] = { pane: "chat", mod: "hws-chat", tab: "tb1" };
  H.terminals = [{ address: "t2", state: "live", labels: { "herdr.chat": "chat" } }];
  await review("/b.md", "--terminal", "t2", "--beside-pane", "chat", "--space", "spc1");
  H.terminals[0].state = "finished";
  await review("/b.md", "--standalone");
});

test("files selected manually never adopt a terminal in the same tab", async () => {
  const H = viewWorld({ files: { "/notes.md": "Notes" }, filePickResult: ["/page.html", "/notes.md"] });
  const m = await mount("hws-view", { pane: "pv", tab: "tb1", pick: true }, H);
  await m.click("view-review");
  assert.deepEqual(hwsCalls(H).map(({ args }) => args.slice(5)), [
    ["/page.html", "--standalone", "--json"],
    ["/notes.md", "--standalone", "--json"],
  ]);
});

test("a fresh pane ignores a closed pane's inbox and refreshes equal-length edits for its own requests", async () => {
  const request = (pane, file, seq) => JSON.stringify({ pane, tab: "tb1", files: [file], seq });
  const inbox = inboxFile("tb1");
  const H = viewWorld({ files: { [inbox]: request("closed", "/old.md", 1), "/code.js": "let x=1;" } });
  const m = await mount("hws-view", { pane: "pv", tab: "tb1", files: ["/code.js"] }, H);
  assert.deepEqual(m.view.tabs.map((item) => item.path), ["/code.js"]);
  const first = m.view.editor;
  assert.equal(first.options.value, "let x=1;");
  H.files["/code.js"] = "let x=2;";
  H.files[inbox] = request("pv", "/code.js", 2);
  await m.view.readInbox(m.cx);
  await m.settle();
  assert.equal(first.released, true);
  assert.equal(m.view.editor.options.value, "let x=2;");
  await m.key("x");
  await m.view.readInbox(m.cx);
  assert.equal(m.view.tabs.length, 0);
});

test("hws-view renders images, switches tabs, copies paths, toggles path bar and closes", async () => {
  const H = viewWorld({
    panes: [
      { pane: "p1", terminal: "t1", tab: "tb1", focused: false },
      { pane: "pv1", terminal: null, mod: "hws-view", tab: "tb1", focused: true },
    ],
    files: { "/w/notes.md": "# Title\n\nBody text" },
  });
  const m = await mount("hws-view", { pane: "pv1", tab: "tb1", files: ["/w/korean-white-camera.jpg", "/w/notes.md"] }, H);
  // Active tab starts on the last file (/w/notes.md).
  assert.match(m.text(), /MD · 3 lines/);
  assert.equal(m.has("view-review"), true);
  assert.equal(m.has("view-md-mode"), true);

  // Switch to the image tab with Left arrow.
  await m.key("left");
  assert.match(m.text(), /JPG · 1892 × 1182/);
  assert.equal(m.has("view-stage"), true);

  // Toggle path bar and copy path.
  assert.equal(m.has("view-path"), false);
  await m.key("p");
  assert.equal(m.has("view-path"), true);
  await m.key("c");
  assert.equal(H.clipboard, "/w/korean-white-camera.jpg");

  // Close the active tab -> falls back to notes.md; close last tab -> closes pane.
  await m.key("x");
  assert.match(m.text(), /MD · 3 lines/);
  await m.key("x");
  assert.deepEqual(H.runs.at(-1), { name: "pane.close", args: { pane: "pv1" } });
});

test("hws-view previews PDFs via Quick Look and DOCX via extracted text", async () => {
  const H = viewWorld({
    panes: [{ pane: "pv1", terminal: null, mod: "hws-view", tab: "tb1", focused: true }],
  });
  const m = await mount("hws-view", { pane: "pv1", tab: "tb1", files: ["/w/deck.pdf", "/w/memo.docx"] }, H);
  assert.match(m.text(), /DOCX · 2 lines · extracted text/);
  await m.key("left");
  assert.match(m.text(), /PDF · Quick Look/);
  assert.equal(m.has("view-stage"), true);
});

test("Viewer distinguishes duplicate names and restores Markdown mode and image position per tab", async () => {
  const H = viewWorld({ files: { "/old/plan.md": "# Old", "/new/plan.md": "# New" } });
  H.panes.push({ pane: "pv", mod: "hws-view", tab: "tb1" });
  const m = await mount("hws-view", { tab: "tb1", pane: "pv", files: ["/photo.jpg", "/old/plan.md"] }, H);
  await m.click("view-md-mode");
  await handleLink({ link: { kind: "file", path: "/new/plan.md" }, source: { tab: "tb1", pane: "p1" } });
  m.render();
  await m.settle();
  assert.match(m.text(), /old\/plan.md.*new\/plan.md.*# New/);
  await m.key("left");
  assert.equal(m.view.editor.options.value, "# Old");
  await m.key("left");
  await m.key("1");
  m.view.onStageWheel(m.view.activeData(), { delta: { x: 42, y: 52 } }, m.cx);
  await m.key("right");
  await m.key("left");
  assert.deepEqual([m.view.scale, m.view.ox, m.view.oy, m.view.fit], [1, 42, 52, false]);
  assert.match(m.text(), /x close tab.*esc close Viewer/);
  assert.equal(m.view.strip.scrolledTo.at(-1), 0);
  await m.key("x");
  assert.equal(m.view.positions.has("/photo.jpg"), false);
});

test("a code link selects the requested line again on reuse and a plain open clears it", async () => {
  const H = viewWorld({ files: { "/main.js": "⭐️ test\r\nsecond\r\nthird" } });
  const m = await mount("hws-view", { pane: "pv", tab: "tb1", files: ["/main.js"], line: 2 }, H);
  assert.deepEqual(m.view.editor.selection, { start: 9, end: 15 });
  for (const line of [3, null]) {
    await handleLink({ link: { kind: "file", path: "/main.js", line }, source: { tab: "tb1", pane: "p1" } });
    m.render();
    await m.settle();
    assert.deepEqual(m.view.editor.selection, line ? { start: 17, end: 22 } : undefined);
  }
  assert.doesNotMatch(m.text(), /:3/);
});

test("Linux HTML links and the Review button warn when the existing recipient differs", async () => {
  const H = viewWorld({ window: { platform: "linux" }, files: { "/plan.md": "draft" }, hws: { "surface open": { warning: "This review belongs to t2." } } });
  const m = await mount("hws-view", { pane: "pv", tab: "tb1", files: ["/plan.md"], terminal: "t1" }, H);
  await m.click("view-review");
  await handleLink({ link: { kind: "file", path: "/plan.html" }, source: { tab: "tb1", terminal: "t1" } });
  assert.deepEqual(H.notices.map((notice) => notice.body), ["This review belongs to t2.", "This review belongs to t2."]);
});

test("Viewer preserves its tab list on reload while the pane is still in the layout", async () => {
  const H = viewWorld({ panes: [{ pane: "pv", mod: "hws-view", tab: "tb1" }] });
  const m = await mount("hws-view", { pane: "pv", tab: "tb1", files: ["/file.js"] }, H);
  await m.view.close();
  assert.equal(H.sharedValues[SHARED_TABS].tb1.active, "/file.js");
});

test("Viewer bounds loaded previews, reloads evicted text and releases the closed pane", async () => {
  const paths = Array.from({ length: 20 }, (_, i) => "/file-" + i + ".js");
  const H = viewWorld({ files: Object.fromEntries(paths.map((p) => [p, p])) });
  const m = await mount("hws-view", { pane: "pv", tab: "tb1", files: paths }, H);
  for (const path of paths) {
    m.view.selectTab(path, m.cx);
    await m.settle();
  }
  assert.equal(m.view.tabs.length, paths.length);
  assert.equal(m.view.content.size, 6);
  assert.ok(!m.view.content.has(paths[0]));
  H.files[paths[0]] = "updated";
  m.view.selectTab(paths[0], m.cx);
  await m.settle();
  assert.equal(m.view.editor.options.value, "updated");
  await m.view.close();
  assert.equal(m.view.strip.released, true);
  assert.equal(m.view.content.size, 0);
  assert.equal(H.sharedValues[SHARED_TABS].tb1, undefined);
});
