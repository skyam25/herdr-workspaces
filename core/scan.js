// Finds existing work a kept workspace does not track yet: documents written straight
// into its artifacts and notes places, deliverables its sessions declared, output files
// under its home, files its documents link to, and web documents those documents name.

import { closeSync, existsSync, openSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { workspaceAgents } from './agents.js';
import { isTrackedWork, isUntracked, realOf } from './artifacts.js';
import { outputsFileOf, readOutputs, safeId } from './output-files.js';
import { allPlaces, homeOf, isForeign, isKept, placeOf } from './places.js';
import { sourceReport } from './sources.js';

const MAX_DEPTH = 4;
const MAX_ENTRIES = 5000;
const MAX_TEXTS = 80;
const TEXT_BYTES = 256 * 1024;
const MAX_SHOWN = 40;

const OUTPUT = /\.(html?|pptx|potx|key|pdf|docx|xlsx|excalidraw)$/i;
const READS_LINKS = /\.(md|markdown|html?)$/i;
const DOCUMENT = /\.(md|markdown|mdx|html?|pptx|potx|key|pdf|docx|xlsx|excalidraw)$/i;
export const SIDE_FILE = /\.(feedback|outline)\.md$/i;
const FIRST = /^(readme|current)\b/i;
const WEB = /https:\/\/(?:claude\.ai\/(?:code\/)?artifact\/[\w-]+|docs\.google\.com\/(?:document|presentation|spreadsheets)\/d\/[\w-]+|[\w-]+\.sharepoint\.com\/[^\s)"'<>]+|(?:www\.)?figma\.com\/[^\s)"'<>]+)/g;
const MARKDOWN_LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;
const HTML_LINK = /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([^<]*)/gi;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

// Places the workspace already uses for records and drafts hold nothing to adopt.
function skippedPlaces(manifest) {
  const { history, scratch, decisions, meetings, notes } = allPlaces(manifest);
  return new Set([history, scratch, decisions, meetings, notes].filter(Boolean));
}

function walk(root, skipped) {
  const files = [];
  let entries = 0;
  const visit = (folder, depth) => {
    let names;
    try {
      names = readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of names) {
      if (++entries > MAX_ENTRIES || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const path = join(folder, entry.name);
      if (entry.isFile()) files.push(path);
      else if (entry.isDirectory() && depth < MAX_DEPTH && !skipped.has(path)) visit(path, depth + 1);
    }
  };
  visit(root, 0);
  return files;
}

function head(path) {
  const buffer = Buffer.alloc(TEXT_BYTES);
  const fd = openSync(path, 'r');
  try {
    return buffer.toString('utf8', 0, readSync(fd, buffer, 0, TEXT_BYTES, 0));
  } finally {
    closeSync(fd);
  }
}

function linksIn(text) {
  const named = [
    ...[...text.matchAll(MARKDOWN_LINK)].map((m) => ({ title: m[1], href: m[2] })),
    ...[...text.matchAll(HTML_LINK)].map((m) => ({ href: m[1], title: m[2].trim() })),
  ];
  const seen = new Set(named.map((link) => link.href));
  const bare = [...text.matchAll(WEB)].map((m) => m[0]).filter((href) => !seen.has(href));
  return [...named, ...bare.map((href) => ({ href, title: null }))];
}

const realOrSame = (path) => (existsSync(path) ? realpathSync(path) : path);

function decoded(text) {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

function localTarget(href, doc, allowed) {
  const path = decoded(href.replace(/[?#].*$/, ''));
  if (!path || HAS_SCHEME.test(href)) return null;
  const target = resolve(dirname(doc), path);
  if (allowed && !allowed.has(target)) return null;
  try {
    return statSync(target).isFile() ? target : null;
  } catch {
    return null;
  }
}

const isWebDocument = (href) => [...href.matchAll(WEB)].some((m) => m.index === 0 && m[0] === href);

// Reads the README and the note first, then the newest documents, so the cap drops the least useful.
function documentsToRead(files) {
  const newest = (a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs;
  const docs = files.filter((path) => READS_LINKS.test(path) && !SIDE_FILE.test(path)).sort(newest);
  return [...docs.filter((path) => FIRST.test(basename(path))), ...docs.filter((path) => !FIRST.test(basename(path)))].slice(0, MAX_TEXTS);
}

function linkedFrom(docs, home, allowed) {
  const files = new Map();
  const web = new Map();
  for (const doc of docs) {
    let text;
    try {
      text = head(doc);
    } catch {
      continue;
    }
    for (const { href, title } of linksIn(text)) {
      const foundIn = relative(home, doc);
      if (isWebDocument(href)) {
        if (!web.has(href)) web.set(href, { kind: 'link', url: href, title: title || null, foundIn });
        continue;
      }
      const target = localTarget(href, doc, allowed);
      if (target && target !== doc && !SIDE_FILE.test(target) && (OUTPUT.test(target) || READS_LINKS.test(target)) && !files.has(target)) files.set(target, { title: title || null, foundIn });
    }
  }
  return { files, web };
}

function trackedOf(manifest) {
  return manifest.artifacts.filter(isTrackedWork).map(({ id, type, title, path, status, shared, scope }) =>
    ({ id, type, title: title ?? null, path, status: status ?? 'current', ...(shared ? { shared, scope } : {}) }));
}

const isLooseDocument = (name) => !name.startsWith('.') && DOCUMENT.test(name) && !SIDE_FILE.test(name);

// The artifacts and notes places that hws writes. A document an agent leaves there belongs to the workspace.
function ownPlaces(manifest) {
  return ['artifacts', 'notes'].map((role) => placeOf(manifest, role)).filter(({ path, writer }) => path && !isForeign(writer)).map(({ path }) => path);
}

// True for a document that sits directly in one of those places. Bundles are folders, so only loose files count.
export function isPlaceDocument(manifest, file) {
  const real = realOf(file);
  return isLooseDocument(basename(real)) && ownPlaces(manifest).some((place) => realOf(place) === dirname(real));
}

function placeFiles(manifest) {
  const found = [];
  for (const path of ownPlaces(manifest)) {
    let entries;
    try {
      entries = readdirSync(path, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isFile() && isLooseDocument(entry.name)) found.push({ path: join(path, entry.name), title: null, foundIn: null, origin: 'place' });
    }
  }
  return found;
}

// What the workspace's sessions declared with `hws output add`. A declared file that is gone names nothing.
function declaredOutputs(manifest) {
  const files = [];
  const web = [];
  for (const agent of workspaceAgents(manifest)) {
    if (!safeId(agent.session)) continue;
    const folder = agent.folder ?? manifest.folder;
    for (const output of readOutputs(outputsFileOf(folder, agent.session))) {
      if (output.tier !== 'declared') continue;
      if (output.url) web.push({ kind: 'link', url: output.url, title: output.title ?? null, foundIn: null, origin: 'output' });
      else if (existsSync(join(folder, output.ref))) files.push({ path: join(folder, output.ref), title: output.title ?? null, foundIn: null, origin: 'output' });
    }
  }
  return { files, web };
}

// The first mention of a path or link wins, so a declared title beats a bare file name.
function firstOf(items, key) {
  const seen = new Set();
  return items.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function candidatesOf(manifest, tracked, report) {
  const home = homeOf(manifest);
  const taken = new Set(tracked.map((item) => realOrSame(item.path ?? '')));
  const note = allPlaces(manifest).current;
  // With file discovery enabled, use its approved roots and exclusions.
  // The legacy home scan must not reintroduce an excluded path via a link.
  const files = report ? report.sources.filter(s => !s.missing && !s.metadataOnly).map(s => s.path) : walk(home, skippedPlaces(manifest));
  const { files: linked, web } = linkedFrom(documentsToRead(files), home, report && new Set(files));
  const declared = declaredOutputs(manifest);
  const owned = files.filter((path) => OUTPUT.test(path)).map((path) => ({ path, title: linked.get(path)?.title ?? null, foundIn: linked.get(path)?.foundIn ?? null, origin: 'folder' }));
  const reached = [...linked].filter(([path]) => !owned.some((item) => item.path === path)).map(([path, { title, foundIn }]) => ({ path, title, foundIn, origin: 'linked' }));
  const local = firstOf([...declared.files, ...placeFiles(manifest), ...owned, ...reached], (item) => realOrSame(item.path))
    .filter(({ path }) => path !== note && !taken.has(realOrSame(path)) && !isUntracked(manifest, path))
    .map((item) => ({ kind: 'file', ...item, modifiedAt: statSync(item.path).mtimeMs }))
    .sort((a, b) => b.modifiedAt - a.modifiedAt);
  const links = firstOf([...declared.web, ...web.values()], (item) => item.url).filter(({ url }) => !taken.has(url) && !isUntracked(manifest, url));
  return [...links, ...local];
}

// Candidates are only suggestions. The person picks which become artifacts.
export function scanWorkspace(manifest) {
  const tracked = trackedOf(manifest);
  if (!isKept(manifest)) return { tracked, candidates: [], more: 0 };
  const sources = sourceReport(manifest);
  let found = candidatesOf(manifest, tracked, manifest.organizedFolders?.length ? sources : null);
  if (manifest.organizedFolders?.length) {
    // The ordinary preview is short. Reserve its first rows for changed
    // deliverables and possible decisions, including late, unlinked minutes.
    const claims = new Set(sources.suggestions.map(s => s.path));
    const priority = s => Number(s.affected || claims.has(s.path));
    const loose = sources.sources.filter(s => !s.artifactId && !s.missing)
      .sort((a, b) => priority(b) - priority(a) || b.modifiedAt - a.modifiedAt)
      .map(({ path, title, modifiedAt }) => ({ kind: 'file', origin: 'folder', path, title, modifiedAt }));
    const owned = found.filter(s => s.origin === 'output' || s.origin === 'place');
    found = firstOf([...owned, ...loose, ...found], item => item.url ?? item.path);
  }
  return { tracked, candidates: found.slice(0, MAX_SHOWN), more: Math.max(0, found.length - MAX_SHOWN),
    ...(sources.sources.length || sources.warnings.length ? { sources } : {}) };
}
