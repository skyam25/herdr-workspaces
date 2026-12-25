// Read-only folder history. Never feed discovered IDs into the agent log,
// session resume, delivery, cleanup or a persistent transcript index.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { loggedAgents } from './agents.js';
import { childThread, codexFiles, codexHome, codexMessage, inspectCodex } from './codex-turns.js';
import { TIDY_ROLE } from './manifest.js';
import { resolveWorkspace } from './resolve.js';

const THREAD_LIMIT = 40;
const MAX_ROWS = THREAD_LIMIT * 2;
const MAX_EXCERPTS = 8;
const MAX_CHARS = 480;
const TAIL_BYTES = 256 * 1024;
const DECISION = /\b(approved|decision|agreed|confirmed|correct(?:ion|ed)|supersed\w*|instead|replac\w*|cancelled|rejected|no longer|decided)\b/i;
const compact = text => text.replace(/[\x00-\x1f\x7f-\x9f\s]+/g, ' ').trim();

// Query only exact folders, and only metadata. sqlite3 is also used by the
// Herdr session resolver and keeps history available on Node 20.
function indexRows(folders) {
  const home = codexHome();
  const index = readdirSync(home, { withFileTypes: true })
    .filter(e => e.isFile() && /^state_\d+\.sqlite$/.test(e.name))
    .sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }))[0];
  if (!index || realpathSync(home) !== home) throw new Error('Missing local Codex index');
  const file = join(home, index.name);
  function query(sql) {
    const result = spawnSync('sqlite3', ['-init', '/dev/null', '-readonly', '-json', file, sql], { encoding: 'utf8', timeout: 700 });
    if (result.status !== 0) throw new Error('Could not read Codex metadata');
    return JSON.parse(result.stdout.trim() || '[]');
  }
  const fields = new Set(query('pragma table_info(threads)').map(row => row.name));
  const optional = ['source','thread_source','agent_role','agent_nickname','attached_thread_parent_id','parent_thread_id','agent_id'];
  const columns = ['id', 'cwd', 'rollout_path', ...optional.filter(key => fields.has(key))];
  if (fields.has('title')) columns.push('substr(title,1,140) as title');
  const sort = ['updated_at_ms','updated_at','created_at_ms','created_at'].find(key => fields.has(key));
  const paths = folders.map(path => "'" + path.replaceAll("'", "''") + "'");
  return query(`select ${columns.join(',')} from threads where cwd in (${paths.join(',')})
    ${fields.has('archived') ? 'and archived = 0' : ''}
    order by ${sort ? sort + ' desc,' : ''} id desc limit ${MAX_ROWS + 1}`);
}

function connected(manifest, includeRegistered, excludeId) {
  const sessions = [];
  const warnings = [];
  const roots = manifest.historyFolders ?? [];
  const folders = roots.filter(path => {
    try { return path === realpathSync(path) && statSync(path).isDirectory(); } catch { return false; }
  });
  if (folders.length < roots.length) warnings.push('Some connected history folders are unavailable or have moved.');
  if (!folders.length) return { sessions, warnings };

  let rows;
  try { rows = indexRows(folders); }
  catch {
    warnings.push('Codex history index unavailable. Check CODEX_HOME and sqlite3.');
    return { sessions, warnings };
  }
  const exclude = new Set([excludeId, ...(manifest.historyExcluded ?? [])]);
  for (const a of loggedAgents(manifest)) {
    if (a.tool === 'codex' && (!includeRegistered || a.dropped || a.role === TIDY_ROLE)) exclude.add(a.session);
  }
  const candidates = rows.slice(0, MAX_ROWS).filter(row => folders.includes(row.cwd) && !exclude.has(row.id) &&
    !childThread(row) && typeof row.id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(row.id));
  const files = codexFiles(candidates.map(row => ({ tool: 'codex', session: row.id })));
  let skipped = 0;
  let limited = rows.length > MAX_ROWS;
  for (const row of candidates) {
    if (sessions.length >= THREAD_LIMIT) { limited = true; break; }
    if (candidates.some(other => other !== row && other.id === row.id) ||
        (files.has(row.id) && files.get(row.id) !== row.rollout_path)) {
      skipped++;
      continue;
    }
    const title = typeof row.title === 'string' && compact(row.title);
    const info = inspectCodex(row.rollout_path, row.id, { folder: row.cwd, title: !title });
    if (!info) { skipped++; continue; }
    sessions.push({ session: row.id, tool: 'codex', folder: row.cwd, source: 'history', readOnly: true,
      title: title || info.title, activeAt: info.modifiedAt, transcript: info.transcript });
  }
  if (skipped) warnings.push(`${skipped} local Codex conversation(s) could not be verified.`);
  if (limited) warnings.push(`Partial coverage. History checks up to ${THREAD_LIMIT} conversations from ${MAX_ROWS} recent index rows.`);
  return { sessions, warnings };
}

export function discoverHistory(manifest) {
  return connected(manifest, false);
}

function messages(session) {
  const info = inspectCodex(session.transcript, session.session, { folder: session.folder, tailBytes: TAIL_BYTES });
  if (!info) return null;
  const items = [];
  let number = 0;
  for (const line of info.tail.split('\n')) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    const message = codexMessage(entry);
    if (!message) continue;
    if (message.role === 'user') number++;
    // A suffix cannot establish a turn number. Keep a line fingerprint for
    // verification and never attribute the excerpt to a guessed turn.
    const anchor = createHash('sha256').update(session.session + '\n' + line).digest('hex');
    items.push({ ...message, turn: info.partial || !number ? null : number, anchor });
  }
  return { partial: info.partial || items.length > 100, items: items.slice(-100) };
}

export function recallHistory(manifest, query = '', excludeId = process.env.CODEX_THREAD_ID) {
  const { sessions, warnings } = connected(manifest, true, excludeId);
  const terms = [...new Set(query.slice(0, 1024).toLowerCase().match(/[\p{L}\p{N}]+/gu))].slice(0, 16);
  const hits = [];
  let partial = 0;
  for (const session of sessions) {
    const result = messages(session);
    if (!result || result.partial) partial++;
    for (const item of result?.items ?? []) {
      const text = compact(item.text);
      const lower = text.toLowerCase();
      const offsets = terms.map(term => lower.indexOf(term)).filter(offset => offset >= 0);
      if (!text || (terms.length && !offsets.length)) continue;
      const marker = text.search(DECISION);
      const start = Math.max(0, Math.min((offsets.length ? Math.min(...offsets) : marker) - 80, text.length - MAX_CHARS));
      const excerpt = (start ? '…' : '') + text.slice(start, start + MAX_CHARS) + (text.length > start + MAX_CHARS ? '…' : '');
      const score = offsets.length * 4 + (marker >= 0 ? 2 : 0) + (item.role === 'user' ? 1 : 0);
      hits.push({ session: session.session, tool: session.tool, ...item, text: excerpt, score });
    }
  }
  if (partial) warnings.push(`${partial} conversation(s) could only be checked in part. Recall reads the last 100 messages within 256 KiB per thread.`);
  const selected = hits.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, MAX_EXCERPTS);
  if (!terms.length) selected.sort((a, b) => Number(b.role === 'user') - Number(a.role === 'user') || a.at - b.at);
  const excerpts = selected.map(({ score, ...hit }) => hit);
  const represented = new Set(excerpts.map(hit => hit.session)).size;
  return { threads: sessions.length, represented, excerpts, warnings };
}

export function recall(flags, args) {
  const manifest = resolveWorkspace(flags);
  const result = recallHistory(manifest, flags.focus || args.join(' '));
  const text = [`Excerpts from ${result.represented} of ${result.threads} connected Codex conversations.`,
    ...result.warnings,
    ...result.excerpts.map(hit => `${hit.session} · ${hit.turn ? 'turn ' + hit.turn : hit.anchor.slice(0, 12)} · ${hit.role}: ${hit.text}`)];
  return { data: { workspace: manifest.id, ...result }, text: text.join('\n') };
}
