import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { sandbox } from './helpers.js';

const needsSqlite = { skip: spawnSync('sqlite3', ['-version']).status === 0 ? false : 'sqlite3 is not installed' };
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const message = (text, role = 'user', fields = {}) => ({
  type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }], ...fields },
});
const lines = records => records.map(record => JSON.stringify(record)).join('\n') + '\n';

function fixture(t) {
  const box = sandbox(t);
  const ws = box.app("Team's launch");
  const run = (...args) => box.json([...args, '--workspace', ws.id]);
  const home = box.environment.CODEX_HOME;
  const logs = join(home, 'sessions', '2026', '12', '01');
  mkdirSync(logs, { recursive: true });
  const index = join(home, 'state_5.sqlite');
  const inserts = [];
  function seed(id, records, opts = {}) {
    const file = join(logs, 'rollout-2026-12-01T00-00-00-' + id + '.jsonl');
    const cwd = opts.cwd ?? ws.folder;
    const at = inserts.length + 1;
    writeFileSync(file, lines([{ type: 'session_meta', payload: { id, cwd, ...opts.meta } },
      ...records.map(r => ({ timestamp: new Date(1800000000000 + 1000 * at).toISOString(), ...r }))]));
    inserts.push(`insert into threads values (${quote(id)}, ${quote(cwd)}, ${quote(opts.path ?? file)}, ${at}, ${opts.archived ?? 0}, ${quote(opts.source ?? 'cli')});`);
    return file;
  }
  function connect() {
    const sql = 'create table threads (id text, cwd text, rollout_path text, updated_at_ms integer, archived integer, source text);' + inserts.join('');
    const result = spawnSync('sqlite3', [index], { input: sql, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return run('connect', '--folder', ws.folder, '--history', 'on');
  }
  return { box, ws, run, home, seed, connect };
}

test('three earlier threads are discoverable by exact folder, without granting session access', needsSqlite, t => {
  const { box, ws, run, seed, connect } = fixture(t);
  const first = seed('draft', [message('Draft web invite to 80 public workspaces in France. Mobile pilot stays at 12.')]);
  seed('review', [message('Web is now 23 invite-only teams in Portugal. Privacy must clear the recording notice.')]);
  seed('final', [message('Approved web cap is 17. Measure a second shared list in nine days. Spain proposal was unapproved.')]);
  seed('other', [message('Web unrelated.')], { cwd: join(ws.folder, 'nested') });
  assert.equal(run('recall').threads, 0);
  assert.equal(connect().startup, false);
  const before = box.manifest(ws.id);
  const history = run('recall');
  assert.deepEqual(history.excerpts.map(h => h.session), ['draft', 'review', 'final']);
  assert.equal(history.represented, 3);
  assert.equal(history.threads, 3);
  const hit = run('recall', 'recording notice').excerpts[0];
  assert.equal(hit.session, 'review');
  assert.equal(hit.turn, 1);
  assert.equal(run('session', 'read', hit.session, '--turns', '1').turns[0].prompt, hit.text);
  const preview = run('search', 'web').items;
  assert.equal(preview.length, 3);
  assert.ok(preview.every(item => item.readOnly));
  assert.equal(box.hws(['session', 'open', '--session', 'review', '--tool', 'codex', '--space', ws.id]).code, 1);
  assert.equal(run('agents').agents.length, 0);
  assert.deepEqual(box.manifest(ws.id), before);
  appendFileSync(first, lines([message('An unrelated late reply', 'assistant')]));
  assert.equal(run('recall', 'France').excerpts[0].anchor, history.excerpts[0].anchor);
  run('connect', '--exclude', 'review');
  assert.equal(run('recall').threads, 2);
  assert.equal(run('session', 'search', 'Portugal').matches.length, 0);
  run('connect', '--include', 'review');
  assert.equal(run('recall').threads, 3);
  run('connect', '--folder', ws.folder, '--disconnect');
  assert.equal(run('recall').threads, 0);
  assert.equal(box.hws(['session', 'read', 'review', '--workspace', ws.id]).code, 1);
});

test('registration wins, disconnect keeps registered sessions and dropped sessions stay out', needsSqlite, t => {
  const { box, ws, run, seed, connect } = fixture(t);
  seed('topic', [message('# AGENTS.md instructions'), message('Approved meeting contact.')]);
  seed('active', [message('Current request')]);
  connect();
  run('agent', 'add', '--tool', 'codex', '--folder', ws.folder, '--session', 'topic');
  const [agent] = run('agents').agents;
  assert.equal(agent.title, 'Approved meeting contact.');
  assert.ok(agent.activeAt > 0);
  assert.equal(run('session', 'search', 'contact').matches.length, 1);
  assert.equal(run('recall').threads, 2);
  const earlier = box.json(['recall', '--workspace', ws.id], { CODEX_THREAD_ID: 'active' });
  assert.equal(earlier.threads, 1);
  assert.equal(earlier.excerpts[0].session, 'topic');
  run('connect', '--folder', ws.folder, '--disconnect');
  assert.equal(run('session', 'search', 'contact').matches.length, 1);
  assert.equal(run('recall').threads, 0);
  run('agent', 'remove', '--session', 'topic');
  run('connect', '--folder', ws.folder, '--history', 'on');
  assert.equal(run('session', 'search', 'contact').matches.length, 0);
  assert.equal(run('recall').threads, 1);
});

test('history avoids unrelated, hidden, ambiguous, redirected and unverified records', needsSqlite, t => {
  const { box, ws, run, seed, connect } = fixture(t);
  const hidden = [message('private', 'assistant', { phase: 'commentary' }), message('private', 'user', { isSidechain: true }),
    message('private', 'developer'), message('private', 'user', { hidden: true }), message('<environment_context>private'),
    message('private', 'assistant', { type: 'function_call_output' }), message('private', 'user', { is_meta: true })];
  const valid = seed('verified', [message('Decision: use Web.'), ...hidden]);
  seed('wrong-id', [message('private')], { meta: { id: 'wrong' } });
  seed('wrong-cwd', [message('private')], { meta: { cwd: '/outside' } });
  seed('archived', [message('private')], { archived: 1 });
  seed('child', [message('private')], { meta: { source: { subagent: { thread_spawn: {} } } } });
  seed('child-index', [message('private')], { source: 'subagent' });
  const duplicate = seed('copy', [message('private')]);
  copyFileSync(duplicate, duplicate.replace('00-00-00', '00-00-01'));
  const link = seed('link', [message('private')]);
  const moved = join(box.dir, 'elsewhere.jsonl');
  renameSync(link, moved);
  symlinkSync(moved, link);
  connect();
  const history = run('recall');
  assert.ok(history.warnings.length);
  assert.deepEqual(history.excerpts.map(x => x.text), ['Decision: use Web.']);
  assert.equal(run('session', 'search', 'private').matches.length, 0);
  writeFileSync(valid, lines([{ type: 'session_meta', payload: { id: 'verified', cwd: '/other' } }, message('private')]));
  assert.equal(box.hws(['session', 'read', 'verified', '--workspace', ws.id]).code, 1);
  assert.equal(run('recall').threads, 0);
});

test('history caps discovery and recall, reports partial coverage and never invents a turn', needsSqlite, t => {
  const { run, seed, connect } = fixture(t);
  for (let i = 1; i < 43; i++) seed('topic-' + i, [message('Launch ' + i)]);
  seed('large', [message('stale evidence'), message('a'.repeat(300000)), message('Approved cap 17.')]);
  connect();
  const history = run('recall');
  assert.equal(history.threads, 40);
  assert.equal(history.excerpts.length, 8);
  assert.ok(history.warnings.length >= 2);
  assert.equal(run('recall', 'stale').excerpts.length, 0);
  const [hit] = run('recall', 'approved').excerpts;
  assert.equal(hit.session, 'large');
  assert.equal(hit.turn, null);
  assert.ok(hit.anchor);
});
