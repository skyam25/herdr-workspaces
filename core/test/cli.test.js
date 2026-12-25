import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';

import { sandbox } from './helpers.js';

// Exercise a partial checkout without moving files under the running desktop app.
function partialCheckout(t, missing) {
  const box = sandbox(t);
  const bin = join(box.dir, 'bin/hws');
  cpSync(new URL('../../bin/hws', import.meta.url), bin);
  cpSync(new URL('../', import.meta.url), join(box.dir, 'core'), {
    recursive: true,
    filter: (path) => !['test', missing].includes(basename(path)),
  });
  return (...args) => spawnSync(bin, args, { env: box.environment, encoding: 'utf8' });
}

test('both sidebar lists work while the browser command is missing', (t) => {
  const run = partialCheckout(t, 'browser.js');
  for (const flags of [[], ['--archived']]) {
    const result = run('list', ...flags, '--json');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), []);
  }
  const browser = run('browser', '--json');
  assert.equal(browser.status, 1);
  assert.match(JSON.parse(browser.stdout).error, /browser\.js/);
});

test('startup failures name the missing file in JSON and plain text', (t) => {
  const run = partialCheckout(t, 'cli.js');
  const json = run('list', '--json');
  assert.equal(json.status, 1);
  const { error } = JSON.parse(json.stdout);
  assert.match(error, /cli\.js/);
  assert.doesNotMatch(error, /node:internal/);
  for (const args of [['list'], ['surface', 'cli', '--', 'status', '--json']]) {
    const plain = run(...args);
    assert.deepEqual([plain.status, plain.stdout, plain.stderr.trim()], [1, '', error]);
  }
});

test('unknown commands and flags exit 2', (t) => {
  const box = sandbox(t);
  assert.equal(box.hws(['bogus']).code, 2);
  assert.equal(box.hws(['list', '--nope']).code, 2);
  assert.equal(box.hws([]).code, 2);
});

test('--json works in any position', (t) => {
  const box = sandbox(t);
  const result = box.hws(['--json', 'list']);
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.stdout), []);
});

test('failures print the message on stderr, or JSON under --json', (t) => {
  const box = sandbox(t);
  const plain = box.hws(['link', 'nope']);
  assert.deepEqual([plain.code, plain.stdout, plain.stderr], [1, '', 'no artifact nope\n']);
  const json = box.hws(['link', 'nope', '--json']);
  assert.deepEqual([json.code, JSON.parse(json.stdout)], [1, { error: 'no artifact nope' }]);
});

test('help exits 0 and lists commands', (t) => {
  const box = sandbox(t);
  const result = box.hws(['--help']);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /surface done/);
});

test('another Herdr core needs its own state root', (t) => {
  const box = sandbox(t);
  const other = { HC_SESSION: 'measure', HWS_HOME: '' };

  const refused = box.hws(['parent'], other);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /HC_SESSION is measure, a separate Herdr core, and HWS_HOME is not set/);
  assert.equal(JSON.parse(box.hws(['surface', 'list', '--json'], other).stdout).error.startsWith('HC_SESSION is measure'), true);
  assert.equal(box.hws(['surface', 'cli', '--', 'status'], other).code, 1);

  assert.equal(box.hws(['parent'], { HC_SESSION: 'measure' }).code, 0);
  assert.equal(box.hws(['parent'], { HC_SESSION: 'default', HWS_HOME: '' }).code, 0);
  assert.equal(box.hws(['--help'], other).code, 0);
});
