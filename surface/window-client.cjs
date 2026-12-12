// One small client stays in each hc terminal. Its connection owns just one window.
// The app lives in a separate process group so closing the first terminal cannot take down the rest.
const { execFileSync, spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdirSync, lstatSync, writeFileSync, rmSync } = require('node:fs');
const { createConnection } = require('node:net');
const { join } = require('node:path');

const home = process.env.HWS_HOME || join(require('node:os').homedir(), '.local/state/herdr-workspaces');
const key = createHash('sha256').update(home).digest('hex').slice(0, 16);
// Keep the socket under the macOS path limit even with a long home directory.
const dir = `/tmp/hws-windows-${process.getuid()}-${key}`;
mkdirSync(dir, { recursive: true, mode: 0o700 });
const stat = lstatSync(dir);
if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error('Unsafe window socket directory');
const path = join(dir, 'windows.sock');
const profile = join(home, 'window-host');
const deadline = Date.now() + 20000;
const launchLock = join(dir, 'starting');
let closing = false;
let active;

function launch() {
  // Serialize cold starts, including the first build of Herdr Surfaces.app.
  // Electron's single instance lock is the final guard after an interrupted launch.
  try {
    writeFileSync(launchLock, '', { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const lock = lstatSync(launchLock, { throwIfNoEntry: false });
    if (lock && Date.now() - lock.mtimeMs > 10000) rmSync(launchLock, { force: true });
    return;
  }
  mkdirSync(profile, { recursive: true });
  const electron = execFileSync('sh', [join(__dirname, 'window-app.sh')], { encoding: 'utf8' }).trim();
  const child = spawn(electron, [join(__dirname, 'host.cjs')], {
    detached: true, cwd: __dirname, stdio: ['ignore', 'ignore', 2],
    env: { ...process.env, HWS_WINDOW_SOCKET: path, COMPANION_DATA_DIR: profile, XDG_STATE_HOME: join(profile, 'state') },
  });
  child.unref();
}

function connect() {
  if (closing) return;
  const socket = createConnection(path);
  socket.once('connect', () => {
    if (closing) return socket.destroy();
    active = socket;
    rmSync(launchLock, { force: true });
    // Send only surface and Herdr settings over this private socket.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      /^(HWS_|HC_|HERDR_|FAKE_HWS_|COMPANION_(SOCKET|DATA_DIR)$)/.test(name)));
    socket.write(JSON.stringify(env) + '\n');
    socket.on('data', (message) => {
      process.stderr.write(message);
      process.exitCode = 1;
    });
  });
  socket.once('error', (error) => {
    if (closing) return;
    if (active || !['ECONNREFUSED', 'ENOENT'].includes(error.code) || Date.now() >= deadline) throw error;
    launch();
    setTimeout(connect, 80);
  });
}

// Stay alive until the renderer has flushed and its socket has closed.
for (const signal of ['SIGHUP', 'SIGTERM', 'SIGINT']) process.on(signal, () => {
  if (closing) return;
  closing = true;
  active?.write('close\n');
});
connect();
