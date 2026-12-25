import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { artifactOfFile, findArtifact, forgetUntracked, isInside, isUntracked, linkFor, moveBundle, moveDir, realOf, relocateArtifact } from '../artifacts.js';
import { HwsError, UsageError } from '../errors.js';
import { act, listLive } from '../herdr.js';
import { listManifests, manifestOfSpace, updateManifest } from '../manifest.js';
import { STANDALONE, roundTripDir } from '../paths.js';
import { isKept, placeOf, writablePlace } from '../places.js';
import { moveToTrash } from '../trash.js';
import { requireCallingTerminal, requireFlag, resolveWorkspace, spaceOfTerminal, workspaceByRef } from '../resolve.js';
import { listRetired } from '../retired.js';
import { SIDE_FILE, scanWorkspace } from '../scan.js';
import { bundleDir, moveTarget, newId, openSurface } from './surface.js';

export const ARTIFACT_STATUSES = ['draft', 'current', 'superseded'];

export function assertStatus(status, field = '--status') {
  if (!ARTIFACT_STATUSES.includes(status)) throw new UsageError(`${field} must be one of ${ARTIFACT_STATUSES.join(', ')}`);
  return status;
}

// Fails unless `supersedes` names another artifact of the same workspace.
export function assertSupersedes(manifest, id, supersedes) {
  if (supersedes === null) return;
  if (supersedes === id) throw new HwsError(`artifact ${id} cannot supersede itself`);
  if (!manifest.artifacts.some((item) => item.id === supersedes)) throw new HwsError(`no artifact ${supersedes} in ${manifest.name}`);
}

export function artifactList(flags) {
  const manifests = flags.workspace ? [workspaceByRef(flags.workspace)] : [...listManifests({ includeStandalone: true }), ...listRetired()];
  const artifacts = manifests.flatMap((manifest) =>
    manifest.artifacts.map((artifact) => ({ ...artifact, workspace: manifest.id })),
  );
  return {
    data: artifacts,
    text: artifacts.map((item) => `${item.id}\t${item.type}\t${item.status ?? 'current'}\t${item.title}\t${item.path}`).join('\n'),
  };
}

// Retired records are not manifests, so only open workspaces can change.
function openArtifact(id) {
  const manifest = listManifests({ includeStandalone: true }).find((item) => item.artifacts.some((one) => one.id === id));
  if (!manifest) throw new HwsError(`no artifact ${id} in an open workspace`);
  return manifest;
}

// The folder hws wrote a bundle into, or null for a file or link tracked where it sits.
// A kept workspace's round-trips sit under the state root.
function bundleRoot(manifest, artifact) {
  if (!artifact.path || /^https?:/i.test(artifact.path)) return null;
  const roots = ['artifacts', 'notes']
    .filter((role) => role === 'artifacts' || isKept(manifest))
    .map((role) => placeOf(manifest, role).path);
  for (const path of [...roots, roundTripDir(manifest.id)]) {
    if (path && isInside(path, artifact.path) && realOf(path) !== realOf(artifact.path)) return path;
  }
  return null;
}

// Moves an artifact to another workspace. A bundle hws wrote moves with it, and a tracked file stays where it is.
export function artifactMove(flags, [id]) {
  if (!id) throw new UsageError('name the artifact to move');
  const target = moveTarget(requireFlag(flags, 'workspace'));
  const manifest = openArtifact(id);
  const artifact = manifest.artifacts.find((item) => item.id === id);
  if (manifest.id === target.id) return { data: { id, workspace: target.id, moved: false }, text: `${id} is already in ${target.name}` };

  let moved = { ...artifact };
  if (bundleRoot(manifest, artifact) && existsSync(artifact.path)) {
    const dir = bundleDir(target, artifact, id, { transient: Boolean(artifact.transient) });
    if (existsSync(dir)) throw new HwsError(`${dir} already exists`);
    const prompt = moveBundle(artifact.path, dir);
    moved = { ...moved, path: dir, ...(artifact.prompt ? { prompt } : {}) };
  }

  // Moving a document never grants the destination access to its original conversations.
  delete moved.sessions;
  // Links to artifacts left behind would point at nothing.
  if (moved.supersedes && !target.artifacts.some((item) => item.id === moved.supersedes)) moved.supersedes = null;
  if (moved.reviewOf && !target.artifacts.some((item) => item.id === moved.reviewOf)) moved.reviewOf = null;

  updateManifest(manifest.id, (draft) => {
    draft.artifacts = draft.artifacts.filter((item) => item.id !== id);
  });
  updateManifest(target.id, (draft) => {
    draft.artifacts.push(moved);
  });
  return { data: { ...moved, from: manifest.id, workspace: target.id, moved: true }, text: `moved ${id} to ${target.name}` };
}

// Moves an unfiled artifact's bundle to the Trash and drops its record.
export function artifactTrash(_flags, [id]) {
  if (!id) throw new UsageError('name the artifact to trash');
  const manifest = openArtifact(id);
  if (manifest.id !== STANDALONE) throw new HwsError('only an unfiled artifact can go to the Trash this way');
  const artifact = manifest.artifacts.find((item) => item.id === id);
  if (bundleRoot(manifest, artifact) && existsSync(artifact.path)) moveToTrash([artifact.path]);
  updateManifest(manifest.id, (draft) => {
    draft.artifacts = draft.artifacts.filter((item) => item.id !== id);
  });
  return { data: { id, trashed: true }, text: `trashed ${id}` };
}

// Stops tracking an artifact of a workspace. A file or link stays where it is, and the workspace sets it aside,
// so no write, declaration or scan tracks it again. A bundle hws wrote has no other home, so it goes to the Trash.
export function artifactUntrack(_flags, [id]) {
  if (!id) throw new UsageError('name the artifact to stop tracking');
  const manifest = openArtifact(id);
  if (manifest.id === STANDALONE) throw new HwsError(`${id} is unfiled, so use hws artifact trash ${id}`);
  const artifact = manifest.artifacts.find((item) => item.id === id);
  const pointer = artifact.type === 'file' || artifact.type === 'link';
  const trashed = !pointer && Boolean(bundleRoot(manifest, artifact)) && existsSync(artifact.path);
  if (trashed) moveToTrash([artifact.path]);
  updateManifest(manifest.id, (draft) => {
    draft.artifacts = draft.artifacts.filter((item) => item.id !== id);
    for (const item of draft.artifacts) {
      if (item.supersedes === id) item.supersedes = null;
      if (item.reviewOf === id) item.reviewOf = null;
    }
    if (pointer && artifact.path) draft.untracked = [...new Set([...(draft.untracked ?? []), artifact.type === 'link' ? artifact.path : realOf(artifact.path)])];
  });
  const what = artifact.title || id;
  const text = trashed ? `${manifest.name} no longer tracks ${what}, and its folder is in the Trash` : `${manifest.name} no longer tracks ${what}. ${pointer ? `${artifact.path} stays where it is` : 'It had no folder to move'}`;
  return { data: { id, workspace: manifest.id, untracked: true, trashed, path: artifact.path ?? null }, text };
}

// Keep makes a round-trip kept work. The flag clears first, so a bundle that moves lands as kept work:
// an unfiled one moves to a workspace, and one under a kept workspace's state root moves into its folder.
export function artifactKeep(flags, [id]) {
  if (!id) throw new UsageError('name the artifact to keep');
  const owner = openArtifact(id);
  if (owner.id === STANDALONE && !flags.workspace) throw new UsageError('pass --workspace W, because kept work lives in a workspace');
  updateManifest(owner.id, (draft) => {
    const record = draft.artifacts.find((item) => item.id === id);
    delete record.transient;
    delete record.expiresAt;
  });
  if (owner.id === STANDALONE) artifactMove({ workspace: flags.workspace }, [id]);

  const manifest = openArtifact(id);
  const artifact = manifest.artifacts.find((item) => item.id === id);
  if (isKept(manifest) && bundleRoot(manifest, artifact) === roundTripDir(manifest.id) && existsSync(artifact.path)) {
    const dir = bundleDir(manifest, artifact, id, { transient: false });
    if (existsSync(dir)) throw new HwsError(`${dir} already exists`);
    relocateArtifact(manifest.id, artifact, dir);
  }
  const record = openArtifact(id).artifacts.find((item) => item.id === id);
  return { data: { ...record, workspace: manifest.id }, text: `kept ${id} at ${record.path}` };
}

// An empty --supersedes clears it.
export function artifactSet(flags, [id]) {
  if (flags.status === undefined && flags.supersedes === undefined) throw new UsageError('pass --status, --supersedes or both');
  if (flags.status !== undefined) assertStatus(flags.status);
  const supersedes = flags.supersedes === undefined ? undefined : flags.supersedes || null;
  const manifest = openArtifact(id);
  if (supersedes !== undefined) assertSupersedes(manifest, id, supersedes);
  let record;
  updateManifest(manifest.id, (draft) => {
    record = draft.artifacts.find((item) => item.id === id);
    if (flags.status !== undefined) record.status = flags.status;
    if (supersedes !== undefined) record.supersedes = supersedes;
  });
  return { data: { ...record, workspace: manifest.id }, text: `${id} is ${record.status}` };
}

// A file inside the artifacts place stays put, so registering it writes nothing there.
// Any other file moves under the place by its own name and never replaces a file.
function landFile(manifest, source) {
  const place = placeOf(manifest, 'artifacts').path;
  if (place && isInside(place, source)) return source;
  const target = join(writablePlace(manifest, 'artifacts'), basename(source));
  if (existsSync(target)) throw new HwsError(`${target} already exists, so ${source} stays where it is`);
  moveDir(source, target);
  return target;
}

function requireKept(manifest, option) {
  if (!isKept(manifest)) throw new HwsError(`${option} needs a kept workspace, and ${manifest.name} is a ${manifest.kind ?? 'standalone store'}`);
}

// A file that stays where it is, or a web document, is only ever pointed at.
// Registering the same one twice returns the first record.
function pointerRecord(manifest, flags) {
  if (flags.url !== undefined) {
    if (flags.file !== undefined) throw new UsageError('pass --file or --url, not both');
    if (!/^https?:\/\//i.test(flags.url)) throw new UsageError('--url must start with http:// or https://');
    requireKept(manifest, '--url');
    const scope = flags.scope?.trim();
    if (flags.scope !== undefined && (!scope || scope.length > 160 || /[\x00-\x1f\x7f]/.test(scope))) {
      throw new UsageError('Use a one-line scope of 1 to 160 characters');
    }
    return { type: 'link', path: flags.url, prompt: flags.url, url: flags.url, title: flags.title || flags.url,
      ...(flags.shared || scope ? { shared: true, scope: scope ?? '' } : {}) };
  }
  requireKept(manifest, '--in-place');
  const path = realOf(resolve(requireFlag(flags, 'file')));
  if (!existsSync(path)) throw new HwsError(`no file ${path}`);
  return inPlaceFields(path, flags.title);
}

const inPlaceFields = (path, title) => ({ type: 'file', path, prompt: path, inPlace: true, title: title || basename(path) });

function record(fields) {
  return { id: newId('a'), ...fields, fromTerminal: process.env.HC_TERMINAL_ID || null, createdAt: Date.now(), status: 'current', supersedes: null };
}

function addPointer(flags) {
  const manifest = resolveWorkspace(flags);
  const fields = pointerRecord(manifest, flags);
  let existing = manifest.artifacts.find((item) => item.path === fields.path);
  if (existing && fields.shared) {
    updateManifest(manifest.id, draft => {
      existing = draft.artifacts.find(item => item.id === existing.id);
      if (!existing) throw new HwsError('The link changed. Check the current list of artifacts.');
      existing.shared = true;
      existing.scope = fields.scope || existing.scope || '';
      if (flags.title) existing.title = flags.title;
    });
  }
  if (existing) return { data: { ...existing, workspace: manifest.id, existing: true }, text: `${fields.path} is already ${existing.id}` };
  const artifact = record(fields);
  updateManifest(manifest.id, (draft) => {
    draft.artifacts.push(artifact);
    forgetUntracked(draft, artifact.path);
  });
  return { data: { ...artifact, workspace: manifest.id }, text: `registered ${artifact.id} at ${artifact.path}` };
}

export function artifactAdd(flags) {
  if (flags.url === undefined && (flags.shared || flags.scope !== undefined)) throw new UsageError('--shared and --scope require --url');
  if (flags.url !== undefined || flags['in-place']) return addPointer(flags);
  const source = resolve(requireFlag(flags, 'file'));
  if (!existsSync(source)) throw new HwsError(`no file ${source}`);
  const manifest = resolveWorkspace(flags);
  const path = landFile(manifest, source);
  const artifact = record({ type: 'file', title: flags.title || basename(path), path, prompt: path });
  updateManifest(manifest.id, (draft) => {
    draft.artifacts.push(artifact);
    forgetUntracked(draft, realOf(path));
  });
  return { data: { ...artifact, workspace: manifest.id }, text: `registered ${artifact.id} at ${path}` };
}

export function artifactScan(flags) {
  const found = scanWorkspace(resolveWorkspace(flags));
  const lines = [
    ...found.tracked.map((item) => `tracked\t${item.id}\t${item.type}\t${item.title}\t${item.path}`),
    ...found.candidates.map((item) => `untracked\t${item.kind}\t${item.title ?? ''}\t${item.url ?? item.path}`),
    ...(found.more ? [`and ${found.more} more`] : []),
  ];
  return { data: found, text: lines.join('\n') };
}

const REVIEWABLE = /\.(html?|md|markdown)$/i;

// A path, or the id of an artifact that tracks or reviews a file.
function reviewedFile(target) {
  const path = resolve(target);
  if (existsSync(path)) return realOf(path);
  let artifact = null;
  try {
    ({ artifact } = findArtifact(target));
  } catch {
    // Not an artifact id, so the missing file is the problem to report.
  }
  const file = artifact?.file ?? (artifact?.type === 'file' ? artifact.path : null);
  if (!file || !existsSync(file)) throw new HwsError(`no file ${path}`);
  return realOf(file);
}

// A kept workspace tracks the file where it sits, so each round of feedback files under it.
// An outline or feedback file works beside its output and is never tracked.
function trackReviewed(manifest, file, title) {
  if (!manifest || !isKept(manifest) || SIDE_FILE.test(file)) return null;
  const artifact = record(inPlaceFields(file, title));
  updateManifest(manifest.id, (draft) => {
    draft.artifacts.push(artifact);
    forgetUntracked(draft, file);
  });
  return artifact;
}

// A deliverable an agent declared is tracked where it sits, as a draft until its output is ready.
// A record that already tracks the file or link stays as it is, except that a draft becomes current.
// One the person stopped tracking stays untracked, and the result is null.
export function trackDeclared(manifest, { file, url, title, ready, session }) {
  if (isUntracked(manifest, url ?? file)) return null;
  const existing = url ? manifest.artifacts.find((item) => item.path === url) : artifactOfFile(manifest, file);
  if (existing) {
    const needsSource = (a) => session && !a.sessions?.some((s) => s.id === session.id && s.tool === session.tool);
    if (!needsSource(existing) && (existing.status !== 'draft' || !ready)) return existing;
    const next = updateManifest(manifest.id, (draft) => {
      const a = draft.artifacts.find((item) => item.id === existing.id);
      if (a.status === 'draft' && ready) a.status = 'current';
      if (needsSource(a)) (a.sessions ??= []).push(session);
    });
    return next.artifacts.find((item) => item.id === existing.id);
  }
  const fields = url ? { type: 'link', path: url, prompt: url, url, title } : inPlaceFields(file, title);
  const artifact = { ...record(fields), ...(session ? { sessions: [session] } : {}), status: ready ? 'current' : 'draft' };
  updateManifest(manifest.id, (draft) => {
    draft.artifacts.push(artifact);
  });
  return artifact;
}

// A document an agent wrote into the workspace's own notes or artifacts place is tracked where it sits.
// A record that already tracks the file stays as it is. A file the person stopped tracking gives null.
export function trackWritten(manifest, file, { draft = false } = {}) {
  if (isUntracked(manifest, file)) return null;
  const existing = artifactOfFile(manifest, file);
  if (existing) return existing;
  const artifact = { ...record(inPlaceFields(file)), status: draft ? 'draft' : 'current' };
  updateManifest(manifest.id, (next) => {
    next.artifacts.push(artifact);
  });
  return artifact;
}

function reviewText(file, terminal, surface) {
  const name = basename(file);
  if (surface.warning) return surface.warning;
  const where = surface.pane ? `beside ${terminal}` : 'in its own window';
  if (!surface.focused) return `Opened ${name} ${where} for review. End the turn now. The person's comments arrive as your next prompt.`;
  return `${name} is already open for review. End the turn now. The person's comments arrive as your next prompt.`;
}

// Hands a page to the person for comments, in a pane beside the agent that asks or in its own window.
export async function review(flags, [target]) {
  const terminal = requireCallingTerminal(flags);
  const file = reviewedFile(target);
  if (!REVIEWABLE.test(file)) throw new HwsError('hws review opens .html and .md files');

  const space = spaceOfTerminal(terminal);
  const manifest = space ? manifestOfSpace(space) : null;
  const tracked = manifest && artifactOfFile(manifest, file);
  const title = flags.title ?? tracked?.title;
  const place = { window: flags.window, 'in-pane': flags['in-pane'] };
  const { data: surface } = await openSurface({ type: 'page', file, terminal, ...place, ...(title ? { title } : {}) }, { requireAgent: true });
  const artifact = tracked || (!surface.warning && trackReviewed(manifest, file, title));
  return { data: { ...surface, file, artifact: artifact?.id ?? null }, text: reviewText(file, terminal, surface) };
}

export function link(_flags, [artifactId]) {
  const value = linkFor(findArtifact(artifactId).artifact.prompt);
  return { data: { link: value }, text: value };
}

export function artifactTerminal(_flags, [artifactId]) {
  const { manifest, artifact } = findArtifact(artifactId);
  const open = listLive()?.spaces ?? [];
  const space = (manifest.spaces ?? []).find((id) => open.some((item) => item.id === id));
  const opened = act('tab.new', {
    name: artifact.title,
    space,
    folder: manifest.folder,
    argv: ['claude'],
    task: linkFor(artifact.prompt),
  });
  return { data: opened, text: `opened ${opened.terminal}` };
}
