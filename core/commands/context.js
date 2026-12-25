// Derive links from workspace-owned records. No background index or transcript copies.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loggedAgents, workspaceAgents } from '../agents.js';
import { manifestOfSpace } from '../manifest.js';
import { HwsError } from '../errors.js';
import { isKept, placeOf } from '../places.js';
import { resolveWorkspace } from '../resolve.js';
import { sourceReport, trackedLinks } from '../sources.js';
import { readDecisions } from './decision.js';
import { readTodos } from './todo.js';

const snippet = (text) => {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > 220 ? flat.slice(0, 219) + '…' : flat;
};
const sessionRef = (tool, id) => `session:${tool ?? 'claude'}:${id}`;
const cite = /\[(topic|decision|card|artifact|session|file|commit):([^\]\s]+)\]/g;

export function contextOf(manifest, agents = workspaceAgents(manifest), include = null, report = null) {
  const nodes = new Map();
  const links = new Map();
  const files = new Map();
  const aliases = new Map();
  const hidden = new Set(loggedAgents(manifest).filter((a) => a.dropped).map((a) => sessionRef(a.tool, a.session)));
  const add = (ref, title, fields = {}) => {
    if (!nodes.has(ref)) {
      nodes.set(ref, { ref, title: snippet(title) || ref, ...fields });
      links.set(ref, new Map());
    }
    return ref;
  };
  function link(a, b, forward, reverse) {
    if (a === b || !nodes.has(a) || !nodes.has(b)) return;
    links.get(a).set(b, forward);
    links.get(b).set(a, reverse);
  }
  function session(tool, id, fields = {}) {
    const ref = sessionRef(tool, id);
    if (!id || hidden.has(ref)) return null;
    const alias = 'session:' + id;
    if (!aliases.has(alias)) aliases.set(alias, ref);
    else if (aliases.get(alias) !== ref) aliases.set(alias, null);
    return add(ref, fields.title || `${tool === 'codex' ? 'Codex' : 'Claude'} · ${id.slice(0, 8)}`, { tool: tool ?? 'claude', id, status: fields.status, at: fields.activeAt });
  }

  const cards = readTodos(manifest.id).items;
  for (const a of agents) session(a.tool, a.session, a);
  for (const a of manifest.artifacts ?? []) {
    const ref = add('artifact:' + a.id, a.title || a.id, { status: a.status, at: a.createdAt });
    if (a.type === 'file' && a.path && manifest.folder) files.set(resolve(manifest.folder, a.path), ref);
  }
  for (const c of cards) {
    const ref = add('card:' + c.id, c.title, { status: c.column, hasReport: Boolean(c.report?.trim()), archived: c.archived, at: c.updatedAt,
      detail: snippet(c.column === 'done' ? c.report || c.note : c.note || c.notes) });
    const agent = c.session && session(c.session.tool, c.session.id);
    link(ref, agent, 'Worked on by', 'Worked on');
    if (c.run) {
      const run = add('run:' + c.run, c.title, { at: c.updatedAt, parent: c.parent });
      link(run, ref, 'Task', 'Part of');
      link(run, agent, 'Worker', 'Run');
    }
  }
  for (const a of manifest.artifacts ?? []) {
    const ref = 'artifact:' + a.id;
    link(ref, 'artifact:' + a.reviewOf, 'Reviews', 'Feedback');
    link(ref, 'artifact:' + a.supersedes, 'Supersedes', 'Superseded by');
    for (const source of a.sessions ?? []) link(ref, session(source.tool, source.id), 'Declared by', 'Declared');
  }
  // Only connect artifacts that belong to this workspace. A reference in a
  // document cannot attach an arbitrary local file. Sidebar reads use saved links.
  function inputLink(file, input, section) {
    const from = files.get(file);
    const to = files.get(input);
    if (!from || !to || links.get(from).has(to)) return;
    link(from, to, section ? 'Uses for ' + section : 'Uses', section ? 'Used by · ' + section : 'Used by');
  }
  if (report) {
    for (const source of report.sources) {
      const node = nodes.get(files.get(source.path));
      if (node && source.affected) {
        node.affected = true;
        node.detail = 'Review inputs · ' + source.reviewInputs.map(item => item.section || item.title).join(', ');
      }
      for (const input of source.references) inputLink(source.path, input.path, input.section);
    }
  } else {
    for (const edge of trackedLinks(manifest)) inputLink(edge.file, edge.input, edge.section);
  }

  const kept = isKept(manifest) && manifest.folder;
  const log = kept ? readDecisions(manifest, { details: true }) : { decisions: [] };
  for (const d of log.decisions) add('decision:' + d.id, d.title, { status: d.replacedBy ? 'replaced' : 'in force', detail: snippet(d.body) });
  function citations(from, text) {
    for (const [, kind, value] of String(text ?? '').matchAll(cite)) {
      let ref = kind + ':' + value;
      if (kind === 'topic' && /^[\p{L}\p{N}._-]{1,64}$/u.test(value)) add(ref, value.replaceAll('-', ' '));
      if (kind === 'file') ref = manifest.folder && files.get(resolve(manifest.folder, value));
      if (kind === 'commit' && /^[0-9a-f]{7,64}$/i.test(value)) add(ref, value.slice(0, 10));
      if (aliases.has(ref)) ref = aliases.get(ref);
      if (!links.get(from).has(ref)) link(from, ref, kind === 'topic' ? 'Topic' : 'Cites', kind === 'topic' ? 'Includes' : 'Cited by');
    }
  }
  for (const d of log.decisions) {
    const ref = 'decision:' + d.id;
    citations(ref, d.body);
    if (d.replacedBy) link(ref, 'decision:' + d.replacedBy, 'Replaced by', 'Replaces');
  }
  for (const c of cards) citations('card:' + c.id, [c.notes, c.note, c.report].join('\n'));
  const path = kept && placeOf(manifest, 'current').path;
  if (path && existsSync(path)) {
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!line.match(cite)) return;
      citations(add('current:' + (i + 1), line.replace(cite, '').replace(/^[-#* ]+/, '') || 'Current note'), line);
    });
  }
  // A session can cover unrelated tasks. Keep direct edges and their reasons,
  // never propagate topics transitively through a shared worker.
  const entries = [...nodes.values()].filter((n) => links.get(n.ref).size || n.ref === include || (n.id && 'session:' + n.id === include)).map((n) => ({
    ...n, related: [...links.get(n.ref)].map(([ref, reason]) => ({ ref, reason })),
  }));
  return { workspace: manifest.id, entries };
}

export function context(flags) {
  const manifest = flags.space ? manifestOfSpace(flags.space) : resolveWorkspace(flags);
  if (!manifest) throw new HwsError('No workspace for this space');
  const result = contextOf(manifest, workspaceAgents(manifest), flags.ref, sourceReport(manifest));
  let entries = result.entries;
  if (flags.ref) {
    const exact = entries.find((x) => x.ref === flags.ref);
    const matches = exact ? [exact] : entries.filter((x) => x.id && 'session:' + x.id === flags.ref);
    if (matches.length !== 1) throw new HwsError('No unique linked item for ' + flags.ref);
    const [root] = matches;
    const reasons = new Map(root.related.map((x) => [x.ref, x.reason]));
    entries = [root, ...entries.filter((x) => reasons.has(x.ref)).map(({ related, ...x }) => ({ ...x, reason: reasons.get(x.ref) }))];
  }
  const text = entries.map((x) => {
    const detail = flags.ref ? x.detail : x.related.length + ' linked';
    return [x.reason, x.ref, x.title, x.archived ? 'archived' : x.status, detail].filter(Boolean).join(' · ');
  }).join('\n');
  return { data: { ...result, entries }, text: text || 'No related work yet.' };
}
