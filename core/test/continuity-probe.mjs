// End-to-end fixtures. Run on Node 26 with optional RWS_CHECKOUT for the paired baseline.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { liveFixtures, sandbox } from './helpers.js';

function setup(t, name) {
  const box = sandbox(t);
  const folder = box.folder(name);
  const create = () => {
    const m = box.json(['new', 'workspace', '--name', name, '--folder', folder]);
    const cmd = (...args) => box.json([...args, '--workspace', m.id]);
    const prepare = () => {
      const { packet } = box.json(['tidy', 'start', '--here'], { HC_TERMINAL_ID: m.terminals[0].terminal });
      return { packet, ...JSON.parse(readFileSync(packet, 'utf8')) };
    };
    return { m, cmd, prepare };
  };
  return { box, folder, create };
}

// Optional direct comparison with a local Rex Workspaces checkout on Node 26.
async function rexProject(t, box, folder) {
  const module = pathToFileURL(resolve(process.env.RWS_CHECKOUT, 'core/actions.mjs'));
  t.mock.property(process, 'env', { ...box.environment, RWS_HOME: join(box.dir, 'rws'),
    RWS_REX: join(box.dir, 'no-server'), RWS_EMBEDDINGS: 'off' });
  const { dispatch } = await import(module.href);
  const { id } = dispatch({ action: 'create', data: { name: 'Comparison', folder } });
  return (action, data = {}) => dispatch({ action, id, data });
}

test('Pick up an old invite from a sibling space', async t => {
  const { box, folder, create } = setup(t, 'launch');
  const logs = join(box.environment.CODEX_HOME, 'sessions', '2026', '11', '04');
  mkdirSync(logs, { recursive: true });
  const prompts = [
    'Draft a web invite for 80 public workspaces in France. Mobile remains a separate 12-account trial.',
    'Web is now 23 invite-only teams in Portugal. Privacy must clear the recording notice before launch.',
    'Approved web cap is now 17. Measure a second shared list within nine days. Sales proposed 120 in Spain, unapproved.',
  ];
  writeFileSync(join(folder, 'invite.md'), prompts[0]);
  const files = [];
  const ids = prompts.map((text, i) => {
    const id = 'launch-' + (i + 1);
    const timestamp = '2026-11-04T1' + i + ':00:00Z';
    const records = [
      { type: 'session_meta', payload: { id, cwd: folder } },
      { timestamp, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } },
    ];
    const file = join(logs, 'rollout-' + timestamp.slice(0, 19).replaceAll(':', '-') + '-' + id + '.jsonl');
    files.push(file);
    writeFileSync(file, records.map(row => JSON.stringify(row)).join('\n') + '\n');
    return id;
  });
  {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(join(box.environment.CODEX_HOME, 'state_5.sqlite'));
    try {
      db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY, cwd TEXT, rollout_path TEXT, title TEXT)');
      const add = db.prepare('INSERT INTO threads VALUES (?,?,?,?)');
      ids.forEach((id, i) => add.run(id, folder, files[i], prompts[i]));
    } finally { db.close(); }
  }
  if (process.env.RWS_CHECKOUT) {
    const rex = await rexProject(t, box, folder);
    const off = rex('recall').length;
    rex('recall.set', { enabled: true, folder });
    const on = rex('recall');
    assert.deepEqual(on.map(hit => hit.text), prompts);
    t.diagnostic(JSON.stringify({ rexHistoryOff: off, rexHistoryOn: on.length }));
  }
  const { m, cmd, prepare } = create();
  const plain = liveFixtures.space('plain', [liveFixtures.tab('other', [liveFixtures.terminal('t50', 'p50')])]);
  plain.folder = folder;
  box.setState({ spaces: [...box.state().spaces, plain] });
  const match = box.json(['space', 'match', '--space', plain.id]);
  assert.deepEqual(match.candidates.map(c => c.id), [m.id]);
  const separate = box.json(['register', '--tool', 'codex', '--terminal', 't50', '--session', 'unrelated', '--folder', folder]);
  assert.equal(separate.registered, false);
  assert.ok(!cmd('agents').agents.some(a => a.session === 'unrelated'));
  t.diagnostic('A plain space in the same folder matched the workspace but its Codex session stayed separate.');
  const dev = cmd('space', 'add', '--folder', box.folder('implementation'), '--name', 'Build');
  const search = query => box.json(['session', 'search', query], { HC_TERMINAL_ID: dev.terminal }).matches;
  const before = search('web').length;
  assert.equal(before, 0);
  cmd('connect', '--folder', folder, '--history', 'on');
  const start = performance.now();
  const pickup = box.json(['catch-up'], { HC_TERMINAL_ID: dev.terminal });
  const elapsed = Math.round(performance.now() - start);
  assert.deepEqual(pickup.history.excerpts.map(e => e.text), prompts);
  assert.equal(pickup.history.represented, 3);
  assert.equal(search('web').length, 3);
  assert.equal(prepare().since.sessions.length, 3);
  assert.equal(cmd('agents').agents.length, 0);
  t.diagnostic(JSON.stringify({ connectedHistory: pickup.history.represented, pickupMs: elapsed }));
  cmd('connect', '--folder', folder, '--disconnect');
  assert.equal(search('web').length, 0);
  for (const id of ids) cmd('agent', 'add', '--tool', 'codex', '--folder', folder, '--session', id);
  const hits = search('web');
  assert.deepEqual(hits.map(h => h.session), [...ids].reverse());
  assert.equal(search('recording notice')[0].session, ids[1]);
  assert.equal(cmd('session', 'read', ids[2], '--turns', '1').turns[0].prompt, prompts[2]);
  const agents = cmd('agents').agents.filter(a => a.tool === 'codex');
  const status = cmd('tidy', 'status');
  const packet = prepare();
  box.transcript(m, 'control', { users: [{ type: 'user', message: { content: 'Check the web invite' } }] });
  const mixed = prepare().since.sessions;
  assert.ok(mixed.some(s => s.id === 'control'));
  assert.equal(mixed.length, 4);
  assert.equal(packet.since.sessions.length, 3);
  assert.equal(status.behind.sessions, 3);
  assert.ok(agents.every(a => a.title && a.activeAt));
  t.diagnostic(JSON.stringify({ before, after: hits.length, titles: agents.filter(a => a.title).length,
    activityDates: agents.filter(a => a.activeAt).length, status: status.behind.sessions,
    packet: packet.since.sessions.length, mixed: mixed.map(s => s.id), withBoard: !!m.board }));
});

test('Find a late correction and a dependent deck', async t => {
  const { box, folder, create } = setup(t, 'research');
  const { cmd, prepare } = create();
  const put = (name, text) => {
    const file = join(folder, name);
    writeFileSync(file, text);
    return file;
  };
  const scan = () => cmd('artifact', 'scan').candidates.map(item => item.path);
  const track = file => cmd('artifact', 'add', '--file', file, '--in-place');
  cmd('connect', '--folder', folder, '--files', 'on');
  const first = put('minutes-001.md', 'Discussion of onboarding.');
  const one = scan().includes(first);
  for (let i = 2; i <= 184; i++) put('minutes-' + i + '.md', 'Workshop ' + i);
  const rex = process.env.RWS_CHECKOUT && await rexProject(t, box, folder);
  if (rex) rex('organize.set', { enabled: true });
  assert.equal(cmd('sources').sources.length, 184);
  const late = put('minutes-185.md', 'Signed correction.\nDecision: Reduce the web cap from 32 to 28.');
  const prd = put('requirements.md', 'Web cap 32.');
  const deck = put('leadership.md', '# Slides\n[Slide 3, cap 32](requirements.md)');
  put('README.md', '[Presentation](leadership.md)');
  const sales = put('sales.md', 'Proposal only: raise the cap to 120.');
  if (rex) {
    const project = rex('project');
    const source = project.sources.find(s => s.path === late);
    const claim = project.insights.suggestions.find(s => s.sourceId === source?.id);
    t.diagnostic(JSON.stringify({ rexMeeting: !!source, rexSuggestedLine: claim?.line,
      accepted: project.currentDecisions.length }));
  }
  const started = performance.now();
  const report = cmd('sources');
  const scanMs = Math.round(performance.now() - started);
  assert.ok(report.suggestions.some(s => s.line === 2 && s.path === late));
  assert.ok(!report.suggestions.some(s => s.path === sales));
  assert.ok(cmd('brief').text.includes('minutes-185.md'));
  const candidates = scan();
  assert.ok(candidates.includes(late));
  assert.ok(one);
  assert.ok(report.sources.some(s => s.path === deck));
  const linked = track(prd);
  const slides = track(deck);
  const meeting = track(late);
  const d = cmd('decision', 'add', '--title', 'Web cap 28', '--why', 'Signed correction', '--cites', 'artifact:' + meeting.id);
  const refs = cmd('context', '--ref', 'decision:' + d.id).entries.map(e => e.ref);
  assert.ok(refs.includes('artifact:' + meeting.id));
  cmd('sources');
  const deckRefs = cmd('context', '--ref', 'artifact:' + slides.id).entries;
  put('requirements.md', 'Web cap 28. Signed correction applied.');
  if (rex) {
    const updated = rex('index').sources.find(s => s.path === deck);
    t.diagnostic(JSON.stringify({ rexDeckAffected: updated?.affected }));
  }
  const packet = prepare();
  assert.ok(packet.live.artifacts.some(a => a.id === meeting.id));
  assert.ok(packet.sources.sources.find(s => s.path === deck).affected);
  assert.ok(deckRefs.some(e => e.ref === 'artifact:' + linked.id));
  t.diagnostic(JSON.stringify({ scanMs, files: report.sources.length, deckAffected: true }));
  t.diagnostic(JSON.stringify({ singleLooseNote: one, lateMeeting: candidates.includes(late),
    salesProposal: candidates.includes(sales), linkedPRD: candidates.includes(prd),
    deckStatus: packet.live.artifacts.find(a => a.id === slides.id)?.status,
    deck: candidates.includes(deck), trackedMeetingInPacket: true, decisionLinksMeeting: true,
    deckLinksPRD: deckRefs.some(e => e.ref === 'artifact:' + linked.id) }));
});

test('Review weekend coverage and replay an older proposal after refreshing the packet', t => {
  const { box, folder, create } = setup(t, 'operations');
  const { m, cmd, prepare } = create();
  cmd('connect', '--folder', folder, '--files', 'on');
  cmd('board', 'add');
  const task = box.json(['todo', 'add', '--space', m.id, '--title', 'Confirm Saturday coverage',
    '--notes', 'Morgan has not confirmed. Who owns the runbook update?']);
  box.json(['todo', 'move', '--space', m.id, '--id', task.id, '--column', 'waiting']);
  cmd('decision', 'add', '--title', 'Weekend escalations to desk manager', '--why', 'Existing rota');
  cmd('decision', 'add', '--title', 'Weekday rota unchanged', '--why', 'Separate scope');
  const url = 'https://example.invalid/ops';
  cmd('artifact', 'add', '--url', url, '--title', 'Confluence runbook');
  const minutes = join(folder, 'change.md');
  writeFileSync(minutes, 'Decision: Weekend escalations go to the on-call lead. Saturday still unconfirmed.');
  const initial = prepare();
  assert.ok(initial.live.artifacts.some(a => a.path === url));
  const card = initial.live.cards.find(a => a.id === task.id);
  assert.equal(card.column, 'waiting');
  assert.match(card.notes, /Morgan/);
  assert.ok(initial.candidates.some(a => a.path === minutes));
  const old = join(box.dir, 'old-proposal.json');
  writeFileSync(old, JSON.stringify({ version: 1, workspace: m.id, packet: initial.packet, revision: initial.revision,
    summary: 'Original rota', current: '# Current\nWeekend escalations to desk manager.',
    demote: [], artifacts: [], cards: [] }));
  const source = cmd('artifact', 'add', '--file', minutes, '--in-place');
  cmd('decision', 'add', '--title', 'Weekend escalations to on-call lead', '--why', 'Approved in meeting',
    '--cites', 'artifact:' + source.id, '--replaces', 'D-001');
  mkdirSync(dirname(initial.current.path), { recursive: true });
  const correction = '# Current\nWeekend escalations to on-call lead.';
  writeFileSync(initial.current.path, correction);
  const replay = () => box.hws(['tidy', 'apply', '--workspace', m.id, '--file', old, '--json']);
  const control = replay();
  assert.notEqual(control.code, 0);
  assert.match(control.stdout + control.stderr, /changed|stale|refresh/i);
  assert.equal(readFileSync(initial.current.path, 'utf8'), correction);
  const next = prepare();
  assert.deepEqual(next.live.decisions.inForce.map(d => d.id), ['D-002', 'D-003']);
  const apply = replay();
  assert.notEqual(apply.code, 0);
  assert.match(apply.stdout + apply.stderr, /changed|revision|stale|refresh/i);
  assert.equal(readFileSync(next.current.path, 'utf8'), correction);
  assert.equal(box.manifest(m.id).current, undefined);
  const status = cmd('tidy', 'status');
  t.diagnostic(JSON.stringify({ waitingFields: Object.keys(card), runbook: true,
    looseMeeting: initial.candidates.some(a => a.path === minutes), inForce: next.live.decisions.inForce.map(d => d.title),
    rejectedBeforeRefresh: true, packetReused: initial.packet === next.packet, oldProposalAccepted: apply.code === 0,
    correctionPreserved: true,
    behind: status.behind, freshness: status.line }));
});
