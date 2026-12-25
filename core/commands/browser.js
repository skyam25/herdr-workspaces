import { spawnSync } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { HwsError, UsageError } from '../errors.js';
import { act, requireLive, terminalInfo, windowStatus } from '../herdr.js';
import { callingTerminal } from '../resolve.js';
import { viewerTarget } from './view.js';

// A pane starts in a different shell environment. Give it the exact executable we used.
function browserBin() {
  const dirs = [join(homedir(), '.local/bin'), ...(process.env.PATH || '').split(delimiter).filter(isAbsolute)];
  const paths = process.env.HWS_WEB_BROWSER ? [process.env.HWS_WEB_BROWSER] : dirs.map((dir) => join(dir, 'herdr-web-browser'));
  for (const file of paths) {
    try {
      accessSync(file, constants.X_OK);
      if (statSync(file).isFile()) return realpathSync(file);
    } catch { /* try the next directory */ }
  }
  throw new HwsError('Install herdr-web-browser first. See Optional browser in the Herdr Workspaces guide.');
}

function address(input) {
  if (input === undefined) return null;
  if (/[\x00-\x1f\x7f]/.test(input)) throw new UsageError('invalid browser address');
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(input);
  const value = local ? `http://${input}` : input;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  if (url || /^[a-z][\w+.-]*:/i.test(input) || !/\.html?$/i.test(input)) throw new UsageError('pass an HTTP(S) URL without credentials or a local HTML file');
  const file = resolve(input);
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw new HwsError(`no HTML file at ${file}`);
  return pathToFileURL(file).href;
}

// Verify the actual view command in this tab. Pane IDs alone can outlive the program.
function existingView(tab, bin, owner) {
  for (const { terminal, pane } of tab.terminals ?? []) {
    if (!pane || !terminal || terminal === owner) continue;
    const info = terminalInfo(terminal);
    const argv = info?.argv;
    if (info?.state !== 'live' || !Array.isArray(argv)) continue;
    if (argv[0] === bin && argv[1] === '--owner' && argv[2] === owner && argv[3] === 'view') return pane;
  }
  return null;
}

export function browser(flags, positionals) {
  if (positionals.length > 1 || (flags.standalone && flags.terminal)) {
    throw new UsageError('usage: hws browser [URL|FILE] [--terminal T | --standalone]');
  }
  const url = address(positionals[0]);
  const bin = browserBin();
  const terminal = flags.standalone ? null : callingTerminal(flags) || null;
  if (!terminal && flags['chat-tab']) throw new UsageError('--chat-tab requires a terminal');
  if (terminal?.includes('/')) throw new HwsError('Choose a local Herdr pane for the browser.');
  const target = terminal ? viewerTarget(terminal, flags['chat-tab']) : windowStatus();
  const anchor = target?.focused_pane || target?.pane;
  if (!anchor) throw new HwsError('Focus a local Herdr pane before opening the browser.');
  const space = requireLive().spaces.find((s) => s.id === target.space);
  const tab = space?.tabs?.find((t) => t.id === target.tab);
  if (!tab || space.machine) throw new HwsError('Choose a local Herdr pane for the browser.');
  const owner = terminal || `hws:${tab.id}`;
  const existing = existingView(tab, bin, owner);
  // Upstream's --show cannot locate a parked terminal. Navigate by owner, then split explicitly.
  if (url) {
    const result = spawnSync(bin, ['--owner', owner, 'open', url], {
      encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'ignore', 'pipe'],
    });
    if (result.status !== 0) throw new HwsError(result.error?.message || result.stderr.trim() || 'Could not open the browser page.');
  }
  const argv = [bin, '--owner', owner, 'view', ...(terminal ? [] : ['--close-on-exit'])];
  if (existing) act('pane.focus', { pane: existing });
  const pane = existing || act('pane.split', { direction: 'right', pane: anchor, argv }).pane;
  return {
    data: { pane, tab: tab.id, terminal, owner, url, reused: Boolean(existing) },
    text: existing ? 'Focused Herdr Browser.' : 'Opened Herdr Browser.',
  };
}
