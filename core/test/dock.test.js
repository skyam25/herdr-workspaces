import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { attachDock, placement } from '../../surface/dock.cjs';

const host = { id: 17, x: -1600, y: -100, width: 1520, height: 960 };
const frame = { width: 1520, height: 960, slot: 624, header: 42 };

test('dock uses screen points and rejects mismatched, covered and cramped slots', () => {
  assert.deepEqual(placement(host, frame), { x: -700, y: -58, width: 616, height: 914 });
  for (const change of [{ width: 3040 }, { height: 20 }, { slot: 300 }, { slot: 1400 }, { slot: null }, { header: 0 }])
    assert.equal(placement(host, { ...frame, ...change }), null);
  assert.equal(placement({ ...host, covered: true }, frame), null);
});

const original = { x: 10, y: 42, width: 680, height: 770 };
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'surface-dock-'));
  const win = Object.assign(new EventEmitter(), {
    bounds: original, visible: true, top: true, movable: true, resizable: true,
    isVisible() { return this.visible; }, isAlwaysOnTop() { return this.top; },
    isMovable() { return this.movable; }, isResizable() { return this.resizable; },
    setMovable(v) { this.movable = v; }, setResizable(v) { this.resizable = v; },
    setAlwaysOnTop(v) { this.top = v; }, isDestroyed: () => false, isMinimized: () => false,
    getBounds() { return this.bounds; }, setBounds(bounds) { this.bounds = bounds; },
    hide() { this.visible = false; }, showInactive() { this.visible = true; },
    moveTop() { this.raised = true; },
  });
  const dock = attachDock(win, { HWS_TERMINAL: 't1', HWS_SURFACE_ID: 's1', COMPANION_DATA_DIR: dir }, (_, report, failed) => {
    win.report = report;
    win.fail = failed;
    return { sample() {}, stop() { win.stopped = true; } };
  });
  t.after(() => { win.emit('closed'); rmSync(dir, { force: true, recursive: true }); });
  const path = join(dir, 'dock.json');
  const identity = JSON.parse(readFileSync(path, 'utf8'));
  const send = (data = {}) => {
    writeFileSync(path + '.tmp', JSON.stringify({ ...identity, time: Date.now(), frame, state: 'dock', ...data }));
    renameSync(path + '.tmp', path);
  };
  // As in Herdr, keep reporting while the request is live. The first write
  // may land before the file watch takes its initial stat snapshot.
  async function claim() {
    send();
    const heartbeat = setInterval(send, 250);
    try { await until(() => dock.active); } finally { clearInterval(heartbeat); }
  }
  return { win, dock, send, claim };
}

async function until(fn, timeout = 2500) {
  const end = Date.now() + timeout;
  while (Date.now() < end && !fn()) await wait(20);
  assert.ok(fn());
}

test('dock hides while moving, covered or away, and restores the window on undock', async t => {
  const { win, dock, send, claim } = fixture(t);
  await claim();
  assert.equal(win.top, false);
  assert.equal(win.movable, false);
  win.report(host);
  assert.equal(win.visible, false);
  win.report(host);
  assert.equal(win.visible, true);
  assert.deepEqual(win.bounds, placement(host, frame));
  const moved = { ...host, x: 100 };
  win.report(moved);
  assert.equal(win.visible, false);
  win.report(moved);
  assert.equal(win.bounds.x, 1000);
  win.report({ ...moved, behind: true });
  assert.ok(win.raised);
  win.report({ ...moved, covered: true });
  assert.equal(win.visible, false);
  win.report(moved);
  win.report(moved);
  send({ frame: null });
  await until(() => !win.visible);
  send({ state: 'release' });
  await until(() => !dock.active);
  assert.ok(win.stopped && win.top && win.movable && win.resizable && win.visible);
  assert.deepEqual(win.bounds, original);
  send(); // An old writer cannot resurrect a released lease.
  await wait(240);
  assert.equal(dock.active, false);
});

test('lost tracker, ambiguous host and expired reports release the slot', async t => {
  for (const reason of ['tracker', 'ambiguous', 'expiry']) {
    const { win, dock, claim } = fixture(t);
    await claim();
    if (reason === 'tracker') win.fail();
    if (reason === 'ambiguous') win.report({ ambiguous: true });
    await until(() => !dock.active, 5500);
    assert.deepEqual(win.bounds, original);
    assert.equal(win.visible, true);
  }
});
