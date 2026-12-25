// File discovery is opt-in. Keep only reference paths, labels and reviewed
// versions in workspace state. Never copy document bodies or follow web links.
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync, readdirSync, readSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { isTrackedWork } from './artifacts.js';
import { HwsError, UsageError } from './errors.js';
import { withLock } from './lock.js';
import { writeJsonAtomic } from './manifest.js';
import { expandFolder, home, stateRoot, workspaceDir } from './paths.js';
import { allPlaces, isKept } from './places.js';
import { requireFlag, resolveWorkspace } from './resolve.js';
import { readDecisions } from './commands/decision.js';

const prose = /\.(md|markdown|mdx|txt|adoc|rst|html?)$/i;
const document = /\.(csv|tsv|docx|xlsx?|pdf|pptx?|key|excalidraw)$/i;
const skip = /^(?:\.|(?:node_modules|vendor|dist|build|coverage|target|deriveddata|__pycache__|private|secrets?|tokens?|passwords?|credentials?)(?:$|[._ -]))|\.(feedback|outline)\.md$|[\x00-\x1f\x7f]/i;
const digest = value => createHash('sha256').update(value).digest('hex');
const cacheFile = m => join(workspaceDir(m.id), 'source-links.json');
const inside = (path, folder) => path === folder || path.startsWith(folder + sep);
const readable = path => prose.test(path) || document.test(path);
const clean = text => text.normalize('NFKC').replace(/\s+/g, ' ').trim();
const MAX_TEXT = 128 * 1024;
const MAX_FILES = 2000;

function pathsOf(m, warnings) {
  const paths = new Map();
  const blocked = new Set(m.untracked ?? []);
  for (const a of m.artifacts ?? []) {
    if (a.type !== 'file' || !a.path || !isTrackedWork(a)) continue;
    const path = resolve(m.folder, a.path);
    if (a.status === 'superseded') blocked.add(path);
    else if (readable(path)) paths.set(path, a);
  }
  if (!m.organizedFolders?.length) return paths;
  const { current, decisions, history, scratch } = allPlaces(m);
  const reserved = [current, decisions, history, scratch, stateRoot()].filter(Boolean);
  for (const root of m.organizedFolders) {
    const pending = [root];
    let count = 0;
    while (pending.length) {
      const dir = pending.pop();
      if (reserved.some(path => inside(dir, path))) continue;
      let entries;
      try {
        if (dir === dirname(dir) || dir === home() || realpathSync(dir) !== dir) throw new Error();
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        warnings.push('Could not safely check ' + dir);
        continue;
      }
      for (const entry of entries) {
        if (++count > 20000 || paths.size >= MAX_FILES) {
          warnings.push('Incomplete source scan at ' + root);
          pending.length = 0;
          break;
        }
        if (skip.test(entry.name)) continue;
        const path = join(dir, entry.name);
        if (blocked.has(path) || paths.has(path)) continue;
        if (entry.isDirectory()) pending.push(path);
        else if (entry.isFile() && readable(path) && !reserved.some(base => inside(path, base))) paths.set(path, null);
      }
    }
  }
  return paths;
}

// Never resolve a cached path as an authorization to read it. Visit only the
// current allowlist and refuse redirected paths, devices, pipes and symlinks.
function inspect(path, budget) {
  let fd;
  try {
    if (realpathSync(path) !== path) throw new Error();
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || realpathSync(path) !== path) throw new Error();
    const modifiedAt = stat.mtimeMs;
    const metadata = { modifiedAt, stamp: digest([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('-')), metadataOnly: true };
    if (!prose.test(path)) return metadata;
    if (stat.size > MAX_TEXT || budget.bytes < stat.size) return { ...metadata, skipped: 'Text read limit' };
    budget.bytes -= stat.size;
    const bytes = Buffer.alloc(stat.size);
    if (readSync(fd, bytes, 0, stat.size, 0) !== stat.size || fstatSync(fd).ctimeMs !== stat.ctimeMs) throw new Error();
    const text = bytes.toString('utf8');
    if (text.includes('\0') || text.includes('\uFFFD')) return { ...metadata, skipped: 'Not plain UTF-8' };
    return { text, modifiedAt, stamp: digest(clean(text)), exact: digest(bytes) };
  } catch {
    return { missing: true, stamp: null };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function category(path, text) {
  const label = (basename(path) + ' ' + text.slice(0, 120).split('\n')[0]).replace(/[_-]/g, ' ');
  if (/\.(?:pptx?|key)$/i.test(path) || /\b(?:deck|slides?|presentation)\b/i.test(label)) return 'Presentations';
  if (/\.(?:csv|tsv|xlsx?)$/i.test(path)) return 'Data';
  if (/\b(?:prd|spec|requirements)\b/i.test(label)) return 'Requirements';
  if (/\b(?:meeting|minutes|workshop|agenda|handoff)\b/i.test(label)) return 'Meetings';
  if (/\b(?:interviews?|research|study|experiment|validation)\b/i.test(label)) return 'Research';
  return 'Notes';
}

// A claim is a lead for human review. Its exact line and version matter more
// than the order in which meetings happen to be discovered.
function claims(text) {
  const found = [];
  let fence = '', list = false, scope = '';
  for (const [i, line] of text.split(/\r\n?|\n/).entries()) {
    const raw = line.trim();
    if (fence) {
      if (raw.startsWith(fence)) fence = '';
      continue;
    }
    if (/^(```|~~~)/.test(raw)) {
      fence = raw.slice(0, 3);
      continue;
    }
    if (!raw || raw.length > 900 || raw.startsWith('>')) continue;
    const bullet = /^(?:[-+*]|\d+[.)])\s+/;
    const body = raw.replace(bullet, '').replace(/^#{1,6}\s+/, '').replaceAll('**', '').trim();
    const area = body.match(/^(?:scope|topic|workstream)\s*:\s*(.{1,160})$/i);
    if (area) scope = area[1];
    if (!bullet.test(raw)) list = /^(final )?decisions:?$/i.test(body);
    const statement = body.match(/^(?:(?:final decision|decision|decided|approved|agreed|resolved)\s*[:–—-]\s*|(?:we |the team )?(?:decided|agreed) (?:to |on |that |(?=not to )))(.+)$/i)?.[1] ?? (list && bullet.test(raw) ? body : '');
    // An approved change and a separate open question can share a line.
    // Keep the entire line as evidence even when presenting one sentence.
    const claim = statement.split(/(?<=\.)\s+(?=[A-Z][^.!?]*(?:unconfirmed|could|pending|\?))/)[0];
    if (!claim.trim() || /\?|^\[.\]|\b(?:propos(?:al|ed)|tentative|could|might|pending|unconfirmed|unapproved|tbd|maybe|draft|no decision|not (?:yet )?approved)\b/i.test(claim)) continue;
    found.push({ text: claim.trim(), quote: line, line: i + 1, scope });
    if (found.length === 100) break;
  }
  return { found, scope };
}

function mentions(text) {
  const names = new Set();
  for (const hit of text.matchAll(/\]\(([^)\n]{1,500})\)|(?:href=|\b)["']([^"'\n]{1,500})["']|`([^`\n]{1,500})`|(?<![\p{L}\p{N}_.\/-])([\p{L}\p{N}_.\/-]{1,500}\.[a-z0-9]{2,10})\b/giu)) {
    let value = (hit[1] || hit[2] || hit[3] || hit[4]).split(/[?#]/)[0];
    try { value = decodeURIComponent(value); } catch { continue; }
    if (readable(value) && !value.includes('://')) names.add(value);
    if (names.size >= 200) break;
  }
  return names;
}

function readLinks(m) {
  try {
    const cache = JSON.parse(readFileSync(cacheFile(m), 'utf8'));
    if (cache.version === 1 && Array.isArray(cache.links)) return cache.links;
  } catch (error) {
    if (error.code === 'ENOENT') return [];
  }
  throw new HwsError('Cannot read saved source links at ' + cacheFile(m));
}

// Sidebar queries only read the last saved relationships between tracked files.
export function trackedLinks(m) {
  const paths = new Set((m.artifacts ?? []).filter(a => a.type === 'file' && a.status !== 'superseded' && isTrackedWork(a)).map(a => a.path));
  return paths.size < 2 ? [] : readLinks(m).filter(edge => paths.has(edge.file) && paths.has(edge.input));
}

function duplicates(docs) {
  const comparable = [...docs.values()].filter(d => d.grams).sort((a, b) => Number(b.category === 'Requirements') - Number(a.category === 'Requirements') || b.modifiedAt - a.modifiedAt);
  const pairs = [];
  const exact = new Map();
  for (const doc of comparable) {
    const match = exact.get(doc.stamp);
    if (match && !doc.edges.has(match.path) && !match.edges.has(doc.path) && pairs.length < 10) pairs.push({ left: match.path, right: doc.path, reason: 'Same normalized text' });
    else exact.set(doc.stamp, doc);
  }
  const recent = comparable.slice(0, 60);
  for (let i = 0; i < recent.length && pairs.length < 10; i++) {
    const a = recent[i];
    for (const b of recent.slice(i + 1)) {
      if (a.stamp === b.stamp || a.category !== b.category || a.grams.size < 10 || b.grams.size < 10 ||
          a.edges.has(b.path) || b.edges.has(a.path)) continue;
      let shared = 0;
      for (const gram of a.grams) if (b.grams.has(gram)) shared++;
      const overlap = shared / Math.max(a.grams.size, b.grams.size);
      if (overlap >= 0.65) pairs.push({ left: a.path, right: b.path, reason: Math.round(100 * overlap) + '% shared three-word phrases' });
      if (pairs.length === 10) break;
    }
  }
  return pairs;
}

function collect(m, saved, change = {}) {
  const warnings = [], suggestions = [];
  const docs = new Map(), names = new Map();
  const budget = { bytes: 32 * 1024 * 1024 };
  for (const [path, artifact] of pathsOf(m, warnings)) {
    const { text = '', ...metadata } = inspect(path, budget);
    const { found, scope } = claims(text);
    const words = text.slice(0, 8192).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    const grams = words.length ? new Set(words.slice(2, 514).map((_, i) => words.slice(i, i + 3).join(' '))) : null;
    const doc = { path, title: artifact?.title || basename(path), artifactId: artifact?.id,
      category: category(path, text), scope, ...metadata, found, grams, names: mentions(text), edges: new Map() };
    docs.set(path, doc);
    const name = basename(path);
    names.set(name, names.has(name) ? null : path);
    if (doc.skipped || doc.missing) warnings.push((doc.skipped || 'File missing or unavailable') + ' at ' + path);
  }
  const old = new Map();
  for (const edge of saved) {
    const doc = docs.get(edge.file);
    if (!doc) continue;
    if (!docs.has(edge.input) && (!(m.organizedFolders ?? []).some(root => inside(edge.input, root)) || m.untracked?.includes(edge.input))) continue;
    if (!old.has(edge.file)) old.set(edge.file, new Map());
    old.get(edge.file).set(edge.input, edge);
    if (edge.explicit || doc.missing || doc.skipped) doc.edges.set(edge.input, edge);
  }
  for (const doc of docs.values()) {
    for (const name of doc.names) {
      const target = name.includes('/') ? resolve(dirname(doc.path), name) : names.get(name);
      const prior = old.get(doc.path);
      // A formerly unique filename may now be ambiguous. Never silently
      // substitute another document for a missing source.
      const previous = !name.includes('/') && prior && [...prior.values()].find(edge => edge.name === name);
      const input = previous?.input ?? target;
      if (!input || input === doc.path || doc.edges.has(input)) continue;
      const known = prior?.get(input);
      if (!docs.has(input) && !known) continue;
      doc.edges.set(input, { file: doc.path, input, name, baseline: known?.baseline ?? docs.get(input)?.stamp });
    }
  }
  if (change.file) {
    const item = docs.get(change.file), target = docs.get(change.input);
    if (!item || !target || item.missing || target.missing) throw new HwsError('Use two available files in connected folders or tracked artifacts');
    if (item === target) throw new UsageError('A file cannot be its own input');
    item.edges.set(target.path, { file: item.path, input: target.path, section: change.section,
      explicit: true, baseline: item.edges.get(target.path)?.baseline ?? target.stamp });
  }
  const sources = [], links = [];
  for (const doc of docs.values()) {
    const { stamp, exact, names, edges, grams, found, ...source } = doc;
    const inputs = [...edges.values()];
    source.references = inputs.map(edge => {
      const target = docs.get(edge.input);
      return { path: edge.input, title: target?.title ?? basename(edge.input), section: edge.section,
        explicit: !!edge.explicit, missing: !target || !!target.missing };
    });
    source.version = digest(JSON.stringify([doc.path, exact ?? stamp, inputs.map(e => [e.input, e.section, docs.get(e.input)?.stamp])]));
    if (change.ack === doc.path) {
      if (source.version !== change.version) throw new HwsError('The file or its inputs changed. Review the new version first.');
      if (source.missing || source.references.some(ref => ref.missing)) throw new HwsError('Restore missing inputs before marking this file reviewed');
      for (const edge of inputs) edge.baseline = docs.get(edge.input).stamp;
    }
    source.reviewInputs = source.references.filter((ref, i) => ref.missing || inputs[i].baseline !== docs.get(ref.path).stamp);
    source.affected = source.reviewInputs.length > 0;
    sources.push(source);
    links.push(...inputs);
  }
  if (change.ack && !docs.has(change.ack)) throw new HwsError('Choose a file in the source list');
  // Rank recent evidence for the preview. A later proposal never displaces
  // an accepted decision. Suppress exact repeats of current or retired calls.
  const key = (scope, title) => (clean(scope ?? '') + '\n' + clean(title)).toLowerCase().replace(/[.!]$/, '');
  if (sources.some(source => docs.get(source.path).found.length)) {
    const recorded = new Set(readDecisions(m).decisions.map(d => key(d.scope, d.title)));
    const recent = [...sources].sort((a, b) => b.modifiedAt - a.modifiedAt);
    for (const { path, version } of recent) {
      for (const claim of docs.get(path).found) {
        if (!recorded.has(key(claim.scope, claim.text))) suggestions.push({ path, version, ...claim });
        if (suggestions.length === 100) break;
      }
      if (suggestions.length === 100) {
        warnings.push('Decision suggestions limited to 100. Check the original files for additional evidence.');
        break;
      }
    }
  }
  const report = { sources, suggestions, duplicates: duplicates(docs), warnings };
  return { report, links };
}

export function sourceReport(manifest) {
  if (!isKept(manifest)) return { sources: [], suggestions: [], duplicates: [], warnings: [] };
  return collect(manifest, readLinks(manifest)).report;
}

export function refreshSources(manifest, change = {}) {
  if (!isKept(manifest) || manifest.archived) return sourceReport(manifest);
  if (!change.ack && !change.file && process.env.HWS_CATCH_UP_MODE === 'brief') return sourceReport(manifest);
  return withLock('sources-' + encodeURIComponent(manifest.id), () => {
    const saved = readLinks(manifest);
    const { report, links } = collect(manifest, saved, change);
    if (JSON.stringify(saved) !== JSON.stringify(links)) writeJsonAtomic(cacheFile(manifest), { version: 1, links });
    return report;
  }, 60000);
}

export function sources(flags) {
  const manifest = resolveWorkspace(flags);
  if (!isKept(manifest) || manifest.archived) throw new HwsError('Choose an open kept workspace');
  const change = {};
  if (flags.ack !== undefined || flags.version !== undefined) {
    if (flags.file !== undefined || flags.input !== undefined || flags.section !== undefined) throw new UsageError('Review an existing input separately from adding one');
    change.ack = expandFolder(requireFlag(flags, 'ack'));
    change.version = requireFlag(flags, 'version');
  } else if (flags.input !== undefined || flags.file !== undefined || flags.section !== undefined) {
    change.file = expandFolder(requireFlag(flags, 'file'));
    change.input = expandFolder(requireFlag(flags, 'input'));
    change.section = flags.section?.trim() || undefined;
    if (change.section && /[\x00-\x1f\x7f]|.{161}/.test(change.section)) throw new UsageError('Use a one-line section label of at most 160 characters');
  }
  const data = refreshSources(manifest, change);
  const lines = [
    ...data.sources.map(s => [s.missing ? 'Missing' : s.affected ? 'Review' : s.category, s.path,
      ...s.reviewInputs.map(r => [r.section, r.path].filter(Boolean).join(' · '))].join('\t')),
    ...data.suggestions.map(s => ['Possible decision', s.scope, s.path + ':' + s.line, s.text].filter(Boolean).join('\t')),
    ...data.duplicates.map(d => ['Possible duplicate', d.left, d.right, d.reason].join('\t')),
    ...data.warnings,
  ];
  return { data, text: lines.join('\n') || 'No sources yet.' };
}
