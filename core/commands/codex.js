import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HwsError } from '../errors.js';
import { withLock } from '../lock.js';
import { home } from '../paths.js';

const script = fileURLToPath(new URL('../../plugin/hooks/codex-start.mjs', import.meta.url));
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function readConfig(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return {};
  if (!stat.isFile()) throw new HwsError(`Expected a regular file at ${path}. No changes made.`);
  const config = JSON.parse(readFileSync(path, 'utf8'));
  if (!object(config) || ('hooks' in config && !object(config.hooks))) throw new HwsError(`Invalid hooks in ${path}`);
  const starts = config.hooks?.SessionStart;
  if (starts !== undefined && (!Array.isArray(starts) || starts.some((entry) => !Array.isArray(entry?.hooks)))) {
    throw new HwsError(`Invalid SessionStart list in ${path}`);
  }
  return config;
}

// Explicit opt-in only. Codex owns the review and trust decision.
export function installCodexHook() {
  if (!existsSync(script)) throw new HwsError(`Missing hook script at ${script}`);
  const dir = resolve(process.env.CODEX_HOME || join(home(), '.codex'));
  const path = join(dir, 'hooks.json');
  const changed = withLock('codex-hook', () => {
    const config = readConfig(path);
    const hooks = config.hooks ??= {};
    const starts = hooks.SessionStart ??= [];
    const command = 'if [ -n "${HC_TERMINAL_ID:-}" ]; then PATH="$PATH":' + quote(dirname(process.execPath)) +
      ' exec node ' + quote(script) + '; fi';
    for (const entry of starts.flatMap((group) => group.hooks)) {
      const existing = entry?.command;
      if (typeof existing !== 'string' || !existing.includes('/plugin/hooks/codex-start.mjs')) continue;
      if (existing === command || existing.includes(script) || existing.includes(quote(script))) return false;
      throw new HwsError(`Another Herdr hook is already configured in ${path}. Review it in /hooks before changing checkouts.`);
    }
    starts.push({ hooks: [{ type: 'command', command, timeout: 5 }] });
    mkdirSync(dir, { recursive: true });
    const tmp = join(dir, '.hws-' + randomUUID() + '.tmp');
    writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    try {
      renameSync(tmp, path);
    } catch (error) {
      unlinkSync(tmp);
      throw error;
    }
    return true;
  });
  const text = `Herdr SessionStart hook ${changed ? 'added to' : 'already in'} ${path}. Review and trust it with /hooks in Codex.`;
  return { data: { path, changed }, text };
}
