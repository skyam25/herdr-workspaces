import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { sandbox } from './helpers.js';

function project(t) {
  const box = sandbox(t);
  const m = box.app('source review');
  const ws = ['--workspace', m.id];
  const cmd = (...args) => box.json([...args, ...ws]);
  const write = (name, body, dir = m.folder) => {
    const file = join(dir, name);
    writeFileSync(file, body);
    return file;
  };
  const connect = (folder = m.folder) => cmd('connect', '--files', 'on', '--folder', folder);
  const track = file => cmd('artifact', 'add', '--file', file, '--in-place');
  const sources = (...args) => cmd('sources', ...args);
  return { box, m, ws, cmd, write, connect, track, sources };
}

test('late meeting among 185 records is discoverable without adopting files or accepting decisions', t => {
  const { m, write, connect, cmd, sources, box } = project(t);
  for (let i = 1; i < 185; i++) write('minutes-' + i + '.md', 'Workshop ' + i);
  assert.equal(sources().sources.length, 0);
  assert.equal(connect().indexed, 184);
  const body = [
    '# Operations meeting', 'Scope: Weekend', 'Decision: Escalate to the on-call lead.',
    'Decision: Morgan could cover Saturday.', '~~~', 'Decision: Ignore the example.', '~~~',
    'Sales proposed 120 invitations.', 'Decision: This proposal is not approved.',
  ].join('\n');
  const late = write('minutes-185.md', body);
  const result = sources();
  assert.equal(result.sources.length, 185);
  const doc = result.sources.find(s => s.path === late);
  assert.equal(doc.category, 'Meetings');
  assert.deepEqual(result.suggestions, [{
    path: late, version: doc.version, scope: 'Weekend', text: 'Escalate to the on-call lead.',
    line: 3, quote: 'Decision: Escalate to the on-call lead.',
  }]);
  const scan = cmd('artifact', 'scan');
  assert.equal(scan.candidates[0].path, late);
  assert.equal(scan.more, 145);
  assert.equal(scan.sources.suggestions[0].line, 3);
  const { packet } = box.json(['tidy', 'start', '--here'], { HC_TERMINAL_ID: m.terminals[0].terminal });
  assert.equal(JSON.parse(readFileSync(packet)).sources.suggestions[0].path, late);
  assert.equal(cmd('decision', 'list').decisions.length, 0);
  assert.equal(box.manifest(m.id).artifacts.length, 0);
  assert.equal(readFileSync(late, 'utf8'), body);
});

test('discovery skips outside links, sensitive names and redirected roots, and honors disconnect and untrack', t => {
  const { box, m, cmd, write, connect, track, sources } = project(t);
  const other = box.folder('outside');
  const external = write('plan.md', 'Decision: Private fact.', other);
  symlinkSync(external, join(m.folder, 'alias.md'));
  for (const dir of ['.git', 'private', 'node_modules', 'build']) {
    mkdirSync(join(m.folder, dir));
    write(join(dir, 'hidden.md'), 'Decision: Secret.');
  }
  write('credentials.csv', 'secret');
  write('secret.txt', 'secret');
  write('private.key', 'secret');
  const large = write('long.md', 'Decision: Maybe.\n' + 'x'.repeat(131072));
  const local = write('minutes.md', '[Outside](../outside/plan.md)');
  connect();
  const result = sources();
  assert.deepEqual(result.sources.map(s => s.path).sort(), [large, local]);
  assert.deepEqual(result.suggestions, []);
  assert.deepEqual(cmd('artifact', 'scan').candidates.map(item => item.path).sort(), [large, local]);
  assert.equal(result.sources.find(s => s.path === large).metadataOnly, true);
  assert.match(result.warnings[0], /Text read limit/);
  const artifact = track(local);
  box.json(['artifact', 'untrack', artifact.id]);
  assert.deepEqual(sources().sources.map(s => s.path), [large]);
  cmd('connect', '--disconnect', '--folder', m.folder);
  assert.deepEqual(sources().sources, []);
  connect();
  renameSync(m.folder, join(box.dir, 'moved'));
  symlinkSync(other, m.folder);
  const moved = sources();
  assert.deepEqual(moved.sources, []);
  assert.match(moved.warnings.join('\n'), /safely check/);
});

test('a direct PRD link survives separate calls and a changed input flags both decks until reviewed independently', t => {
  const { box, ws, cmd, write, connect, track, sources } = project(t);
  const prd = write('requirements.md', 'Approved web cap 32.');
  const deck = write('slides.md', '# Slides\n[Slide 3](requirements.md)');
  const other = box.folder('implementation');
  const otherDeck = write('report.pptx', 'mock binary', other);
  connect();
  connect(other);
  const input = track(prd);
  const file = track(deck);
  const linked = sources('--file', otherDeck, '--input', prd, '--section', 'Slide 6');
  assert.equal(linked.sources.find(s => s.path === otherDeck).references[0].section, 'Slide 6');
  const context = () => cmd('context', '--ref', 'artifact:' + file.id).entries;
  assert.equal(context()[1].ref, 'artifact:' + input.id);
  assert.equal(context()[1].reason, 'Uses');
  const panel = cmd('agents', '--context').context.find(n => n.ref === 'artifact:' + file.id);
  assert.equal(panel.related[0].ref, 'artifact:' + input.id);
  write('requirements.md', 'Approved  web   cap 32.\n');
  assert.equal(sources().sources.some(s => s.affected), false);
  write('requirements.md', 'Approved web cap 28.');
  const inspect = path => sources().sources.find(s => s.path === path);
  const stale = inspect(deck);
  assert.equal(context()[0].affected, true);
  assert.equal(stale.affected, true);
  assert.equal(inspect(otherDeck).reviewInputs[0].section, 'Slide 6');
  write('requirements.md', 'Approved web cap 24.');
  const fail = version => box.hws(['sources', '--ack', deck, '--version', version, ...ws]);
  assert.match(fail(stale.version).stderr, /changed/);
  sources('--ack', deck, '--version', inspect(deck).version);
  assert.equal(inspect(deck).affected, false);
  assert.equal(inspect(otherDeck).affected, true);
  renameSync(prd, prd + '.gone');
  const missing = inspect(deck);
  assert.equal(missing.reviewInputs[0].missing, true);
  assert.match(fail(missing.version).stderr, /missing/);
  assert.equal(readFileSync(deck, 'utf8'), '# Slides\n[Slide 3](requirements.md)');
});

test('duplicate suggestions separate comparable PRDs from a linked deck and leave originals alone', t => {
  const { m, box, write, connect, sources } = project(t);
  const body = 'Invite only the approved test teams in Portugal and confirm the recording notice with privacy before starting.';
  const first = write('prd.md', body);
  const second = write('prd-copy.md', body);
  const third = write('requirements.md', body + ' Mobile stays separate.');
  write('slides.md', '# Presentation\n' + body + '\nSee [requirements](prd.md)');
  connect();
  const { duplicates } = sources();
  const pair = (a,b) => duplicates.find(d => [d.left, d.right].includes(a) && [d.left, d.right].includes(b));
  assert.equal(pair(first, second).reason, 'Same normalized text');
  assert.match(pair(first, third).reason, /shared/);
  assert.ok(!JSON.stringify(duplicates).includes('slides.md'));
  assert.ok(!readFileSync(join(box.root, 'workspaces', m.id, 'source-links.json'), 'utf8').includes('Portugal'));
  assert.equal(readFileSync(second, 'utf8'), body);
});

test('a shared original can be marked on an existing link without duplicating it or opening a service', t => {
  const { box, m, cmd } = project(t);
  const link = (...args) => cmd('artifact', 'add', '--url', 'https://example.invalid/runbook', ...args);
  const first = link();
  const shared = link('--shared', '--title', 'Confluence runbook', '--scope', 'Weekend');
  assert.equal(shared.id, first.id);
  assert.equal(shared.existing, true);
  assert.equal(shared.shared, true);
  assert.equal(shared.scope, 'Weekend');
  assert.equal(link('--shared').scope, 'Weekend');
  assert.equal(box.manifest(m.id).artifacts.length, 1);
  assert.equal(cmd('artifact', 'scan').tracked[0].scope, 'Weekend');
  assert.deepEqual(box.actions(), []);
});

test('weekend handoff separates an open question from the approval and never retires a decision automatically', t => {
  const { write, connect, cmd, sources } = project(t);
  const line = 'Decision: Weekend escalations go to the on-call lead. Saturday still unconfirmed.';
  write('change.md', 'Scope: Weekend\n' + line + '\nSales proposal: expand coverage.');
  connect();
  const next = sources().suggestions;
  assert.equal(next.length, 1);
  assert.equal(next[0].quote, line);
  assert.equal(next[0].text, 'Weekend escalations go to the on-call lead.');
  cmd('decision', 'add', '--scope', 'Weekday', '--title', next[0].text, '--why', 'Different shift');
  assert.equal(sources().suggestions.length, 1);
  cmd('decision', 'add', '--scope', next[0].scope, '--title', next[0].text, '--why', 'Confirmed handoff');
  assert.deepEqual(sources().suggestions, []);
  assert.equal(cmd('decision', 'list').decisions.filter(d => !d.replacedBy).length, 2);
});

test('ambiguous names do not imply a link, and a disconnected root disappears from the report', t => {
  const { write, connect, box, cmd, sources } = project(t);
  const other = box.folder('sibling');
  write('spec.md', 'First spec.');
  const spec = write('spec.md', 'Other spec.', other);
  const deck = write('deck.md', 'See `spec.md`.');
  connect(other);
  connect();
  const get = () => sources().sources.find(s => s.path === deck);
  assert.deepEqual(get().references, []);
  sources('--file', deck, '--input', spec, '--section', 'Slide 3');
  assert.equal(get().references[0].path, spec);
  cmd('connect', '--disconnect', '--folder', other);
  assert.ok(!JSON.stringify(sources()).includes(other));
});
