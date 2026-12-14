import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { registeredSession } from './agent-session.js';
import { listManifests, updateManifest } from './manifest.js';
import { home, transcriptPath } from './paths.js';

// Every agent session a workspace has seen, oldest first, with the ones the person dropped.
// The log only grows. Sessions recorded on terminals or archived tabs before the log existed join it.
const key = (item) => (item.tool ?? 'claude') + ':' + item.session;

export function loggedAgents(manifest) {
  const agents = [...(manifest.agents ?? [])];
  const seen = new Set(agents.map(key));
  const add = (entry) => {
    if (seen.has(key(entry))) return;
    seen.add(key(entry));
    agents.push({ tool: 'claude', folder: null, terminal: null, role: null, firstSeen: null, source: 'terminal', ...entry });
  };
  for (const record of manifest.terminals ?? []) {
    if (record.sessionId) add({ session: record.sessionId, tool: record.tool ?? 'claude', terminal: record.terminal, role: record.role ?? null });
  }
  for (const tab of (manifest.archived?.spaces ?? []).flatMap((space) => space.tabs ?? [])) {
    if (tab.session?.id) add({ session: tab.session.id, tool: tab.session.tool ?? 'claude', folder: tab.folder ?? null });
  }
  return agents;
}

// The sessions the workspace still counts. A dropped one stays in the log, so a resume never brings it back.
export const workspaceAgents = (manifest) => loggedAgents(manifest).filter((item) => !item.dropped);

export function agentTranscript(manifest, agent) {
  return agent.transcript ?? transcriptPath(agent.folder ?? manifest.folder, agent.session);
}

// Writes sessions known only from terminals or archived tabs into the log.
// Run it before a terminal's session changes, or the old session is lost.
export function seedAgents(draft) {
  draft.agents = loggedAgents(draft);
}

// Adds a session to a manifest draft once. A known session keeps its first entry.
// Only the person's own `hws agent add` brings back a session they dropped.
export function logAgent(draft, entry) {
  if (!draft.agents) seedAgents(draft);
  const known = draft.agents.find((item) => key(item) === key(entry));
  if (known?.dropped && entry.source === 'manual') {
    delete known.dropped;
    return true;
  }
  if (known) return false;
  draft.agents.push({ tool: 'claude', folder: null, terminal: null, role: null, source: 'hook', ...entry, firstSeen: entry.firstSeen ?? Date.now() });
  return true;
}

// Logs the sessions registered on a space's live terminals, so a space that joins a workspace brings its agents.
export function logSpaceAgents(workspaceId, space) {
  const terminals = (space.tabs ?? []).flatMap((tab) => tab.terminals ?? []).map((item) => item.terminal).filter(Boolean);
  const found = terminals.map((terminal) => ({ terminal, session: registeredSession(terminal) })).filter((item) => item.session);
  if (found.length === 0) return;
  updateManifest(workspaceId, (draft) => {
    for (const { terminal, session } of found) logAgent(draft, { session: session.id, tool: session.tool ?? 'claude', folder: session.folder, terminal, source: 'space' });
  });
}

// Other workspaces whose log holds the session.
export function workspacesWithAgent(session, exceptId) {
  return listManifests()
    .filter((manifest) => manifest.id !== exceptId && workspaceAgents(manifest).some((item) => item.session === session))
    .map(({ id, name }) => ({ id, name }));
}

// Finds a Claude transcript by session id when its start folder is unknown.
export function findTranscript(session) {
  const projects = join(process.env.CLAUDE_CONFIG_DIR || join(home(), '.claude'), 'projects');
  let dirs;
  try {
    dirs = readdirSync(projects);
  } catch {
    return null;
  }
  for (const dir of dirs) {
    try {
      if (readdirSync(join(projects, dir)).includes(`${session}.jsonl`)) return join(projects, dir, `${session}.jsonl`);
    } catch {
      // A file or unreadable folder holds no transcripts.
    }
  }
  return null;
}
