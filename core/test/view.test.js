import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { flipToChat, agentSandbox as sandbox } from './helpers.js';

function withAppHome(box) {
  const appHome = join(box.root, 'herdr-app');
  mkdirSync(appHome, { recursive: true });
  return { appHome, env: { HERDR_APP_HOME: appHome } };
}

test('hws view opens an image in a new hws-view pane and reuses it on a second call', (t) => {
  const box = sandbox(t);
  const manifest = box.app();
  const owner = manifest.terminals[0].terminal;
  const { appHome, env } = withAppHome(box);

  const img1 = join(manifest.folder, 'korean-white.jpg');
  const img2 = join(manifest.folder, 'night-street.png');
  writeFileSync(img1, 'fake-jpg');
  writeFileSync(img2, 'fake-png');

  const first = box.json(['view', img1, '--terminal', owner], env);
  assert.equal(first.viewer.reused, false);
  assert.ok(first.viewer.pane);
  assert.deepEqual(first.viewer.files, [img1]);

  const splitCall = box.actions().find((args) => args[2] === 'pane.split' && args.includes('hws-view'));
  assert.ok(splitCall, 'expected pane.split with --mod hws-view');
  assert.equal(JSON.parse(splitCall[splitCall.indexOf('--props') + 1]).terminal, owner);

  const second = box.json(['view', img2, '--terminal', owner], env);
  assert.equal(second.viewer.reused, true);
  assert.equal(second.viewer.pane, first.viewer.pane);
  assert.deepEqual(second.viewer.files, [img2]);

  const splits = box.actions().filter((args) => args[2] === 'pane.split' && args.includes('hws-view'));
  assert.equal(splits.length, 1);

  const inbox = join(appHome, 'data', 'hws-view', `inbox-${first.viewer.tab}.json`);
  assert.equal(existsSync(inbox), true);
  const request = JSON.parse(readFileSync(inbox, 'utf8'));
  assert.deepEqual(request.files, [img2]);
  assert.equal(request.terminal, owner);
  assert.equal(request.pane, first.viewer.pane);
  assert.equal(request.tab, first.viewer.tab);
});

test('a background Chat agent uses its own Viewer by label or recorded tab, never the focused Viewer', (t) => {
  const box = sandbox(t);
  const foreground = box.app('foreground').terminals[0];
  const background = box.app('background');
  const { terminal, tabId } = background.terminals[0];
  const { env } = withAppHome(box);
  const file = join(background.folder, 'notes.md');
  writeFileSync(file, 'Notes');
  const { chatPane } = flipToChat(box, background, { labels: { 'herdr.tab': tabId, 'herdr.space': background.id } });
  box.setState({ selectedTab: foreground.tabId, selected: box.state().spaces[0].id });
  const other = box.json(['view', file, '--terminal', foreground.terminal], env).viewer;
  const first = box.json(['view', file, '--terminal', terminal], env).viewer;
  assert.equal(first.tab, tabId);
  assert.notEqual(first.pane, other.pane);
  assert.ok(box.actions().some((call) => call[2] === 'pane.split' && call.includes(chatPane)));

  box.setState({ hc: { [terminal]: { labels: { 'herdr.chat': chatPane } } } });
  const next = box.json(['view', file, '--terminal', terminal], env).viewer;
  assert.equal(next.reused, true);
  assert.equal(next.pane, first.pane);

  box.clearCalls();
  box.setState({ hc: { [terminal]: { labels: { 'herdr.chat': chatPane, 'herdr.tab': 'gone' } } } });
  assert.equal(box.hws(['view', file, '--terminal', terminal], env).code, 1);
  assert.deepEqual(box.actions(), []);
});

test('hws view splits a fresh viewer pane when the recorded pane was closed', (t) => {
  const box = sandbox(t);
  const manifest = box.app();
  const owner = manifest.terminals[0].terminal;
  const { env } = withAppHome(box);

  const img1 = join(manifest.folder, 'a.jpg');
  const img2 = join(manifest.folder, 'b.jpg');
  writeFileSync(img1, 'a');
  writeFileSync(img2, 'b');

  box.json(['view', img1, '--terminal', owner], env);
  box.setState({ failDo: ['pane.focus'] });

  const reopened = box.json(['view', img2, '--terminal', owner], env);
  assert.equal(reopened.viewer.reused, false);
  const splits = box.actions().filter((args) => args[2] === 'pane.split' && args.includes('hws-view'));
  assert.equal(splits.length, 2);
});

test('hws view routes HTML to the page review surface and opens mixed files together', (t) => {
  const box = sandbox(t);
  const manifest = box.app();
  const owner = manifest.terminals[0].terminal;
  const { env } = withAppHome(box);

  const html = join(manifest.folder, 'report.html');
  const pdf = join(manifest.folder, 'brief.pdf');
  writeFileSync(html, '<h1>Report</h1>');
  writeFileSync(pdf, '%PDF-1.4');

  const res = box.json(['view', html, pdf, '--terminal', owner], env);
  assert.equal(res.pages.length, 1);
  assert.equal(res.pages[0].type, 'page');
  assert.equal(res.pages[0].file, html);
  assert.equal(res.pages[0].pane, null);
  assert.equal(res.pages[0].tabId, manifest.terminals[0].tabId);
  assert.equal(res.viewer.reused, false);
  assert.deepEqual(res.viewer.files, [pdf]);

  const raw = box.json(['view', '--raw', html, '--terminal', owner], env);
  assert.equal(raw.pages.length, 0);
  assert.equal(raw.viewer.reused, true);
  assert.deepEqual(raw.viewer.files, [html]);
});

test('hws view rejects missing files, folders and empty invocations', (t) => {
  const box = sandbox(t);
  const manifest = box.app();
  const { env } = withAppHome(box);

  assert.equal(box.hws(['view'], env).code, 2);
  const missing = box.hws(['view', join(manifest.folder, 'nope.png')], env);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /no file at/);
  const folder = box.hws(['view', manifest.folder], env);
  assert.equal(folder.code, 1);
  assert.match(folder.stderr, /is a folder/);
});
