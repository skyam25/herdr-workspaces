import test from "node:test";
import assert from "node:assert/strict";
import { Conversation, records } from "../hws-chat/core/chat-log.js";
import { briefLabel, condensedActivity, taskPreview } from "../hws-chat/core/chat-view.js";
import { workerPrompt } from "../../core/worker-prompt.js";

test("only the initial task brief folds, with the card title as its preview", () => {
  const text = workerPrompt({ items: [{ id: "t1", title: "Check consent", notes: "see the form" }], packet: "", owns: [], avoid: [] });
  assert.equal(taskPreview(text), "Check consent");
  assert.equal(briefLabel({ text }, 0, { task: true, start: 0 }), "Task brief");
  assert.equal(briefLabel({ text }, 1, { task: true, start: 0 }), null);
  assert.equal(briefLabel({ text }, 0, { task: true, start: 22 }), null);
});

function chat(failed = false) {
  const conv = new Conversation("codex");
  let n = 0;
  const add = (payload) => conv.feed(records(`P 0 100\n${++n}\tJ\t${JSON.stringify({ type: "response_item", payload })}\n`).records);
  const say = (phase) => add({ type: "message", phase, role: "assistant", content: [{ type: "output_text", text: phase }] });
  add({ type: "message", role: "user", content: [{ type: "input_text", text: "Check consent" }] });
  for (let i = 0; i < 6; i++) {
    say("commentary");
    add({ type: "function_call", name: "exec_command", call_id: "call" + i, arguments: JSON.stringify({ cmd: "ls" }) });
    conv.feed(records(`P 0 100\n${++n}\tR\tcall${i}${failed ? " FAILED" : ""}\n`).records);
  }
  say("final_answer");
  return conv.items;
}

test("six updates and six completed calls fold into one expandable row, Find restores the full turn", () => {
  const items = chat();
  assert.equal(items.length, 14);
  const folded = condensedActivity(items, new Set(), "");
  assert.deepEqual(folded.map((x) => x.kind), ["user", "brief", "agent"]);
  assert.equal(folded[1].label, "6 updates · 6 actions");
  assert.deepEqual(condensedActivity(items, new Set([folded[1].id]), "").filter((x) => !x.activity), items);
  assert.equal(condensedActivity(items, new Set(), "consent"), items);
});

test("questions, approvals, ambiguous phases, failures and unfinished work stay visible", () => {
  const items = chat();
  for (const input of [chat(true), items.slice(0, -1), items.map((x) => ({ ...x, phase: undefined })),
    ...["Which plan?", "Need approval", "Tests failed"].map((text) => items.map((x) => ({ ...x, text })))]) {
    assert.deepEqual(condensedActivity(input, new Set(), ""), input);
  }
});
