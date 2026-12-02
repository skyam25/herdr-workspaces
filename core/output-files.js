import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// `<session folder>/.feedback/outputs/<session id>.json` lists a session's outputs. `hws output add`,
// `hws output touch` from the plugin's write hook, and the Agent Brief plugin write it. The reader
// follows surface/app/src/shared/output-file.ts, but keeps any `kind`, so a kind added there still
// shows here.

const TIERS = new Set(['declared', 'detected']);
export const STATUSES = new Set(['drafting', 'ready']);
export const ORIGINS = new Set(['created', 'edited']);
const TIMES = ['declaredAt', 'firstWriteAt', 'lastWriteAt', 'writes'];

const text = (value) => (typeof value === 'string' && value.trim() !== '' ? value : undefined);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);

// Keeps the known, well-formed fields of one record, or drops it when `ref`, `kind` or `tier` is unusable.
function cleanOutput(raw) {
  if (typeof raw !== 'object' || raw === null) return null;
  const ref = text(raw.ref);
  const kind = text(raw.kind);
  if (!ref || !kind || !TIERS.has(raw.tier)) return null;
  const record = { ref, kind, tier: raw.tier };
  if (text(raw.url)) record.url = raw.url;
  if (text(raw.title)) record.title = raw.title.trim();
  if (STATUSES.has(raw.status)) record.status = raw.status;
  if (ORIGINS.has(raw.origin)) record.origin = raw.origin;
  for (const key of TIMES) if (finite(raw[key])) record[key] = raw[key];
  return record;
}

// Returns the file's outputs, one per ref, or an empty list for anything but a version 1 file.
export function parseOutputsFile(content) {
  let raw;
  try {
    raw = JSON.parse(content);
  } catch {
    return [];
  }
  if (raw?.version !== 1 || !Array.isArray(raw.outputs)) return [];
  const seen = new Set();
  const outputs = [];
  for (const item of raw.outputs) {
    const record = cleanOutput(item);
    if (record && !seen.has(record.ref)) {
      seen.add(record.ref);
      outputs.push(record);
    }
  }
  return outputs;
}

export function readOutputs(file) {
  try {
    return parseOutputsFile(readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}

// A session id names a file, so one that could leave the outputs folder binds nothing.
export const safeId = (id) => /^[\w.-]+$/.test(id) && id !== '.' && id !== '..';

export const outputsFileOf = (folder, id) => join(folder, '.feedback', 'outputs', `${id}.json`);
