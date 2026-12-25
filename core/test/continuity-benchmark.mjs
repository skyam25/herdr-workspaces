// Run explicitly with Node 26: node --test core/test/continuity-benchmark.mjs
// Time actual CLI invocations in isolated fake workspaces. No engine or network.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { sandbox } from './helpers.js';

const repetitions = 9;
const put = (dir, name, content) => {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
};

function history(box, rows) {
  const logs = join(box.environment.CODEX_HOME, 'sessions', '2026', '11', '04');
  mkdirSync(logs, { recursive: true });
  const db = new DatabaseSync(join(box.environment.CODEX_HOME, 'state_5.sqlite'));
  try {
    db.exec('create table threads(id text primary key, cwd text, rollout_path text, title text, updated_at_ms integer)');
    const add = db.prepare('insert into threads values (?,?,?,?,?)');
    rows.forEach(([id, cwd, prompt], index) => {
      const at = Date.UTC(2026, 10, 4, 10 + index);
      const timestamp = new Date(at).toISOString();
      const records = [
        { type: 'session_meta', payload: { id, cwd } },
        { type: 'response_item', timestamp, payload: { role: 'user', type: 'message', content: [{ type: 'input_text', text: prompt }] } },
        { type: 'response_item', timestamp, payload: { type: 'function_call_output', output: 'Synthetic trace '.repeat(4096) } },
      ];
      const path = put(logs, 'rollout-' + timestamp.slice(0, 19).replaceAll(':', '-') + '-' + id + '.jsonl',
        records.map(record => JSON.stringify(record)).join('\n') + '\n');
      add.run(id, cwd, path, prompt, at);
    });
  } finally {
    db.close();
  }
}

function measure(t, name, action, verify) {
  verify(action());
  const samples = [];
  for (let i = 0; i < repetitions; i++) {
    const start = performance.now();
    const result = action();
    samples.push(Math.round(performance.now() - start));
    verify(result);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  t.diagnostic(JSON.stringify({ name, samples, medianMs: sorted[Math.floor(repetitions / 2)], rangeMs: [sorted[0], sorted.at(-1)] }));
}

test('fresh implementation space picks up unfiled history and a late correction', t => {
  const box = sandbox(t);
  const product = box.folder('product');
  const research = box.folder('analysis');
  const dev = box.folder('implementation');
  const rows = [
    ['invite-draft', product, 'Draft a web invite for 80 public workspaces in France. Mobile remains a separate 12-account trial.'],
    ['invite-scope', product, 'Web is now 23 invite-only teams in Portugal. Privacy must clear the recording notice before launch.'],
    ['invite-cap', research, 'Approved web cap is now 17. Measure a second shared list within nine days. Sales proposed 120 in Spain, unapproved.'],
    ['unrelated', product, 'SIDE-PROJECT: unrelated invitation process.'],
    ['outside', box.folder('product/nested'), 'OTHER-ROOT: confidential sample.'],
  ];
  history(box, rows);
  put(product, 'invite.md', rows[0][2]);
  // A separate topic exercises a late correction amid older workshop decisions.
  for (let i = 1; i <= 184; i++) {
    const name = 'meeting-' + String(i).padStart(3, '0') + '.md';
    const notes = Array.from({ length: 12 }, (_, j) =>
      'Workshop ' + i + ', item ' + j + '. Compare enrollment, timing and interview questions. No approval.').join('\n');
    const claim = i <= 12 ? 'Decision: Keep support queue ' + i + ' open on Thursdays.\n' : '';
    const path = put(product, name, '# Meeting ' + i + '\nScope: Support\n' + claim + notes);
    utimesSync(path, 1780000000 + i, 1780000000 + i);
  }
  const prd = put(product, 'requirements.md', '# Harbor Ireland PRD\nCap 32.\n');
  const deck = put(product, 'leadership-deck.md', '# Harbor deck\n[Slide 3](requirements.md) uses 32.\n');
  const frozen = put(product, 'frozen-copy.md', 'Issued deck, frozen. Slide 3 uses 32.\n');
  put(research, 'interviews.md', '# Interviews\nEarly participant feedback.');
  put(research, 'analysis.csv', 'id,region\n' + Array.from({ length: 828 }, (_, i) => i + ',IE').join('\n'));
  put(dev, 'README.md', 'Retain board_shared and preserve mobile behavior.');
  const ws = box.json(['new', 'workspace', '--name', 'Launch', '--folder', product]);
  const cmd = (...args) => box.json([...args, '--workspace', ws.id]);
  const build = cmd('space', 'add', '--name', 'Build', '--folder', dev);
  const fromBuild = (...args) => box.json(args, { HC_TERMINAL_ID: build.terminal });
  assert.equal(fromBuild('recall').threads, 0);
  cmd('connect', '--exclude', 'unrelated');
  for (const folder of [product, research]) cmd('connect', '--folder', folder, '--files', 'on', '--history', 'on');
  cmd('connect', '--folder', dev, '--files', 'on');
  assert.equal(cmd('sources').sources.find(s => s.path === deck).affected, false);
  const correction = put(product, 'meeting-185.md', '# Signed correction\nScope: Harbor Ireland\nDecision: Reduce the pilot ceiling from 32 to 28 teams.\n');
  const sales = put(product, 'sales.md', 'Proposal only: expand Harbor to 120 teams. No approval.');
  put(product, 'requirements.md', '# Harbor Ireland PRD\nCap 28.\n');
  const verifyHistory = result => {
    assert.equal(result.threads, 3);
    assert.equal(result.represented, 3);
    assert.deepEqual(result.excerpts.map(item => [item.session, item.turn, item.text]), rows.slice(0, 3).map(([id, , text]) => [id, 1, text]));
  };
  const verifyBrief = result => {
    assert.match(result.text, /hws recall --json/);
    assert.doesNotMatch(result.text, /recording notice|SIDE-PROJECT|OTHER-ROOT/);
    assert.ok(result.text.includes(deck));
    assert.ok(result.text.includes(correction + ' line 3'));
    assert.ok(Buffer.byteLength(result.text) <= 6000);
  };
  const verifyReview = result => {
    verifyHistory(result.history);
    assert.equal(result.cards.length, 0);
    assert.equal(result.decisions.length, 0);
    const claim = result.suggestions[0];
    assert.equal(claim.path, correction);
    assert.equal(claim?.line, 3);
    assert.equal(claim.scope, 'Harbor Ireland');
    assert.match(claim.text, /32 to 28/);
    assert.ok(!result.suggestions.some(s => s.path === sales));
    const slide = result.sources.find(s => s.path === deck);
    assert.ok(slide.affected);
    assert.equal(slide.reviewInputs[0].path, prd);
    assert.equal(result.sources.find(s => s.path === frozen).affected, false);
    assert.equal(result.sources.find(s => s.path.endsWith('analysis.csv')).category, 'Data');
  };
  const verifyStatus = result => {
    assert.equal(result.behind.sessions, 3);
    assert.ok(!JSON.stringify(result).includes('SIDE-PROJECT'));
  };
  const first = fromBuild('brief');
  const focused = fromBuild('brief', '--focus', 'Harbor Ireland');
  const review = fromBuild('catch-up');
  t.diagnostic(JSON.stringify({ sourceCount: review.sources.length, suggestions: review.suggestions.length,
    ordinaryCorrection: first.text.includes(correction), focusedCorrection: focused.text.includes(correction),
    explicitRecallHint: first.text.includes('hws recall --json'), ordinaryBytes: Buffer.byteLength(first.text) }));
  verifyReview(review);
  assert.ok(focused.text.includes(correction));
  assert.equal(fromBuild('recall', 'recording notice').excerpts[0].session, 'invite-scope');
  measure(t, 'brief', () => fromBuild('brief'), verifyBrief);
  measure(t, 'recall', () => fromBuild('recall'), verifyHistory);
  measure(t, 'catch-up', () => fromBuild('catch-up'), verifyReview);
  measure(t, 'tidy status', () => fromBuild('tidy', 'status'), verifyStatus);

  assert.ok(!box.manifest(ws.id).board);
  assert.equal(cmd('agents').agents.length, 0);
  assert.equal(readFileSync(frozen, 'utf8'), 'Issued deck, frozen. Slide 3 uses 32.\n');
  cmd('connect', '--folder', research, '--history', 'off');
  assert.equal(fromBuild('recall').threads, 2);
  assert.equal(fromBuild('session', 'search', 'Portugal').matches.length, 1);
  cmd('connect', '--folder', product, '--disconnect');
  assert.equal(fromBuild('recall').threads, 0);
  assert.equal(fromBuild('session', 'search', 'Portugal').matches.length, 0);
  assert.doesNotMatch(fromBuild('brief').text, /hws recall --json/);
});

test('operations review respects the existing waiting task, scoped contacts and private runbook', t => {
  const box = sandbox(t);
  const ws = box.app('Service desk');
  const cmd = (...args) => box.json([...args, '--workspace', ws.id]);
  const term = { HC_TERMINAL_ID: ws.terminals[0].terminal };
  cmd('board', 'add');
  const task = box.json(['todo', 'add', '--space', ws.id, '--title', 'Confirm Saturday coverage',
    '--notes', 'Morgan has not confirmed. Who owns the runbook update?']);
  box.json(['todo', 'move', '--space', ws.id, '--id', task.id, '--column', 'waiting']);
  cmd('decision', 'add', '--scope', 'Weekday', '--title', 'Keep the existing weekday rota', '--why', 'Separate policy');
  cmd('decision', 'add', '--scope', 'Weekend', '--title', 'Escalate to desk manager', '--why', 'Original rule');
  cmd('artifact', 'add', '--title', 'Confluence runbook', '--shared', '--scope', 'Weekend',
    '--url', 'https://example.invalid/runbook?key=synthetic-query');
  cmd('connect', '--folder', ws.folder, '--files', 'on');
  put(ws.folder, 'handoff.md', 'Scope: Weekend\nDecision: Escalate to the on-call lead.\nMorgan could cover Saturday. No commitment.');
  const before = box.manifest(ws.id);
  const check = result => {
    assert.deepEqual(result.cards.map(c => [c.id, c.column]), [[task.id, 'waiting']]);
    assert.match(result.cards[0].notes, /not confirmed/);
    assert.deepEqual(result.decisions.map(d => d.scope).sort(), ['Weekday', 'Weekend']);
    assert.deepEqual(result.suggestions.map(s => [s.scope, s.line, s.text]), [['Weekend', 2, 'Escalate to the on-call lead.']]);
    assert.equal(result.links[0].unverified, true);
    assert.equal(result.links[0].shared, true);
    assert.equal(result.links[0].scope, 'Weekend');
    assert.doesNotMatch(JSON.stringify(result), /synthetic-query/);
  };
  measure(t, 'operations catch-up', () => box.json(['catch-up', '--focus', 'weekend'], term), check);
  assert.deepEqual(box.manifest(ws.id), before);
});
