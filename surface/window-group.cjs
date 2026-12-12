// A connection lasts as long as its surface. The renderer, socket and stores belong
// to that connection, while the Dock icon, Window menu and Quit belong to the app.
const { createServer } = require('node:net');
const { unlinkSync } = require('node:fs');
const { createInterface } = require('node:readline');

function serveWindows(app, path, open) {
  // Only the winner of a concurrent cold start can remove a stale socket.
  if (!app.requestSingleInstanceLock()) return app.exit(0);
  try { unlinkSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const connections = new Set();
  const surfaces = new Map();
  let quitting = false;
  let idle;

  const server = createServer((client) => {
    clearTimeout(idle);
    let id;
    let started;
    let closing;
    const lines = createInterface({ input: client });
    const close = () => {
      closing ??= Promise.resolve(started).then((dispose) => dispose?.()).catch((error) => {
        console.error(error);
        if (!client.destroyed) client.write(String(error) + '\n');
      }).finally(() => {
        if (surfaces.get(id) === close) surfaces.delete(id);
        lines.close();
        client.end();
        connections.delete(close);
        if (!connections.size && !quitting) idle = setTimeout(() => app.quit(), 1000);
      });
      return closing;
    };
    connections.add(close);
    client.on('end', close);
    client.on('error', close);
    client.on('close', close);
    lines.on('line', (line) => {
      if (closing) return;
      if (line === 'close') return void close();
      if (started) return;
      started = Promise.resolve().then(async () => {
        const env = JSON.parse(line);
        id = env.HWS_SURFACE_ID;
        if (!id || !env.COMPANION_SOCKET || !env.COMPANION_DATA_DIR || env.HWS_SURFACE_WINDOW !== '1') throw new Error('Invalid window request');
        if (surfaces.has(id)) throw new Error(`Already hosting surface ${id}`);
        surfaces.set(id, close);
        return open(env, close);
      });
      started.catch(close);
    });
  });
  server.listen(path);
  idle = setTimeout(() => app.quit(), 20000);
  app.on('before-quit', (event) => {
    if (!connections.size) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    server.close();
    Promise.all([...connections].map((close) => close())).then(() => app.quit());
  });
  app.on('will-quit', () => {
    clearTimeout(idle);
    if (server.listening) server.close();
  });
  return server;
}

module.exports = { serveWindows };
