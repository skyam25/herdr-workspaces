// A single on-demand query. Never put conversation text into the manifest,
// Herdr's shared state or a persistent full-text index.
import { workspaceAgents } from '../agents.js';
import { isKept } from '../places.js';
import { resolveWorkspace } from '../resolve.js';
import { contextOf } from './context.js';
import { readDecisions } from './decision.js';
import { sessionSearch } from './session.js';
import { readTodos } from './todo.js';

export async function search(flags, args) {
  const manifest = resolveWorkspace(flags);
  const query = args.join(' ').trim().toLowerCase();
  const words = query.split(/\s+/);
  const records = [];
  const add = (kind, id, title, detail, at, tool) => {
    const name = title || id;
    const body = [kind, id, name, detail, tool].join(' ').toLowerCase();
    if (!words.every(word => body.includes(word))) return;
    records.push({ kind, id, title: name, detail: String(detail || '').slice(0, 500), at, tool });
  };
  for (const c of readTodos(manifest.id).items) {
    add('card', c.id, c.title, [c.archived ? 'Archived' : c.column, c.note, c.notes, c.report].filter(Boolean).join(' · '), c.updatedAt);
  }
  if (isKept(manifest)) {
    for (const d of readDecisions(manifest, { details: true }).decisions) {
      add('decision', d.id, d.title, [d.replacedBy && 'Replaced by ' + d.replacedBy, d.body].filter(Boolean).join(' · '), Date.parse(d.decidedAt));
    }
  }
  for (const a of manifest.artifacts) {
    if (!a.role && a.path) add('artifact', a.id, a.title, a.path, a.createdAt);
  }
  for (const a of workspaceAgents(manifest)) {
    if (a.role !== 'tidy') add('session', a.session, a.session, a.folder, a.firstSeen, a.tool ?? 'claude');
  }
  const matches = query ? (await sessionSearch({ workspace: manifest.id }, args, true)).data.matches : [];
  const entries = new Map(matches.length ? contextOf(manifest).entries.map(n => [n.ref, n]) : []);
  const turns = matches.map(hit => {
    const ref = 'session:' + hit.tool + ':' + hit.session;
    const related = entries.get(ref)?.related.map(edge => entries.get(edge.ref)).filter(n => /^(card|artifact):/.test(n?.ref)).slice(0, 3).map(n => n.title);
    return { kind: 'session', id: hit.session, tool: hit.tool, turn: hit.turn, at: hit.at,
      title: hit.title || hit.session, detail: hit.snippet, preview: hit.preview, related, ...(hit.readOnly ? { readOnly: true } : {}) };
  });
  const items = [...records.sort((a,b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 30), ...turns];
  const text = items.map(r => [r.kind, r.tool, r.id, r.title, r.detail].filter(Boolean).join(' · ')).join('\n');
  return { data: { workspace: manifest.id, items }, text: text || 'No matches' };
}
