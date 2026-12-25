import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { agentSandbox, flipToChat } from './helpers.js';

function fixture(t) {
  const box = agentSandbox(t);
  const bin = join(box.dir, 'browser shim');
  writeFileSync(bin, `#!/usr/bin/env node
require('node:fs').appendFileSync(process.env.FAKE_LOG, JSON.stringify({ bin: 'browser', args: process.argv.slice(2) }) + '\\n');
if (process.env.FAIL_OPEN) { console.error('navigation failed'); process.exit(1); }
`, { mode: 0o755 });
  box.environment.HWS_WEB_BROWSER = bin;
  const manifest = box.app();
  const [{ terminal, tabId }] = manifest.terminals;
  box.environment.HC_TERMINAL_ID = terminal;
  return { box, manifest, bin, terminal, tabId };
}

test('browser navigates by owner and reuses only that live view in its tab', (t) => {
  const { box, bin, terminal, tabId } = fixture(t);
  const first = box.json(['browser', 'localhost:3000/a?b=1&c=2']);
  assert.equal(first.tab, tabId);
  assert.equal(first.reused, false);
  assert.deepEqual(box.actions()[0], ['browser', '--owner', terminal, 'open', 'http://localhost:3000/a?b=1&c=2']);
  const split = box.actions()[1];
  const argv = JSON.parse(split[split.indexOf('--argv') + 1]);
  assert.deepEqual(argv, [bin, '--owner', terminal, 'view']);
  const tab = box.state().spaces[0].tabs.find((tab) => tab.id === tabId);
  const view = tab.terminals.find((r) => r.pane === first.pane).terminal;
  box.setState({ hc: { [view]: { argv } } });
  box.clearCalls();
  assert.equal(box.json(['browser']).reused, true);
  assert.deepEqual(box.actions(), [['herdr-app', 'do', 'pane.focus', '--pane', first.pane]]);
  box.setState({ hc: { [view]: { argv: [bin, '--owner', 'other', 'view'] } } });
  assert.equal(box.json(['browser']).reused, false);
});

test('browser beside a background Chat stays with that agent and encodes local HTML', (t) => {
  const { box, manifest, terminal, tabId } = fixture(t);
  const other = box.app('unrelated');
  const { chatPane } = flipToChat(box, manifest, { labels: { 'herdr.tab': tabId } });
  const file = join(manifest.folder, 'plan #2%?.HTML');
  writeFileSync(file, '<h1>Plan</h1>');
  const page = box.json(['browser', file, '--terminal', terminal], { HC_TERMINAL_ID: other.terminals[0].terminal });
  assert.equal(page.owner, terminal);
  assert.equal(page.tab, tabId);
  assert.deepEqual(box.actions()[0], ['browser', '--owner', terminal, 'open', pathToFileURL(file).href]);
  assert.ok(box.actions()[1].includes(chatPane));
  box.clearCalls();
  box.setState({ hc: { [terminal]: { labels: { 'herdr.chat': chatPane, 'herdr.tab': 'gone' } } } });
  assert.equal(box.hws(['browser', file]).code, 1);
  assert.deepEqual(box.actions(), []);
});

test('standalone browser previews stay separate from the agent and close with their pane', (t) => {
  const { box, bin, tabId, manifest } = fixture(t);
  const tab = box.state().spaces[0].tabs.find((tab) => tab.id === tabId);
  box.setState({ selected: manifest.spaces[0], selectedTab: tabId, focusedPane: tab.terminals[0].pane });
  const page = box.json(['browser', 'https://example.org', '--standalone']);
  assert.equal(page.terminal, null);
  assert.equal(page.owner, `hws:${tabId}`);
  const split = box.actions()[1];
  assert.ok(split.includes(tab.terminals[0].pane));
  assert.deepEqual(JSON.parse(split.at(-1)), [bin, '--owner', page.owner, 'view', '--close-on-exit']);
  box.setState({ statusFails: true });
  assert.match(box.hws(['browser', '--standalone']).stderr, /Focus a local/);
});

test('a Chat launched without a recorded tab uses the menu tab and the live chat label', (t) => {
  const { box, manifest, tabId } = fixture(t);
  const { chatPane } = flipToChat(box, manifest);
  box.setState({ hc: { t900: { labels: { 'herdr.chat': chatPane } } } });
  const args = ['browser', '--terminal', 't900'];
  assert.equal(box.hws(args).code, 1);
  assert.equal(box.json([...args, '--chat-tab', tabId]).owner, 't900');
  assert.ok(box.actions().at(-1).includes(chatPane));
  assert.equal(box.hws(['browser', '--terminal', 'remote/t900']).code, 1);
});

test('browser rejects invalid targets before launch and reports missing or failed dependencies', (t) => {
  const { box, terminal } = fixture(t);
  for (const args of [['--standalone', '--terminal', terminal], ['a', 'b'], ['file:///a.html'], ['javascript:alert(1)'],
    ['data:text/html,hi'], ['https://user:secret@example.org/'], ['test.md'], ['https://bad host']]) {
    assert.equal(box.hws(['browser', ...args]).code, 2, String(args));
  }
  assert.equal(box.hws(['browser', join(box.dir, 'missing.html')]).code, 1);
  assert.match(box.hws(['browser'], { HWS_WEB_BROWSER: '/no/browser' }).stderr, /Install herdr-web-browser/);
  assert.deepEqual(box.actions(), []);
  assert.match(box.hws(['browser', 'http://localhost'], { FAIL_OPEN: '1' }).stderr, /navigation failed/);
  assert.equal(box.actions().length, 1);
});
