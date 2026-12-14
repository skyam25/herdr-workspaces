// A dock borrows the existing window. No new renderer, navigation, focus grab,
// or floating window level. The lease expires if the mod reloads or goes away.
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { readFileSync, watchFile, unwatchFile, writeFileSync, unlinkSync } = require('node:fs');
const { join } = require('node:path');
const { createInterface } = require('node:readline');

function placement(host, frame) {
  if (!frame || !host || host.missing || host.covered) return null;
  const { width, height, slot, header } = frame;
  if (![host.x, host.y, host.width, host.height, width, height, slot, header].every(Number.isFinite) ||
      Math.abs(host.width - width) > 2 || Math.abs(host.height - height) > 2 ||
      header !== 42 || slot < 496 || slot > 1400 || width - slot < 320 || height - header < 370) return null;
  return { x: Math.round(host.x + host.width - slot + 4), y: Math.round(host.y + header),
    width: Math.floor(slot - 8), height: Math.floor(height - header - 4) };
}

function track(win, report, failed) {
  const id = win.getMediaSourceId().split(':')[1];
  const child = spawn('/usr/bin/swift', [join(__dirname, 'dock.swift'), id], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout });
  let stopped = false;
  let pending = false;
  const error = () => { if (!stopped) failed(); };
  child.on('error', error);
  child.once('exit', error);
  child.stdin.on('error', error);
  lines.on('line', line => {
    if (stopped) return;
    pending = false;
    try { report(JSON.parse(line)); } catch { error(); }
  });
  return {
    sample() {
      if (!pending && !stopped) {
        pending = true;
        child.stdin.write('\n');
      }
    },
    stop() {
      stopped = true;
      child.stdin.end();
      lines.close();
      child.kill();
    },
  };
}

function attachDock(win, env, start = track) {
  const dir = env.COMPANION_DATA_DIR;
  const path = join(dir, 'dock.json');
  // The panel shim replaces these methods after construction.
  const hide = win.hide.bind(win);
  const show = win.showInactive.bind(win);
  const visible = win.isVisible.bind(win);
  const place = win.setBounds.bind(win);
  let token, active, closed = false;

  function ready() {
    token = randomBytes(16).toString('hex');
    writeFileSync(path, JSON.stringify({ id: env.HWS_SURFACE_ID, terminal: env.HWS_TERMINAL, token, state: 'ready' }), { mode: 0o600 });
  }

  function release() {
    const old = active;
    if (!old) return;
    active = null;
    clearInterval(old.timer);
    old.tracker?.stop();
    if (closed || win.isDestroyed()) return;
    win.setMovable(old.movable);
    win.setResizable(old.resizable);
    win.setAlwaysOnTop(old.top, 'floating');
    place(old.bounds);
    if (!visible() && !win.isMinimized()) show();
    try { ready(); } catch { unwatchFile(path, read); }
  }

  function report(host) {
    const dock = active;
    if (!dock) return;
    dock.sampled = Date.now();
    if (host.error || host.ambiguous || (dock.host && host.id && dock.host !== host.id)) return release();
    const bounds = placement(host, dock.frame);
    if (bounds) dock.host = host.id;
    const key = JSON.stringify(bounds);
    // A changing frame is never shown until two consecutive samples agree.
    if (!bounds || key !== dock.previous) {
      dock.previous = key;
      if (visible()) hide();
      if (host.covered || !dock.frame) dock.invalid = null;
      else if (!bounds && Date.now() - (dock.invalid ??= Date.now()) > 2000) release();
      return;
    }
    dock.invalid = null;
    if (!visible()) {
      place(bounds);
      const actual = win.getBounds();
      if (Object.keys(bounds).some(k => Math.abs(actual[k] - bounds[k]) > 2)) return release();
      show();
    } else if (host.behind) win.moveTop();
  }

  function poll() {
    const now = Date.now();
    if (now - active.time > 3500 || now - active.sampled > 12000 || win.isMinimized()) return release();
    if (!active.frame) {
      active.sampled = now;
      active.previous = null;
      if (visible()) hide();
    } else {
      if (now - active.sampled > 450 && visible()) hide();
      active.tracker.sample();
    }
  }

  function read() {
    if (closed) return;
    try {
      const data = JSON.parse(readFileSync(path, 'utf8'));
      if (data.token !== token || data.id !== env.HWS_SURFACE_ID || data.terminal !== env.HWS_TERMINAL) return;
      if (data.state === 'release') return release();
      if (data.state !== 'dock' || !Number.isFinite(data.time) || Math.abs(Date.now() - data.time) > 3500) return;
      if (!active) {
        active = { bounds: win.getBounds(), top: win.isAlwaysOnTop(), movable: win.isMovable(),
          resizable: win.isResizable(), sampled: Date.now() };
        active.tracker = start(win, report, release);
        if (active.top) win.setAlwaysOnTop(false);
        win.setMovable(false);
        win.setResizable(false);
        active.timer = setInterval(poll, 100);
      }
      active.time = data.time;
      active.frame = data.frame;
      poll();
    } catch { release(); }
  }

  try {
    ready();
    // Herdr atomically replaces the file. Watching an inode misses the next
    // replacement, and directory events can be coalesced under load.
    watchFile(path, { persistent: false, interval: 120 }, read);
  } catch {
    return;
  }
  win.once('closed', () => {
    closed = true;
    unwatchFile(path, read);
    release();
    try { if (JSON.parse(readFileSync(path, 'utf8')).token === token) unlinkSync(path); } catch { /* Already moved. */ }
  });
  return { release, get active() { return Boolean(active); } };
}

module.exports = { attachDock, placement };
