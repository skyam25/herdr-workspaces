import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { sandbox } from './helpers.js';

function write(path, content, old = true) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  if (old) utimesSync(path, 1, 1);
  return path;
}

const scan = (box, m) => box.json(['scratch', 'review', '--workspace', m.id]);
const place = (box, m) => box.json(['place', 'scratch', '--workspace', m.id]).path;
const byPath = (result) => Object.fromEntries(result.items.map(item => [item.path, item]));

test('scratch review neither creates the folder nor prunes idle work', t => {
  const box = sandbox(t);
  const m = box.app();
  const other = box.throwaway();
  box.age(other.id, 48);
  box.setState({ selected: m.id });
  box.clearCalls();
  const result = scan(box, m);
  assert.equal(result.exists, false);
  assert.equal(existsSync(result.root), false);
  assert.deepEqual(result.items, []);
  assert.equal(result.bytes, 0);
  assert.deepEqual(box.calls(), []);
});

test('only verified old copies and reproducible cache files qualify, and the scan is read only', t => {
  const box = sandbox(t);
  const m = box.app();
  const root = join(m.folder, 'Temp files');
  const saved = write(join(m.folder, 'report.pdf'), 'abc');
  box.rewriteManifest(m.id, data => ({ ...data, places: { scratch: 'Temp files' },
    artifacts: [{ id: 'a1', type: 'file', title: 'Report', path: saved }] }));
  const before = box.manifest(m.id);
  for (const name of ['copy.pdf', 'original.md', 'drafts/unsent.json', 'diagram.mmd', 'latest.pdf']) {
    write(join(root, name), 'abc', name !== 'latest.pdf');
  }
  write(join(root, 'same-size.pdf'), 'abd');
  write(join(root, 'screen.png'), 'png data');
  write(join(root, 'analysis.py'), 'print(1)');
  write(join(root, '__pycache__/analysis.cpython-313.pyc'), 'compiled');
  write(join(root, '__pycache__/lost.cpython-313.pyc'), 'unique');
  const result = scan(box, m);
  assert.equal(result.root, root);
  assert.deepEqual(result.warnings, []);
  const items = byPath(result);
  assert.match(items['copy.pdf'].reason, /Identical.*Report/);
  assert.equal(items['copy.pdf'].group, 'suggested');
  assert.equal(items['__pycache__/analysis.cpython-313.pyc'].group, 'suggested');
  assert.equal(items['__pycache__/lost.cpython-313.pyc'].group, 'review');
  for (const name of ['original.md', 'drafts/unsent.json', 'diagram.mmd', 'latest.pdf']) assert.equal(items[name].group, 'protected');
  for (const name of ['same-size.pdf', 'screen.png', 'analysis.py']) assert.equal(items[name].group, 'review');
  assert.deepEqual(result.groups.suggested, { count: 2, bytes: 11 });
  assert.equal(result.bytes, result.items.reduce((sum, item) => sum + item.size, 0));
  assert.deepEqual(box.manifest(m.id), before);
  assert.equal(readFileSync(join(root, 'copy.pdf'), 'utf8'), 'abc');
  assert.deepEqual(box.actions(), []);
});

test('notes, decisions, archived tasks, open files and local Claude and Codex records protect files', t => {
  const box = sandbox(t);
  const m = box.app();
  const root = place(box, m);
  const names = ['linked file.png', 'decision.pdf', 'task.txt', 'open.csv', 'history.csv', 'worker.csv'];
  for (const name of names) write(join(root, name), 'old');
  box.transcript(m, 'c1', { prompt: 'private contents in history.csv' });
  box.json(['register', '--tool', 'codex', '--terminal', m.terminals[0].terminal, '--session', 'x1', '--folder', m.folder]);
  write(join(box.environment.CODEX_HOME, 'archived_sessions', 'rollout-2026-12-17T10-30-00-x1.jsonl'),
    '{"type":"session_meta","payload":{"id":"x1"}}\n{"text":"private worker.csv"}');
  box.rewriteManifest(m.id, data => ({ ...data, places: { current: 'current.md', decisions: 'decisions' },
    surfaces: [{ id: 'n', file: join(root, 'open.csv') }] }));
  write(join(m.folder, 'current.md'), 'See [evidence](linked%20file.png)');
  write(join(m.folder, 'decisions', 'decisions.md'), 'Check decision.pdf');
  write(join(box.root, 'todos', m.id + '.json'), JSON.stringify({ items: [{ archived: true, report: 'See task.txt' }] }));
  const result = scan(box, m);
  assert.deepEqual(result.warnings, []);
  assert.doesNotMatch(JSON.stringify(result), /private contents|private worker/);
  const items = byPath(result);
  for (const name of names) assert.equal(items[name].group, 'protected', name);
  assert.match(items['linked file.png'].reason, /current note/);
  assert.match(items['decision.pdf'].reason, /decision log/);
  assert.match(items['task.txt'].reason, /task record/);
  assert.match(items['history.csv'].reason, /session history/);
  assert.match(items['worker.csv'].reason, /session history/);
});

test('incomplete history and symbolic links cannot generate suggestions or expose other directories', t => {
  const box = sandbox(t);
  const m = box.throwaway();
  write(join(m.folder, 'source.py'), 'print(1)');
  write(join(m.folder, '__pycache__/source.cpython-313.pyc'), 'cache');
  box.json(['register', '--tool', 'codex', '--terminal', m.terminals[0].terminal, '--session', 'cx']);
  write(join(box.environment.CODEX_HOME, 'sessions', 'rollout-2026-12-17T01-30-00-cx.jsonl'), '{"type":"session_meta","payload":{"id":"different"}}');
  const result = scan(box, m);
  assert.ok(result.warnings.some(w => /Codex/.test(w)));
  assert.equal(result.groups.suggested.count, 0);
  symlinkSync(box.homeDir, join(m.folder, 'outside'));
  assert.equal(scan(box, m).items.length, 2);
});

test('foreign scratch paths remain protected and root links are refused', t => {
  const box = sandbox(t);
  const m = box.app();
  box.rewriteManifest(m.id, data => ({ ...data, places: { scratch: { path: 'external', writer: 'other' } } }));
  write(join(m.folder, 'external', 'image.png'), 'working copy');
  assert.equal(scan(box, m).items[0].group, 'protected');
  symlinkSync(box.homeDir, join(m.folder, 'linked'));
  box.rewriteManifest(m.id, data => ({ ...data, places: { scratch: 'linked' } }));
  assert.match(box.hws(['scratch', 'review', '--workspace', m.id]).stderr, /directory/);
});

test('a tracked artifact through a relative directory alias is never its own saved copy', t => {
  const box = sandbox(t);
  const m = box.app();
  const root = place(box, m);
  write(join(root, 'only.pdf'), 'only copy');
  symlinkSync(root, join(m.folder, 'alias'));
  box.rewriteManifest(m.id, data => ({ ...data, artifacts: [{ id: 'a', type: 'file', path: 'alias/only.pdf' }] }));
  const result = scan(box, m);
  assert.equal(result.items[0].group, 'protected');
  assert.equal(result.groups.suggested.count, 0);
});
