// Run with Pixel's Electron and a disposable --user-data-dir. Never contacts
// Herdr. The desktop frame is synthetic and the fixture takes no keyboard focus.
const { app, BrowserWindow, screen } = require('electron');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { readFileSync, renameSync, writeFileSync } = require('node:fs');
const { setTimeout: wait } = require('node:timers/promises');
const { attachDock, placement } = require('../dock.cjs');

async function until(test) {
  for (let i = 0; i < 150 && !test(); i++) await wait(20);
  assert.ok(test());
}

async function verify() {
  assert.ok(app.commandLine.hasSwitch('user-data-dir'));
  app.setActivationPolicy('accessory');
  const dir = app.getPath('userData');
  const win = new BrowserWindow({ show: false, width: 600, height: 540, minWidth: 480, minHeight: 360,
    focusable: true, fullscreenable: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadURL('data:text/html,<textarea>Unsaved draft</textarea>');
  const contents = win.webContents.id;
  const original = win.getBounds();
  const host = { ...screen.getPrimaryDisplay().workArea, id: 77 };
  let frame = { width: host.width, height: host.height, slot: 624, header: 42 };
  const path = join(dir, 'dock.json');
  const dock = attachDock(win, { COMPANION_DATA_DIR: dir, HWS_SURFACE_ID: 'test', HWS_TERMINAL: 'mock' },
    (_, report) => ({ sample: () => report(host), stop() {} }));
  assert.match(win.getMediaSourceId(), /^window:\d+:/);
  const identity = JSON.parse(readFileSync(path, 'utf8'));
  function send(state = 'dock') {
    writeFileSync(path + '.new', JSON.stringify({ ...identity, state, frame, time: Date.now() }));
    renameSync(path + '.new', path);
  }
  send();
  const heartbeat = setInterval(send, 500);
  try { await until(() => dock.active && win.isVisible()); } finally { clearInterval(heartbeat); }
  assert.deepEqual(win.getBounds(), placement(host, frame));
  assert.ok(!win.isMovable() && !win.isResizable() && !win.isAlwaysOnTop());
  console.log('Placed', win.getBounds());
  frame.slot = 512;
  send();
  await until(() => win.isVisible() && win.getBounds().width === 504);
  console.log('Resized', win.getBounds());
  frame = null;
  send();
  await until(() => !win.isVisible());
  send('release');
  await until(() => !dock.active && win.isVisible());
  assert.ok(win.isMovable() && win.isResizable());
  assert.deepEqual(win.getBounds(), original);
  assert.equal(win.webContents.id, contents);
  assert.equal(await win.webContents.executeJavaScript("document.querySelector('textarea').value"), 'Unsaved draft');
  console.log('Hidden and restored original bounds, renderer and draft', original);
  win.destroy();
}

app.whenReady().then(verify).then(() => app.exit(0)).catch(error => { console.error(error); app.exit(1); });
