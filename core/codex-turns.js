// Resolve only IDs logged by this workspace. A folder and a timestamp are
// insufficient when multiple workers run in the same checkout.
import { closeSync, constants, createReadStream, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { home } from './paths.js';

function entries(dir) {
  try { return readdirSync(dir, { withFileTypes: true }); }
  catch { return []; }
}

export function codexFiles(agents) {
  const files = new Map();
  const ids = new Set(agents.filter(a => a.tool === 'codex').map(a => a.session));
  if (!ids.size) return files;
  const root = process.env.CODEX_HOME || join(home(), '.codex');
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

const injected = /^\s*(# AGENTS\.md instructions|<(environment_context|user_instructions|user_shell_command|turn_aborted|subagent_notification|skill|INSTRUCTIONS|image)\b)/;

// Pruning needs only a verified file's mtime. Never parse entire conversations
// on the sidebar's list refresh. A duplicate or unreadable file stays unknown.
export function verifiedCodexFiles(agents) {
  const files = codexFiles(agents);
  if (!files.size) return files;
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  for (const [id, path] of files) {
    if (!path) continue;
    let fd;
    try {
      fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      let bytes = 0;
      while (bytes < buffer.length) {
        const length = readSync(fd, buffer, bytes, Math.min(16384, buffer.length - bytes), bytes);
        if (!length) break;
        const newline = buffer.subarray(bytes, bytes + length).indexOf(10);
        bytes += newline < 0 ? length : newline;
        if (newline >= 0) break;
      }
      const entry = JSON.parse(buffer.toString('utf8', 0, bytes));
      if (entry?.type !== 'session_meta' || entry.payload?.id !== id) files.set(id, null);
    } catch {
      files.set(id, null);
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
  return files;
}

export async function codexTurns(path, id) {
  const turns = [];
  const input = createReadStream(path, { encoding: 'utf8' });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    let header = false;
    for await (const line of lines) {
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      const p = entry?.payload;
      if (!header) {
        if (entry?.type !== 'session_meta' || p?.id !== id) return null;
        header = true;
        continue;
      }
      // The same utterance also appears in event_msg. Ignore tool output,
      // reasoning, images, developer instructions and duplicate events.
      if (entry?.type !== 'response_item' || p?.type !== 'message' || !Array.isArray(p.content)) continue;
      if (p.role === 'user') {
        const kinds = p.internal_chat_message_metadata_passthrough?.content_item_kinds;
        const prompt = p.content.filter((part, i) => part?.type === 'input_text' && typeof part.text === 'string' &&
          (Array.isArray(kinds) && kinds.length === p.content.length ? kinds[i] === 'user.text' : !injected.test(part.text)))
          .map(part => part.text.trim()).filter(Boolean).join('\n\n');
        if (prompt) turns.push({ n: turns.length + 1, at: Date.parse(entry.timestamp) || null, prompt, reply: [], wrote: [], tools: [] });
      } else if (p.role === 'assistant' && turns.length) {
        for (const item of p.content) if (item?.type === 'output_text' && typeof item.text === 'string') turns.at(-1).reply.push(item.text);
      }
    }
    return header ? turns.map(t => ({ ...t, reply: t.reply.join('\n\n') })) : null;
  } finally {
    lines.close();
    input.destroy();
  }
}
