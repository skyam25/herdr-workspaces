import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { registeredSession } from '../agent-session.js';
import { isInside, pathWithin, realOf } from '../artifacts.js';
import { HwsError, UsageError } from '../errors.js';
import { terminalInfo } from '../herdr.js';
import { withLock } from '../lock.js';
import { ORIGINS, STATUSES, outputsFileOf, readOutputs, safeId } from '../output-files.js';
import { manifestOfSpace, writeJsonAtomic } from '../manifest.js';
import { allPlaces, isKept } from '../places.js';
import { requireFlag, spaceOfTerminal, splitList } from '../resolve.js';
import { SIDE_FILE, isPlaceDocument } from '../scan.js';
import { trackDeclared, trackWritten } from './artifact.js';


// Binds a terminal to the session its hook registered. A record without a folder uses the program's folder.
function agentOutputs(terminal) {
  const session = registeredSession(terminal);
  if (!session || !safeId(session.id)) return { terminal, session: null, folder: null, file: null, outputs: [] };
  const folder = session.folder ?? terminalInfo(terminal)?.foreground?.cwd ?? null;
  if (!folder) return { terminal, session: session.id, folder: null, file: null, outputs: [] };
  const file = outputsFileOf(folder, session.id);
  return { terminal, session: session.id, folder, file, outputs: readOutputs(file) };
}

export function outputs(flags) {
  const agents = splitList(requireFlag(flags, 'terminals')).map(agentOutputs);
  const lines = agents.map(({ terminal, outputs: list, file }) => `${terminal}\t${list.length} ${list.length === 1 ? 'output' : 'outputs'}${file ? `\t${file}` : ''}`);
  return { data: { agents }, text: lines.join('\n') };
}

// The writer follows mod/agent-brief/hooks/outputs.ts in the agent-brief repo.

// Document and image extensions recorded by Outputs and the write hook.
const KIND_BY_EXTENSION = {
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  html: 'html',
  htm: 'html',
  pdf: 'pdf',
  docx: 'docx',
  pptx: 'pptx',
  xlsx: 'xlsx',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  tif: 'image',
  tiff: 'image',
  heic: 'image',
  svg: 'image',
};
const SKIP_DIRS = new Set(['.feedback', '.claude', 'node_modules']);

function extensionOf(ref) {
  const name = basename(ref);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

const kindOf = (ref) => KIND_BY_EXTENSION[extensionOf(ref)] ?? 'other';

// The calling agent's session, and the folder the session-start hook registered for it.
function declaringSession() {
  const terminal = process.env.HC_TERMINAL_ID;
  const registered = terminal ? registeredSession(terminal) : null;
  const claude = process.env.CLAUDE_CODE_SESSION_ID;
  const codex = process.env.CODEX_THREAD_ID;
  // A child can inherit the other provider's environment. Follow this
  // terminal's registration when present, then its own provider's variable.
  const tool = registered ? registered.tool ?? 'claude' : claude ? 'claude' : 'codex';
  const id = (tool === 'codex' ? codex : claude) || registered?.id;
  if (!id) throw new UsageError('run this from a Claude or Codex session, or in a Herdr terminal whose session is registered');
  if (!safeId(id)) throw new HwsError(`session id ${id} cannot name a file`);
  const folder = registered?.id === id && registered.folder ? registered.folder : process.cwd();
  return { id, folder, tool };
}

const isFilePath = (raw) => !/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/[\u0000-\u001f\u007f]/.test(raw);

// The path relative to the session folder, or null for a file outside it or the folder itself.
function insideRef(folder, raw) {
  return pathWithin(folder, resolve(raw)) || null;
}

// A file output is named relative to the session folder. Agent Brief refuses one outside it, and so does this.
function fileRef(folder, raw) {
  if (!isFilePath(raw)) throw new HwsError(`${raw} is not a file path`);
  const ref = insideRef(folder, raw);
  if (ref === null) throw new HwsError(`${raw} is outside the session folder ${folder}, so Outputs would not list it`);
  return ref;
}

function declaration(flags, folder) {
  const title = requireFlag(flags, 'title').trim();
  if (!title) throw new UsageError('--title is empty');
  if (Boolean(flags.path) === Boolean(flags.url)) throw new UsageError('pass exactly one of --path and --url');
  const status = flags.status ?? 'drafting';
  if (!STATUSES.has(status)) throw new UsageError('--status must be drafting or ready');
  if (flags.url) {
    if (!/^https?:\/\//i.test(flags.url)) throw new UsageError('--url must be an http or https link');
    return { ref: flags.url, url: flags.url, title, kind: 'artifact', status };
  }
  const ref = fileRef(folder, flags.path);
  return { ref, title, kind: kindOf(ref), status };
}

// `.feedback/.gitignore` holds `*`, so the folder stays out of git. An existing one is left alone.
function keepFeedbackIgnored(folder) {
  const ignore = join(folder, '.feedback', '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
}

// The file as written, so records and fields this writer does not know survive.
// A missing or blank file starts fresh. One that does not read as version 1 is refused and left alone.
function readRawOutputs(file, sessionId) {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (!text.trim()) return { version: 1, sessionId, outputs: [] };
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new HwsError(`${file} is not valid JSON (${error.message}), so hws leaves it alone. Fix or remove it, then declare again`);
  }
  if (raw?.version !== 1 || !Array.isArray(raw.outputs)) {
    throw new HwsError(`${file} is not a version 1 outputs file, so hws leaves it alone. Fix or remove it, then declare again`);
  }
  return raw;
}

// Replaces the record with `ref` where it stands, or appends one, so records keep their first-appearance order.
function put(outputs, ref, change) {
  const index = outputs.findIndex((item) => item?.ref === ref);
  if (index === -1) return [...outputs, change(undefined)];
  return outputs.map((item, position) => (position === index ? change(item) : item));
}

// A new declaration keeps the record's other fields, write times included.
const upsertDeclared = (outputs, request, declaredAt) => put(outputs, request.ref, (found) => ({ ...found, ...request, tier: 'declared', declaredAt }));

// A write adds to the record's times and count. The first write's origin stays, and a declared record stays declared.
function upsertWrite(outputs, { ref, origin, at }) {
  return put(outputs, ref, (found) =>
    found === undefined
      ? { ref, kind: kindOf(ref), tier: 'detected', origin, firstWriteAt: at, lastWriteAt: at, writes: 1 }
      : { ...found, origin: found.origin ?? origin, firstWriteAt: found.firstWriteAt ?? at, lastWriteAt: at, writes: (found.writes ?? 0) + 1 },
  );
}

function declaredText(record, folder) {
  const line = `Declared "${record.title}" (${record.ref}, ${record.status}). It shows in Outputs.`;
  if (record.kind !== 'markdown' && record.kind !== 'html') return line;
  return `${line}\nWhen the person asks to review it, run: hws review ${JSON.stringify(join(folder, record.ref))}`;
}

// Applies one change to the session's outputs file under its lock, and returns the file and the changed record.
function recordOutput(folder, id, ref, upsert) {
  const file = outputsFileOf(folder, id);
  const output = withLock(`outputs-${id}`, () => {
    const content = readRawOutputs(file, id);
    const list = upsert(content.outputs);
    writeJsonAtomic(file, { ...content, outputs: list });
    keepFeedbackIgnored(folder);
    return list.find((item) => item?.ref === ref);
  });
  return { file, output };
}

// The calling terminal's kept workspace, found as `hws review` finds it, or null.
function callerWorkspace() {
  const terminal = process.env.HC_TERMINAL_ID;
  if (!terminal) return null;
  const space = spaceOfTerminal(terminal);
  const manifest = space ? manifestOfSpace(space) : null;
  return manifest && isKept(manifest) ? manifest : null;
}

// Drafts, records and the note are the workspace's bookkeeping, and a side file works beside its output.
function isWork(manifest, file) {
  const { scratch, history, decisions, current } = allPlaces(manifest);
  if (SIDE_FILE.test(file) || (current && realOf(current) === file)) return false;
  return ![scratch, history, decisions].some((place) => place && isInside(place, file));
}

// A kept workspace tracks what its agent declares, so the panel and the tidy pass see the deliverable.
// A file is tracked once it exists. Tracking never fails the declaration.
function trackOutput(folder, output, id, tool) {
  try {
    const manifest = callerWorkspace();
    if (!manifest) return null;
    const ready = output.status === 'ready';
    const file = output.url ? null : realOf(join(folder, output.ref));
    if (file && (!existsSync(file) || !isWork(manifest, file))) return null;
    const artifact = trackDeclared(manifest, { file, session: { tool, id }, url: output.url, title: output.title, ready });
    return artifact && { manifest, artifact };
  } catch {
    return null;
  }
}

export function outputAdd(flags) {
  const { id, folder, tool } = declaringSession();
  const request = declaration(flags, folder);
  const { file, output } = recordOutput(folder, id, request.ref, (list) => upsertDeclared(list, request, Date.now()));
  const tracked = trackOutput(folder, output, id, tool);
  const lines = [declaredText(output, folder), ...(tracked ? [`${tracked.manifest.name} tracks it as artifact ${tracked.artifact.id}.`] : [])];
  return { data: { session: id, folder, file, output, artifact: tracked?.artifact.id ?? null }, text: lines.join('\n') };
}

// The document's path relative to the session folder, or null for anything Outputs does not list.
// That is a file outside the folder, one under a skipped folder, or one without a document extension.
function documentRef(folder, raw) {
  if (!isFilePath(raw) || !KIND_BY_EXTENSION[extensionOf(raw)]) return null;
  const ref = insideRef(folder, raw);
  if (ref === null) return null;
  return ref.split('/').slice(0, -1).some((dir) => SKIP_DIRS.has(dir)) ? null : ref;
}

// A kept workspace tracks a document its agent writes straight into the notes or artifacts place,
// so the panel lists it before anyone declares it. It is a draft while its output is declared as drafting.
// Tracking never fails the write record.
function trackPlaceWrite(folder, output) {
  try {
    const manifest = callerWorkspace();
    const file = realOf(join(folder, output.ref));
    if (!manifest || !existsSync(file) || !isPlaceDocument(manifest, file)) return null;
    return trackWritten(manifest, file, { draft: output.tier === 'declared' && output.status === 'drafting' })?.id ?? null;
  } catch {
    return null;
  }
}

// The plugin's PostToolUse hook calls this after each write. It prints nothing, and a path that is not a document records nothing.
export function outputTouch(flags) {
  const raw = requireFlag(flags, 'path');
  const origin = flags.origin ?? 'edited';
  if (!ORIGINS.has(origin)) throw new UsageError('--origin must be created or edited');
  const { id, folder } = declaringSession();
  const ref = documentRef(folder, raw);
  if (ref === null) return { data: { session: id, folder, file: null, output: null }, text: '' };
  const { file, output } = recordOutput(folder, id, ref, (list) => upsertWrite(list, { ref, origin, at: Date.now() }));
  return { data: { session: id, folder, file, output, artifact: trackPlaceWrite(folder, output) }, text: '' };
}
