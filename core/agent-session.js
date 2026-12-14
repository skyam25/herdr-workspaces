import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { isIdleShell, terminalInfo } from './herdr.js';
import { writeJsonAtomic } from './manifest.js';
import { agentTool } from './agent-tools.js';
import { home, terminalSessionPath } from './paths.js';

// Both tools take an optional first message after the session id.
export function resumeArgv({ tool, id, model, effort }, message) {
  const argv = agentTool(tool).resumeArgv({ id, model, effort });
  return message ? [...argv, ...(message.startsWith('-') ? ['--'] : []), message] : argv;
}

// The SessionStart hook registers every Claude session against its terminal.
// Returns `{ id, folder }`, with a null folder for a record written before folders were kept.
export function registeredSession(terminal) {
  try {
    const record = JSON.parse(readFileSync(terminalSessionPath(terminal), 'utf8'));
    if (typeof record?.id !== 'string' || !record.id) return null;
    return { id: record.id, ...(record.tool ? { tool: record.tool } : {}), ...(record.pid ? { pid: record.pid } : {}), folder: typeof record.folder === 'string' && record.folder ? record.folder : null };
  } catch {
    return null;
  }
}

// A terminal can outlive the process reading it. A shell or an unknown program
// must never receive a prompt just because the terminal address still exists.
export function surfaceRecipient(terminal, info = terminalInfo(terminal)) {
  const fg = info?.foreground;
  if (!fg || info.state !== 'live' || info.exit_code != null || isIdleShell(info)) return null;
  if (!Number.isSafeInteger(fg.pid) || fg.pid <= 0) return null;
  const executable = basename(fg.argv?.[0] || '');
  const program = [executable, fg.name]
    .find((name) => ['claude', 'claude-code', 'codex', 'pi'].includes(name));
  if (!program) return null;
  const tool = program === 'claude-code' ? 'claude' : program;
  const record = registeredSession(terminal);
  const session = record && (record.tool ?? 'claude') === tool && (!record.pid || record.pid === fg.pid) ? record.id : null;
  return { tool, pid: fg.pid, ...(session ? { session } : {}) };
}

export function sameRecipient(expected, current) {
  return Boolean(expected && current && expected.tool === current.tool &&
    expected.pid === current.pid && expected.session === current.session);
}

// Codex names no process-to-session link, so one thread started here since the terminal opened must be it.
function codexSessionInFolder(folder, since) {
  const database = join(process.env.CODEX_HOME || join(home(), '.codex'), 'state_5.sqlite');
  const quoted = folder.replaceAll("'", "''");
  const query = `select id from threads where cwd='${quoted}' and originator='codex-tui' and created_at_ms>=${Number(since)}`;
  const result = spawnSync('sqlite3', ['-readonly', database, query], { encoding: 'utf8', timeout: 2000 });
  const ids = result.status === 0 ? result.stdout.trim().split('\n').filter(Boolean) : [];
  return ids.length === 1 ? ids[0] : null;
}

// Names the session running in a terminal, or null when nothing identifies it for certain.
export function sessionOfTerminal(terminal, info = terminalInfo(terminal)) {
  const running = info?.foreground;
  if (!running?.cwd) return null;
  const program = String(running.argv?.[0] ?? '').split('/').pop();
  const tool = program === 'claude-code' ? 'claude' : program;
  if (!['claude', 'codex'].includes(tool)) return null;
  const saved = registeredSession(terminal);
  if (saved && (saved.tool ?? 'claude') === tool && (!saved.pid || saved.pid === running.pid)) {
    return { tool, id: saved.id, folder: running.cwd };
  }
  const id = tool === 'codex' && Number.isFinite(info.created_ms) && codexSessionInFolder(running.cwd, info.created_ms);
  return id ? { tool, id, folder: running.cwd } : null;
}

// An agent's own shell names its session, so no lookup can pick the wrong one.
export function callerSession() {
  const terminal = process.env.HC_TERMINAL_ID;
  if (!terminal) return null;
  if (!process.env.CLAUDE_CODE_SESSION_ID && !process.env.CODEX_THREAD_ID) return null;
  const info = terminalInfo(terminal);
  const recipient = surfaceRecipient(terminal, info);
  const tool = recipient?.tool === 'codex' && process.env.CODEX_THREAD_ID ? 'codex' : process.env.CLAUDE_CODE_SESSION_ID ? 'claude' : 'codex';
  const id = tool === 'claude' ? process.env.CLAUDE_CODE_SESSION_ID : process.env.CODEX_THREAD_ID;
  const folder = info?.foreground?.cwd ?? process.cwd();
  // A reporting Codex worker can identify itself even without a global hook.
  if (tool === 'codex' && recipient?.tool === tool && !recipient.session && /^[a-zA-Z0-9._-]+$/.test(id)) {
    writeJsonAtomic(terminalSessionPath(terminal), { tool, id, folder, pid: recipient.pid });
  }
  return { tool, id, folder };
}
