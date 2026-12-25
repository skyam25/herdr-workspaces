import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

import { agentTranscript, workspaceAgents } from '../agents.js';
import { freeName, isInside, isTrackedWork, moveDir, realOf } from '../artifacts.js';
import { codexMetadata } from '../codex-turns.js';
import { discoverHistory } from '../history.js';
import { HwsError, UsageError } from '../errors.js';
import { act, findTerminal, isTerminalAlive, keepingSelection, killTerminal, listLive, sendText } from '../herdr.js';
import { withLock } from '../lock.js';
import { TIDY_ROLE, updateManifest, writeJsonAtomic, writeTextAtomic } from '../manifest.js';
import { STANDALONE, workspaceDir } from '../paths.js';
import { ROLES, allPlaces, hasOwnHome, homeOf, isForeign, isKept, placeOf, writablePlace } from '../places.js';
import { scanWorkspace } from '../scan.js';
import { sourceReport } from '../sources.js';
import { locateTerminal, requireFlag, resolveWorkspace, spaceOfTerminal, splitList, workspaceByRef } from '../resolve.js';
import { agentArgv } from '../agent-tools.js';
import { agentModels } from '../settings.js';
import { modifiedAt, typedPrompt } from '../retired.js';
import { moveToTrash } from '../trash.js';
import { assertStatus, assertSupersedes } from './artifact.js';
import { checkDecisionShape, planDecisions, readDecisions, recordDecisions } from './decision.js';
import { readTodos, updateTodos } from './todo.js';

const TITLE_CHARS = 200;
const CHUNK_BYTES = 256 * 1024;
const TITLE_SCAN_BYTES = 8 * 1024 * 1024;
const GIT_BUFFER = 32 * 1024 * 1024;
const PACKET_CHANGED = 'The workspace changed. Read the tidy packet again at';
const PARTS = ['current', 'decisions', 'demote', 'artifacts', 'cards'];
const UPDATES_FILE = 'updates.md';
const UPDATES_TITLE = '# Updates\n\n';
const DESTINATIONS = ['history', 'trash'];

const SOURCES = [
  { key: 'sessions', one: 'session' },
  { key: 'artifacts', one: 'artifact' },
  { key: 'commits', one: 'commit' },
  { key: 'cards', one: 'card' },
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const packetPath = (id) => join(workspaceDir(id), 'tidy', 'packet.json');

const IMAGE_MARKER = /\[Image[^\]]*\]/gi;
const PATH_WORD = /^@\S+$|[/\\]|^[\w.-]+\.[A-Za-z0-9]{1,8}$/;

// A prompt made only of @paths, bare paths and image markers names no work.
function hasRealWords(text) {
  return text.replace(IMAGE_MARKER, ' ').split(/\s+/).some((word) => word && !PATH_WORD.test(word) && /\p{L}/u.test(word));
}

// Yields whole lines and stops after `limit` bytes.
function* linesOf(path, limit) {
  const buffer = Buffer.alloc(CHUNK_BYTES);
  const decoder = new StringDecoder('utf8');
  const fd = openSync(path, 'r');
  try {
    let carry = '';
    for (let offset = 0; offset < limit; ) {
      const read = readSync(fd, buffer, 0, CHUNK_BYTES, offset);
      if (read === 0) break;
      offset += read;
      const lines = (carry + decoder.write(buffer.subarray(0, read))).split('\n');
      carry = lines.pop();
      yield* lines;
    }
    if (carry) yield carry;
  } finally {
    closeSync(fd);
  }
}

function entryOf(line) {
  try {
    return JSON.parse(line);
  } catch {
    // A damaged or cut line says nothing about the session.
    return null;
  }
}

// The first typed prompt, when it has real words. Otherwise Claude's own title,
// then the first typed prompt with real words. The first prompt sits near the
// start, so most transcripts are read only that far.
export function sessionTitle(path) {
  let seenPrompt = false;
  let aiTitle = null;
  let fallback = null;
  try {
    for (const line of linesOf(path, TITLE_SCAN_BYTES)) {
      if (!/"(ai-title|user)"/.test(line)) continue;
      const entry = entryOf(line);
      if (entry?.type === 'ai-title' && entry.aiTitle?.trim()) {
        aiTitle ??= entry.aiTitle.trim();
        if (seenPrompt) break;
        continue;
      }
      const text = entry?.type === 'user' ? typedPrompt(entry).trim() : '';
      if (!text) continue;
      if (!seenPrompt && hasRealWords(text)) return text.slice(0, TITLE_CHARS);
      seenPrompt = true;
      if (aiTitle) break;
      if (hasRealWords(text)) fallback ??= text;
    }
  } catch {
    // An unreadable transcript still counts by its modified time.
  }
  return (aiTitle ?? fallback)?.slice(0, TITLE_CHARS) ?? null;
}

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sessionVersion = ({ tool, id, modifiedAt }) => digest([tool ?? 'claude', id, modifiedAt]);

// Use the same provider-specific checks as session reads. A registered ID
// and a folder-history reference both point to evidence, never a recipient.
function sessionEvidence(manifest, reviewer) {
  const agents = workspaceAgents(manifest).filter(a => a.role !== TIDY_ROLE);
  const metadata = codexMetadata(agents);
  const { sessions: historical, warnings } = discoverHistory(manifest);
  const items = [];
  for (const a of [...agents, ...historical]) {
    const id = a.session;
    if (id === reviewer?.id && (a.tool ?? 'claude') === reviewer.tool) continue;
    if (a.tool === 'codex') {
      const details = a.source === 'history'
        ? { transcript: a.transcript, title: a.title, modifiedAt: a.activeAt, source: 'history' }
        : metadata.get(id);
      if (details) items.push({ id, tool: 'codex', ...details });
      else warnings.push(`Codex session ${id} has no unique verified transcript.`);
    } else {
      const transcript = agentTranscript(manifest, a);
      const time = modifiedAt(transcript);
      if (time !== null) items.push({ id, transcript, modifiedAt: time });
      else warnings.push(`Claude session ${id} has no available transcript.`);
    }
  }
  return { items, warnings };
}

// A newly connected historical thread may predate the old wall-clock cutoff.
// Keep fingerprints rather than importing thread IDs or text into the manifest.
function sessionsSince(items, covers) {
  const covered = covers?.sessionVersions && new Set(covers.sessionVersions);
  return items
    .filter(item => covered ? !covered.has(sessionVersion(item))
      : item.tool === 'codex' || covers?.sessionsThrough == null || item.modifiedAt > covers.sessionsThrough)
    .map(item => item.tool === 'codex' ? item : { ...item, title: sessionTitle(item.transcript) });
}

// An artifact counts once when it is created and again each time its file changes.
function artifactsSince(manifest, through) {
  const found = [];
  for (const artifact of manifest.artifacts.filter(isTrackedWork)) {
    const { id, type, title, path, status, createdAt } = artifact;
    const isNew = through == null || (createdAt ?? 0) > through;
    const changed = isNew ? null : modifiedAt(path);
    const isEdited = changed !== null && changed > through;
    if (!isNew && !isEdited) continue;
    found.push({ id, title: title ?? null, path, status, createdAt: createdAt ?? null, ...(type === 'note' || type === 'link' ? { type } : {}), ...(isEdited ? { editedAt: changed } : {}) });
  }
  return found;
}

// Every artifact still in play, so a pass can catch one a newer fact contradicts.
function liveArtifacts(manifest) {
  return manifest.artifacts
    .filter((item) => isTrackedWork(item) && item.status !== 'superseded')
    .map(({ id, type, title, path, status, createdAt, shared, scope }) => ({
      id, type: type ?? null, title: title ?? null, path, status: status ?? 'current', createdAt: createdAt ?? null,
      modifiedAt: modifiedAt(path), ...(shared ? { shared } : {}), ...(scope ? { scope } : {}),
    }));
}

function git(folder, args) {
  const result = spawnSync('git', ['-C', folder, ...args], { encoding: 'utf8', maxBuffer: GIT_BUFFER, stdio: ['ignore', 'pipe', 'ignore'] });
  return !result.error && result.status === 0 ? result.stdout : null;
}

function parseLog(text) {
  return text
    .split('\x1e')
    .filter((record) => record.trim())
    .map((record) => {
      const [header, ...files] = record.split('\n').filter(Boolean);
      const [sha, at, ...subject] = header.split('\x1f');
      return { sha, subject: subject.join('\x1f'), at: Number(at) * 1000, files };
    });
}

// Autosaved drafts and the note's own records are not work the note should catch up on.
// A commit that only saves tracked artifacts adds nothing either, because each artifact already counts.
function isBookkeeping(manifest, top, files) {
  const places = ['scratch', 'current', 'decisions', 'history'].map((role) => placeOf(manifest, role).path).filter(Boolean);
  const tracked = manifest.artifacts.filter((item) => item.type !== 'link' && isAbsolute(item.path ?? '')).map((item) => item.path);
  return files.length > 0 && files.every((file) => [...places, ...tracked].some((path) => isInside(path, join(top, file))));
}

function workCommits(manifest, folder, text) {
  const top = git(folder, ['rev-parse', '--show-toplevel'])?.trim();
  return parseLog(text)
    .filter(({ files }) => !top || !isBookkeeping(manifest, top, files))
    .map(({ files: _files, ...commit }) => commit);
}

// With no recorded commit, everything committed since the workspace began counts.
// A folder outside git, or a recorded commit git no longer has, counts as zero commits.
function commitsSince(manifest, base) {
  const head = git(manifest.folder, ['rev-parse', 'HEAD'])?.trim() || null;
  const info = { repo: Boolean(head), head, base: base ?? null, baseFound: false };
  if (!head) return { commits: [], git: info };
  const format = ['--format=%x1e%H%x1f%ct%x1f%s', '--name-only'];

  // A workspace inside a larger repo counts only the commits that touch its folder.
  const scope = hasOwnHome(manifest) ? ['--', manifest.home] : [];
  if (!base) {
    const since = `--since=${Math.floor(manifest.createdAt / 1000)}`;
    return { commits: workCommits(manifest, manifest.folder, git(manifest.folder, ['log', ...format, since, 'HEAD', ...scope]) ?? ''), git: info };
  }
  info.baseFound = git(manifest.folder, ['cat-file', '-e', `${base}^{commit}`]) !== null;
  if (!info.baseFound) return { commits: [], git: info };
  return { commits: workCommits(manifest, manifest.folder, git(manifest.folder, ['log', ...format, `${base}..HEAD`, ...scope]) ?? ''), git: info };
}

// Every Done card waits for a pass until it is archived. A workspace with no
// task list has no file, which reads as no cards.
function doneCards(items) {
  return items
    .filter((item) => item.column === 'done' && !item.archived)
    .map(({ id, title, notes, note, report, replies, updatedAt, session, run }) => ({ id, title, ...(session ? { session: { tool: session.tool, id: session.id } } : {}), ...(run ? { run } : {}), notes: notes ?? '', note, report, replies, updatedAt: updatedAt ?? null }));
}

// The work still ahead, which feeds Next.
function openCards(items) {
  return items.filter(item => item.column !== 'done' && !item.archived)
    .map(({ id, title, column, notes, note, report, replies, owner, updatedAt }) =>
      ({ id, title, column, notes: notes ?? '', note, report, replies, owner, updatedAt }));
}

function collect(manifest, reviewer) {
  const covers = manifest.current?.covers ?? null;
  const { commits, git: gitInfo } = commitsSince(manifest, covers?.commit);
  const { items, warnings } = sessionEvidence(manifest, reviewer);
  const tasks = readTodos(manifest.id).items;
  return {
    since: {
      sessions: sessionsSince(items, covers),
      artifacts: artifactsSince(manifest, covers?.artifactsThrough),
      commits, cards: doneCards(tasks),
    },
    tasks, warnings, sessionVersions: items.map(sessionVersion), git: gitInfo,
  };
}

const newestFirst = (a, b) => (b.at ?? 0) - (a.at ?? 0);

function itemsOf(since) {
  return [
    since.sessions.map((item) => ({ kind: 'session', id: item.id, title: item.title, at: item.modifiedAt, path: item.transcript, ...(item.tool ? { tool: item.tool } : {}), ...(item.source ? { source: item.source } : {}) })).sort(newestFirst),
    since.artifacts.map((item) => ({ kind: 'artifact', id: item.id, title: item.title, at: item.editedAt ?? item.createdAt, path: item.path, ...(item.type ? { type: item.type } : {}), ...(item.editedAt ? { edited: true } : {}) })).sort(newestFirst),
    since.commits.map((item) => ({ kind: 'commit', id: item.sha, title: item.subject, at: item.at, path: null })),
    since.cards.map((item) => ({ kind: 'card', id: item.id, title: item.title, at: item.updatedAt, path: null })).sort(newestFirst),
  ].flat();
}

// A recorded pass whose terminal has ended is not live.
function livePass(manifest) {
  const terminal = manifest.tidy?.terminal;
  return terminal && isTerminalAlive(terminal) ? manifest.tidy : null;
}

// Resolves every role and creates no folder, unlike `hws place`.
function placesOf(manifest) {
  const found = ROLES.map((role) => placeOf(manifest, role));
  return {
    places: Object.fromEntries(found.map(({ role, path }) => [role, path])),
    writers: Object.fromEntries(found.map(({ role, writer }) => [role, writer])),
  };
}

// Sessions and drafts are exploring, so only these count as having landed.
function landedOf(since) {
  const landed = { artifacts: since.artifacts.filter((item) => item.status !== 'draft').length, commits: since.commits.length, cards: since.cards.length };
  return { ...landed, total: landed.artifacts + landed.commits + landed.cards };
}

function updatesPath(manifest) {
  const { path, writer } = placeOf(manifest, 'history');
  return path && !isForeign(writer) ? join(path, UPDATES_FILE) : null;
}

// The logs a past pass left behind, for the panel to open.
function recordOf(manifest) {
  const { path, decisions } = readDecisions(manifest);
  const updates = updatesPath(manifest);
  return {
    decisions: path && decisions.length > 0 ? { path, inForce: decisions.filter((item) => !item.replacedBy).length, replaced: decisions.filter((item) => item.replacedBy).length } : null,
    updates: updates && existsSync(updates) ? updates : null,
  };
}

function statusOf(manifest) {
  const { since, warnings, git } = collect(manifest);
  return {
    tidiedAt: manifest.current?.tidiedAt ?? null,
    stage: manifest.stage ?? null,
    home: homeOf(manifest),
    behind: Object.fromEntries(SOURCES.map(({ key }) => [key, since[key].length])),
    landed: landedOf(since),
    record: isKept(manifest) ? recordOf(manifest) : null,
    items: itemsOf(since),
    git, warnings,
    live: livePass(manifest),
    ...placesOf(manifest),
  };
}

function shortDate(ms, now = Date.now()) {
  const date = new Date(ms);
  const day = `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return date.getFullYear() === new Date(now).getFullYear() ? day : `${day}, ${date.getFullYear()}`;
}

const plural = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;

function joinWords(parts) {
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

function freshnessSentence(status) {
  if (!status.tidiedAt) return existsSync(status.places.current ?? '') ? 'Current note not tidied yet' : 'No current note yet';
  const when = shortDate(status.tidiedAt);
  const parts = SOURCES.filter(({ key }) => status.landed[key] > 0).map(({ key, one }) => plural(status.landed[key], one));
  if (parts.length === 0) {
    if (status.warnings.length) return `Session history incomplete, last tidied ${when}`;
    const isExploring = SOURCES.some(({ key }) => status.behind[key] > 0);
    return isExploring ? `Nothing has landed since ${when}` : `Current is up to date, last tidied ${when}`;
  }
  return `Current is ${joinWords(parts)} behind, last tidied ${when}`;
}

// Like `hws current --line`, a terminal outside a workspace prints nothing.
function lineWorkspace(flags) {
  if (flags.workspace) return workspaceByRef(flags.workspace);
  const terminal = process.env.HC_TERMINAL_ID;
  return terminal ? locateTerminal(terminal).manifest : null;
}

function statusLine(flags) {
  const manifest = lineWorkspace(flags);
  const line = manifest && isKept(manifest) ? freshnessSentence(statusOf(manifest)) : '';
  return { data: { line: line || null }, text: line };
}

export function tidyStatus(flags) {
  if (flags.line) return statusLine(flags);
  const manifest = resolveWorkspace(flags);
  if (manifest.id === STANDALONE) throw new HwsError('the standalone store has no current note');
  const status = statusOf(manifest);
  const line = isKept(manifest) ? freshnessSentence(status) : null;
  return { data: { ...status, line }, text: line ?? '' };
}

function noteHash(path) {
  return path && existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;
}

// This snapshot excludes the Tidy review itself. A review surface may be
// saved in the manifest while the person is deciding what to accept.
function reviewInputs(manifest, tasks) {
  const artifacts = manifest.artifacts.filter(isTrackedWork).map(a => [
    a, modifiedAt(a.path), a.type === 'file' ? modifiedAt(a.path + '.feedback.md') : null,
  ]);
  return {
    decisions: digest(readDecisions(manifest, { details: true }).decisions),
    tasks: digest(tasks.filter(task => !task.archived)),
    artifacts: digest(artifacts),
    workspace: digest([manifest.folder, homeOf(manifest), manifest.stage, manifest.instructions,
      manifest.historyFolders, manifest.historyExcluded, manifest.organizedFolders, manifest.archived]),
  };
}

function inForceDecisions(manifest) {
  const { path, writer, decisions } = readDecisions(manifest);
  return { path, writer, inForce: decisions.filter((item) => !item.replacedBy).map(({ id, decidedAt, title, scope }) => ({ id, decidedAt, title, ...(scope ? { scope } : {}) })) };
}

// The cutoff is taken before the stream is read, so work that lands while
// the packet is written stays in the next backlog.
function writePacket(manifest, reviewer) {
  const now = Date.now();
  const places = allPlaces(manifest);
  const { git: gitInfo, since, tasks, warnings, sessionVersions } = collect(manifest, reviewer);
  const { candidates, sources, more } = scanWorkspace(manifest);
  const path = packetPath(manifest.id);
  const packet = {
    version: 1,
    nonce: randomUUID(),
    workspace: manifest.id,
    folder: manifest.folder,
    home: homeOf(manifest),
    stage: manifest.stage ?? null,
    places,
    writers: placesOf(manifest).writers,
    instructions: manifest.instructions ?? '',
    current: {
      path: places.current,
      exists: Boolean(places.current && existsSync(places.current)),
      hash: noteHash(places.current),
      tidiedAt: manifest.current?.tidiedAt ?? null,
      covers: manifest.current?.covers ?? null,
    },
    live: { artifacts: liveArtifacts(manifest), decisions: inForceDecisions(manifest), cards: openCards(tasks) },
    since, warnings, candidates, more, sources,
    inputs: reviewInputs(manifest, tasks),
    cutoff: { sessionsThrough: now, sessionVersions, artifactsThrough: now, commit: gitInfo.head },
  };
  writeJsonAtomic(path, { ...packet, revision: digest(packet) });
  return path;
}

// The caller's own space when it belongs to the workspace, else the first that is not the Board.
function tabSpace(manifest) {
  const terminal = process.env.HC_TERMINAL_ID;
  const own = terminal ? spaceOfTerminal(terminal) : null;
  if (own && manifest.spaces.includes(own)) return own;
  const space = manifest.spaces.find((id) => id !== manifest.board?.space) ?? manifest.spaces[0];
  if (!space) throw new HwsError(`${manifest.name} has no open space`);
  return space;
}

// The pane the pass opens beside. The panel names its own pane. A terminal in
// the workspace uses its own. Anything else has nothing to sit beside.
function anchorPane(manifest, pane) {
  if (pane) return { pane, direction: 'down' };
  const terminal = process.env.HC_TERMINAL_ID;
  if (!terminal || !manifest.spaces.includes(spaceOfTerminal(terminal))) return null;
  const own = findTerminal(listLive() ?? { spaces: [] }, terminal)?.pane;
  return own ? { pane: own, direction: 'right' } : null;
}

// A pane opens where its anchor does, so the shell moves to the workspace folder first.
function inFolder(folder, argv) {
  return ['sh', '-c', 'cd "$0" && exec "$@"', folder, ...argv];
}

function openPass(manifest, packet, pane) {
  const argv = agentArgv(agentModels().orchestrator);
  const task = `Use the herdr-workspaces:tidy skill. The packet is at ${packet}.`;
  const anchor = anchorPane(manifest, pane);
  if (anchor) return act('pane.split', { ...anchor, argv: inFolder(manifest.folder, [...argv, task]) });
  return keepingSelection(() => act('tab.new', { name: 'Tidy', space: tabSpace(manifest), folder: manifest.folder, argv, task }));
}

function openTidy(manifest, packet, pane) {
  const opened = openPass(manifest, packet, pane);
  updateManifest(manifest.id, (draft) => {
    draft.terminals.push({ terminal: opened.terminal, tabId: opened.tab ?? findTerminal(listLive() ?? { spaces: [] }, opened.terminal)?.tab?.id ?? null, sessionId: null, role: TIDY_ROLE });
    draft.tidy = { terminal: opened.terminal, startedAt: Date.now(), packet };
  });
  return opened.terminal;
}

// The agent already talking to the person runs the pass, so nothing is recorded
// and an abandoned pass leaves no state behind. `tidy apply` still checks the note.
function tidyHere(flags) {
  const terminal = process.env.HC_TERMINAL_ID;
  if (!terminal) throw new HwsError('--here needs a terminal in the workspace');
  const { id } = resolveWorkspace(flags);
  const packet = tidyLock(id, () => {
    const manifest = workspaceByRef(id);
    if (!isKept(manifest)) throw new HwsError(`${manifest.name} is a ${manifest.kind}, which has no current note`);
    const live = livePass(manifest);
    if (live && live.terminal !== terminal) throw new HwsError(`a tidy pass is running in ${live.terminal}, so finish it there or run hws tidy stop`);
    const reviewer = process.env.CODEX_THREAD_ID
      ? { tool: 'codex', id: process.env.CODEX_THREAD_ID }
      : { tool: 'claude', id: process.env.CLAUDE_CODE_SESSION_ID };
    return writePacket(manifest, reviewer);
  });
  return { data: { started: true, here: true, terminal, packet }, text: packet };
}

// A start lock apart from the manifest lock makes two clicks open one tab.
export function tidyStart(flags) {
  if (flags.here) return tidyHere(flags);
  const { id } = resolveWorkspace(flags);
  const result = tidyLock(id, () => {
    const manifest = workspaceByRef(id);
    if (!isKept(manifest)) throw new HwsError(`${manifest.name} is a ${manifest.kind}, which has no current note`);
    const live = livePass(manifest);
    const packet = writePacket(manifest);
    if (live) return { terminal: live.terminal, started: false, packet };
    return { terminal: openTidy(manifest, packet, flags.pane), started: true, packet };
  });
  if (!result.started) sendText(result.terminal, `${PACKET_CHANGED} ${result.packet}`);
  const text = result.started ? `started a tidy pass in ${result.terminal}` : `asked ${result.terminal} to read the packet again`;
  return { data: result, text };
}

function tidyLock(id, run) {
  return withLock(`tidy-${encodeURIComponent(id)}`, run);
}

// Proposal checks

const isText = (value) => typeof value === 'string';

function bad(field, rule) {
  return new UsageError(`proposal ${field} ${rule}`);
}

function requireArray(proposal, field) {
  if (!Array.isArray(proposal[field])) throw bad(field, 'must be an array');
  return proposal[field];
}

function checkDemotion(item, index) {
  const field = `demote[${index}]`;
  if (!item || typeof item !== 'object') throw bad(field, 'must be an object');
  if (!isText(item.path) || !item.path) throw bad(`${field}.path`, 'must be a path');
  if (!DESTINATIONS.includes(item.to)) throw bad(`${field}.to`, `must be ${DESTINATIONS.join(' or ')}`);
  if (item.reason !== undefined && !isText(item.reason)) throw bad(`${field}.reason`, 'must be text');
}

function checkStatusChange(item, index) {
  const field = `artifacts[${index}]`;
  if (!item || typeof item !== 'object') throw bad(field, 'must be an object');
  if (!isText(item.id) || !item.id) throw bad(`${field}.id`, 'must be an artifact id');
  assertStatus(item.status, `proposal ${field}.status`);
  if (item.supersedes !== undefined && item.supersedes !== null && !isText(item.supersedes)) throw bad(`${field}.supersedes`, 'must be an artifact id or null');
}

function checkProposal(proposal) {
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) throw new UsageError('the proposal must be a JSON object');
  if (proposal.version !== 1) throw bad('version', 'must be 1');
  for (const field of ['workspace', 'packet', 'summary', 'current']) {
    if (!isText(proposal[field])) throw bad(field, 'must be text');
  }
  if (!proposal.packet) throw bad('packet', 'must be the packet path');
  if (typeof proposal.revision !== 'string' || !proposal.revision) {
    throw bad('revision', 'is required. Start a fresh Tidy review and use its packet revision');
  }
  requireArray(proposal, 'demote').forEach(checkDemotion);
  requireArray(proposal, 'artifacts').forEach(checkStatusChange);
  requireArray(proposal, 'cards').forEach((id, index) => {
    if (!isText(id) || !id) throw bad(`cards[${index}]`, 'must be a card id');
  });
  if (proposal.decisions !== undefined) requireArray(proposal, 'decisions').forEach(checkDecisionShape);
  return proposal;
}

function readJson(path, what) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new HwsError(`cannot read the ${what} at ${path}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new UsageError(`the ${what} at ${path} is not JSON`);
  }
}

function readSkips(value) {
  const skips = splitList(value);
  for (const part of skips) {
    if (!PARTS.includes(part)) throw new UsageError(`--skip takes ${PARTS.join(', ')}, not ${part}`);
  }
  return new Set(skips);
}

function readPacket(proposal, manifest) {
  const path = packetPath(manifest.id);
  if (resolve(proposal.packet) !== path) throw new HwsError('Use the current workspace Tidy packet');
  const { revision, ...packet } = readJson(path, 'packet');
  if (revision !== proposal.revision || digest(packet) !== revision) {
    throw new HwsError('This Tidy proposal is stale. Review a fresh packet before applying.');
  }
  if (packet.workspace !== manifest.id) throw new HwsError(`the packet belongs to ${packet.workspace}, not ${manifest.id}`);
  if (!packet.current || typeof packet.current !== 'object' || !packet.cutoff || typeof packet.cutoff !== 'object') {
    throw new HwsError(`the packet at ${proposal.packet} has no current or cutoff`);
  }
  return packet;
}

// The proposal names its workspace, so W defaults to it.
function applyWorkspace(flags, proposal) {
  const manifest = workspaceByRef(flags.workspace || proposal.workspace);
  if (proposal.workspace !== manifest.id) throw new HwsError(`the proposal belongs to ${proposal.workspace}, not ${manifest.id}`);
  if (!isKept(manifest)) throw new HwsError(`${manifest.name} is a ${manifest.kind}, which has no current note`);
  return manifest;
}

// A pass works from the note it read. Any edit since then, or a moved place, sends it back to start.
function checkNote(manifest, packet) {
  const path = placeOf(manifest, 'current').path;
  if (path !== packet.current.path) throw new HwsError(`the current place moved from ${packet.current.path} to ${path}, so run hws tidy start again`);
  if (noteHash(path) !== (packet.current.hash ?? null)) {
    throw new HwsError(`the current note ${path} changed after the packet was written, so run hws tidy start again`);
  }
  return path;
}

// Never carry a reviewed note across changed evidence. Keep later work in
// the backlog via the original cutoff and exact session fingerprints.
function checkInputs(manifest, tasks, packet, proposal, demotions) {
  const stale = label => { throw new HwsError(`${label} changed after the packet was written, so run hws tidy start again`); };
  const current = reviewInputs(manifest, tasks);
  for (const [key, value] of Object.entries(current)) {
    if (packet.inputs[key] !== value) stale(key);
  }
  if (packet.sources || manifest.organizedFolders?.length) {
    const versions = report => digest(report?.sources.map(s => [s.path, s.version, s.scope, s.missing, s.affected]) ?? []);
    if (versions(packet.sources) !== versions(sourceReport(manifest))) stale('Sources');
  }
  for (const candidate of packet.candidates) {
    if (candidate.kind === 'file' && modifiedAt(candidate.path) !== candidate.modifiedAt) stale(candidate.path);
  }
  for (const { path } of demotions) {
    if (modifiedAt(path) > packet.cutoff.artifactsThrough) stale(path);
  }
  // Ongoing chats can keep moving during review. Only a direct citation
  // depends on its thread staying available at the reviewed version.
  const decisions = proposal.decisions ?? [];
  const text = [proposal.current, ...decisions.map(d => d.why)].join('\n');
  const cited = new Set([...text.matchAll(/\[session:([^\]\s]+)\]/g)].map(m => m[1]));
  for (const cite of decisions.flatMap(d => d.cites ?? [])) {
    if (cite.startsWith('session:')) cited.add(cite.slice('session:'.length));
  }
  if (cited.size) {
    const now = sessionEvidence(manifest).items;
    const versions = new Set(packet.cutoff.sessionVersions);
    for (const ref of cited) {
      const matches = now.filter(s => s.id === ref || (s.tool ?? 'claude') + ':' + s.id === ref);
      if (matches.length !== 1 || !versions.has(sessionVersion(matches[0]))) stale(`Session ${ref}`);
    }
  }
}

// Demotions

// Checks every demotion before anything moves. Returns each source and its destination role.
function planDemotions(manifest, demotions, notePath) {
  const historyPlace = placeOf(manifest, 'history');
  const places = ROLES.map((role) => placeOf(manifest, role)).filter(({ path }) => path);
  const foreign = places.filter(({ writer }) => isForeign(writer));
  const planned = [];
  for (const item of demotions) {
    const path = resolve(manifest.folder, item.path);
    if (!existsSync(path)) throw new HwsError(`cannot demote ${path}, which does not exist`);
    if (isInside(path, notePath)) throw new HwsError(`cannot demote ${path}, which is or holds the current note`);
    const roots = [manifest.folder, homeOf(manifest)];
    if (!roots.some((root) => isInside(root, path)) || roots.some((root) => realOf(path) === realOf(root))) throw new HwsError(`cannot demote ${path}, which is outside the workspace folder`);
    const owner = foreign.find((place) => isInside(place.path, path));
    if (owner) throw new HwsError(`cannot demote ${path}, which is under the ${owner.role} place that ${owner.writer} writes`);
    const holds = places.find((place) => isInside(path, place.path));
    if (holds) throw new HwsError(`cannot demote ${path}, which is or holds the ${holds.role} place`);
    const overlap = planned.find((other) => isInside(other.path, path) || isInside(path, other.path));
    if (overlap) throw new HwsError(`cannot demote both ${overlap.path} and ${path}, because one holds the other`);
    const to = item.to === 'history' && historyPlace.path ? 'history' : 'trash';
    if (to === 'history') {
      writablePlace(manifest, 'history');
      if (isInside(historyPlace.path, path)) throw new HwsError(`cannot demote ${path} to history, because it is already there`);
    }
    planned.push({ path, to });
  }
  return { planned, history: historyPlace.path };
}

function demote(planned, history) {
  moveToTrash(planned.filter((item) => item.to === 'trash').map((item) => item.path));
  return planned.map(({ path, to }) => {
    if (to === 'trash') return { path, to };
    const target = freeName(history, basename(path));
    moveDir(path, target);
    return { path, to: target };
  });
}

// Artifacts and cards

function planStatuses(manifest, changes) {
  for (const change of changes) {
    if (!manifest.artifacts.some((item) => item.id === change.id)) throw new HwsError(`no artifact ${change.id} in ${manifest.name}`);
    if (change.supersedes !== undefined) assertSupersedes(manifest, change.id, change.supersedes);
  }
  return changes.map(({ id, status, supersedes }) => (supersedes === undefined ? { id, status } : { id, status, supersedes }));
}

// Archived cards stay archived. A card that left Done since the packet sends the pass back.
function planCards(manifest, ids, items) {
  if (ids.length === 0) return [];
  for (const id of ids) {
    const card = items.find((item) => item.id === id);
    if (!card) throw new HwsError(`no card ${id} on ${manifest.name}'s task list`);
    if (card.column !== 'done') throw new HwsError(`card ${id} is in ${card.column}, not done`);
  }
  return [...new Set(ids)];
}

// The person accepted the proposal, so cards marked as theirs archive too.
function archiveCards(items, ids) {
  const updatedAt = Date.now();
  for (const card of items.filter(item => ids.includes(item.id) && !item.archived)) Object.assign(card, { archived: true, updatedAt });
  return ids;
}

function stamp(ms = Date.now()) {
  const date = new Date(ms);
  const pad = (value) => String(value).padStart(2, '0');
  return { day: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`, time: `${pad(date.getHours())}:${pad(date.getMinutes())}` };
}

// Keeps the note this pass replaces. Returns its path, or null with nothing to keep or nowhere to put it.
function snapshotNote(manifest, notePath) {
  const { path: history, writer } = placeOf(manifest, 'history');
  if (!history || isForeign(writer) || !existsSync(notePath)) return null;
  mkdirSync(history, { recursive: true });
  const target = freeName(history, `current-${stamp().day}.md`);
  writeTextAtomic(target, readFileSync(notePath, 'utf8'));
  return target;
}

function updateEntry({ summary, snapshot, decisions, demoted, artifacts, archived }) {
  const { day, time } = stamp();
  const lines = [`## ${day} ${time}`, '', summary.trim() || 'No summary.', ''];
  const details = [
    ...decisions.map(({ id, title, replaces }) => `Decided ${id}, ${title}${replaces.length ? `, replacing ${replaces.join(', ')}` : ''}`),
    ...artifacts.map(({ id, status }) => `Marked artifact ${id} ${status}`),
    ...demoted.map(({ path, to }) => `Moved ${basename(path)} to ${to === 'trash' ? 'the Trash' : 'history'}`),
    ...(archived.length ? [`Archived ${plural(archived.length, 'card')}`] : []),
    ...(snapshot ? [`Previous note saved as ${basename(snapshot)}`] : []),
  ];
  if (details.length) lines.push(...details.map((line) => `- ${line}`), '');
  return lines.join('\n');
}

// Newest first, so the log opens on what just happened.
function appendUpdate(manifest, entry) {
  const path = updatesPath(manifest);
  if (!path) return null;
  const old = existsSync(path) ? readFileSync(path, 'utf8') : UPDATES_TITLE;
  writeTextAtomic(path, `${UPDATES_TITLE}${entry}\n${old.startsWith(UPDATES_TITLE) ? old.slice(UPDATES_TITLE.length) : old}`.replace(/\n+$/, '\n'));
  return path;
}

function applyText({ wrote, decisions, demoted, artifacts, archived }) {
  const parts = [];
  if (wrote) parts.push(`wrote ${wrote}`);
  if (decisions.length) parts.push(`logged ${plural(decisions.length, 'decision')}`);
  if (demoted.length) parts.push(`demoted ${plural(demoted.length, 'file')}`);
  if (artifacts.length) parts.push(`changed ${plural(artifacts.length, 'artifact')}`);
  if (archived.length) parts.push(`archived ${plural(archived.length, 'card')}`);
  return ['applied the tidy pass', ...parts].join(', ');
}

// Every check runs before the first write. The manifest stamp comes last, so a
// failed write leaves the pass open to retry.
export function tidyApply(flags) {
  const file = resolve(requireFlag(flags, 'file'));
  const skipped = readSkips(flags.skip);
  const proposal = checkProposal(readJson(file, 'proposal'));
  const { id } = applyWorkspace(flags, proposal);
  let result;
  tidyLock(id, () => {
    updateManifest(id, manifest => {
      const packet = readPacket(proposal, manifest);
      updateTodos(id, ({ items }) => {
        const notePath = checkNote(manifest, packet);
        const writeCurrent = !skipped.has('current');
        if (writeCurrent) writablePlace(manifest, 'current');
        const demotions = skipped.has('demote') ? { planned: [] } : planDemotions(manifest, proposal.demote, notePath);
        const statuses = skipped.has('artifacts') ? [] : planStatuses(manifest, proposal.artifacts);
        const cards = skipped.has('cards') ? [] : planCards(manifest, proposal.cards, items);
        const newDecisions = skipped.has('decisions') ? [] : planDecisions(manifest, proposal.decisions ?? []);
        checkInputs(manifest, items, packet, proposal, demotions.planned);
        // A local editor can write while the evidence scan is running.
        checkNote(manifest, packet);

        const snapshot = writeCurrent ? snapshotNote(manifest, notePath) : null;
        if (writeCurrent) writeTextAtomic(notePath, proposal.current.endsWith('\n') ? proposal.current : `${proposal.current}\n`);
        const decisions = recordDecisions(manifest, newDecisions);
        const demoted = demote(demotions.planned, demotions.history);
        const archived = archiveCards(items, cards);
        const updates = appendUpdate(manifest, updateEntry({ summary: proposal.summary, snapshot, decisions, demoted, artifacts: statuses, archived }));
        for (const change of statuses) Object.assign(manifest.artifacts.find(item => item.id === change.id), change);
        if (writeCurrent) manifest.current = { tidiedAt: Date.now(), covers: packet.cutoff };
        delete manifest.tidy;
        result = { wrote: writeCurrent ? notePath : null, snapshot, updates, decisions, demoted, artifacts: statuses, archived, skipped: PARTS.filter(part => skipped.has(part)) };
        return archived.length ? archived : null;
      });
    });
    consumePacket(id);
  });
  return { data: result, text: applyText(result) };
}

// Even a pass with unchanged text and no other edits may be applied only once.
function consumePacket(id) {
  const path = packetPath(id);
  if (!existsSync(path)) return;
  const packet = readJson(path, 'packet');
  if (packet.revision) writeJsonAtomic(path, { ...packet, revision: null });
}

// The record clears before the terminal ends, because the tidy agent may run this from that terminal.
export function tidyStop(flags) {
  const { id } = resolveWorkspace(flags);
  const tidy = tidyLock(id, () => {
    const recorded = workspaceByRef(id).tidy ?? null;
    consumePacket(id);
    if (recorded) updateManifest(id, (draft) => delete draft.tidy);
    return recorded;
  });
  if (!tidy) return { data: { stopped: false, terminal: null }, text: 'no tidy pass is running' };
  const { terminal } = tidy;
  if (isTerminalAlive(terminal) && !killTerminal(terminal) && isTerminalAlive(terminal)) throw new HwsError(`could not end the tidy pass in ${terminal}`);
  return { data: { stopped: true, terminal }, text: `ended the tidy pass in ${terminal}` };
}
