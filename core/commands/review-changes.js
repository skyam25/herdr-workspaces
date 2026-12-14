// Optional baseline in the saved feedback bundle. It represents the file on
// disk when Done was pressed, not an assertion about a browser's DOM.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { artifactOfFile } from '../artifacts.js';
import { HwsError } from '../errors.js';
import { resolveWorkspace } from '../resolve.js';

const SOURCE = 'review-source.txt';
const LIMIT = 512 * 1024;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function source(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > LIMIT) throw new HwsError('Comparison needs a local file up to 512 KiB.');
  return readFileSync(path);
}

export function saveBaseline(round, dir) {
  if (!round?.reviewOf || !/\.(html?|md)$/i.test(round.file)) return {};
  try {
    const bytes = source(round.file);
    writeFileSync(join(dir, SOURCE), bytes, { flag: 'wx', mode: 0o600 });
    return { sourceHash: hash(bytes) };
  } catch {
    // A missing file, a large draft or an unwritable bundle must never block Done.
    return {};
  }
}

export function reviewChanges(flags, [id]) {
  const manifest = resolveWorkspace(flags);
  const round = manifest.artifacts.find(a => a.id === id && a.role === 'feedback');
  if (!round?.sourceHash || !round.reviewOf || artifactOfFile(manifest, round.file)?.id !== round.reviewOf)
    throw new HwsError('No saved comparison for this file in this workspace.');
  const baseline = join(round.path, SOURCE);
  if (hash(source(baseline)) !== round.sourceHash) throw new HwsError('The saved comparison copy has changed.');
  const changed = hash(source(round.file)) !== round.sourceHash;
  let diff = '';
  if (changed) {
    const result = spawnSync('git', ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '--', baseline, round.file],
      { encoding: 'utf8', timeout: 5000, maxBuffer: 4 * 1024 * 1024 });
    if (result.status !== 1) throw new HwsError('Could not compare the two versions. Reopen the file and try again.');
    diff = result.stdout.split('\n').slice(4).join('\n');
  }
  const truncated = diff.length > 24000;
  if (truncated) diff = diff.slice(0, 24000);
  const text = changed ? [diff, truncated && 'Showing the first 24,000 characters.'].filter(Boolean).join('\n') : 'No changes since this review.';
  return { data: { id, changed, diff, truncated }, text };
}
