import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { basename, dirname, extname, join, resolve } from 'node:path';

import { ANSWERS_ROLE, FEEDBACK_ROLE, artifactOfFile, findArtifact, findArtifactWhere, linkFor, moveBundle, moveDir, projectRootFor, readScene, realOf } from '../artifacts.js';
import { surfaceRecipient, sameRecipient } from '../agent-session.js';
import { HwsError, UsageError } from '../errors.js';
import {
  act,
  chatPaneOf,
  closePaneThenFocus,
  findTerminal,
  focusPane,
  focusTerminal,
  isTerminalAlive,
  killTerminal,
  listLive,
  requireLive,
  runDetached,
  sendText,
  terminalInfo,
  windowStatus,
} from '../herdr.js';
import { TIDY_ROLE, ensureStandaloneManifest, listManifests, manifestOfSpace, updateManifest } from '../manifest.js';
import { HOST_SCRIPT, STANDALONE, SURFACE_CLI, roundTripDir, slug, socketPath, stateRoot, surfaceDataDir, workspaceDir } from '../paths.js';
import { isForeign, isKept, placeOf, writablePlace } from '../places.js';
import { recentDays } from '../settings.js';
import { callingTerminal, locateTerminal, requireCallingTerminal, requireFlag, spaceOfTerminal, workspaceByRef } from '../resolve.js';
import { hasDraftWork, isWindowOpen } from '../surface-windows.js';
import { moveToTrash } from '../trash.js';
import { saveBaseline } from './review-changes.js';
import { isOutlinePath } from './outline.js';

const SURFACE_TYPES = ['board', 'note', 'page'];

// The limit for one argument on Linux, and well inside the 1 MiB macOS total.
export const MAX_SEND_BYTES = 128 * 1024;
const RAISE_MS = 3000;

// A host ends soon after its pane or window closes. A stuck one is killed.
const STOP_WAIT_MS = 3000;
const KILL_WAIT_MS = 2000;
const POLL_MS = 100;
const POP_PLACES = ['window', 'pane'];

export function newId(prefix) {
  return prefix + randomBytes(3).toString('hex');
}

const isUrl = (file) => /^[a-z][a-z0-9+.-]*:\/\//i.test(file);

// A note or page opens a file that is already written. A window on a missing file shows only an error.
function resolveFile(file) {
  if (!file) return '';
  if (isUrl(file)) return file;
  const path = resolve(file);
  if (!existsSync(path)) throw new HwsError(`no file at ${path}. Write it first, then open it`);
  return path;
}

// A glued surface splits beside its terminal. A flipped agent has no pane and is
// missing from the listing, so its labels name the chat pane and space to split beside.
function gluedPlacement(live, terminal) {
  const found = findTerminal(live, terminal);
  if (found) return { workspace: manifestOfSpace(found.space.id), pane: found.pane, space: found.space.id, tab: found.tab.id };
  const labels = terminalInfo(terminal)?.labels ?? {};
  const chatPane = labels['herdr.chat'];
  if (!chatPane) throw new HwsError(`terminal ${terminal} is not in the Herdr window`);
  const space = spaceOfTerminal(terminal, labels);
  if (!space) throw new HwsError(`Herdr cannot place flipped terminal ${terminal} in a space, so pass --beside-pane and --space`);
  return { workspace: manifestOfSpace(space), pane: chatPane, space, tab: labels['herdr.tab'] || locateTerminal(terminal).tabId };
}

// The caller names the chat pane and space itself, as a mod that already knows them does.
function flippedPlacement(terminal, chatPane, space) {
  const labels = terminalInfo(terminal)?.labels ?? {};
  if (labels['herdr.chat'] !== chatPane) {
    throw new HwsError(`terminal ${terminal} is not flipped to chat pane ${chatPane}`);
  }
  return { workspace: manifestOfSpace(space), pane: chatPane, space, tab: labels['herdr.tab'] || locateTerminal(terminal).tabId };
}

// A standalone surface opens a tab in the selected space.
function standalonePlacement() {
  const { space, tab, pane } = windowStatus() ?? {};
  return { workspace: space ? manifestOfSpace(space) : null, space, tab, pane };
}

function placementFor(live, terminal, flags) {
  if (!terminal) return standalonePlacement();
  if (flags['beside-pane']) return flippedPlacement(terminal, flags['beside-pane'], flags.space);
  return gluedPlacement(live, terminal);
}

export function opensInWindow(flags) {
  if (flags.window && flags['in-pane']) throw new UsageError('use --window or --in-pane, not both');
  return !flags['in-pane'];
}

function assertBesideFlags(flags) {
  if (Boolean(flags['beside-pane']) !== Boolean(flags.space)) {
    throw new UsageError('use --beside-pane and --space together');
  }
  if (flags['beside-pane'] && flags.standalone) throw new UsageError('use --beside-pane or --standalone, not both');
}

const AGENT_NAMES = { 'claude-code': 'Claude Code', codex: 'Codex', pi: 'Pi' };

// Two agents in one tab can look alike, so the label ends with the terminal's address.
function ownerLabel(found, terminal) {
  const tab = /^\d+$/.test(found.tab.name ?? '') ? `tab ${found.tab.name}` : found.tab.name;
  const program = AGENT_NAMES[found.record.app] ?? found.record.name ?? found.record.app;
  return [found.space.name, tab, program, terminal].filter(Boolean).join(' · ');
}

// A flipped agent may only have a recorded tab and a chat pane.
export function windowOwnerLabel(live, terminal, placement) {
  const found = findTerminal(live, terminal);
  if (found) return ownerLabel(found, terminal);
  const space = live.spaces.find((item) => item.id === placement.space || item.tabs?.some((tab) => tab.id === placement.tab));
  const tab = space?.tabs?.find((item) => item.id === placement.tab);
  return [space?.name, tab?.name || placement.tab, terminal].filter(Boolean).join(' · ');
}

function ownerTerminal(flags) {
  if (flags.terminal && flags.standalone) throw new UsageError('use --terminal or --standalone, not both');
  if (flags.standalone) return null;
  const terminal = callingTerminal(flags);
  if (!terminal) throw new UsageError('pass --terminal or --standalone');
  return terminal;
}

// The title names the pane in Herdr's header, so it is one line and never blank.
function surfaceTitle(given, file, type) {
  const line = (given ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  return line || (file ? basename(file) : type);
}

// One file opens as one surface per workspace, so its draft is there when it reopens.
// A terminal's questions open as one surface too, so a new round finds the answers held.
// A reopened sketch keys on its artifact, so a moved bundle still finds its surface.
function surfaceKey({ type, file, terminal, reopens }) {
  if (type === 'questions') return `questions ${terminal}`;
  if (type !== 'board') return file;
  if (reopens) return `board ${reopens}`;
  return file ? `board ${file}` : '';
}

function surfaceIdFor(workspace, surface) {
  const key = surfaceKey(surface);
  if (!key || isUrl(key)) return newId('s');
  return `s${createHash('sha256').update(`${workspace.id}\n${key}`).digest('hex').slice(0, 8)}`;
}

const DRAFT_ENTRIES = ['drafts', 'boards'];

// A sketch's drafts folder carries its title, because its source is always board.excalidraw.
const draftName = ({ type, file, title }) => (file && type !== 'board' ? basename(file) : title);

function draftsPlace(workspace) {
  if (!isKept(workspace)) return null;
  const { path, writer } = placeOf(workspace, 'scratch');
  return path && !isForeign(writer) ? join(path, 'drafts') : null;
}

// Clears folders left empty by delivered drafts. A surface still recorded keeps its own.
function sweepEmptyDrafts(place, workspace) {
  if (!existsSync(place)) return;
  for (const name of readdirSync(place)) {
    if (workspace.surfaces.some((surface) => name.endsWith(`-${surface.id}`))) continue;
    const folder = join(place, name);
    try {
      for (const entry of DRAFT_ENTRIES) if (existsSync(join(folder, entry))) rmdirSync(join(folder, entry));
      rmdirSync(folder);
    } catch {
      // Something is still in there, so it stays.
    }
  }
}

// The renderer writes unsent work to its data folder, beside its browser cache.
// Those two folders are links into the workspace, so the work is kept with it.
function linkDrafts(workspace, surfaceId, dataDir, name) {
  const place = draftsPlace(workspace);
  if (!place) return;
  sweepEmptyDrafts(place, workspace);
  const home = join(place, `${slug(name)}-${surfaceId}`);
  for (const entry of DRAFT_ENTRIES) {
    const link = join(dataDir, entry);
    const found = lstatSync(link, { throwIfNoEntry: false });
    if (found && !found.isSymbolicLink()) continue;
    if (found) unlinkSync(link);
    mkdirSync(join(home, entry), { recursive: true });
    symlinkSync(join(home, entry), link);
  }
}

// The workspace folder that holds a surface's linked drafts, or null.
function linkedDraftHome(dataDir) {
  const link = join(dataDir, DRAFT_ENTRIES[0]);
  return lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() && existsSync(link) ? dirname(realpathSync(link)) : null;
}

// The listed terminal that shows a pane, or null when the pane is closed.
function paneTerminal(live, pane) {
  if (!pane) return null;
  for (const space of live.spaces) {
    for (const tab of space.tabs ?? []) {
      const found = (tab.terminals ?? []).find((record) => record.pane === pane);
      if (found) return found.terminal;
    }
  }
  return null;
}

export const paneIsOpen = (live, pane) => paneTerminal(live, pane) !== null;

// The folder the host's stand-in session works in for a page or note on a local file.
// Empty for anything else, so the host keeps its work folder.
function sessionFolderOf(workspace, { type, file }) {
  if (!file || isUrl(file) || type === 'board' || type === 'questions') return '';
  return projectRootFor(workspace.folder, file);
}

// Every write of a record shows or moves the surface, which holds it again, so it no longer expires.
const held = ({ expiresAt: _gone, ...surface }) => surface;

// Records the session folder on a surface, so `hws surface cli` can pass it on.
function withSessionFolder(workspace, surface) {
  const { sessionFolder: _old, ...rest } = surface;
  const sessionFolder = sessionFolderOf(workspace, surface);
  return sessionFolder ? { ...rest, sessionFolder } : rest;
}

// `owner` is set only for a surface in its own window. A sketch's drawing arrives as a seed, never as a file.
function hostArgv({ workspace, id, type, title, terminal, file, owner, saved }) {
  const environment = {
    HWS_HOME: stateRoot(),
    HWS_SURFACE_ID: id,
    HWS_WORKSPACE_ID: workspace.id,
    HWS_WORKSPACE_NAME: workspace.id === STANDALONE ? '' : workspace.name,
    HWS_TERMINAL: terminal ?? '',
    HWS_SURFACE_TYPE: type,
    HWS_SURFACE_TITLE: title,
    HWS_SURFACE_FILE: type === 'board' ? '' : file,
    HWS_FOLDER: workspace.folder,
    HWS_SESSION_FOLDER: sessionFolderOf(workspace, { type, file }),
    HWS_SURFACE_SAVED: saved ? '1' : '',
    HWS_RECENT_DAYS: String(recentDays()),
    COMPANION_SOCKET: socketPath(id),
    COMPANION_DATA_DIR: surfaceDataDir(workspace.id, id),
    ...(owner === undefined ? {} : { HWS_SURFACE_WINDOW: '1', HWS_SURFACE_OWNER: owner }),
  };
  return ['env', ...Object.entries(environment).map(([key, value]) => `${key}=${value}`), HOST_SCRIPT];
}

function assertSurfaceType(type) {
  if (!SURFACE_TYPES.includes(type)) throw new UsageError('--type must be board, note or page');
}

export function surfaceOpen(flags) {
  assertSurfaceType(flags.type);
  if (flags.artifact !== undefined && flags.type !== 'board') throw new UsageError('--artifact reopens a sketch, so use it with --type board');
  return openSurface(flags);
}

// A Done bundle keeps its drawing here, and its pinned comments and notes beside it.
const BUNDLE_SCENE = 'board.excalidraw';
const SEED_DIR = 'seed';
const SEED_EXTRAS = ['comments.json', 'comments.md', 'notes.md'];

// The board artifact in an open workspace whose bundle holds this drawing, or null.
function boardArtifactOfFile(file) {
  if (basename(file) !== BUNDLE_SCENE) return null;
  const real = realOf(file);
  return findArtifactWhere((item) => item.type === 'board' && item.path && realOf(join(item.path, BUNDLE_SCENE)) === real, { open: true });
}

// The newest sketch down A's `supersedes` chain that is not itself superseded, or null.
function newestVersion(manifest, artifact) {
  const seen = new Set([artifact.id]);
  const versions = [];
  let front = [artifact.id];
  while (front.length > 0) {
    const next = manifest.artifacts.filter((item) => item.type === 'board' && front.includes(item.supersedes) && !seen.has(item.id));
    for (const item of next) seen.add(item.id);
    versions.push(...next.filter((item) => item.status !== 'superseded'));
    front = next.map((item) => item.id);
  }
  return versions.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0] ?? null;
}

// A superseded sketch opens its newest version, so a second Done never forks its history.
function artifactSource({ manifest, artifact: named }) {
  if (named.type !== 'board') throw new HwsError(`artifact ${named.id} is a ${named.type}, and only a sketch reopens on a board`);
  if (manifest.archived) throw new HwsError(`${manifest.name} is archived, so restore it first`);
  const newest = named.status === 'superseded' ? newestVersion(manifest, named) : null;
  const artifact = newest ?? named;
  const file = join(artifact.path, BUNDLE_SCENE);
  if (!existsSync(file)) throw new HwsError(`sketch ${artifact.id} has no drawing to reopen`);
  readScene(file);
  return { file: realOf(file), manifest, artifact, title: artifact.title, ...(newest ? { newestOf: named.id } : {}) };
}

// Names the version a superseded sketch opened in place of the one asked for.
function withNewestNote(result, source) {
  if (!source?.newestOf) return result;
  const note = `${source.newestOf} is superseded, so this opens its newest version ${source.artifact.id}`;
  return { data: { ...result.data, newestOf: source.newestOf }, text: `${note}\n${result.text}` };
}

// What a board opens on: a sketch artifact, a file inside one, or a plain `.excalidraw` file. Null for a blank board.
function boardSource(flags) {
  if (flags.type !== 'board') return null;
  if (flags.file !== undefined && flags.artifact !== undefined) throw new UsageError('use --file or --artifact, not both');
  if (flags.artifact !== undefined) return artifactSource(findArtifact(flags.artifact, { open: true }));
  if (!flags.file) return null;
  const file = resolve(flags.file);
  if (extname(file).toLowerCase() !== '.excalidraw') throw new HwsError(`a sketch opens an .excalidraw file, so it cannot open ${basename(file)}`);
  if (!existsSync(file)) throw new HwsError(`no file at ${file}`);
  const bundled = boardArtifactOfFile(file);
  if (bundled) return artifactSource(bundled);
  readScene(file);
  return { file: realOf(file), manifest: null, artifact: null, title: basename(file, extname(file)) };
}

// Copies the drawing into the data folder, where the host loads it once. The source is only read.
function seedBoard(dataDir, source) {
  const seed = join(dataDir, SEED_DIR);
  rmSync(seed, { recursive: true, force: true });
  mkdirSync(seed, { recursive: true });
  copyFileSync(source.file, join(seed, BUNDLE_SCENE));
  if (!source.artifact) return;
  for (const name of SEED_EXTRAS) {
    const extra = join(source.artifact.path, name);
    if (existsSync(extra)) copyFileSync(extra, join(seed, name));
  }
}

// `prepare` writes into the data folder before the host starts. `hws ask` puts its round there.
export async function openSurface(flags, { prepare, requireAgent = false } = {}) {
  assertBesideFlags(flags);
  const windowed = opensInWindow(flags);
  const terminal = ownerTerminal(flags);
  if (terminal?.includes('/')) throw new HwsError(`surfaces run on this computer, and ${terminal} is on another machine`);
  const source = boardSource(flags);
  return withNewestNote(await openOn(flags, { windowed, terminal, source, prepare, requireAgent }), source);
}

async function openOn(flags, { windowed, terminal, source, prepare, requireAgent }) {
  const live = requireLive();

  // A reopened sketch belongs to the workspace that holds its artifact.
  const placement = placementFor(live, terminal, flags);
  const recipient = terminal ? surfaceRecipient(terminal) : null;
  const beside = Boolean(terminal);
  if (terminal && !recipient) {
    if (requireAgent) throw new HwsError(`No active agent could be verified in ${terminal}. Start an agent and try again.`);
    terminal = null;
  }
  const workspace = source?.manifest ?? placement.workspace ?? ensureStandaloneManifest();
  const file = flags.type === 'questions' ? '' : flags.type === 'board' ? (source?.file ?? '') : resolveFile(flags.file);
  const reopens = source?.artifact?.id;

  // Done moves a sketch surface's `reopens` to the new version, so the surface is found by it too.
  const following = reopens ? workspace.surfaces.find((item) => item.type === 'board' && item.reopens === reopens) : null;
  const surfaceId = following?.id ?? surfaceIdFor(workspace, { type: flags.type, file, terminal, reopens });

  // A file's surface shows again where it already is, whatever the flags say.
  const already = workspace.surfaces.find((surface) => surface.id === surfaceId);
  if ((already?.pane && paneIsOpen(live, already.pane)) || (already?.host && isWindowOpen(already))) {
    const place = already.pane ? 'pane' : 'window';
    const name = file ? basename(file) : already.title;
    if (already.terminal !== terminal || (terminal && !sameRecipient(already.recipient, recipient))) {
      const destination = !already.terminal ? 'has no agent attached' : already.terminal === terminal
        ? `belongs to an earlier session in ${terminal}` : `belongs to ${already.terminal}`;
      const warning = `${name} is already open in a ${place} that ${destination}, so its comments will not arrive here. Close that ${place} and reopen the file to change the recipient.`;
      return { data: { ...already, workspace: workspace.id, focused: false, warning }, text: warning };
    }
    const data = { ...already, workspace: workspace.id, focused: true };
    if (already.pane) act('pane.focus', { pane: already.pane });
    else data.raised = await raiseWindow(already);
    if (already.type !== flags.type) {
      const current = already.type === 'note' ? 'a note' : 'a review';
      const wanted = flags.type === 'note' ? 'Note' : 'Review';
      throw new HwsError(`${name} is open as ${current}. Choose Switch to ${wanted} in that ${place}, or close it and try again.`);
    }
    return { data, text: `showed ${surfaceId}` };
  }

  const title = surfaceTitle(flags.title ?? source?.title, flags.type === 'board' ? '' : file, flags.type);
  const socket = socketPath(surfaceId);
  const dataDir = surfaceDataDir(workspace.id, surfaceId);
  mkdirSync(dataDir, { recursive: true });

  // Questions leave no drafts, so they get no folder in the workspace.
  if (flags.type !== 'questions') linkDrafts(workspace, surfaceId, dataDir, draftName({ type: flags.type, file, title }));

  // A draft left from an earlier opening keeps its edits. Otherwise the board starts from the source.
  if (source && !(already && hasDraftWork(workspace.id, surfaceId))) seedBoard(dataDir, source);
  prepare?.(dataDir);

  const owner = windowed ? (terminal ? windowOwnerLabel(live, terminal, placement) : '') : undefined;
  const origin = {
    ...(recipient ? { recipient } : {}),
    ...(placement.space ? { spaceId: placement.space } : {}),
    ...(placement.tab ? { tabId: placement.tab } : {}),
    ...(!terminal && placement.tab && placement.pane ? { originPane: placement.pane } : {}),
  };
  const saved = Boolean(already?.saved);
  const argv = hostArgv({ workspace, id: surfaceId, type: flags.type, title, terminal, file, owner, saved });

  // Save outlives a reopening. Expiry does not, because the surface is held again.
  const fileFields = { ...origin, ...(file ? { file } : {}), ...(reopens ? { reopens } : {}), ...(saved ? { saved } : {}) };

  if (windowed) {
    const host = runDetached(argv, workspace.folder);
    const surface = replaceSurface(workspace.id, { id: surfaceId, type: flags.type, title, terminal, pane: null, host, socket, pid: terminalInfo(host)?.pid ?? null, ...fileFields });
    return { data: { ...surface, workspace: workspace.id, hostTerminal: host }, text: `opened ${flags.type} ${surfaceId}` };
  }

  const opened = beside
    ? act('pane.split', { direction: 'right', pane: placement.pane, argv })
    : act('tab.new', { name: title, space: placement.space, folder: workspace.folder, argv });
  const pane = opened.pane ?? findTerminal(listLive() ?? { spaces: [] }, opened.terminal)?.pane ?? null;
  const pid = terminalInfo(opened.terminal)?.pid ?? null;

  const surface = replaceSurface(workspace.id, { id: surfaceId, type: flags.type, title, terminal, pane, socket, pid, ...fileFields });
  const data = { ...surface, workspace: workspace.id, hostTerminal: opened.terminal };
  return { data, text: `opened ${flags.type} ${surfaceId}` };
}

// A reopened surface replaces its old record and moves to the end of the list. Returns the stored record.
function replaceSurface(workspaceId, surface) {
  let stored;
  updateManifest(workspaceId, (draft) => {
    stored = withSessionFolder(draft, held(surface));
    draft.surfaces = draft.surfaces.filter((item) => item.id !== surface.id);
    draft.surfaces.push(stored);
  });
  return stored;
}

// Rewrites a record where it stands. A prune may drop a record whose host just ended, so it comes back.
function rewriteSurface(workspaceId, surface) {
  updateManifest(workspaceId, (draft) => {
    const stored = withSessionFolder(draft, held(surface));
    const at = draft.surfaces.findIndex((item) => item.id === surface.id);
    if (at === -1) draft.surfaces.push(stored);
    else draft.surfaces[at] = stored;
  });
}

function findSurface(surfaceId) {
  for (const manifest of listManifests({ includeStandalone: true })) {
    const surface = manifest.surfaces.find((item) => item.id === surfaceId);
    if (surface) return { manifest, surface };
  }
  throw new HwsError(`no surface ${surfaceId}`);
}

// Markdown notes and reviews share an editor. After a flush, change only how
// Done files the work. Never replace the draft, host or recipient.
export function surfaceMode(flags) {
  const id = requireFlag(flags, 'id');
  const type = requireFlag(flags, 'to');
  if (!['note', 'page'].includes(type)) throw new UsageError('--to must be note or page');
  const { manifest } = findSurface(id);
  updateManifest(manifest.id, (draft) => {
    const record = draft.surfaces.find((item) => item.id === id);
    if (!record || !['note', 'page'].includes(record.type) || !record.file ||
        isUrl(record.file) || !/\.(md|markdown|mdx)$/i.test(record.file)) {
      throw new HwsError('Only Markdown files can switch between Note and Review.');
    }
    record.type = type;
  });
  return { data: { id, type }, text: `Switched to ${type === 'page' ? 'Review' : 'Note'}.` };
}

export function assertBundle(bundle) {
  if (!existsSync(bundle) || !statSync(bundle).isDirectory()) throw new HwsError(`no bundle folder at ${bundle}`);
  if (!existsSync(join(bundle, 'prompt.md'))) throw new HwsError(`no prompt.md in ${bundle}`);
}

// Very long text exceeds the argument limit, so the link goes in its place.
export function promptToSend(promptPath) {
  const text = readFileSync(promptPath, 'utf8');
  return Buffer.byteLength(text) > MAX_SEND_BYTES ? linkFor(promptPath) : text;
}

// A review belongs to a pass when a tidy terminal opened it or it shows a file
// from the pass's folder, which covers a pass run in the person's own session.
function isTidyReview(manifest, { terminal, file }) {
  if (manifest.terminals.some((item) => item.terminal === terminal && item.role === TIDY_ROLE)) return true;
  return Boolean(file) && dirname(resolve(file)) === join(workspaceDir(manifest.id), 'tidy');
}

// A page that shows a file is a round of feedback on it. The round names the file and
// the artifact that tracks it, so the panel files it under that artifact.
function feedbackFields(manifest, surface) {
  if (surface.type !== 'page' || !surface.file || isUrl(surface.file)) return null;
  const file = realOf(surface.file);
  return { role: FEEDBACK_ROLE, title: `Feedback on ${surface.title}`, file, reviewOf: artifactOfFile(manifest, file)?.id ?? null };
}

// Where a bundle lives. A kept workspace's folders are for people to read, so kept bundles
// carry their titles there, and round-trips stay under the state root.
export function bundleDir(manifest, { type, title }, artifactId, { transient }) {
  if (!isKept(manifest)) return join(writablePlace(manifest, 'artifacts'), artifactId);
  if (transient) return join(roundTripDir(manifest.id), artifactId);
  return join(writablePlace(manifest, type === 'note' ? 'notes' : 'artifacts'), `${slug(title)}-${artifactId}`);
}

// A saved surface files kept work. Any other surface files a round-trip. The surface's record stays.
// A reopened sketch's bundle replaces the one it reopened, and a second press replaces the first.
export function archiveBundle({ manifest, surface }, bundle) {
  const artifactId = newId('a');
  const transient = !surface.saved;
  const artifactDir = bundleDir(manifest, surface, artifactId, { transient });
  const prompt = moveBundle(bundle, artifactDir);
  const review = surface.type === 'questions' ? { role: ANSWERS_ROLE } : isTidyReview(manifest, surface) ? { role: TIDY_ROLE } : feedbackFields(manifest, surface);
  const artifact = {
    id: artifactId,
    type: surface.type,
    title: surface.title,
    path: artifactDir,
    prompt,
    fromTerminal: surface.terminal,
    createdAt: Date.now(),
    status: 'current',
    ...(transient ? { transient } : {}),
    ...review,
    ...(surface.saved ? saveBaseline(review, artifactDir) : {}),
  };
  updateManifest(manifest.id, (draft) => {
    pushArtifact(draft, artifact, surface.reopens);
    const record = draft.surfaces.find((item) => item.id === surface.id);
    if (record?.reopens) record.reopens = artifactId;
  });
  return artifact;
}

// Adds an artifact to a manifest draft. A sketch's new version supersedes the artifact it reopened.
export function pushArtifact(draft, artifact, reopens) {
  if (reopens) {
    const old = draft.artifacts.find((item) => item.id === reopens);
    artifact.supersedes = old ? old.id : null;
    if (old) old.status = 'superseded';
  }
  draft.artifacts.push(artifact);
}

export function dropSurface(manifest, surface) {
  updateManifest(manifest.id, (draft) => {
    draft.surfaces = draft.surfaces.filter((item) => item.id !== surface.id);
  });
}

const quoted = (path) => (/[\s"'$`\\]/.test(path) ? `'${path.replaceAll("'", `'\\''`)}'` : path);

// Tells the agent how to hand the page back, in the prompt it is about to read.
// An outline's view reloads as the agent changes it, so it needs no second look.
function askForAnotherLook(artifact) {
  if (artifact.role !== FEEDBACK_ROLE || isOutlinePath(artifact.file)) return;
  appendFileSync(artifact.prompt, `\n\nIf you change the page, run \`hws review ${quoted(artifact.file)}\` afterwards so the person can look again.\n`);
}

function logDelivery(surface, reason) {
  appendFileSync(join(stateRoot(), 'delivery.log'), `${new Date().toISOString()} ${surface.id} ${reason}\n`);
}

// The text has been delivered, so a failure here only leaves the focus where it was.
function focusAfterDone(surface) {
  try {
    focusTerminal(surface.terminal);
  } catch (error) {
    logDelivery(surface, error.message);
  }
}

export function surfaceFocus(flags) {
  const { surface } = findSurface(requireFlag(flags, 'id'));
  if (!surface.terminal || !isTerminalAlive(surface.terminal)) throw new HwsError('that terminal has ended');
  focusTerminal(surface.terminal);
  return { data: { focused: surface.terminal }, text: `focused ${surface.terminal}` };
}

function findWindow(surfaceId) {
  const found = findSurface(surfaceId);
  if (!found.surface.host) throw new HwsError(`surface ${surfaceId} has no window of its own`);
  return found;
}

// A short-lived handshake for the layout mod. No placement or delivery changes.
export function surfaceDock(flags) {
  const { manifest, surface } = findWindow(requireFlag(flags, 'id'));
  const terminal = requireFlag(flags, 'terminal');
  if (terminal !== surface.terminal || !sameRecipient(surface.recipient, surfaceRecipient(terminal))) {
    throw new HwsError('Cannot verify the original agent for this window.');
  }
  if (!isWindowOpen(surface)) throw new HwsError('Resume this window before docking it.');
  const path = join(surfaceDataDir(manifest.id, surface.id), 'dock.json');
  let expected, host;
  try {
    expected = readFileSync(path, 'utf8');
    host = JSON.parse(expected);
  } catch { /* An older host cannot dock. */ }
  if (host?.state !== 'ready' || !/^[a-f0-9]{32}$/.test(host.token) || host.terminal !== terminal || host.id !== surface.id) {
    throw new HwsError('This window is not ready to dock. Close and resume it with the updated Surfaces app.');
  }
  return { data: { path, expected, pid: surface.recipient.pid, host: surface.host } };
}

// Terminal liveness, asked once per terminal for one listing or prune. Covers owners and window hosts.
export function liveCheck() {
  const known = new Map();
  return (terminal) => {
    if (!terminal) return false;
    if (!known.has(terminal)) known.set(terminal, isTerminalAlive(terminal));
    return known.get(terminal);
  };
}

const lifeFields = (surface) => ({ saved: Boolean(surface.saved), expiresAt: surface.expiresAt ?? null });

// Prune writes expiresAt only on a surface with work, so it answers without reading the data folder.
const holdsWork = (manifest, surface) => surface.saved || Boolean(surface.expiresAt) || hasDraftWork(manifest.id, surface.id);

// Lists every window and draft, oldest first. A closed window with no work, no Save and no live owner is left out.
export function surfaceList() {
  const live = liveCheck();
  const windows = listManifests({ includeStandalone: true }).flatMap((manifest) =>
    manifest.surfaces
      .filter((surface) => surface.host && (live(surface.host) || holdsWork(manifest, surface) || live(surface.terminal)))
      .map((surface) => ({
        id: surface.id,
        type: surface.type,
        title: surface.title,
        terminal: surface.terminal,
        tabId: surface.tabId ?? null,
        workspace: manifest.id,
        open: live(surface.host),
        ...lifeFields(surface),
      })),
  );
  return { data: windows, text: windows.map((item) => `${item.id} ${item.open ? 'open' : 'draft'} ${item.title}`).join('\n') };
}

// Work that belongs to no workspace: surfaces still open or holding a draft, then saved artifacts.
// Each list is newest first.
export function unfiledList() {
  const manifest = listManifests({ includeStandalone: true }).find((item) => item.id === STANDALONE);
  if (!manifest) return { data: { surfaces: [], artifacts: [] }, text: 'nothing unfiled' };
  const live = listLive() ?? { spaces: [] };
  const alive = liveCheck();
  const stateOf = (surface) => {
    if (!surface.host) return paneIsOpen(live, surface.pane) ? 'pane' : null;
    if (alive(surface.host)) return 'open';
    return holdsWork(manifest, surface) || alive(surface.terminal) ? 'draft' : null;
  };
  const surfaces = manifest.surfaces
    .map((surface) => ({ id: surface.id, type: surface.type, title: surface.title, file: surface.file ?? null, state: stateOf(surface), ...lifeFields(surface) }))
    .filter((surface) => surface.state)
    .reverse();
  const artifacts = manifest.artifacts
    .map((artifact) => ({
      id: artifact.id,
      type: artifact.type,
      title: artifact.title,
      path: artifact.path,
      createdAt: artifact.createdAt ?? null,
      transient: Boolean(artifact.transient),
      expiresAt: artifact.expiresAt ?? null,
    }))
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  const lines = [...surfaces.map((item) => `${item.id}\t${item.state}\t${item.title}`), ...artifacts.map((item) => `${item.id}\t${item.transient ? 'round-trip' : 'saved'}\t${item.title}`)];
  return { data: { surfaces, artifacts }, text: lines.join('\n') || 'nothing unfiled' };
}

// A running host shows its window on POST /open. False means it has not started listening yet.
function raiseWindow(surface) {
  return new Promise((finish) => {
    const request = httpRequest({ socketPath: surface.socket, path: '/open', method: 'POST', headers: { 'content-type': 'application/json' } }, (response) => {
      response.resume();
      response.on('end', () => finish(response.statusCode < 400));
    });
    request.setTimeout(RAISE_MS, () => request.destroy());
    request.on('error', () => finish(false));
    request.end(JSON.stringify({ sessionId: `surface-${surface.id}`, reopen: true }));
  });
}

// Starts a window host on the surface's id, data folder, title, file and owner.
function startWindow(manifest, surface, live) {
  const owner = surface.terminal ? windowOwnerLabel(live, surface.terminal, { space: surface.spaceId, tab: surface.tabId }) : '';
  const argv = hostArgv({ workspace: manifest, id: surface.id, type: surface.type, title: surface.title, terminal: surface.terminal, file: surface.file ?? '', owner, saved: surface.saved });
  const host = runDetached(argv, manifest.folder);
  return { host, pid: terminalInfo(host)?.pid ?? null };
}

// Brings an open window forward, or starts a closed one again on its saved data.
export async function surfaceResume(flags) {
  const { manifest, surface } = findWindow(requireFlag(flags, 'id'));
  if (isWindowOpen(surface)) {
    const raised = await raiseWindow(surface);
    return { data: { id: surface.id, resumed: false, raised }, text: `showed ${surface.id}` };
  }

  const { host, pid } = startWindow(manifest, surface, requireLive());
  rewriteSurface(manifest.id, { ...surface, host, pid });
  return { data: { id: surface.id, resumed: true, host }, text: `resumed ${surface.id}` };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function endsWithin(terminal, ms) {
  const deadline = Date.now() + ms;
  while (isTerminalAlive(terminal)) {
    if (Date.now() >= deadline) return false;
    await sleep(POLL_MS);
  }
  return true;
}

// Two hosts on one surface would share its socket and Chromium data folder, so the old one must end first.
async function awaitHostEnd(terminal) {
  if (await endsWithin(terminal, STOP_WAIT_MS)) return;
  killTerminal(terminal);
  if (!(await endsWithin(terminal, KILL_WAIT_MS))) throw new HwsError(`the old host in ${terminal} did not end`);
}

// A surface comes back beside its owner, or beside the chat pane of a flipped owner.
// Standalone windows may return to the exact pane they came from, without adopting its terminal.
function popInPlacement(live, surface) {
  if (surface.terminal && isTerminalAlive(surface.terminal)) {
    const pane = findTerminal(live, surface.terminal)?.pane ?? chatPaneOf(surface.terminal);
    if (pane) return { pane };
  }
  const space = live.spaces.find((item) => item.id === surface.spaceId);
  const tab = space?.tabs?.find((item) => item.id === surface.tabId);
  if (!surface.terminal && surface.originPane && tab?.terminals?.some((item) => item.pane === surface.originPane)) {
    return { pane: surface.originPane };
  }
  return { pane: null, space: space?.id ?? windowStatus()?.space ?? undefined };
}

async function popOut(manifest, surface, live) {
  if (!paneIsOpen(live, surface.pane)) throw new HwsError(`surface ${surface.id} has no open pane`);
  await endHost(live, surface);
  const { host, pid } = startWindow(manifest, surface, live);
  rewriteSurface(manifest.id, { ...surface, pane: null, host, pid });
  return { id: surface.id, shown: 'window', moved: true, host };
}

async function popIn(manifest, surface, live) {
  const placement = popInPlacement(live, surface);
  await endHost(live, surface);
  const argv = hostArgv({ workspace: manifest, id: surface.id, type: surface.type, title: surface.title, terminal: surface.terminal, file: surface.file ?? '', saved: surface.saved });
  const opened = placement.pane
    ? act('pane.split', { direction: 'right', pane: placement.pane, argv })
    : act('tab.new', { name: surface.title, space: placement.space, folder: manifest.folder, argv });
  const pane = opened.pane ?? findTerminal(listLive() ?? { spaces: [] }, opened.terminal)?.pane ?? null;
  const pid = terminalInfo(opened.terminal)?.pid ?? null;
  const { host: _host, ...rest } = surface;
  rewriteSurface(manifest.id, { ...rest, pane, pid });
  // A split can land in a background tab. Bring the new pane forward even when
  // another surface window is still open. A focus failure must not undo the move.
  if (pane) {
    try { focusPane({ pane }); } catch (error) { logDelivery(surface, error.message); }
  }
  return { id: surface.id, shown: 'pane', moved: true, pane };
}

// Ends a surface's host in its pane or window and waits for it to go. A closed one is left as it is.
export async function endHost(live, surface) {
  if (surface.host) {
    if (!isWindowOpen(surface)) return;
    killTerminal(surface.host);
    await awaitHostEnd(surface.host);
    return;
  }
  const paneHost = paneTerminal(live, surface.pane);
  if (!paneHost) return;
  act('pane.close', { pane: surface.pane });
  await awaitHostEnd(paneHost);
}

// Shows a surface where it already is. A closed window starts again on its saved data.
async function showInPlace(manifest, surface, live, shown) {
  if (shown === 'pane') {
    if (!paneIsOpen(live, surface.pane)) throw new HwsError(`surface ${surface.id} has no open pane`);
    act('pane.focus', { pane: surface.pane });
  } else if (isWindowOpen(surface)) {
    await raiseWindow(surface);
  } else {
    const { host, pid } = startWindow(manifest, surface, live);
    rewriteSurface(manifest.id, { ...surface, host, pid });
  }
  return { id: surface.id, shown, moved: false };
}

// Moves a surface between its pane and its own window. The surface's own host may call this
// and end part-way through, so hws ignores the hangup and its closed stdout.
export async function surfacePop(flags) {
  const surfaceId = requireFlag(flags, 'id');
  if (flags.to !== undefined && !POP_PLACES.includes(flags.to)) throw new UsageError('--to must be window or pane');
  const { manifest, surface } = findSurface(surfaceId);
  const live = requireLive();
  const shown = surface.host ? 'window' : 'pane';
  const target = flags.to ?? (shown === 'window' ? 'pane' : 'window');
  if (target === shown) {
    const data = await showInPlace(manifest, surface, live, shown);
    return { data, text: `showed ${surfaceId}` };
  }

  process.on('SIGHUP', () => {});
  const data = target === 'window' ? await popOut(manifest, surface, live) : await popIn(manifest, surface, live);
  return { data, text: `moved ${surfaceId} to a ${target}` };
}

// The workspace a move names. `standalone` takes a surface or artifact out of every workspace.
export function moveTarget(ref) {
  if (ref === STANDALONE) return ensureStandaloneManifest();
  const workspace = workspaceByRef(ref);
  if (workspace.archived) throw new HwsError(`${workspace.name} is archived, so restore it first`);
  return workspace;
}

// Turns linked draft folders back into real ones inside the data folder.
function unlinkDrafts(dataDir) {
  for (const entry of DRAFT_ENTRIES) {
    const link = join(dataDir, entry);
    if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) continue;
    const target = existsSync(link) ? realpathSync(link) : null;
    unlinkSync(link);
    if (target) moveDir(target, link);
  }
}

// Puts real draft folders under the workspace's drafts place and links them back.
// Questions keep no drafts, so they get no folder.
function relinkDrafts(workspace, surface, dataDir) {
  const place = surface.type === 'questions' ? null : draftsPlace(workspace);
  if (!place) return;
  const home = join(place, `${slug(draftName(surface))}-${surface.id}`);
  for (const entry of DRAFT_ENTRIES) {
    const link = join(dataDir, entry);
    if (existsSync(link)) moveDir(link, join(home, entry));
    else mkdirSync(join(home, entry), { recursive: true });
    symlinkSync(join(home, entry), link);
  }
}

// Moves a surface's record and data to another workspace, keeping its id.
// An open window ends first and starts again on the moved data.
export async function surfaceMove(flags) {
  const surfaceId = requireFlag(flags, 'id');
  const target = moveTarget(requireFlag(flags, 'workspace'));
  const { manifest, surface } = findSurface(surfaceId);
  if (manifest.id === target.id) return { data: { id: surfaceId, workspace: target.id, moved: false }, text: `${surfaceId} is already in ${target.name}` };
  if (!surface.host) throw new HwsError('pop the surface out to its own window before moving it');

  process.on('SIGHUP', () => {});
  const wasOpen = isWindowOpen(surface);
  const live = wasOpen ? requireLive() : null;
  if (wasOpen) await endHost(live, surface);

  const from = surfaceDataDir(manifest.id, surfaceId);
  const to = surfaceDataDir(target.id, surfaceId);
  const oldHome = linkedDraftHome(from);
  if (existsSync(from)) {
    unlinkDrafts(from);
    moveDir(from, to);
  } else {
    mkdirSync(to, { recursive: true });
  }
  relinkDrafts(target, surface, to);
  if (oldHome) {
    try {
      rmdirSync(oldHome);
    } catch {
      // Something else is still in there, so it stays.
    }
  }

  dropSurface(manifest, surface);
  let moved = surface;
  if (wasOpen) {
    const { host, pid } = startWindow(target, surface, live);
    moved = { ...moved, host, pid };
  }
  replaceSurface(target.id, moved);
  return { data: { id: surfaceId, from: manifest.id, workspace: target.id, moved: true, restarted: wasOpen }, text: `moved ${surfaceId} to ${target.name}` };
}

// Where a surface can move. The workspace of the selected space comes first when it is another one.
export function surfaceTargets(flags) {
  const current = flags.id ? findSurface(flags.id).manifest.id : null;
  const space = windowStatus()?.space;
  const selected = space ? manifestOfSpace(space)?.id ?? null : null;
  const workspaces = listManifests()
    .filter((item) => !item.archived)
    .map((item) => ({ id: item.id, name: item.name, kind: item.kind }));
  const suggested = selected && selected !== current ? selected : null;
  return {
    data: { current, suggested, workspaces },
    text: workspaces.map((item) => `${item.id}\t${item.name}${item.id === suggested ? '\tsuggested' : ''}${item.id === current ? '\tcurrent' : ''}`).join('\n'),
  };
}

// Moves a surface's data folder and its linked drafts to the Trash.
export function trashSurfaceData(workspaceId, surfaceId) {
  const data = surfaceDataDir(workspaceId, surfaceId);
  if (!existsSync(data)) return;
  const drafts = linkedDraftHome(data);
  moveToTrash([data, ...(drafts ? [drafts] : [])]);
}

// A discarded draft is user work, so it goes to the Trash.
export function surfaceDiscard(flags) {
  const { manifest, surface } = findWindow(requireFlag(flags, 'id'));
  if (isWindowOpen(surface)) throw new HwsError('close that window before discarding it');
  trashSurfaceData(manifest.id, surface.id);
  dropSurface(manifest, surface);
  return { data: { id: surface.id, discarded: true }, text: `discarded ${surface.id}` };
}

// Save holds a surface until Discard. A standalone surface moves to a workspace first,
// because saved work gets its home in a workspace folder.
export async function surfaceSave(flags) {
  const surfaceId = requireFlag(flags, 'id');
  const { manifest, surface } = findSurface(surfaceId);
  if (surface.type === 'questions') throw new HwsError('a round of questions cannot be saved');
  const off = Boolean(flags.off);
  const moves = !off && manifest.id === STANDALONE;
  if (moves && !flags.workspace) throw new UsageError('pass --workspace W, because saved work lives in a workspace');
  if (moves && !surface.host) throw new HwsError('pop the surface out to its own window before moving it');

  // The flag lands first, so a window the move restarts starts as saved.
  updateManifest(manifest.id, (draft) => {
    const record = draft.surfaces.find((item) => item.id === surfaceId);
    if (!record) return;
    delete record.expiresAt;
    if (off) delete record.saved;
    else record.saved = true;
  });
  const workspace = moves ? (await surfaceMove({ id: surfaceId, workspace: flags.workspace })).data.workspace : manifest.id;
  return { data: { id: surfaceId, saved: !off, workspace }, text: `${off ? 'unsaved' : 'saved'} ${surfaceId}` };
}

export async function surfaceDone(flags) {
  const surfaceId = requireFlag(flags, 'id');
  const bundle = resolve(requireFlag(flags, 'bundle'));
  const found = findSurface(surfaceId);
  assertBundle(bundle);
  const artifact = archiveBundle(found, bundle);
  const link = linkFor(artifact.prompt);
  const { manifest, surface } = found;

  // Standalone windows and panes stay open for further edits. Once the host
  // switches to Copy link, a later edit must never retry a failed delivery.
  const saved = () => {
    if (surface.terminal) {
      updateManifest(manifest.id, (draft) => {
        const record = draft.surfaces.find((item) => item.id === surface.id);
        if (record?.terminal === surface.terminal) {
          record.terminal = null;
          delete record.recipient;
        }
      });
    }
    return { standalone: true, artifact: artifact.id, link };
  };
  if (!surface.terminal) return { data: saved() };
  const info = terminalInfo(surface.terminal);
  if (!info || info.state !== 'live' || info.exit_code != null) {
    logDelivery(surface, `terminal ${surface.terminal} is not live`);
    return { data: saved() };
  }
  if (!sameRecipient(surface.recipient, surfaceRecipient(surface.terminal, info))) {
    const deliveryError = `The original agent in ${surface.terminal} could not be verified. Use Copy link or Open terminal instead.`;
    logDelivery(surface, deliveryError);
    return { data: { ...saved(), deliveryError } };
  }
  askForAnotherLook(artifact);
  try {
    sendText(surface.terminal, promptToSend(artifact.prompt));
  } catch (error) {
    logDelivery(surface, error.message);
    return { data: { ...saved(), deliveryError: error.message } };
  }
  dropSurface(manifest, surface);

  if (surface.pane) {
    // The user may have flipped since the surface opened, so the label is read now.
    const chatPane = chatPaneOf(surface.terminal);
    if (chatPane) await closePaneThenFocus(surface.pane, chatPane, 'pane');
    else await closePaneThenFocus(surface.pane, surface.terminal);
  } else {
    focusAfterDone(surface);
  }

  return { data: { standalone: false, artifact: artifact.id, link, delivered: true } };
}

// The newest surface glued to the terminal that matches the title and type. `socket` also asks
// for a socket file. A draft's window is closed, so nothing listens on its socket.
function gluedSurface(terminal, { title, type }, { socket = false } = {}) {
  return listManifests({ includeStandalone: true })
    .flatMap((manifest) => manifest.surfaces)
    .findLast(
      (surface) =>
        surface.terminal === terminal &&
        (!title || surface.title === title) &&
        (!type || surface.type === type) &&
        (!socket || existsSync(surface.socket)) &&
        (!surface.host || isWindowOpen(surface)),
    );
}

export function surfaceSocket(flags) {
  const terminal = requireCallingTerminal(flags);
  const surface = gluedSurface(terminal, flags);
  if (!surface) throw new HwsError(`terminal ${terminal} has no matching surface`);
  return { data: { socket: surface.socket, surface: surface.id }, text: surface.socket };
}

// Runs the surface's `agent-brief` CLI against the terminal's surface, as the surface's stand-in session.
// Returns the CLI's exit code. Its stdin, stdout and stderr are this process's own.
export function surfaceCli(flags, args) {
  if (flags.type !== undefined) assertSurfaceType(flags.type);
  if (args.length === 0) throw new UsageError('name an agent-brief verb after --, such as: hws surface cli -- status');
  const terminal = requireCallingTerminal(flags);
  const surface = gluedSurface(terminal, flags, { socket: true });
  if (!surface) {
    const kind = flags.type ? `${flags.type} ` : '';
    const named = flags.title ? ` titled ${JSON.stringify(flags.title)}` : '';
    throw new HwsError(`terminal ${terminal} has no open ${kind}surface${named}. Open one with hws review FILE or hws surface open first`);
  }
  const cli = process.env.HWS_SURFACE_CLI || SURFACE_CLI;
  if (!existsSync(cli)) throw new HwsError(`no surface CLI at ${cli}. Run install.sh to build the surface`);
  // The session folder can differ from the shell's, so the CLI resolves relative paths from HWS_SURFACE_CLI_CWD.
  const environment = {
    ...process.env,
    COMPANION_SOCKET: surface.socket,
    CLAUDE_CODE_SESSION_ID: `surface-${surface.id}`,
    HWS_SURFACE_CLI_CWD: process.cwd(),
    HWS_SESSION_FOLDER: surface.sessionFolder ?? '',
  };
  const ran = spawnSync(process.execPath, [cli, ...args], { stdio: 'inherit', env: environment });
  if (ran.error) throw new HwsError(`could not run ${cli}: ${ran.error.message}`);
  return ran.status ?? 1;
}

export { surfaceRecipient };
