#!/usr/bin/env node
// Stands in for hc. Reads terminal facts from FAKE_STATE and logs every call.
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs');

const argv = process.argv.slice(2);
appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ bin: 'hc', args: argv })}\n`);
const state = JSON.parse(readFileSync(process.env.FAKE_STATE, 'utf8'));
const [command, terminal] = argv;

if (command === 'get') {
  const info = state.hc?.[terminal];
  if (info === 'missing') {
    process.stdout.write('{"error":{"kind":"not_found","message":"no terminal"}}\n');
    process.exit(3);
  }
  const standard = {
    address: terminal,
    state: 'live',
    exit_code: null,
    pid: 4242,
    foreground: state.agent ? { name: 'claude', argv: ['claude'], pid: 4321 } : { name: 'zsh', argv: ['/bin/zsh', '-l'] },
  };
  process.stdout.write(`${JSON.stringify({ ...standard, ...info })}\n`);
  process.exit(0);
}

// Lists terminals in FAKE_STATE.hc, as the core holds terminals a window has no pane for.
if (command === 'ls') {
  const terminals = Object.entries(state.hc ?? {}).filter(([, info]) => info !== 'missing').map(([address, info]) => ({ address, state: 'live', ...(info.machine ? { machine: info.machine } : {}) }));
  process.stdout.write(`${JSON.stringify({ terminals })}\n`);
  process.exit(0);
}

// Every run starts t90, so an ended t90 is live again.
if (command === 'run') {
  if (state.runDelay) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, state.runDelay);
  if (state.runFails) process.exit(1);
  if (state.runUnknown) process.exit(0);
  if (state.hc?.t90 === 'missing') {
    delete state.hc.t90;
    writeFileSync(process.env.FAKE_STATE, JSON.stringify(state));
  }
  process.stdout.write('{"address":"t90","state":"live"}\n');
  process.exit(0);
}

if (command === 'kill') {
  if (state.killFails) process.exit(1);
  const children = Object.keys(state.hc ?? {}).filter((address) => state.killEndsChildren && state.hc[address].parent === terminal);
  for (const address of [terminal, ...children]) state.hc = { ...state.hc, [address]: 'missing' };
  writeFileSync(process.env.FAKE_STATE, JSON.stringify(state));
  process.exit(0);
}

if (command === 'send') {
  if (state.sendFails) {
    process.stderr.write('terminal is blocked\n');
    process.exit(1);
  }
  process.exit(0);
}

process.exit(1);
