// Resolve only IDs logged by this workspace. A folder and a timestamp are
// insufficient when multiple workers run in the same checkout.
import { closeSync, constants, createReadStream, fstatSync, openSync, readdirSync, readSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { home } from './paths.js';

export const codexHome = () => resolve(process.env.CODEX_HOME || join(home(), '.codex'));
const READ = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

function entries(dir) {
  try { return readdirSync(dir, { withFileTypes: true }); }
  catch { return []; }
}

export function codexFiles(agents) {
  const files = new Map();
  const ids = new Set(agents.filter(a => a.tool === 'codex').map(a => a.session));
  if (!ids.size) return files;
  const root = codexHome();
  function scan(dir, depth) {
    for (const entry of entries(dir)) {
      if (depth && entry.isDirectory() && /^\d{2,4}$/.test(entry.name)) scan(join(dir, entry.name), depth - 1);
      if (!entry.isFile()) continue;
      const id = /^rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-(.+)\.jsonl$/.exec(entry.name)?.[1];
      if (ids.has(id)) files.set(id, files.has(id) ? null : join(dir, entry.name));
    }
  }
  scan(join(root, 'sessions'), 3);
  scan(join(root, 'archived_sessions'), 0);
  return files;
}

const injected = /^\s*(# AGENTS\.md instructions|<(environment_context|user_instructions|user_shell_command|turn_aborted|subagent_notification|skill|skills_instructions|permissions|instructions|image|system-reminder)\b)/i;

function hidden(item) {
  return item?.hidden || item?.is_hidden || item?.isMeta || item?.is_meta || item?.isSidechain ||
    item?.is_sidechain || item?.visibility === 'hidden' || ['analysis', 'commentary'].includes(item?.channel) ||
    item?.phase === 'commentary';
}

export function childThread(meta) {
  return meta?.agent_id || meta?.agent_role || meta?.agent_nickname || meta?.parent_thread_id ||
    meta?.attached_thread_parent_id || /sub[_-]?agent|sidechain|thread_spawn/i.test(JSON.stringify([meta?.source, meta?.thread_source]));
}

function validHeader(entry, id, folder) {
  const p = entry?.payload;
  return entry?.type === 'session_meta' && p?.id === id && (!folder ||
    (p.cwd === folder && !hidden(entry) && !hidden(p) && !childThread(p)));
}

// Use the same filter for titles, search and short excerpts. The same text
// may occur in event_msg as well as response_item. Only take it once.
export function codexMessage(entry) {
  const p = entry?.payload;
  if (entry?.type !== 'response_item' || p?.type !== 'message' || !Array.isArray(p.content) ||
      hidden(entry) || hidden(p) || !['user', 'assistant'].includes(p.role)) return null;
  const user = p.role === 'user';
  const kinds = p.internal_chat_message_metadata_passthrough?.content_item_kinds;
  const text = p.content.filter((part, i) => !hidden(part) && part?.type === (user ? 'input_text' : 'output_text') &&
    typeof part.text === 'string' && (!user || (Array.isArray(kinds) && kinds.length === p.content.length
      ? kinds[i] === 'user.text' : !injected.test(part.text))))
    .map(part => part.text.trim()).filter(Boolean).join('\n\n');
  return text ? { role: p.role, text, at: Date.parse(entry.timestamp) || null } : null;
}

function readAt(fd, size, offset) {
  const buffer = Buffer.allocUnsafe(size);
  const n = readSync(fd, buffer, 0, size, offset);
  return buffer.toString('utf8', 0, n);
}

function firstTitle(fd, size, offset) {
  const text = readAt(fd, Math.min(size - offset, 128 * 1024), offset);
  for (const line of text.split('\n')) {
    if (!line.includes('"user"')) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    const message = codexMessage(entry);
    if (message?.role === 'user') return message.text.replace(/\s+/g, ' ').slice(0, 140);
  }
  return null;
}

function historyPath(path) {
  return path.startsWith(join(codexHome(), 'sessions') + sep) && path.endsWith('.jsonl') && realpathSync(path) === path;
}

// A registered session is known by ID. Discovery additionally needs an exact
// approved working directory in the header of the file being read.
export function inspectCodex(path, id, { folder, title = false, tailBytes = 0 } = {}) {
  let fd;
  try {
    if (!path || (folder && !historyPath(path))) return null;
    fd = openSync(path, READ);
    const stat = fstatSync(fd);
    if (!stat.isFile()) return null;
    const buffer = Buffer.allocUnsafe(Math.min(1024 * 1024, stat.size));
    let bytes = 0;
    while (bytes < buffer.length) {
      const length = readSync(fd, buffer, bytes, Math.min(16384, buffer.length - bytes), bytes);
      if (!length) break;
      const newline = buffer.subarray(bytes, bytes + length).indexOf(10);
      bytes += newline < 0 ? length : newline;
      if (newline >= 0) break;
    }
    if (!validHeader(JSON.parse(buffer.toString('utf8', 0, bytes)), id, folder)) return null;
    const offset = Math.min(bytes + 1, stat.size);
    const info = { transcript: path, modifiedAt: stat.mtimeMs };
    if (title) info.title = firstTitle(fd, stat.size, offset);
    if (tailBytes) {
      const start = Math.max(offset, stat.size - tailBytes);
      info.partial = start > offset;
      const tail = readAt(fd, stat.size - start, start);
      // Never parse part of a tool result as a standalone message.
      info.tail = info.partial && readAt(fd, 1, start - 1) !== '\n'
        ? tail.slice(tail.indexOf('\n') < 0 ? tail.length : tail.indexOf('\n') + 1) : tail;
    }
    return info;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// Pruning needs only a verified file's mtime. A duplicate or unreadable file stays unknown.
export function verifiedCodexFiles(agents) {
  const files = codexFiles(agents);
  for (const [id, path] of files) if (!inspectCodex(path, id)) files.set(id, null);
  return files;
}

export function codexMetadata(agents) {
  const found = new Map();
  for (const [id, path] of codexFiles(agents)) {
    const info = inspectCodex(path, id, { title: true });
    if (info) found.set(id, info);
  }
  return found;
}

export async function codexTurns(path, id, folder) {
  const turns = [];
  if (folder && !historyPath(path)) return null;
  const input = createReadStream(path, { encoding: 'utf8', flags: READ });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    let header = false;
    for await (const line of lines) {
      let entry;
      try { entry = JSON.parse(line); } catch { if (!header) return null; continue; }
      if (!header) {
        if (!validHeader(entry, id, folder)) return null;
        header = true;
        continue;
      }
      const message = codexMessage(entry);
      if (!message) continue;
      if (message.role === 'user') {
        turns.push({ n: turns.length + 1, at: message.at, prompt: message.text, reply: [], wrote: [], tools: [] });
      } else if (turns.length) turns.at(-1).reply.push(message.text);
    }
    return header ? turns.map(t => ({ ...t, reply: t.reply.join('\n\n') })) : null;
  } finally {
    lines.close();
    input.destroy();
  }
}
