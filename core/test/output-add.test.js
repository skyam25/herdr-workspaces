import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { sandbox } from './helpers.js';

const HWS = fileURLToPath(new URL('../../bin/hws', import.meta.url));

// Runs hws from a folder, as an agent's shell does.
function add(box, folder, args, env = {}) {
  const result = spawnSync(HWS, ['output', 'add', ...args, '--json'], { cwd: folder, encoding: 'utf8', env: { ...box.environment, CLAUDE_CODE_SESSION_ID: '', ...env } });
  return { code: result.status, data: result.status === 0 ? JSON.parse(result.stdout) : null, stdout: result.stdout, stderr: result.stderr };
}

const fileOf = (folder, session) => JSON.parse(readFileSync(join(folder, '.feedback', 'outputs', `${session}.json`), 'utf8'));

test('output add declares a file in the registered session folder, where hws outputs reads it', (t) => {
  const box = sandbox(t);
  const folder = box.folder('w');
  mkdirSync(join(folder, 'docs'));
  box.json(['register', '--terminal', 't1', '--session', 's1', '--folder', folder]);

  const result = add(box, join(folder, 'docs'), ['--title', 'Plan', '--path', 'plan.md'], { HC_TERMINAL_ID: 't1' });
  assert.equal(result.code, 0, result.stderr);
  const { declaredAt } = result.data.output;
  assert.deepEqual(result.data.output, { ref: 'docs/plan.md', title: 'Plan', kind: 'markdown', status: 'drafting', tier: 'declared', declaredAt });
  assert.equal(result.data.file, join(folder, '.feedback', 'outputs', 's1.json'));
  assert.deepEqual(fileOf(folder, 's1'), { version: 1, sessionId: 's1', outputs: [result.data.output] });
  assert.equal(readFileSync(join(folder, '.feedback', '.gitignore'), 'utf8'), '*\n');

  const [agent] = box.json(['outputs', '--terminals', 't1']).agents;
  assert.deepEqual(agent.outputs, [result.data.output]);
});

test('a second add with the same ref changes title and status in place and keeps other records', (t) => {
  const box = sandbox(t);
  const folder = box.folder('w');
  const detected = { ref: 'notes.md', kind: 'markdown', tier: 'detected', origin: 'created', writes: 2, future: 'kept' };
  mkdirSync(join(folder, '.feedback', 'outputs'), { recursive: true });
  writeFileSync(join(folder, '.feedback', 'outputs', 's1.json'), JSON.stringify({ version: 1, sessionId: 's1', outputs: [detected, { ref: 'page.html', kind: 'html', tier: 'detected', writes: 1 }] }));
  writeFileSync(join(folder, '.feedback', '.gitignore'), 'mine\n');

  const env = { CLAUDE_CODE_SESSION_ID: 's1' };
  add(box, folder, ['--title', 'Page', '--path', 'page.html'], env);
  const second = add(box, folder, ['--title', 'Final page', '--path', join(folder, 'page.html'), '--status', 'ready'], env);
  assert.equal(second.code, 0, second.stderr);

  const { outputs } = fileOf(folder, 's1');
  assert.deepEqual(outputs[0], detected);
  assert.equal(outputs.length, 2);
  assert.deepEqual({ ...outputs[1], declaredAt: 0 }, { ref: 'page.html', kind: 'html', tier: 'declared', writes: 1, title: 'Final page', status: 'ready', declaredAt: 0 });
  assert.equal(readFileSync(join(folder, '.feedback', '.gitignore'), 'utf8'), 'mine\n');

  const plain = spawnSync(HWS, ['output', 'add', '--title', 'Final page', '--path', 'page.html'], { cwd: folder, encoding: 'utf8', env: { ...box.environment, ...env } });
  assert.equal(plain.stdout, `Declared "Final page" (page.html, drafting). It shows in Outputs.\nWhen the person asks to review it, run: hws review "${join(folder, 'page.html')}"\n`);
});

test('output add refuses an outputs file it cannot read and leaves it alone', (t) => {
  const box = sandbox(t);
  const folder = box.folder('w');
  const env = { CLAUDE_CODE_SESSION_ID: 's1' };
  const file = join(folder, '.feedback', 'outputs', 's1.json');
  mkdirSync(join(folder, '.feedback', 'outputs'), { recursive: true });

  for (const broken of ['{"version": 1, "outputs": [{"ref": "a.md"', JSON.stringify({ version: 2, outputs: [{ ref: 'a.md' }] })]) {
    writeFileSync(file, broken);
    const result = add(box, folder, ['--title', 'Plan', '--path', 'plan.md'], env);
    assert.equal(result.code, 1);
    assert.match(result.stdout + result.stderr, /leaves it alone/);
    assert.equal(readFileSync(file, 'utf8'), broken);
  }

  writeFileSync(file, '\n');
  assert.equal(add(box, folder, ['--title', 'Plan', '--path', 'plan.md'], env).code, 0);
});

test('output add declares a link, with the shell folder when no session is registered', (t) => {
  const box = sandbox(t);
  const folder = box.folder('w');
  const result = add(box, folder, ['--title', 'Deck', '--url', 'https://claude.ai/a/1'], { CLAUDE_CODE_SESSION_ID: 's2' });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.data.folder, folder);
  assert.deepEqual({ ...result.data.output, declaredAt: 0 }, { ref: 'https://claude.ai/a/1', url: 'https://claude.ai/a/1', title: 'Deck', kind: 'artifact', status: 'drafting', tier: 'declared', declaredAt: 0 });
});

test('output add refuses what Agent Brief refuses', (t) => {
  const box = sandbox(t);
  const folder = box.folder('w');
  const env = { CLAUDE_CODE_SESSION_ID: 's1' };
  assert.equal(add(box, folder, ['--title', 'X', '--path', 'a.md']).code, 2);
  assert.equal(add(box, folder, ['--title', 'X'], env).code, 2);
  assert.equal(add(box, folder, ['--title', 'X', '--path', 'a.md', '--url', 'https://x'], env).code, 2);
  assert.equal(add(box, folder, ['--title', 'X', '--url', 'ftp://x'], env).code, 2);
  assert.equal(add(box, folder, ['--title', 'X', '--path', 'a.md', '--status', 'done'], env).code, 2);
  assert.equal(add(box, folder, ['--title', ' ', '--path', 'a.md'], env).code, 2);
  const outside = add(box, folder, ['--title', 'X', '--path', '../elsewhere.md'], env);
  assert.equal(outside.code, 1);
  assert.match(outside.stdout, /outside the session folder/);
  assert.equal(add(box, folder, ['--title', 'X', '--path', 'a.md'], { CLAUDE_CODE_SESSION_ID: '../x' }).code, 1);
});

// A kept workspace with its first terminal's session registered in its folder.
function keptWorkspace(box) {
  const manifest = box.app();
  const terminal = manifest.terminals[0].terminal;
  box.json(['register', '--terminal', terminal, '--session', 's1', '--folder', manifest.folder]);
  return { manifest, terminal, env: { HC_TERMINAL_ID: terminal } };
}

const tracked = (box, manifest) => box.manifest(manifest.id).artifacts.map(({ type, title, path, status }) => ({ type, title, path, status }));

test('a kept workspace tracks a declared file once it exists, as a draft until it is ready', (t) => {
  const box = sandbox(t);
  const { manifest, env } = keptWorkspace(box);
  const file = join(manifest.folder, 'brief.md');

  const early = add(box, manifest.folder, ['--title', 'Brief', '--path', 'brief.md'], env);
  assert.equal(early.data.artifact, null);
  assert.deepEqual(tracked(box, manifest), []);

  writeFileSync(file, '# Brief');
  const drafting = add(box, manifest.folder, ['--title', 'Brief', '--path', 'brief.md'], env);
  assert.deepEqual(tracked(box, manifest), [{ type: 'file', title: 'Brief', path: file, status: 'draft' }]);

  const ready = add(box, manifest.folder, ['--title', 'Brief', '--path', 'brief.md', '--status', 'ready'], env);
  assert.equal(ready.data.artifact, drafting.data.artifact);
  assert.deepEqual(tracked(box, manifest), [{ type: 'file', title: 'Brief', path: file, status: 'current' }]);

  add(box, manifest.folder, ['--title', 'Brief', '--path', 'brief.md'], env);
  assert.deepEqual(tracked(box, manifest).map((item) => item.status), ['current']);
  assert.deepEqual(box.json(['artifact', 'scan', '--workspace', manifest.id]).candidates, []);
});

test('a kept workspace tracks a declared web document as a link', (t) => {
  const box = sandbox(t);
  const { manifest, env } = keptWorkspace(box);
  const url = 'https://claude.ai/artifact/abc';

  const result = spawnSync(HWS, ['output', 'add', '--title', 'Plan', '--url', url, '--status', 'ready'], { cwd: manifest.folder, encoding: 'utf8', env: { ...box.environment, CLAUDE_CODE_SESSION_ID: '', ...env } });
  assert.match(result.stdout, /\ndemo tracks it as artifact a\w+\.\n$/);
  assert.deepEqual(tracked(box, manifest), [{ type: 'link', title: 'Plan', path: url, status: 'current' }]);

  add(box, manifest.folder, ['--title', 'Plan', '--url', url, '--status', 'ready'], env);
  assert.equal(tracked(box, manifest).length, 1);
});

test('a declared draft, side file or note is never tracked, and neither is anything outside a kept workspace', (t) => {
  const box = sandbox(t);
  const { manifest, env } = keptWorkspace(box);
  const scratch = box.json(['place', 'scratch', '--workspace', manifest.id]).path;
  writeFileSync(join(scratch, 'message.md'), 'hi');
  writeFileSync(join(manifest.folder, 'plan.outline.md'), 'outline');

  for (const path of [join(scratch, 'message.md'), 'plan.outline.md']) {
    assert.equal(add(box, manifest.folder, ['--title', 'X', '--path', path, '--status', 'ready'], env).data.artifact, null, path);
  }
  assert.deepEqual(tracked(box, manifest), []);

  const folder = box.folder('plain');
  writeFileSync(join(folder, 'a.md'), 'a');
  box.json(['register', '--terminal', 't77', '--session', 's2', '--folder', folder]);
  assert.equal(add(box, folder, ['--title', 'A', '--path', 'a.md', '--status', 'ready'], { HC_TERMINAL_ID: 't77' }).data.artifact, null);
});

test('declared work retains its distinct sources and ignores an unrelated inherited Codex id', (t) => {
  const box = sandbox(t);
  const { manifest, env, terminal } = keptWorkspace(box);
  const args = ['--title', 'Guide', '--url', 'https://example.org/guide'];
  const declare = (id) => add(box, manifest.folder, args, { ...env, CODEX_THREAD_ID: id });
  assert.equal(declare('inherited').data.session, 's1');
  box.json(['register', '--terminal', terminal, '--tool', 'codex', '--session', 'cx', '--folder', manifest.folder]);
  assert.equal(declare('cx').data.session, 'cx');
  assert.equal(declare('cx').code, 0);
  const [a] = box.manifest(manifest.id).artifacts;
  assert.deepEqual(a.sessions, [{ tool: 'claude', id: 's1' }, { tool: 'codex', id: 'cx' }]);
  const refs = box.json(['context', '--workspace', manifest.id, '--ref', 'artifact:' + a.id]).entries.map((x) => x.ref);
  assert.deepEqual(refs, ['artifact:' + a.id, 'session:claude:s1', 'session:codex:cx']);
});
