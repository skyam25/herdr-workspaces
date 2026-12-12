import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./harness.mjs";
import { waitForChange } from "../hws-chat/watch.js";

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test("a day of quiet chat polls leaves no outstanding folder watches", async () => {
  let active = 0;
  setup({ watchResult() {
    active++;
    const { promise, resolve } = deferred();
    promise.cancel = () => { active--; resolve([]); };
    return promise;
  } });
  for (let tick = 0; tick < 21600; tick++) {
    await waitForChange({ sleep: async () => {} }, "/quiet", 4000);
    assert.equal(active, 0);
  }
});

test("an early change wakes chat and an unavailable watch falls back to polling", async () => {
  for (const result of [["changed"], [], null]) {
    const poll = deferred();
    let finished = false;
    setup({ watchResult() {
      const watch = result ? Promise.resolve(result) : Promise.reject(new Error("watch limit"));
      watch.cancel = () => {};
      return watch;
    } });
    const waiting = waitForChange({ sleep: () => poll.promise }, "/logs", 5000).then(() => { finished = true; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(finished, Boolean(result?.length));
    poll.resolve();
    await waiting;
  }
});
