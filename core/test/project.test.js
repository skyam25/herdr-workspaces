import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { sandbox } from './helpers.js';

const bin = fileURLToPath(new URL('../../bin', import.meta.url));
const hook = fileURLToPath(new URL('../../plugin/hooks/codex-start.mjs', import.meta.url));

test('only an opted-in root Codex start in a live matching terminal receives a bounded brief', t => {
  const box = sandbox(t);
  const m = box.app();
  const terminal = m.terminals[0].terminal;
  const ws = ['--workspace', m.id];
  const file = box.json(['tidy', 'status', ...ws]).places.current;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, 'Check the service desk. https://example.invalid/path?secret=abc ' + '事'.repeat(4100));
  const info = { foreground: { name: 'codex', argv: ['codex'], cwd: m.folder, pid: 508 } };
  box.setState({ hc: { [terminal]: info } });
  const start = (fields = {}) => {
    const result = spawnSync(process.execPath, [hook], {
      env: { ...box.environment, HC_TERMINAL_ID: terminal, PATH: bin + ':' + process.env.PATH },
      input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: m.folder, session_id: 'root', ...fields }), encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout ? JSON.parse(result.stdout).hookSpecificOutput.additionalContext : '';
  };
  assert.equal(start(), '');
  box.json(['connect', ...ws, '--folder', m.folder, '--history', 'on']);
  assert.equal(start(), '');
  box.json(['connect', ...ws, '--startup', 'on']);
  const text = start();
  assert.match(text, /hws recall --json/);
  assert.match(text, /service desk/);
  assert.doesNotMatch(text, /secret|example.invalid/);
  assert.ok(Buffer.byteLength(text) <= 6000);
  assert.equal(start({ agent_id: 'child' }), '');
  assert.equal(start({ cwd: box.folder('other') }), '');
  box.setState({ hc: { [terminal]: { foreground: null } } });
  assert.equal(start(), '');
});

test('catch-up saves per-engine preferences, opens one tab and keeps a one-off focus out of defaults', t => {
  const box = sandbox(t);
  const m = box.app();
  const args = ['catch-up', '--workspace', m.id];
  const tools = box.folder('engine bin');
  const env = { PATH: [tools, dirname(process.execPath), '/usr/bin', '/bin'].join(':') };
  assert.deepEqual(box.json([...args, '--config']), { tool: 'codex', mode: 'brief' });
  for (const tool of ['codex', 'pi', 'claude', 'opencode']) {
    writeFileSync(join(tools, tool), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const model = tool === 'opencode' ? [] : ['--model', tool + '-test'];
    box.json([...args, '--tool', tool, ...model, '--mode', 'review', '--save'], env);
    box.clearCalls();
    box.json([...args, '--open', '--focus', 'weekend coverage'], env);
    const actions = box.actions();
    assert.equal(actions.length, 1);
    const call = actions[0];
    assert.equal(call[2], 'tab.new');
    const argv = JSON.parse(call[call.indexOf('--argv') + 1]);
    assert.ok(argv.includes(join(tools, tool)));
    assert.ok(argv.includes('HWS_CATCH_UP_FOCUS=weekend coverage'));
    assert.ok(argv.includes('HWS_CATCH_UP_MODE=review'));
    assert.match(argv.at(-1), /explicit approval/);
    if (tool === 'opencode') assert.ok(argv.includes('--standalone'));
    else assert.ok(argv.includes(tool + '-test'));
  }
  assert.deepEqual(box.json([...args, '--config', '--tool', 'pi']), { tool: 'pi', model: 'pi-test', mode: 'review' });
  box.json([...args, '--tool', 'codex', '--mode', 'brief', '--open'], env);
  const call = box.actions().at(-1);
  const launched = JSON.parse(call[call.indexOf('--argv') + 1]);
  const sessionEnv = Object.fromEntries(launched.filter(s => s.startsWith('HWS_')).map(s => s.split('=')));
  const report = box.json(args, sessionEnv);
  assert.deepEqual([report.tool, report.mode, report.model], ['codex', 'brief', 'codex-test']);
  assert.deepEqual(box.json([...args, '--config']), { tool: 'opencode', mode: 'review' });
  assert.equal(box.hws([...args, '--model', 'foo', '--open'], env).code, 2);
  assert.equal(box.hws([...args, '--tool', 'pi', '--model', '--shell', '--save'], env).code, 2);
  assert.equal(box.hws([...args, '--tool', 'other', '--save'], env).code, 2);
});

test('missing engine, invalid preferences and brief-only changes fail closed', t => {
  const box = sandbox(t);
  const m = box.app();
  const ws = ['--workspace', m.id];
  const before = box.manifest(m.id);
  assert.equal(box.hws(['connect', ...ws, '--folder', '/', '--files', 'on']).code, 2);
  assert.equal(box.hws(['connect', ...ws, '--history', 'on']).code, 2);
  assert.equal(box.hws(['connect', ...ws, '--startup', 'yes']).code, 2);
  const limited = { HWS_CATCH_UP_MODE: 'brief' };
  for (const args of [['tidy', 'apply'], ['decision', 'add'], ['todo', 'add'], ['catch-up', '--save']]) {
    assert.match(box.hws(args, limited).stderr, /Brief-only/);
  }
  const fail = box.hws(['catch-up', ...ws, '--tool', 'claude', '--open'], { PATH: dirname(process.execPath) + ':/usr/bin:/bin' });
  assert.match(fail.stderr, /not found on PATH/);
  assert.deepEqual(box.actions(), []);
  assert.deepEqual(box.manifest(m.id), before);
});
