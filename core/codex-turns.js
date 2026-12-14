// Resolve only IDs logged by this workspace. A folder and a timestamp are
// insufficient when multiple workers run in the same checkout.
import { createReadStream, readdirSync } from 'node:fs';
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
