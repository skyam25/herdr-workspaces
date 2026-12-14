import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sandbox } from './helpers.js';

const you = (text, extra = {}) => ({ type: 'user', timestamp: '2026-12-02T08:00:00.000Z', message: { role: 'user', content: text }, ...extra });
const claude = (...content) => ({ type: 'assistant', message: { role: 'assistant', content } });
const says = (text) => ({ type: 'text', text });
const uses = (name, input) => ({ type: 'tool_use', name, input });

const TALK = [
  you('a generated summary', { isCompactSummary: true }),
  you('hidden text', { isVisibleInTranscriptOnly: true }),
  you('How should managers see an absence?'),
  claude(says('Show dates and hours only.')),
  claude(uses('Bash', { command: 'ls -la' }), uses('Write', { file_path: '/w/brief.md' })),
  claude(says('I wrote the brief.')),
  { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } },
  you('<task-notification>agent finished</task-notification>'),
  you('skill text the person never typed', { isMeta: true }),
  you('a helper prompt', { isSidechain: true }),
  claude(says('a helper reply')),
  you('Decision: no IVR.'),
  claude(says('Noted, IVR is out.')),
];

const read = (box, manifest, args) => box.json(['session', 'read', ...args, '--workspace', manifest.id]);
const search = (box, manifest, words) => box.json(['session', 'search', ...words, '--workspace', manifest.id]);

test('session read prints the conversation by turn and names the files a turn wrote', (t) => {
  const box = sandbox(t);
  const manifest = box.app();
  box.transcript(manifest, 'talk-1', { title: 'Manager view', users: TALK });

  const { session, count, turns, title } = read(box, manifest, ['talk-1']);
  assert.equal(session, 'talk-1');
  assert.equal(title, 'How should managers see an absence?');
  assert.equal(count, 2);
  assert.deepEqual(turns.map(({ n, prompt, reply, wrote }) => ({ n, prompt, reply, wrote })), [
    { n: 1, prompt: 'How should managers see an absence?', reply: 'Show dates and hours only.\n\nI wrote the brief.\n\na helper reply', wrote: ['/w/brief.md'] },
    { n: 2, prompt: 'Decision: no IVR.', reply: 'Noted, IVR is out.', wrote: [] },
  ]);
  assert.equal(turns[0].tools, undefined);

  const { stdout } = box.hws(['session', 'read', 'talk-1', '--workspace', manifest.id]);
  assert.match(stdout, /^# How should managers see an absence\?\nsession talk-1 · demo · 2 turns\n\n## 1 · You · \d{4}-\d{2}-\d{2} \d{2}:\d{2}\n/);
  assert.match(stdout, /\nwrote: \/w\/brief\.md\n\n## 2 · You/);
  assert.ok(!stdout.includes('ls -la'));
});

test('session read takes a turn range and lists tool calls on request', (t) => {
  const box = sandbox(t);
  const manifest = box.app();
  box.transcript(manifest, 'talk-1', { users: TALK });

  assert.deepEqual(read(box, manifest, ['talk-1', '--turns', '2']).turns.map((turn) => turn.n), [2]);
  assert.deepEqual(read(box, manifest, ['talk-1', '--turns', '1-9']).turns.map((turn) => turn.n), [1, 2]);
  assert.deepEqual(read(box, manifest, ['talk-1', '--turns', '2,1']).turns.map((turn) => turn.n), [1, 2]);
  assert.deepEqual(read(box, manifest, ['talk-1', '--turns', '1', '--tools']).turns[0].tools, ['Bash: ls -la', 'Write: /w/brief.md']);
  assert.match(box.hws(['session', 'read', 'talk-1', '--turns', '1', '--tools', '--workspace', manifest.id]).stdout, /→ Bash: ls -la\n→ Write: \/w\/brief\.md/);

  for (const bad of ['0', '3-2', 'last', '1,', '1,x']) assert.equal(box.hws(['session', 'read', 'talk-1', '--turns', bad, '--workspace', manifest.id]).code, 2, bad);
});

test('session read takes the start of an id, and refuses one that is unknown, shared or missing a verified Codex transcript', (t) => {
  const box = sandbox(t);
  const manifest = box.app();
  box.transcript(manifest, 'talk-1', { users: TALK });
  box.transcript(manifest, 'talk-2', { users: TALK });
  box.transcript(manifest, 'other', { users: TALK });
  box.json(['agent', 'add', '--session', 'cx-1', '--tool', 'codex', '--folder', manifest.folder, '--workspace', manifest.id]);

  assert.equal(read(box, manifest, ['oth']).session, 'other');
  const failure = (ref) => box.hws(['session', 'read', ref, '--workspace', manifest.id]);
  assert.match(failure('talk').stderr, /matches 2 sessions/);
  assert.match(failure('nope').stderr, /no session nope in demo/);
  assert.match(failure('cx-1').stderr, /is a codex session/);
  assert.equal(failure('nope').code, 1);
});

test('session search finds the turns that hold every word, in this workspace only', (t) => {
  const box = sandbox(t);
  const manifest = box.app();
  const sibling = box.json(['new', 'workspace', '--name', 'sibling', '--folder', manifest.folder]);
  box.transcript(manifest, 'talk-1', { users: TALK });
  box.json(['register', '--terminal', manifest.terminals[0].terminal, '--session', 'tidy-1', '--role', 'tidy']);
  box.transcript(manifest, 'tidy-1', { users: [you('Use the tidy skill'), claude(says('Managers see dates and hours.'))] });
  box.transcript(sibling, 'feed-1', { users: [you('Which carrier pilots?'), claude(says('Hartford, and managers see hours.'))] });

  const { matches, more, query } = search(box, manifest, ['Managers', 'hours']);
  assert.deepEqual(search(box, manifest, ['generated', 'summary']).matches, []);
  assert.deepEqual(search(box, manifest, ['hidden', 'text']).matches, []);
  assert.deepEqual(query, ['managers', 'hours']);
  assert.equal(more, 0);
  assert.deepEqual(matches.map(({ session, turn, role }) => ({ session, turn, role })), [{ session: 'talk-1', turn: 1, role: 'you' }]);
  assert.equal(matches[0].snippet, 'How should managers see an absence?');
  assert.equal(search(box, manifest, ['dates', 'hours']).matches[0].role, 'claude');

  assert.deepEqual(search(box, manifest, ['ivr']).matches.map((item) => [item.turn, item.role, item.snippet]), [[2, 'you', 'Decision: no IVR.']]);
  assert.deepEqual(search(box, sibling, ['hartford']).matches.map((item) => item.session), ['feed-1']);
  assert.deepEqual(search(box, manifest, ['hartford']).matches, []);

  const text = box.hws(['session', 'search', 'ivr', '--workspace', manifest.id]).stdout;
  assert.match(text, /^talk-1  turn 2  \d{4}-\d{2}-\d{2}  You: Decision: no IVR\.\nRead one with: hws session read SESSION --turns N\n$/);
  assert.equal(box.hws(['session', 'search', 'zebra', '--workspace', manifest.id]).stdout, 'no session in demo mentions zebra\n');
  assert.equal(box.hws(['session', 'search', '--workspace', manifest.id]).code, 2);
});

test('workspace search previews registered Codex turns and decisions, skipping injected text and duplicate files', async t => {
  const { mkdirSync, writeFileSync, copyFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const box = sandbox(t);
  const m = box.app();
  const ws = ['--workspace', m.id];
  box.json(['register','--tool','codex','--terminal',m.terminals[0].terminal,'--session','cx-1','--folder',m.folder]);
  const dir = join(box.environment.CODEX_HOME, 'sessions','2026','12','14');
  mkdirSync(dir,{recursive:true});
  const file = join(dir,'rollout-2026-12-14T01-30-00-cx-1.jsonl');
  const message = (role,text) => ({type:'response_item',payload:{type:'message',role,content:[{type:role === 'user' ? 'input_text' : 'output_text',text}]}});
  writeFileSync(file, [
    {type:'session_meta',payload:{id:'cx-1'}},
    message('user','# AGENTS.md instructions private'),
    message('user','What is the plan?'),
    {type:'event_msg',payload:{message:'private'}},
    message('developer','private'),
    message('assistant','Ship checkout'),
  ].map(x=>JSON.stringify(x)).join('\n'));
  box.json(['decision','add',...ws,'--title','Checkout','--why','Ship soon']);
  const items = box.json(['search',...ws,'--','ship checkout']).items;
  assert.deepEqual(items.map(x=>x.kind),['decision','session']);
  assert.equal(items[1].tool,'codex');
  assert.match(items[1].preview, /What is the plan.*Codex · Ship checkout/s);
  assert.equal(search(box,m,['private']).matches.length,0);
  assert.equal(search(box,m,['plan','ship','checkout']).matches[0].role,'codex');
  assert.equal(read(box,m,['cx-1','--tool','codex']).turns[0].reply,'Ship checkout');
  box.transcript(m,'cx-1',{users:TALK});
  assert.match(box.hws(['session','read','cx-1',...ws]).stderr,/matches 2/);
  assert.equal(read(box,m,['cx-1','--tool','codex']).tool,'codex');
  copyFileSync(file,join(dir,'rollout-2026-12-14T01-30-01-cx-1.jsonl'));
  assert.equal(search(box,m,['checkout']).matches.length,0);
});
