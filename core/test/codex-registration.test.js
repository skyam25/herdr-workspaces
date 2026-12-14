import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sandbox } from './helpers.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const install = ['codex', 'install-hook'];

test('Codex startup keeps two terminals in one folder distinct through compaction, resume and focus', (t) => {
  const box = sandbox(t);
  const checkout = box.folder("Ava's checkout $1");
  for (const part of ['bin', 'core', 'plugin/hooks']) cpSync(join(root, part), join(checkout, part), { recursive: true });
  const link = join(box.homeDir, '.local/bin/hws');
  mkdirSync(join(box.homeDir, '.local/bin'), { recursive: true });
  symlinkSync(join(checkout, 'bin/hws'), link);
  const env = { ...box.environment, CODEX_HOME: '' };
  const setup = () => spawnSync(link, install, { env, encoding: 'utf8' });
  const first = setup();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /review and trust/i);
  assert.match(setup().stdout, /already in/);
  const file = join(box.homeDir, '.codex/hooks.json');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(config.hooks.SessionStart.length, 1);
  const { command } = config.hooks.SessionStart[0].hooks[0];
  const folder = box.folder('Store launch');
  const m = box.json(['new', 'workspace', '--name', 'Store', '--folder', folder, '--tabs', 'Form,Receipts']);
  const [form, tax] = m.terminals.map((entry) => entry.terminal);
  const foreground = (pid) => ({ foreground: { name: 'codex', argv: ['codex', '--no-daemon'], pid, cwd: folder } });
  box.setState({ hc: { [form]: foreground(501), [tax]: foreground(502) } });
  const start = (terminal, id, source, extra = {}) => {
    const input = JSON.stringify({ hook_event_name: 'SessionStart', source, session_id: id, cwd: folder, ...extra });
    const result = spawnSync('/bin/sh', ['-c', command], { env: { ...env, HC_TERMINAL_ID: terminal }, input, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
  };

  start('', 'outside', 'startup');
  start(form, 'form', 'startup');
  start(tax, 'tax', 'resume');
  start(form, 'form', 'compact');
  start(form, 'child', 'startup', { agent_id: 'child' });
  const log = box.json(['agents', '--workspace', m.id]).agents;
  assert.deepEqual(log.map((a) => [a.tool, a.session, a.terminal, a.status]), [
    ['codex', 'form', form, 'active'], ['codex', 'tax', tax, 'active'],
  ]);
  box.clearCalls();
  const open = (id) => ['session', 'open', '--space', m.id, '--tool', 'codex', '--session', id];
  assert.equal(box.json(open('tax')).terminal, tax);
  assert.equal(box.json(open('form')).terminal, form);
  assert.equal(box.actions().filter((a) => a.includes('pane.focus')).length, 2);
  box.setState({ hc: { [form]: foreground(503), [tax]: foreground(502) } });
  assert.match(box.hws(open('form')).stderr, /verify/);
  assert.equal(box.actions().filter((a) => a.includes('tab.new') || a.includes('send')).length, 0);
});

test('opt-in installation preserves other hooks, honors CODEX_HOME and leaves trust alone', (t) => {
  const box = sandbox(t);
  const dir = box.folder('alternate codex home');
  const env = { CODEX_HOME: dir };
  const file = join(dir, 'hooks.json');
  const original = { hooks: [{ type: 'command', command: 'true' }] };
  writeFileSync(file, JSON.stringify({ hooks: { SessionStart: [original], Stop: [original] } }));
  assert.deepEqual(box.json(install, env), { path: file, changed: true });
  const after = readFileSync(file, 'utf8');
  const { hooks } = JSON.parse(after);
  assert.deepEqual(hooks.Stop, [original]);
  assert.deepEqual(hooks.SessionStart[0], original);
  assert.equal(hooks.SessionStart.length, 2);
  assert.deepEqual(box.json(install, env), { path: file, changed: false });
  assert.equal(readFileSync(file, 'utf8'), after);
  assert.equal(existsSync(join(dir, 'config.toml')), false);
  assert.equal(existsSync(join(box.homeDir, '.codex/hooks.json')), false);
});

test('an invalid or conflicting Codex config is never overwritten', (t) => {
  const box = sandbox(t);
  const dir = box.folder('codex');
  const file = join(dir, 'hooks.json');
  for (const original of ['{', '[]', '{"hooks":{"SessionStart":{}}}', '{"hooks":{"SessionStart":[{"hooks":[{"command":"node /other/plugin/hooks/codex-start.mjs"}]}]}}']) {
    writeFileSync(file, original);
    assert.equal(box.hws(install, { CODEX_HOME: dir }).code, 1);
    assert.equal(readFileSync(file, 'utf8'), original);
  }
});
