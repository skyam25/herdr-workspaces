import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import { HwsError, UsageError } from '../errors.js';
import { act, findTerminal, requireLive, terminalInfo, windowStatus } from '../herdr.js';
import { writeJsonAtomic } from '../manifest.js';
import { callingTerminal, locateTerminal, spaceOfTerminal } from '../resolve.js';
import { surfaceOpen } from './surface.js';

const HTML_FILE = /\.html?$/i;

const sanitizeKey = (id) => String(id || 'default').replace(/[^A-Za-z0-9._-]/g, '_');

export function herdrAppHome() {
  return process.env.HERDR_APP_HOME || join(homedir(), '.config', 'herdr-app');
}

function viewerDataDir() {
  return join(herdrAppHome(), 'data', 'hws-view');
}

function readPanesMap() {
  const file = join(viewerDataDir(), 'panes.json');
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writePanesMap(map) {
  const dir = viewerDataDir();
  mkdirSync(dir, { recursive: true });
  writeJsonAtomic(join(dir, 'panes.json'), map);
}

function writeInbox(tabId, pane, files, terminal) {
  const dir = viewerDataDir();
  mkdirSync(dir, { recursive: true });
  const seq = Date.now();
  writeJsonAtomic(join(dir, `inbox-${sanitizeKey(tabId)}.json`), {
    tab: tabId,
    pane,
    terminal,
    files,
    active: files.at(-1),
    seq,
  });
}

function resolveFiles(positionals) {
  if (positionals.length === 0) throw new UsageError('pass one or more files to view');
  return positionals.map((raw) => {
    const path = resolve(raw);
    if (!existsSync(path)) throw new HwsError(`no file at ${path}`);
    if (statSync(path).isDirectory()) throw new HwsError(`${path} is a folder, not a file`);
    return path;
  });
}

// Viewer and Browser both need the owner's tab even when Chat has parked its terminal.
export function viewerTarget(terminal, chatTab) {
  const live = requireLive();
  if (terminal) {
    const found = findTerminal(live, terminal);
    if (found) return { pane: found.pane, tab: found.tab.id, space: found.space.id };
    // A parked agent may be opening a file while another workspace has focus.
    const labels = terminalInfo(terminal)?.labels ?? {};
    const chat = labels['herdr.chat'];
    if (!chat) throw new HwsError(`terminal ${terminal} is not in the Herdr window`);
    const tab = labels['herdr.tab'] || chatTab || locateTerminal(terminal).tabId;
    const space = spaceOfTerminal(terminal, labels);
    const owner = live.spaces.find((s) => (!space || s.id === space) && s.tabs?.some((t) => t.id === tab));
    if (!owner) throw new HwsError(`Herdr cannot locate the tab for flipped terminal ${terminal}`);
    return { pane: chat, tab, space: owner.id };
  }
  const status = windowStatus();
  const activeSpace = live.spaces.find((s) => s.id === status?.space) ?? live.spaces[0] ?? null;
  const activeTab = activeSpace?.tabs?.find((t) => t.id === status?.tab) ?? activeSpace?.tabs?.[0] ?? null;
  return {
    pane: status?.pane ?? activeTab?.terminals?.[0]?.pane ?? null,
    tab: status?.tab ?? activeTab?.id ?? 'default',
    space: status?.space ?? activeSpace?.id ?? null,
  };
}

function openInViewer(files, terminal) {
  const target = viewerTarget(terminal);
  const map = readPanesMap();
  const existing = map[target.tab];

  if (existing) {
    try {
      act('pane.focus', { pane: existing });
    } catch {
      delete map[target.tab];
      writePanesMap(map);
    }
    if (map[target.tab]) {
      writeInbox(target.tab, existing, files, terminal);
      try { act('hws-view.sync'); } catch { /* watchFolder still picks up the inbox */ }
      return { pane: existing, tab: target.tab, reused: true, files };
    }
  }

  const props = { tab: target.tab, files, terminal: terminal || null };
  const opened = target.pane
    ? act('pane.split', { direction: 'right', pane: target.pane, mod: 'hws-view', props })
    : act('tab.new', { name: basename(files[0]), ...(target.space ? { space: target.space } : {}), mod: 'hws-view', props });

  const pane = opened.pane ?? null;
  const tab = opened.tab ?? target.tab;
  if (pane) {
    map[tab] = pane;
    writePanesMap(map);
  }
  return { pane, tab, reused: false, files };
}

function summaryLine(pages, viewer) {
  const lines = [];
  for (const page of pages) {
    const name = basename(page.file);
    const where = page.pane ? 'in a review pane' : 'in a review window';
    lines.push(page.warning || (page.focused ? `Focused ${name} ${where}.` : `Opened ${name} ${where}.`));
  }
  if (viewer) {
    const names = viewer.files.map((f) => basename(f)).join(', ');
    lines.push(viewer.reused ? `Added ${names} to Viewer.` : `Opened ${names} in Viewer.`);
  }
  return lines.join('\n');
}

// Opens images, HTML, Markdown, PDFs, Office docs and text/code files inside Herdr.
// HTML opens in the interactive page review surface (unless --raw); everything else opens in the tabbed hws-view pane.
export async function view(flags, positionals) {
  const files = resolveFiles(positionals);
  const terminal = callingTerminal(flags);
  const htmlFiles = flags.raw ? [] : files.filter((file) => HTML_FILE.test(file));
  const viewerFiles = flags.raw ? files : files.filter((file) => !HTML_FILE.test(file));

  const pages = [];
  for (const file of htmlFiles) {
    const place = { window: flags.window, 'in-pane': flags['in-pane'] };
    const owner = terminal ? { terminal } : { standalone: true };
    const { data: surface } = await surfaceOpen({ type: 'page', file, ...owner, ...place });
    pages.push({ ...surface, file });
  }

  const viewer = viewerFiles.length > 0 ? openInViewer(viewerFiles, terminal) : null;
  return {
    data: { files, pages, viewer },
    text: summaryLine(pages, viewer),
  };
}
