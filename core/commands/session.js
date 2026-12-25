// Reads a workspace's Claude and Codex sessions as conversations, so an agent recalls
// earlier work without parsing transcript files itself.

import { existsSync, readFileSync } from 'node:fs';

import { agentTranscript, workspaceAgents } from '../agents.js';
import { codexFiles, codexTurns } from '../codex-turns.js';
import { HwsError, UsageError } from '../errors.js';
import { discoverHistory } from '../history.js';
import { TIDY_ROLE } from '../manifest.js';
import { typedPrompt } from '../retired.js';
import { resolveWorkspace } from '../resolve.js';
import { sessionTitle } from './tidy.js';

const MAX_MATCHES = 30;
const SNIPPET_BEFORE = 80;
const SNIPPET_AFTER = 160;
const TOOL_CHARS = 160;
const WRITERS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

// Task notices, reminders and shell echoes arrive as user lines the person never typed.
// A message from another terminal stays, because a Done delivery carries the person's comments.
const INJECTED = /^<(task-notification|system-reminder|bash-(input|stdout|stderr))[\s>]/;

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const plural = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;

function entriesOf(path) {
  const entries = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!/"(user|assistant)"/.test(line)) continue;
    try {
      const entry = JSON.parse(line);
      if ((entry.type === 'user' || entry.type === 'assistant') && !entry.isSidechain) entries.push(entry);
    } catch {
      // A damaged or cut line says nothing about the session.
    }
  }
  return entries;
}

function toolLine({ name, input = {} }) {
  const detail = input.command ?? input.file_path ?? input.notebook_path ?? input.url ?? input.skill ?? input.pattern ?? input.query ?? '';
  const text = oneLine(detail);
  return text ? `${name}: ${text.length > TOOL_CHARS ? `${text.slice(0, TOOL_CHARS - 1)}…` : text}` : name;
}

const blocksOf = (entry) => (Array.isArray(entry.message?.content) ? entry.message.content : []);

// A turn is one typed prompt and everything Claude said and did before the next one.
// Work before the first prompt, such as a resumed session's summary, has no turn.
function turnsOf(path) {
  const turns = [];
  for (const entry of entriesOf(path)) {
    if (entry.type === 'user') {
      const prompt = typedPrompt(entry).trim();
      if (!prompt || INJECTED.test(prompt)) continue;
      turns.push({ n: turns.length + 1, at: Date.parse(entry.timestamp) || null, prompt, reply: [], wrote: [], tools: [] });
      continue;
    }
    const turn = turns.at(-1);
    if (!turn) continue;
    for (const block of blocksOf(entry)) {
      if (block.type === 'text' && block.text?.trim()) turn.reply.push(block.text.trim());
      if (block.type !== 'tool_use') continue;
      turn.tools.push(toolLine(block));
      const written = WRITERS.has(block.name) ? (block.input?.file_path ?? block.input?.notebook_path) : null;
      if (written && !turn.wrote.includes(written)) turn.wrote.push(written);
    }
  }
  return turns.map((turn) => ({ ...turn, reply: turn.reply.join('\n\n') }));
}

async function conversation(manifest, agent, files) {
  if (agent.tool === 'codex') {
    const transcript = agent.readOnly ? agent.transcript : files.get(agent.session);
    if (!transcript) return null;
    const turns = await codexTurns(transcript, agent.session, agent.readOnly ? agent.folder : null);
    return turns && { transcript, turns, title: oneLine(turns[0]?.prompt).slice(0, 140) };
  }
  if (agent.tool && agent.tool !== 'claude') return null;
  const transcript = agentTranscript(manifest, agent);
  if (!existsSync(transcript)) return null;
  return { transcript, turns: turnsOf(transcript), title: sessionTitle(transcript) };
}

// An id, or the start of one that names a single session of the workspace.
function sessionByRef(manifest, ref, tool) {
  const agents = [...workspaceAgents(manifest), ...discoverHistory(manifest).sessions]
    .filter(a => !tool || (a.tool ?? 'claude') === tool);
  const found = agents.filter((item) => item.session === ref);
  const matches = found.length > 0 ? found : agents.filter((item) => item.session.startsWith(ref));
  if (matches.length === 0) throw new HwsError(`no session ${ref} in ${manifest.name}. hws agents lists them`);
  if (matches.length > 1) throw new HwsError(`${ref} matches ${matches.length} sessions in ${manifest.name}, so give more of the id`);
  const [agent] = matches;
  return agent;
}

// `3`, `2-5` or `1,4-6`, counted from 1. Returns a test for a turn number.
function turnPicker(value) {
  if (value === undefined) return () => true;
  const ranges = value.split(',').map((part) => {
    const match = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    const first = match ? Number(match[1]) : 0;
    const last = match?.[2] ? Number(match[2]) : first;
    if (first < 1 || last < first) throw new UsageError('--turns takes turn numbers and ranges, such as 3, 2-5 or 1,4-6');
    return [first, last];
  });
  return (n) => ranges.some(([first, last]) => n >= first && n <= last);
}

const pad = (value) => String(value).padStart(2, '0');

// Local time, because the person remembers a conversation by their own clock.
function day(ms) {
  if (!ms) return '----------';
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function stamp(ms) {
  if (!ms) return '';
  const date = new Date(ms);
  return `${day(ms)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function turnText(turn, withTools, provider) {
  const when = stamp(turn.at);
  const lines = [`## ${turn.n} · You${when ? ` · ${when}` : ''}`, '', turn.prompt, '', `## ${turn.n} · ${provider}`, '', turn.reply || '(no text)'];
  if (withTools && turn.tools.length > 0) lines.push('', ...turn.tools.map((tool) => `→ ${tool}`));
  else if (turn.wrote.length > 0) lines.push('', `wrote: ${turn.wrote.join(', ')}`);
  return lines.join('\n');
}

export async function sessionRead(flags, [ref]) {
  const manifest = resolveWorkspace(flags);
  const agent = sessionByRef(manifest, ref, flags.tool);
  const result = await conversation(manifest, agent, codexFiles([agent]));
  if (!result && agent.tool === 'codex') throw new HwsError(`${agent.session} is a codex session with no unique verified local transcript`);
  if (!result) throw new HwsError(`session ${agent.session} has no transcript at ${agentTranscript(manifest, agent)}. Claude Code deletes old transcripts, and hws doctor says after how long`);
  const { turns: all, title, transcript } = result;
  const picked = turnPicker(flags.turns);
  const turns = all.filter((turn) => picked(turn.n)).map((turn) => (flags.tools ? turn : { ...turn, tools: undefined }));
  const head = [`# ${oneLine(title) || '(untitled)'}`, `session ${agent.session} · ${manifest.name} · ${plural(all.length, 'turn')}`];
  return {
    data: { session: agent.session, tool: agent.tool ?? 'claude', workspace: manifest.id, title, transcript, count: all.length, turns,
      ...(agent.readOnly ? { readOnly: true } : {}) },
    text: [head.join('\n'), ...turns.map((turn) => turnText(turn, flags.tools, agent.tool === 'codex' ? 'Codex' : 'Claude'))].join('\n\n'),
  };
}

// The text around the first place any word appears, on one line.
function snippet(text, words) {
  const lower = text.toLowerCase();
  const at = Math.min(...words.map((word) => lower.indexOf(word)).filter((index) => index !== -1));
  const start = Math.max(0, at - SNIPPET_BEFORE);
  const end = Math.min(text.length, at + SNIPPET_AFTER);
  return `${start > 0 ? '…' : ''}${oneLine(text.slice(start, end))}${end < text.length ? '…' : ''}`;
}

// A turn matches when every word appears somewhere in its prompt or reply.
// The match names the side that holds the most words, the prompt on a tie.
function matchOf(turn, words, tool) {
  const sides = [
    { role: 'you', text: turn.prompt },
    { role: tool, text: turn.reply },
  ].map((side) => ({ ...side, hits: words.filter((word) => side.text.toLowerCase().includes(word)).length }));
  if (!words.every((word) => sides.some((side) => side.text.toLowerCase().includes(word)))) return null;
  const best = sides[1].hits > sides[0].hits ? sides[1] : sides[0];
  return { turn: turn.n, at: turn.at, role: best.role, snippet: snippet(best.text, words) };
}

function matchLine(match) {
  return `${match.session}  turn ${match.turn}  ${day(match.at)}  ${match.role === 'you' ? 'You' : match.role === 'codex' ? 'Codex' : 'Claude'}: ${match.snippet}`;
}

// Tidy sessions restate the others, so a search leaves them out.
export async function sessionSearch(flags, positionals, preview = false) {
  const words = positionals.flatMap((item) => item.toLowerCase().split(/\s+/)).filter(Boolean);
  if (words.length === 0) throw new UsageError('give the words to search for, such as: hws session search manager view');
  const manifest = resolveWorkspace(flags);
  const found = [];
  const agents = workspaceAgents(manifest).filter(a => a.role !== TIDY_ROLE);
  const files = codexFiles(agents);
  const history = discoverHistory(manifest);
  for (const agent of [...agents, ...history.sessions]) {
    const result = await conversation(manifest, agent, files).catch(error => {
      if (['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) return null;
      throw error;
    });
    if (!result) continue;
    const tool = agent.tool ?? 'claude';
    for (const turn of result.turns) {
      const hit = matchOf(turn, words, tool);
      if (!hit) continue;
      const item = { session: agent.session, tool, title: result.title, ...hit, ...(agent.readOnly ? { readOnly: true } : {}) };
      if (preview) {
        const excerpt = value => oneLine(value).slice(0, 260);
        item.preview = [`You · ${hit.role === 'you' ? hit.snippet : excerpt(turn.prompt)}`,
          turn.reply && `${tool === 'codex' ? 'Codex' : 'Claude'} · ${hit.role === 'you' ? excerpt(turn.reply) : hit.snippet}`].filter(Boolean).join('\n');
      }
      found.push(item);
    }
  }
  found.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  const matches = found.slice(0, MAX_MATCHES);
  const more = found.length - matches.length;
  const lines = matches.length > 0 ? [...matches.map(matchLine), ...(more > 0 ? [`and ${more} more`] : []), 'Read one with: hws session read SESSION --turns N'] : [`no session in ${manifest.name} mentions ${words.join(' ')}`];
  return { data: { workspace: manifest.id, query: words, matches, more, ...(history.warnings.length ? { warnings: history.warnings } : {}) },
    text: [...lines, ...history.warnings].join('\n') };
}
