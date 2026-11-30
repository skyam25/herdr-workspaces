import test from "node:test";
import assert from "node:assert/strict";
import { mount, setup } from "./harness.mjs";
import { UNREAD, isMarked, setMarked, settleMarks, shownStatus } from "../hws-panel/unread.js";

const space = (id, extra = {}) => ({ id, machine: null, active: false, status: "idle", tabs: [], ...extra });

function world(spaces, marks) {
  return setup({ spaces, sharedValues: marks ? { [UNREAD]: marks } : {}, sharedSets: [] });
}

const lastSet = (H) => H.sharedSets.at(-1)?.value;

test("marking the space on screen holds until the person leaves and comes back", () => {
  const H = world([space("a", { active: true }), space("b")]);
  setMarked("a", true);
  assert.deepEqual(lastSet(H), { a: { away: false } });

  H.sharedValues[UNREAD] = lastSet(H);
  settleMarks();
  assert.equal(H.sharedSets.length, 1, "still on screen, so nothing changes");

  H.spaces = [space("a"), space("b", { active: true })];
  settleMarks();
  H.sharedValues[UNREAD] = lastSet(H);
  assert.deepEqual(lastSet(H), { a: { away: true } });

  H.spaces = [space("a", { active: true }), space("b")];
  settleMarks();
  assert.deepEqual(lastSet(H), {});
});

test("marking another space clears the next time it is shown", () => {
  const H = world([space("a", { active: true }), space("b")]);
  setMarked("b", true);
  assert.deepEqual(lastSet(H), { b: { away: true } });

  H.sharedValues[UNREAD] = lastSet(H);
  H.spaces = [space("a"), space("b", { active: true })];
  settleMarks();
  assert.deepEqual(lastSet(H), {});
});

test("Mark as read removes the mark", () => {
  const H = world([space("a")], { a: { away: true }, b: { away: true } });
  assert.equal(isMarked("a"), true);
  setMarked("a", false);
  assert.deepEqual(lastSet(H), { b: { away: true } });
});

test("a closed space's mark drops once local spaces load, and waits while none have", () => {
  const H = world([], { gone: { away: true } });
  settleMarks();
  assert.equal(H.sharedSets.length, 0);

  H.spaces = [space("a")];
  settleMarks();
  assert.deepEqual(lastSet(H), {});
});

test("a marked space shows Done unless an agent is blocked", () => {
  world([], { a: { away: true }, b: { away: true } });
  assert.equal(shownStatus(space("a", { status: "working" })), "done");
  assert.equal(shownStatus(space("a", { status: null })), "done");
  assert.equal(shownStatus(space("b", { status: "blocked" })), "blocked");
  assert.equal(shownStatus(space("c", { status: "working" })), "working");
});

test("a value that is not an object counts as no marks", () => {
  const H = setup({ spaces: [], sharedValues: { [UNREAD]: ["a"] }, sharedSets: [] });
  assert.equal(isMarked("a"), false);
  assert.equal(shownStatus(space("a")), "idle");
  assert.equal(H.sharedSets.length, 0);
});

test("the space menu offers Mark as unread first, and Mark as read on a marked space", async () => {
  const H = world([space("spc1", { active: true })]);
  H.exec = () => Promise.resolve({ code: 1, stdout: "", stderr: "" });
  let m = await mount("hws-panel", { view: "space-menu", space: "spc1", overlay: "ov1" });
  assert.equal(m.text().split(" | ")[0], "Mark as unread");
  await m.click("row-menu-unread");
  assert.deepEqual(lastSet(H), { spc1: { away: false } });

  H.sharedValues[UNREAD] = lastSet(H);
  m = await mount("hws-panel", { view: "space-menu", space: "spc1", overlay: "ov1" });
  assert.equal(m.text().split(" | ")[0], "Mark as read");
});

const nodes = (el, out = []) => {
  const n = el?.node ?? el;
  if (!n || typeof n !== "object") return out;
  out.push(n);
  for (const c of n.children ?? []) nodes(c, out);
  return out;
};
const doneDots = (view, id) => nodes(nodes(view.render()).find((n) => n.id === id)).filter((n) => n.bg === "color:done").length;

test("the Spaces list draws a Done dot on a marked space only", async () => {
  world([space("spc1", { active: true, name: "alpha" }), space("spc2", { name: "beta" })], { spc2: { away: true } });
  const view = await mount("hws-spaces");
  assert.equal(doneDots(view, "space-spc1"), 0);
  assert.equal(doneDots(view, "space-spc2"), 1);
});
