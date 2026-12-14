import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { sandbox } from './helpers.js';

test('one checkout workspace links work across runs without spreading topics through a shared worker', (t) => {
  const box = sandbox(t);
  const { id, folder } = box.app('checkout');
  const ws = ['--workspace', id];
  const session = { tool: 'codex', id: 'shared' };
  const cards = [
    { id: 'form', title: 'Guest form', notes: '[topic:guest-checkout] [decision:D-001]', column: 'done', archived: true, report: 'Preview passed. [file:form.html] [commit:abcd123]', session, run: 'design' },
    { id: 'tax', title: 'Tax receipt', notes: '[topic:tax]', column: 'doing', session, run: 'tax' },
    { id: 'copy', title: 'Consent text', notes: '[topic:guest-checkout] [card:form]', column: 'waiting', note: 'Is email optional?', run: 'copy', session: { tool: 'claude', id: 'writer' } },
    { id: 'other', title: 'Guest form', notes: '[card:missing] [session:removed]', column: 'todo' },
  ];
  mkdirSync(join(box.root, 'todos'), { recursive: true });
  writeFileSync(join(box.root, 'todos', id + '.json'), JSON.stringify({ items: cards }));
  box.rewriteManifest(id, (m) => ({ ...m, agents: [{ session: 'removed', tool: 'claude', dropped: true }], artifacts: [
    { id: 'preview', title: 'Guest form', type: 'file', path: join(folder, 'form.html'), sessions: [session] },
    { id: 'comments', title: 'Consent review', type: 'note', reviewOf: 'preview', supersedes: 'old' },
    { id: 'old', type: 'note' },
  ] }));
  box.json(['decision', 'add', ...ws, '--title', 'Require email', '--why', 'Send receipt', '--cites', 'card:form,topic:guest-checkout']);
  box.json(['decision', 'add', ...ws, '--title', 'Optional email', '--why', 'Offer download', '--replaces', 'D-001', '--cites', 'topic:guest-checkout']);
  const path = box.json(['tidy', 'status', ...ws]).places.current;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, '- Review consent [topic:guest-checkout] [artifact:comments]\n- Missing [card:bad]\n');
  const context = (ref) => box.json(['context', ...ws, '--ref', ref]).entries;
  const refs = (ref) => context(ref).map((x) => x.ref).sort();
  assert.deepEqual(refs('topic:guest-checkout'), ['card:copy', 'card:form', 'current:1', 'decision:D-001', 'decision:D-002', 'topic:guest-checkout']);
  assert.deepEqual(refs('card:other'), ['card:other']);
  assert.deepEqual(refs('session:shared'), ['artifact:preview', 'card:form', 'card:tax', 'run:design', 'run:tax', 'session:codex:shared']);
  assert.deepEqual(refs('artifact:comments'), ['artifact:comments', 'artifact:old', 'artifact:preview', 'current:1']);
  assert.equal(context('artifact:preview').find((n) => n.ref === 'card:form').reason, 'Cited by');
  assert.equal(context('decision:D-001').find((n) => n.ref === 'decision:D-002').reason, 'Replaced by');
  assert.ok(refs('card:form').includes('commit:abcd123'));
  const panel = box.json(['agents', '--context', ...ws]).context;
  assert.equal(panel.find((n) => n.ref === 'card:form').archived, true);
  assert.ok(!panel.some((n) => /other|removed|missing|current:2/.test(n.ref)));
  box.inWorkspace('second');
  assert.equal(box.hws(['context', '--space', 'second', '--ref', 'topic:guest-checkout']).code, 1);
});

test('equal provider IDs stay distinct and ambiguous citations cannot open either', (t) => {
  const box = sandbox(t);
  const m = box.app('support');
  const terminal = m.terminals[0].terminal;
  for (const tool of ['claude', 'codex']) {
    box.json(['register', '--tool', tool, '--terminal', terminal, '--session', 'same', '--folder', m.folder]);
  }
  const path = box.json(['tidy', 'status', '--workspace', m.id]).places.current;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, '- Check both [topic:check] [session:same]\n- Codex only [session:codex:same]\n- Claude only [session:claude:same]');
  const context = (ref) => box.json(['context', '--workspace', m.id, '--ref', ref]).entries.map((x) => x.ref);
  assert.deepEqual(context('current:1'), ['current:1', 'topic:check']);
  assert.deepEqual(context('current:2'), ['current:2', 'session:codex:same']);
  assert.deepEqual(context('current:3'), ['current:3', 'session:claude:same']);
  assert.match(box.hws(['session', 'open', '--session', 'same', '--space', m.id]).stderr, /Choose a provider/);
  assert.equal(box.actions().filter((a) => a.includes('tab.new')).length, 0);
});
