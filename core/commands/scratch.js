// On-demand inventory only. Never ensure a place, prune, or modify a file.
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';

import { agentTranscript, workspaceAgents } from '../agents.js';
import { isInside, realOf } from '../artifacts.js';
import { verifiedCodexFiles } from '../codex-turns.js';
import { HwsError } from '../errors.js';
import { outputsFileOf, safeId } from '../output-files.js';
import { todosPath } from '../paths.js';
import { isForeign, placeOf } from '../places.js';
import { resolveWorkspace } from '../resolve.js';
import { decisionLog } from './decision.js';

const DAY = 86400000;
const MAX_ENTRIES = 5000;
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_COMPARE = 16 * 1024 * 1024;
const documents = /\.(md|markdown|txt|html?|mmd|mermaid|excalidraw|drawio|rtf|docx?|pages|eml)$/i;

function inventory(root, warnings) {
  const files = [];
  let entries = 0;
  function visit(folder, depth) {
    if (depth > 32 || entries >= MAX_ENTRIES) {
      warnings.add('Folder scan limit reached. Totals are partial.');
      return;
    }
    const dir = opendirSync(join(root, folder));
    try {
      for (let item; (item = dir.readSync());) {
        if (++entries > MAX_ENTRIES) {
          warnings.add('Folder scan limit reached. Totals are partial.');
          break;
        }
        const path = join(folder, item.name);
        try {
          const info = lstatSync(join(root, path));
          if (info.isDirectory()) visit(path, depth + 1);
          else if (info.isFile()) files.push({ path, size: info.size, modifiedAt: info.mtimeMs, linked: info.nlink > 1, dev: info.dev, ino: info.ino });
          else warnings.add('Links and special files were skipped.');
        } catch {
          warnings.add('Some entries were unreadable. Totals are partial.');
        }
      }
    } finally {
      dir.closeSync();
    }
  }
  visit('', 0);
  return files;
}

// Only read bounded, regular files. The same budget covers all text and
// duplicate comparisons, including large or growing session logs.
function reader(warnings) {
  let remaining = MAX_BYTES;
  return (path, source, optional = false) => {
    let fd;
    try {
      fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const info = fstatSync(fd);
      if (!info.isFile() || info.size > remaining) {
        warnings.add(source + ' could not be checked in full.');
        return null;
      }
      remaining -= info.size;
      const bytes = Buffer.alloc(info.size);
      const length = readSync(fd, bytes, 0, bytes.length, 0);
      const after = fstatSync(fd);
      if (length !== info.size || after.size !== info.size || after.mtimeMs !== info.mtimeMs) {
        warnings.add(source + ' changed during the scan.');
        return null;
      }
      return bytes;
    } catch (e) {
      if (!optional || e.code !== 'ENOENT') warnings.add(source + ' could not be read.');
      return null;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  };
}

// Search local workspace records for filenames, including URL-encoded links.
// False positives only protect extra files. No transcript text leaves the CLI.
function references(manifest, files, read, warnings) {
  const matches = new Map();
  const names = new Map();
  for (const file of files) {
    const name = basename(file.path);
    const key = name.normalize('NFC').toLowerCase();
    names.set(name, [key, encodeURIComponent(key).toLowerCase()]);
  }
  let work = 0;
  function check(source, text) {
    if (!text || !names.size) return;
    const lower = text.toString().normalize('NFC').toLowerCase();
    for (const [name, [key, encoded]] of names) {
      // Bound worst-case string scans when both the directory and logs are large.
      if ((work += lower.length) > 1024 ** 3) {
        warnings.add('Reference scan limit reached.');
        names.clear();
        return;
      }
      if (lower.includes(key) || (encoded !== key && lower.includes(encoded))) {
        matches.set(name, source);
        names.delete(name);
      }
    }
  }
  const load = (...args) => names.size ? read(...args) : null;
  const note = placeOf(manifest, 'current').path;
  const log = decisionLog(manifest).path;
  if (note) check('current note', load(note, 'Current note', true));
  if (log) check('decision log', load(log, 'Decision log', true));
  check('task record', load(todosPath(manifest.id), 'Tasks', true));
  check('workspace instructions', manifest.instructions);
  check('open work or draft', JSON.stringify(manifest.surfaces ?? []));
  for (const artifact of manifest.artifacts ?? []) {
    if (!names.size) return matches;
    if (artifact.type === 'link') continue;
    const text = artifact.type === 'file' ? artifact.path : artifact.prompt;
    if (text && documents.test(text)) check('artifact', load(resolve(manifest.folder, text), 'Artifact'));
  }
  if (!names.size) return matches;
  const agents = workspaceAgents(manifest);
  const codex = verifiedCodexFiles(agents);
  for (const agent of agents) {
    if (!names.size) break;
    if (!safeId(agent.session)) {
      warnings.add('A session could not be verified.');
      continue;
    }
    const output = outputsFileOf(agent.folder || manifest.folder, agent.session);
    check('session output', load(output, 'Session outputs', true));
    const path = agent.tool === 'codex' ? codex.get(agent.session) : agentTranscript(manifest, agent);
    if (!path) warnings.add('A Codex session could not be verified.');
    else check('session history', load(path, 'Session history'));
  }
  return matches;
}

// Only independent, current file artifacts outside scratch can serve as copies.
function savedCopies(manifest, root, read) {
  const bySize = new Map();
  for (const a of manifest.artifacts ?? []) {
    if (a.type !== 'file' || a.role || a.transient || a.status !== 'current' || !a.path) continue;
    try {
      const path = resolve(manifest.folder, a.path);
      const info = lstatSync(path);
      if (!info.isFile() || info.size > MAX_COMPARE || isInside(root, path)) continue;
      if (!bySize.has(info.size)) bySize.set(info.size, []);
      bySize.get(info.size).push({ path, title: a.title, dev: info.dev, ino: info.ino });
    } catch {
      // An unavailable artifact cannot establish a duplicate.
    }
  }
  const cache = new Map();
  return (file) => {
    if (!file.size || !bySize.has(file.size)) return null;
    const bytes = read(join(root, file.path), 'Scratch file');
    if (!bytes) return null;
    for (const a of bySize.get(file.size)) {
      if (file.dev === a.dev && file.ino === a.ino) continue;
      if (!cache.has(a.path)) cache.set(a.path, read(a.path, 'Saved artifact'));
      const copy = cache.get(a.path);
      if (copy && bytes.equals(copy)) return a.title || basename(a.path);
    }
    return null;
  };
}

function classify(file, { root, writer, now, paths, tracked, matches, duplicate }) {
  const { path, modifiedAt } = file;
  const name = basename(path);
  if (isForeign(writer)) return ['protected', 'Managed by ' + writer];
  if (file.linked) return ['protected', 'Hard link to another file'];
  if (path.startsWith('drafts/')) return ['protected', 'Draft or sketch data'];
  const absolute = join(root, path);
  if (tracked.some(p => absolute === p || absolute.startsWith(p + sep))) return ['protected', 'Tracked workspace file'];
  if (matches.has(name)) return ['protected', 'Referenced in ' + matches.get(name)];
  if (documents.test(name)) return ['protected', 'Possible note, message or diagram source'];
  if (now - modifiedAt < 30 * DAY) return ['protected', 'Modified in the last 30 days'];
  if (path.split(sep).some(part => part.startsWith('.'))) return ['protected', 'Hidden file or folder'];
  const source = path.replace(/(^|\/)__pycache__\/([^/]+)\.cpython-\d+(?:\.opt-\d+)?\.pyc$/, '$1$2.py');
  if (source !== path && paths.has(source)) return ['suggested', 'Python cache with source present'];
  const title = duplicate(file);
  if (title) return ['suggested', 'Identical to saved artifact “' + title + '”'];
  if (/\.(png|jpe?g|webp|gif|log|har|trace)$/i.test(name)) return ['review', 'May be unique evidence'];
  return ['review', 'No verified saved copy'];
}

export function scratchReview(flags) {
  const manifest = resolveWorkspace(flags);
  const { path: root, writer } = placeOf(manifest, 'scratch');
  if (!root) throw new HwsError('No scratch folder is configured.');
  const warnings = new Set();
  const now = Date.now();
  const info = lstatSync(root, { throwIfNoEntry: false });
  if (info && !info.isDirectory()) throw new HwsError('Scratch must be a directory, not a link or file.');
  const files = info ? inventory(root, warnings) : [];
  const read = reader(warnings);
  const check = files.length && !isForeign(writer);
  const matches = check ? references(manifest, files, read, warnings) : new Map();
  const tracked = check ? [
    placeOf(manifest, 'current').path, decisionLog(manifest).path,
    ...(manifest.artifacts ?? []).filter(a => a.type !== 'link').flatMap(a => [a.path, a.file, a.prompt]),
    ...(manifest.surfaces ?? []).map(s => s.file),
  ].filter(Boolean).map(path => realOf(resolve(manifest.folder, path))) : [];
  const context = {
    root: check ? realOf(root) : root, writer, now, tracked, matches,
    paths: new Set(files.map(f => f.path)),
    duplicate: check && !warnings.size ? savedCopies(manifest, root, read) : () => null,
  };
  const items = files.map(file => {
    const [group, reason] = classify(file, context);
    return { path: file.path, size: file.size, modifiedAt: file.modifiedAt, group, reason };
  }).sort((a, b) => b.size - a.size || a.path.localeCompare(b.path));
  const groups = { suggested: { count: 0, bytes: 0 }, review: { count: 0, bytes: 0 }, protected: { count: 0, bytes: 0 } };
  let bytes = 0;
  for (const item of items) {
    if (warnings.size && item.group === 'suggested') {
      item.group = 'review';
      item.reason = 'Incomplete checks. ' + item.reason;
    }
    groups[item.group].count++;
    groups[item.group].bytes += item.size;
    bytes += item.size;
  }
  const data = { workspace: manifest.id, root, exists: Boolean(info), scannedAt: now, bytes, groups, warnings: [...warnings], items };
  const text = [root, items.length + ' files · ' + bytes + ' bytes · read only', ...warnings,
    ...items.map(item => [item.group, item.size, new Date(item.modifiedAt).toISOString().slice(0, 10), item.path, item.reason].join('\t'))].join('\n');
  return { data, text };
}
