import { realpathSync } from 'node:fs';
import { findTerminal, listLive, terminalInfo } from '../herdr.js';
import { surfaceRecipient } from '../agent-session.js';
import { UsageError } from '../errors.js';
import { logAgent, seedAgents } from '../agents.js';
import { listManifests, updateManifest, writeJsonAtomic } from '../manifest.js';
import { terminalSessionPath, workspaceDir } from '../paths.js';
import { callingTerminal, locateTerminal, requireCallingTerminal, requireFlag, workspaceOfTerminal } from '../resolve.js';
import { parentFolder } from '../settings.js';

function oneLine(manifest) {
  const instructions = manifest.instructions?.trim();
  const custom = instructions ? `\n\nWorkspace instructions:\n${instructions}` : '';
  const kind = manifest.kind === 'general' ? '' : `${manifest.kind} `;
  const tasks = manifest.board ? '' : ' It has no Tasks, so it has no task list for cards.';
  return `This terminal is in the ${kind}workspace "${manifest.name}" at ${manifest.folder}.${tasks}${custom}`;
}

function currentLine(terminal) {
  const manifest = terminal ? locateTerminal(terminal).manifest : null;
  const line = manifest ? oneLine(manifest) : '';
  return { data: { line: line || null, tasks: Boolean(manifest?.board) }, text: line };
}

export function current(flags) {
  if (flags.line) return currentLine(callingTerminal(flags));
  const manifest = workspaceOfTerminal(requireCallingTerminal(flags));
  return { data: manifest, text: JSON.stringify(manifest, null, 2) };
}

export function parent() {
  const folder = parentFolder();
  return { data: { folder }, text: folder };
}

export function list(flags) {
  const manifests = listManifests()
    .filter((item) => Boolean(item.archived) === Boolean(flags.archived))
    .map((item) => ({ ...item, dir: workspaceDir(item.id) }));
  const text = manifests.map((item) => `${item.id}\t${item.kind}\t${item.name}\t${item.folder}`).join('\n');
  return { data: manifests, text };
}

// A terminal outside a workspace records only its session, and still succeeds.
// The terminal keeps its latest session. The agent log keeps every one.
export async function register(flags) {
  const terminal = requireFlag(flags, 'terminal');
  const session = requireFlag(flags, 'session');
  const tool = flags.tool ?? 'claude';
  if (!['claude', 'codex'].includes(tool) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(session)) throw new UsageError('invalid session id or tool');
  const info = terminalInfo(terminal);
  const foreground = surfaceRecipient(terminal, info);
  const identity = { ...(tool === 'codex' ? { tool } : {}), ...(foreground?.tool === tool ? { pid: foreground.pid } : {}) };
  writeJsonAtomic(terminalSessionPath(terminal), { id: session, ...identity, ...(flags.folder ? { folder: flags.folder } : {}) });
  const { manifest, tabId } = locateTerminal(terminal);
  if (!manifest) return { data: { registered: false }, text: `${terminal} is not in a workspace` };
  const updated = updateManifest(manifest.id, (draft) => {
    seedAgents(draft);
    let record = draft.terminals.find((item) => item.terminal === terminal);
    if (!record) {
      record = { terminal, tabId, sessionId: null, role: null };
      draft.terminals.push(record);
    }
    record.sessionId = session;
    if (tool === 'codex') record.tool = tool;
    else delete record.tool;
    if (flags.role) record.role = flags.role;
    logAgent(draft, { session, tool, folder: flags.folder ?? null, terminal, role: record.role ?? null });
  });
  const data = { registered: true, workspace: manifest.id, terminal, session };
  // A stale terminal record or a subagent address must never receive startup context.
  if (updated.autoContext && !updated.archived && updated.kind !== 'throwaway' &&
      process.env.HWS_STARTUP_BRIEF === '1' && process.env.HC_TERMINAL_ID === terminal &&
      foreground?.tool === tool && listLive() && flags.folder && info.foreground?.cwd &&
      updated.agents.some(a => a.session === session && a.tool === tool && !a.dropped && a.role !== 'tidy')) {
    const owner = findTerminal(listLive(), terminal);
    try {
      if (owner?.record.terminal === terminal && !owner.space.machine && updated.spaces.includes(owner.space.id) &&
          realpathSync(flags.folder) === realpathSync(info.foreground.cwd)) {
        const { buildBrief } = await import('./project.js');
        data.brief = buildBrief(updated).text;
      }
    } catch { /* A missing folder or unreadable source must not prevent registration. */ }
  }
  return {
    data,
    text: `registered ${session} on ${terminal}`,
  };
}
