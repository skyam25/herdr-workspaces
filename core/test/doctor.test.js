import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { sandbox } from './helpers.js';

const PIXEL_PATH = fileURLToPath(new URL('../../surface/pixel-path.sh', import.meta.url));
const PLUGIN_ID = 'herdr-workspaces@herdr-workspaces';

function write(path, content = 'x') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

// Builds a checkout and a matching install, and returns the environment that points at them.
function installed(box, plugins = [{ id: PLUGIN_ID, enabled: true, version: '1.0.0' }]) {
  const checkout = join(box.dir, 'checkout');
  const appHome = join(box.dir, 'app-home');
  const claude = join(box.dir, 'claude');
  write(join(checkout, 'bin/hws'));
  write(join(checkout, 'mods/hws-one/main.js'), 'main');
  write(join(checkout, 'mods/hws-one/core/deep/a.js'), 'deep');
  write(join(checkout, 'mods/layouts/hws.json'), '{}');
  write(join(checkout, 'plugin/.claude-plugin/plugin.json'), '{"version":"1.0.0"}');
  write(join(checkout, 'surface/app/out/main/index.cjs'));
  write(join(checkout, 'surface/node_modules/@zenbu-labs/pixel/electron/dist/Electron.app/Contents/MacOS/pixel'));
  write(join(checkout, 'surface/node_modules/@zenbu-labs/pixel/electron/dist/pixel'));
  mkdirSync(join(checkout, 'surface'), { recursive: true });
  copyFileSync(PIXEL_PATH, join(checkout, 'surface/pixel-path.sh'));
  write(join(appHome, 'mods/hws-one/main.js'), 'main');
  write(join(appHome, 'mods/hws-one/core/deep/a.js'), 'deep');
  write(join(appHome, 'mods/hws-one/jsconfig.json'), 'written by herdr');
  write(join(appHome, 'layouts/hws.json'), '{}');
  mkdirSync(join(box.homeDir, '.local/bin'), { recursive: true });
  symlinkSync(join(checkout, 'bin/hws'), join(box.homeDir, '.local/bin/hws'));
  writeFileSync(claude, `#!/bin/sh\necho '${JSON.stringify(plugins)}'\n`, { mode: 0o755 });
  return { checkout, appHome, env: { HWS_CHECKOUT: checkout, HERDR_APP_HOME: appHome, HWS_CLAUDE: claude } };
}

function run(box, env) {
  const result = box.hws(['doctor', '--json'], env);
  return { code: result.code, ...JSON.parse(result.stdout) };
}

const failed = (report) => report.checks.filter((check) => !check.ok).map((check) => check.name);

test('a complete install passes', (t) => {
  const box = sandbox(t);
  const report = run(box, installed(box).env);
  assert.deepEqual(failed(report), []);
  assert.equal(report.ok, true);
  assert.equal(report.code, 0);
});

test('a mod that differs from the checkout fails and names the fix', (t) => {
  const box = sandbox(t);
  const { appHome, env } = installed(box);
  write(join(appHome, 'mods/hws-one/core/deep/a.js'), 'old');
  const report = run(box, env);
  assert.deepEqual(failed(report), ['Mods']);
  assert.equal(report.code, 1);
  assert.match(report.checks.find((check) => check.name === 'Mods').detail, /hws-one differs/);
  assert.match(report.checks.find((check) => check.name === 'Mods').fix, /install\.sh --force/);
});

test('a missing mod fails', (t) => {
  const box = sandbox(t);
  const { appHome, env } = installed(box);
  rmSync(join(appHome, 'mods/hws-one'), { recursive: true });
  assert.match(run(box, env).checks.find((check) => check.name === 'Mods').detail, /hws-one is missing/);
});

test('a missing surface fails without failing the other parts', (t) => {
  const box = sandbox(t);
  const { checkout, env } = installed(box);
  rmSync(join(checkout, 'surface/app/out'), { recursive: true });
  rmSync(join(checkout, 'surface/node_modules'), { recursive: true });
  assert.deepEqual(failed(run(box, env)), ['Pixel', 'Surface app']);
});

test('a link to another checkout fails', (t) => {
  const box = sandbox(t);
  const { env } = installed(box);
  const link = join(box.homeDir, '.local/bin/hws');
  write(join(box.dir, 'other/bin/hws'));
  rmSync(link);
  symlinkSync(join(box.dir, 'other/bin/hws'), link);
  assert.deepEqual(failed(run(box, env)), ['CLI link']);
});

for (const [label, plugins, detail] of [
  ['absent', [], /not installed/],
  ['disabled', [{ id: PLUGIN_ID, enabled: false, version: '1.0.0' }], /disabled/],
  ['stale', [{ id: PLUGIN_ID, enabled: true, version: '0.9.0' }], /installed 0\.9\.0, checkout 1\.0\.0/],
]) {
  test(`a plugin that is ${label} fails`, (t) => {
    const box = sandbox(t);
    const report = run(box, installed(box, plugins).env);
    assert.deepEqual(failed(report), ['Claude plugin']);
    assert.match(report.checks.find((check) => check.name === 'Claude plugin').detail, detail);
  });
}

test('missing tools fail instead of crashing', (t) => {
  const box = sandbox(t);
  const { env } = installed(box);
  const missing = join(box.dir, 'not-here');
  const report = run(box, { ...env, HWS_HERDR_APP: missing, HWS_HC: missing, HWS_CLAUDE: missing });
  assert.deepEqual(failed(report), ['Herdr app', 'hc', 'Claude plugin']);
});

test('a Herdr older than the checkout needs fails and names the version', (t) => {
  const box = sandbox(t);
  const { checkout, env } = installed(box);
  write(join(checkout, 'package.json'), '{"engines":{"herdr":">=0.1.16"}}');
  box.setState({ version: '0.1.15' });
  const report = run(box, env);
  assert.deepEqual(failed(report), ['Herdr app']);
  const herdr = report.checks.find((check) => check.name === 'Herdr app');
  assert.match(herdr.detail, /0\.1\.15, and this checkout needs 0\.1\.16 or newer/);
  assert.match(herdr.fix, /Update Herdr to 0\.1\.16/);
});

test('a Herdr at the checkout minimum passes', (t) => {
  const box = sandbox(t);
  const { checkout, env } = installed(box);
  write(join(checkout, 'package.json'), '{"engines":{"herdr":">=0.1.16"}}');
  box.setState({ version: '0.1.16' });
  assert.deepEqual(failed(run(box, env)), []);
});

function herdrStatus(box, env, output, code = 0) {
  const herdr = join(box.dir, 'herdr-status');
  writeFileSync(herdr, `#!/bin/sh\necho '${output}'\nexit ${code}\n`, { mode: 0o755 });
  return { ...env, HWS_HERDR_APP: herdr };
}

const layoutShown = (report) => report.checks.find((check) => check.name === 'Layout shown');

test('a window on another layout gets a note with the switch command and still passes', (t) => {
  const box = sandbox(t);
  const report = run(box, herdrStatus(box, installed(box).env, '{"layout":"main"}'));
  assert.equal(report.ok, true);
  assert.equal(layoutShown(report).note, true);
  assert.match(layoutShown(report).detail, /shows main/);
  assert.match(layoutShown(report).fix, /layout\.switch --name hws/);
});

test('a window on the hws layout gets no note', (t) => {
  const box = sandbox(t);
  const report = run(box, herdrStatus(box, installed(box).env, '{"layout":"hws"}'));
  assert.equal(layoutShown(report).note, undefined);
  assert.equal(layoutShown(report).detail, 'hws');
});

test('a closed Herdr window skips the layout check', (t) => {
  const box = sandbox(t);
  const report = run(box, herdrStatus(box, installed(box).env, 'no window', 2));
  assert.equal(report.ok, true);
  assert.equal(layoutShown(report).note, undefined);
  assert.match(layoutShown(report).detail, /not checked/);
});

test('the plain report prints each failure with its fix', (t) => {
  const box = sandbox(t);
  const { appHome, env } = installed(box);
  rmSync(join(appHome, 'layouts/hws.json'));
  const result = box.hws(['doctor'], env);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /^ok {2}/m);
  assert.match(result.stdout, /^FAIL {2}Layout/m);
  assert.match(result.stdout, /^ {6}Run sh .*install\.sh --force$/m);
});

test('install.sh and doctor agree on which files a mod ships', (t) => {
  const box = sandbox(t);
  const { checkout, appHome, env } = installed(box);
  write(join(checkout, 'mods/hws-one/notes.md'), 'not shipped');
  write(join(checkout, 'mods/hws-one/gpui-kit.d.ts'), 'written by herdr');
  write(join(checkout, 'mods/hws-one/icon.svg'), 'shipped');
  assert.deepEqual(failed(run(box, env)), ['Mods']);
  write(join(appHome, 'mods/hws-one/icon.svg'), 'shipped');
  assert.deepEqual(failed(run(box, env)), []);
});

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-C', cwd, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
}

// Publishes the checkout to a bare repo, and returns a function that adds a commit there.
function published(box, checkout) {
  const origin = join(box.dir, 'origin.git');
  git(box.dir, 'init', '-q', '--bare', '-b', 'main', origin);
  git(checkout, 'init', '-q', '-b', 'main');
  git(checkout, 'add', '.');
  git(checkout, 'commit', '-q', '-m', 'first');
  git(checkout, 'remote', 'add', 'origin', origin);
  git(checkout, 'push', '-q', 'origin', 'main');
  const other = join(box.dir, 'other');
  git(box.dir, 'clone', '-q', origin, other);
  let commits = 0;
  return () => {
    commits += 1;
    git(other, 'commit', '-q', '--allow-empty', '-m', `new ${commits}`);
    git(other, 'push', '-q', 'origin', 'main');
  };
}

const updates = (report) => report.checks.find((check) => check.name === 'Updates');

test('a checkout level with GitHub says so', (t) => {
  const box = sandbox(t);
  const { checkout, env } = installed(box);
  published(box, checkout);
  assert.match(updates(run(box, env)).detail, /up to date/);
});

test('a checkout behind GitHub gets a note, not a failure', (t) => {
  const box = sandbox(t);
  const { checkout, env } = installed(box);
  const commit = published(box, checkout);
  commit();
  commit();

  const report = run(box, env);

  assert.equal(report.code, 0);
  assert.equal(report.ok, true);
  assert.equal(updates(report).note, true);
  assert.match(updates(report).detail, /2 commits behind/);
  assert.match(box.hws(['doctor'], env).stdout, /note\s+Updates\s+2 commits behind GitHub\n\s+Run hws update/);
});

test('no answer from GitHub skips the update check and passes', (t) => {
  const box = sandbox(t);
  const report = run(box, installed(box).env);
  assert.equal(report.code, 0);
  assert.match(updates(report).detail, /not checked/);
});

test('Agent Brief left on the Mac gets a note that names the migration', (t) => {
  const box = sandbox(t);
  const { env } = installed(box);
  const clean = run(box, env).checks.find((check) => check.name === 'Agent Brief');
  assert.deepEqual([clean.ok, clean.note, clean.detail], [true, undefined, 'not installed']);

  write(join(box.homeDir, '.claude/settings.json'), JSON.stringify({ enabledPlugins: { 'agent-brief@agent-brief': true } }));
  write(join(box.dir, 'Applications/Agent Brief.app/Contents/MacOS/Agent Brief'));
  symlinkSync('/nowhere/agent-brief', join(box.homeDir, '.local/bin/agent-brief'));
  const report = run(box, env);
  const check = report.checks.find((item) => item.name === 'Agent Brief');
  assert.equal(report.ok, true);
  assert.equal(check.note, true);
  assert.equal(check.detail, 'the plugin is enabled, the agent-brief CLI link exists and the app is installed, and its instructions conflict with Herdr Workspaces');
  assert.equal(check.fix, 'Run hws migrate agent-brief');
  assert.match(box.hws(['doctor'], env).stdout, /note\s+Agent Brief\s+.*\n\s+Run hws migrate agent-brief/);
});

test('doctor notes a short Claude transcript retention, because recall and tidy read transcripts', (t) => {
  const box = sandbox(t);
  const config = join(box.dir, 'claude-home');
  const env = { ...installed(box).env, CLAUDE_CONFIG_DIR: config };
  const transcripts = () => run(box, env).checks.find((check) => check.name === 'Claude transcripts');

  assert.deepEqual({ ok: transcripts().ok, note: transcripts().note }, { ok: true, note: true });
  assert.match(transcripts().detail, /deletes them after 30 days, its default/);
  assert.match(transcripts().fix, /Set "cleanupPeriodDays": 3650 in .*claude-home\/settings\.json/);

  write(join(config, 'settings.json'), JSON.stringify({ cleanupPeriodDays: 60 }));
  assert.match(transcripts().detail, /deletes them after 60 days,/);

  write(join(config, 'settings.json'), JSON.stringify({ cleanupPeriodDays: 3650 }));
  assert.deepEqual({ note: transcripts().note, detail: transcripts().detail }, { note: undefined, detail: 'kept for 3650 days' });
});
