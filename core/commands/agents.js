import { existsSync, readFileSync } from 'node:fs';

import { sessionOfTerminal } from '../agent-session.js';
import { agentTranscript, findTranscript, logAgent, seedAgents, workspaceAgents } from '../agents.js';
import { codexMetadata } from '../codex-turns.js';
import { HwsError, UsageError } from '../errors.js';
import { listLocalTerminals } from '../herdr.js';
import { listManifests, updateManifest } from '../manifest.js';
import { expandFolder, transcriptPath } from '../paths.js';
import { modifiedAt } from '../retired.js';
import { requireFlag, resolveWorkspace } from '../resolve.js';
import { contextOf } from './context.js';
import { sessionTitle } from './tidy.js';

const FOLDER_SCAN_BYTES = 256 * 1024;

// Maps each session to the workspaces whose log holds it.
function membership() {
  const found = new Map();
  for (const manifest of listManifests()) {
    for (const entry of workspaceAgents(manifest)) {
      const session = (entry.tool ?? 'claude') + ':' + entry.session;
      if (!found.has(session)) found.set(session, []);
      found.get(session).push({ id: manifest.id, name: manifest.name });
    }
  }
  return found;
}

// A session is active while its terminal still runs it. One listing finds the live terminals,
// so a long log of ended sessions costs one call.
function activeSessions(agents, terminals) {
  const active = new Set();
  const known = new Set([...agents, ...terminals].map((item) => item.terminal).filter(Boolean));
  if (known.size === 0) return active;
  const live = listLocalTerminals().map((item) => item.address).filter((terminal) => known.has(terminal));
  for (const terminal of live) {
    const running = sessionOfTerminal(terminal);
    if (running) active.add(running.tool + ':' + running.id);
  }
  return active;
}

function describe(manifest, agent, active, members, codex) {
  const info = agent.tool === 'codex' && codex.get(agent.session);
  const transcript = agent.tool !== 'codex' && agentTranscript(manifest, agent);
  const found = transcript && existsSync(transcript);
  return {
    ...agent,
    title: found ? sessionTitle(transcript) : info?.title ?? null,
    activeAt: found ? modifiedAt(transcript) : info?.modifiedAt ?? null,
    status: active.has((agent.tool ?? 'claude') + ':' + agent.session) ? 'active' : 'ended',
    alsoIn: (members.get((agent.tool ?? 'claude') + ':' + agent.session) ?? []).filter((item) => item.id !== manifest.id),
  };
}

const day = (time) => (time ? new Date(time).toISOString().slice(0, 10) : '----------');

const LINE_TITLE_CHARS = 72;

// A title is a first prompt, so it can span lines. The text view keeps one short line.
function shortTitle(title) {
  const flat = (title ?? '(untitled)').replace(/\s+/g, ' ').trim();
  return flat.length > LINE_TITLE_CHARS ? `${flat.slice(0, LINE_TITLE_CHARS - 1)}…` : flat;
}

function line(agent) {
  const also = agent.alsoIn.length > 0 ? `  also in ${agent.alsoIn.map((item) => item.name).join(', ')}` : '';
  const role = agent.role ? ` [${agent.role}]` : '';
  return `${agent.status.padEnd(6)}  ${day(agent.activeAt)}  ${shortTitle(agent.title)}${role}  ${agent.session}${also}`;
}

function sessionWorkspaces(session) {
  const members = membership();
  const both = ['claude', 'codex'].flatMap((tool) => members.get(tool + ':' + session) ?? []);
  const workspaces = [...new Map(both.map((item) => [item.id, item])).values()];
  const text = workspaces.length > 0 ? workspaces.map((item) => `${item.id}\t${item.name}`).join('\n') : `no workspace logs ${session}`;
  return { data: { session, workspaces }, text };
}

// Active sessions first, then the rest by last activity, newest first.
export function agentsList(flags) {
  if (flags.session) return sessionWorkspaces(flags.session);
  const manifest = resolveWorkspace(flags);
  const agents = workspaceAgents(manifest);
  const active = activeSessions(agents, manifest.terminals);
  const members = membership();
  const codex = codexMetadata(agents);
  const described = agents
    .map((agent) => describe(manifest, agent, active, members, codex))
    .sort((a, b) => (a.status === b.status ? (b.activeAt ?? 0) - (a.activeAt ?? 0) : a.status === 'active' ? -1 : 1));
  const data = { workspace: manifest.id, agents: described };
  if (flags.context) {
    try {
      data.context = contextOf(manifest, described).entries;
    } catch (error) {
      data.contextError = error.message;
    }
  }
  return { data, text: described.map(line).join('\n') };
}

// Claude writes the session's working folder on its transcript lines.
function transcriptFolder(path) {
  try {
    const head = readFileSync(path, 'utf8').slice(0, FOLDER_SCAN_BYTES);
    for (const text of head.split('\n')) {
      const match = text.match(/"cwd":"((?:[^"\\]|\\.)*)"/);
      if (match) return JSON.parse(`"${match[1]}"`);
    }
  } catch {
    // An unreadable transcript names no folder.
  }
  return null;
}

function locateClaude(session, folder) {
  if (folder && existsSync(transcriptPath(folder, session))) return { folder, transcript: null };
  const transcript = findTranscript(session);
  if (!transcript) throw new HwsError(`no Claude transcript for session ${session}`);
  return { folder: transcriptFolder(transcript) ?? folder, transcript };
}

export function agentAdd(flags) {
  const manifest = resolveWorkspace(flags);
  const session = requireFlag(flags, 'session');
  const tool = flags.tool ?? 'claude';
  if (!['claude', 'codex'].includes(tool)) throw new UsageError('--tool is claude or codex');
  const folder = flags.folder ? expandFolder(flags.folder) : null;
  if (tool === 'codex' && !folder) throw new UsageError('a Codex session needs --folder');
  const where = tool === 'claude' ? locateClaude(session, folder) : { folder, transcript: null };

  let added = false;
  updateManifest(manifest.id, (draft) => {
    const entry = { session, tool, folder: where.folder, source: 'manual' };
    if (where.transcript && where.transcript !== transcriptPath(where.folder ?? '', session)) entry.transcript = where.transcript;
    added = logAgent(draft, entry);
  });
  const data = { workspace: manifest.id, session, folder: where.folder, existing: !added };
  return { data, text: added ? `logged ${session} in ${manifest.name}` : `${manifest.name} already logs ${session}` };
}

// An id, or the start of one that names a single session the workspace counts.
function loggedSession(manifest, ref) {
  const agents = workspaceAgents(manifest);
  const exact = agents.filter((item) => item.session === ref);
  const matches = exact.length > 0 ? exact : agents.filter((item) => item.session.startsWith(ref));
  if (matches.length === 0) throw new HwsError(`no session ${ref} in ${manifest.name}. hws agents lists them`);
  if (matches.length > 1) throw new HwsError(`${ref} matches ${matches.length} sessions in ${manifest.name}, so give more of the id`);
  return matches[0].session;
}

// Drops a session from what the workspace counts. Its entry stays, marked, so the session's next start leaves it out too.
export function agentRemove(flags) {
  const manifest = resolveWorkspace(flags);
  const session = loggedSession(manifest, requireFlag(flags, 'session'));
  updateManifest(manifest.id, (draft) => {
    seedAgents(draft);
    draft.agents.find((item) => item.session === session).dropped = true;
  });
  return {
    data: { workspace: manifest.id, session, dropped: true },
    text: `${manifest.name} no longer counts ${session}. Its transcript stays where it is, and hws agent add --session ${session} brings it back`,
  };
}
