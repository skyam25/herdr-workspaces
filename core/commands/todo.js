import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { callerSession, resumeArgv, surfaceRecipient, sameRecipient } from '../agent-session.js';
import { agentArgv, agentTool } from '../agent-tools.js';
import { HwsError, UsageError } from '../errors.js';
import { act, focusTerminal, isTerminalAlive, keepingSelection, killTerminal, sendText, startWorker, terminalInfo, windowStatus } from '../herdr.js';
import { workspaceAgents } from '../agents.js';
import { withLock } from '../lock.js';
import { manifestOfSpace, readManifest, updateManifest, writeJsonAtomic } from '../manifest.js';
import { capturePath, todosPath } from '../paths.js';
import { callerIsAgent, requireFlag, spaceOfTerminal, splitList } from '../resolve.js';
import { agentModels } from '../settings.js';
import { workerPrompt } from '../worker-prompt.js';

const COLUMNS = ['todo', 'doing', 'waiting', 'done'];
const OWNERS = ['mine', 'unassigned', 'agent'];
const ENDING_COLUMNS = ['waiting', 'done'];
const REPORT_LIMIT = 8000;
const ITEM_DEFAULTS = { worktree: false, note: '', addedBy: null, report: '', reportFrom: null, session: null, replies: [] };

// An agent's card must reach its own board, so a set terminal never falls back to the selected space.
export function callerSpace(flags) {
  if (flags.space) return flags.space;
  const terminal = process.env.HC_TERMINAL_ID;
  if (terminal) {
    const own = spaceOfTerminal(terminal);
    if (!own) throw new HwsError(`Herdr cannot place terminal ${terminal} in a space, so pass --space`);
    return own;
  }
  const selected = windowStatus()?.space;
  if (!selected) throw new UsageError('pass --space, because the window has no selected space');
  return selected;
}

export function requireWorkspace(space) {
  if (!manifestOfSpace(space)) throw new HwsError(`the task list is only available inside a workspace, and space ${space} is not in one`);
}

function resolveSpace(flags) {
  const space = callerSpace(flags);
  requireWorkspace(space);
  return space;
}

// Spaces in a workspace share its board. A space that left a workspace it founded shares
// that workspace's id, so its own board keeps a different name, even once the workspace closes.
export function boardOf(space) {
  const manifest = manifestOfSpace(space);
  if (manifest) return manifest.id;
  const own = `${space}~space`;
  return readManifest(space) || existsSync(todosPath(own)) ? own : space;
}

export function resolveBoard(flags) {
  return boardOf(resolveSpace(flags));
}

// The person sees cards only in Tasks, so an agent cannot add one to a workspace without it.
function addingBoard(flags) {
  const space = resolveSpace(flags);
  const manifest = manifestOfSpace(space);
  if (callerIsAgent() && !manifest.board) {
    throw new HwsError(`the workspace "${manifest.name}" has no Tasks, so the person would never see this card. Tell them, and run \`hws board add\` only if they ask for Tasks`);
  }
  return boardOf(space);
}

// Adds to the new board before clearing the old one, so a failure cannot lose a card.
export function moveCards(from, to) {
  const { items, orchestrator } = readTodos(from);
  if (items.length === 0 && !orchestrator) return;
  updateTodos(to, (todos) => {
    todos.items.push(...items);
    if (orchestrator) todos.orchestrator ??= orchestrator;
  });
  updateTodos(from, (todos) => {
    todos.items = [];
    delete todos.orchestrator;
  });
}

// A card from before owners keeps its behavior, so a card that could be taken still can.
function legacyOwner(item) {
  if (!item.hold) return 'agent';
  return item.addedBy ? 'unassigned' : 'mine';
}

function withDefaults({ hold, ...item }) {
  return { ...ITEM_DEFAULTS, owner: item.owner ?? legacyOwner({ ...item, hold }), ...item };
}

// Only a missing file counts as empty, so a damaged file is never overwritten.
export function readTodos(space) {
  const path = todosPath(space);
  try {
    const todos = JSON.parse(readFileSync(path, 'utf8'));
    if (Array.isArray(todos.items)) return { ...todos, items: todos.items.map(withDefaults) };
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, space, items: [] };
  }
  throw new HwsError(`the to-do file ${path} is damaged`);
}

// Runs one locked read, change and atomic write. A null result writes nothing.
export function updateTodos(space, change) {
  return withLock(`todos-${encodeURIComponent(space)}`, () => {
    const todos = readTodos(space);
    const result = change(todos);
    if (result !== null) writeJsonAtomic(todosPath(space), todos);
    return result;
  });
}

// Returns null when no orchestrator is recorded.
export function orchestratorState(todos) {
  const terminal = todos.orchestrator?.terminal;
  return terminal ? { terminal, live: isTerminalAlive(terminal), startedAt: todos.orchestrator.startedAt ?? null } : null;
}

function findItem(todos, id) {
  const item = todos.items.find((entry) => entry.id === id);
  if (!item) throw new HwsError(`no to-do ${id} in space ${todos.space}`);
  return item;
}

function findOpenItem(todos, id) {
  const item = findItem(todos, id);
  if (item.archived) throw new HwsError(`to-do ${id} is archived`);
  return item;
}

// A Herdr terminal is an agent's, and the Board runs with no terminal set.
function refuseAgentOnMine(item) {
  if (item.owner === 'mine' && callerIsAgent()) {
    throw new HwsError(`to-do ${item.id} is the person's own, so change it in Tasks`);
  }
}

// Only the person assigns work, so the Board is the one place that can.
function refuseAgentAssigning(id) {
  if (callerIsAgent()) throw new HwsError(`to-do ${id} needs the person to press Allow in Tasks`);
}

function findChangeableItem(todos, id) {
  const item = findOpenItem(todos, id);
  if (item.launch && (callerIsAgent() || Date.now() - item.launch.at < 90000)) throw new HwsError('Worker is starting. Try again shortly.');
  refuseAgentOnMine(item);
  return item;
}

function findClaimableItem(todos, id) {
  const item = findOpenItem(todos, id);
  if (item.owner !== 'agent') throw new HwsError(`to-do ${id} is not assigned to an agent`);
  if (item.column !== 'todo') throw new HwsError(`to-do ${id} is not in To do`);
  return item;
}

// A reporting session becomes the card's link on the Board, and the first one stays.
// Its session id is kept too, so the Board can resume it after the terminal ends.
function changeOpenItem(space, id, changes, reported = false) {
  const reporter = reported ? process.env.HC_TERMINAL_ID || null : null;
  const session = reporter ? callerSession() : null;
  return updateTodos(space, (todos) => {
    const item = findChangeableItem(todos, id);
    if (reporter && reporter !== todos.orchestrator?.terminal && (changes.column ?? item.column) !== 'todo') {
      item.terminal ??= reporter;
      if (session && item.terminal === reporter && !matches(item.session, session)) {
        item.session = session;
        delete item.recipient;
      }
    }
    if (item.launch && changes.column !== 'todo') throw new HwsError('Check the interrupted worker before moving the card back to To do.');
    if (changes.column === 'todo') {
      delete item.launch;
      delete item.recipient;
      delete item.run;
      delete item.worker;
      delete item.parent;
    }
    Object.assign(item, changes, { updatedAt: Date.now() });
    return item;
  });
}

function titleFrom(flags) {
  const title = flags.title?.trim();
  if (!title) throw new UsageError('--title must not be blank');
  return title;
}

function textFrom(flags) {
  const text = requireFlag(flags, 'text');
  if (!text.trim()) throw new UsageError('--text must not be blank');
  return text;
}

function parseBoolean(name, value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new UsageError(`--${name} must be true or false`);
}

function ownerFrom(value) {
  if (!OWNERS.includes(value)) throw new UsageError('--owner must be mine, unassigned or agent');
  return value;
}

function newItem(title, fields = {}) {
  const now = Date.now();
  return {
    id: `t${randomBytes(3).toString('hex')}`,
    title,
    notes: '',
    column: 'todo',
    terminal: null,
    owner: 'unassigned',
    ...ITEM_DEFAULTS,
    archived: false,
    createdAt: now,
    updatedAt: now,
    ...fields,
  };
}

// An agent's card waits for the person to press Allow, so an agent can never add a ready card.
function agentFields(owner) {
  const terminal = process.env.HC_TERMINAL_ID;
  if (!terminal) return {};
  if (owner === 'agent') throw new UsageError('an agent cannot add a ready card, so the person presses Allow');
  return { addedBy: terminal, owner: owner === 'mine' ? 'mine' : 'unassigned' };
}

function claim(item, terminal, fields) {
  // A previously stopped worker cannot authorize a reply to the new one.
  delete item.recipient;
  delete item.run;
  delete item.worker;
  delete item.parent;
  return Object.assign(item, { column: 'doing', terminal, session: null, note: '', updatedAt: Date.now() }, fields);
}

// A claim made for another terminal says nothing about that terminal's session.
function ownSession(terminal) {
  const session = terminal === process.env.HC_TERMINAL_ID ? callerSession() : null;
  return session ? { session } : {};
}

// Cards added together can share a createdAt, so the first in the file wins a tie.
function oldestReady(items) {
  return items
    .filter((item) => item.column === 'todo' && item.owner === 'agent' && !item.archived)
    .reduce((oldest, item) => (oldest && oldest.createdAt <= item.createdAt ? oldest : item), null);
}

function textToSend(item) {
  return item.notes.trim() ? `${item.title}\n\n${item.notes}` : item.title;
}

export function todoList(flags) {
  const space = callerSpace(flags);
  const manifest = manifestOfSpace(space);
  if (flags.counts) {
    if (!manifest && callerIsAgent()) requireWorkspace(space);
    const counts = { todo: 0, doing: 0, waiting: 0, done: 0 };
    if (manifest) for (const item of readTodos(manifest.id).items) {
      if (!item.archived && COLUMNS.includes(item.column)) counts[item.column]++;
    }
    return { data: { counts, spaces: manifest?.spaces ?? [space], workspace: manifest?.id ?? null, tasks: Boolean(manifest?.board) } };
  }

  // A mod asks with no terminal, and a plain space answers that it has no Board.
  if (!manifest && !callerIsAgent()) return { data: { items: [], orchestrator: null, spaces: [space], workspace: null, tasks: false } };

  requireWorkspace(space);
  const todos = readTodos(boardOf(space));
  const shown = todos.items.filter((item) => flags.archived || !item.archived).sort((a, b) => b.updatedAt - a.updatedAt);

  // An agent reading the board skips the reports, which can be long.
  const items = callerIsAgent() && !flags.reports ? shown.map(({ report, reportFrom, ...item }) => item) : shown;
  return { data: { items, orchestrator: orchestratorState(todos), spaces: manifest.spaces, workspace: manifest.id, tasks: Boolean(manifest.board) } };
}

function addTitles(flags) {
  if (flags.title !== undefined) throw new UsageError('pass --title or --titles, not both');
  if (flags.notes !== undefined || flags.owner !== undefined || flags.worktree) {
    throw new UsageError('--titles takes only --space');
  }
  const titles = flags.titles.split('\n').map((line) => line.trim()).filter(Boolean);
  if (titles.length === 0) throw new UsageError('--titles must have a line that is not blank');
  const items = titles.map((title) => newItem(title, agentFields()));
  updateTodos(addingBoard(flags), (todos) => todos.items.push(...items));
  return { data: { items } };
}

export function todoAdd(flags) {
  if (flags.titles !== undefined) return addTitles(flags);
  const item = newItem(titleFrom(flags), {
    notes: flags.notes ?? '',
    ...(flags.owner !== undefined ? { owner: ownerFrom(flags.owner) } : {}),
    worktree: Boolean(flags.worktree),
    ...agentFields(flags.owner),
  });
  updateTodos(addingBoard(flags), (todos) => todos.items.push(item));
  return { data: item };
}

export function todoEdit(flags) {
  const id = requireFlag(flags, 'id');
  const changes = {};
  if (flags.title !== undefined) changes.title = titleFrom(flags);
  if (flags.notes !== undefined) changes.notes = flags.notes;
  if (flags.owner !== undefined) changes.owner = ownerFrom(flags.owner);
  if (changes.owner === 'agent') refuseAgentAssigning(id);
  if (flags.worktree !== undefined) changes.worktree = parseBoolean('worktree', flags.worktree);
  if (Object.keys(changes).length === 0) throw new UsageError('pass --title, --notes, --owner or --worktree');
  return { data: changeOpenItem(resolveBoard(flags), id, changes) };
}

// The Stop hook skips a terminal with no marker, so most turns start no process at all.
function expectCapture(terminal) {
  const marker = capturePath(terminal);
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, '');
}

export function todoMove(flags) {
  const id = requireFlag(flags, 'id');
  if (!COLUMNS.includes(flags.column)) throw new UsageError('--column must be todo, doing, waiting or done');
  const changes = { column: flags.column };
  if (flags.note !== undefined) changes.note = flags.note;

  // The session's next closing message becomes the report, unless this move brings its own.
  changes.reportFrom = ENDING_COLUMNS.includes(flags.column) && flags.report === undefined ? process.env.HC_TERMINAL_ID || null : null;
  if (flags.report !== undefined) changes.report = flags.report.slice(0, REPORT_LIMIT);

  // Back in To do, a card has no runner until the next one claims it.
  if (flags.column === 'todo') Object.assign(changes, { terminal: null, session: null });
  const item = changeOpenItem(resolveBoard(flags), id, changes, true);
  if (changes.reportFrom) expectCapture(changes.reportFrom);
  return { data: item };
}

// Copies a session's closing message onto the cards it ended in that turn.
export function todoCapture(flags) {
  const terminal = requireFlag(flags, 'terminal');
  const report = textFrom(flags).slice(0, REPORT_LIMIT);
  const board = resolveBoard(flags);
  const cards = updateTodos(board, (todos) => {
    const ended = todos.items.filter((item) => item.reportFrom === terminal);
    if (ended.length === 0) return null;

    // Only the session that ran a card speaks for it, so an orchestrator's summary stays off.
    const own = ended.filter((item) => item.terminal === terminal);
    for (const item of own) item.report = report;
    for (const item of ended) item.reportFrom = null;
    return own;
  });

  // A worker whose card is done has nothing left to do, and Resume can bring it back.
  const cardIds = terminalInfo(terminal)?.labels?.['hws.todo']?.split(',') ?? [];
  const { items } = readTodos(board);
  const finished = cardIds.length > 0 && cardIds.every((id) => ['done', 'todo'].includes(items.find((item) => item.id === id)?.column));
  const closed = finished && killTerminal(terminal);
  if (closed || cardIds.length === 0) rmSync(capturePath(terminal), { force: true });
  return { data: { captured: cards?.length ?? 0, closed } };
}

// Starts one worker on one or more ready cards and claims them for it.
export function todoStart(flags) {
  const ids = splitList(requireFlag(flags, 'ids'));
  const folder = requireFlag(flags, 'folder');
  const orchestrator = process.env.HC_TERMINAL_ID;
  if (!orchestrator) throw new UsageError('run this inside the orchestrator terminal');
  const space = resolveSpace(flags);
  const board = boardOf(space);
  if (!ids.length || ids.length > 5 || new Set(ids).size !== ids.length) throw new UsageError('start one to five distinct cards');
  if (flags.run !== undefined && !/^[a-zA-Z0-9._-]{1,64}$/.test(flags.run)) throw new UsageError('invalid run id');
  const launch = { worker: randomUUID() };
  const worker = agentModels().worker;
  const packet = flags['packet-file'] ? readFileSync(flags['packet-file'], 'utf8') : '';

  // Naming Claude's session up front means a worker that dies early can still be resumed.
  const tool = agentTool(worker.tool);
  const session = tool.sessionFlag ? { tool: worker.tool, id: randomUUID(), folder, model: worker.model, effort: worker.effort } : null;
  const name = `todo-${ids[0]}-${randomBytes(2).toString('hex')}`;
  // Only the reservation holds the board lock. A crash leaves the cards visible
  // in Waiting, never silently available to another worker.
  const { items, run } = updateTodos(board, (todos) => {
    const group = ids.map((id) => findClaimableItem(todos, id));
    launch.at = Date.now();
    const items = group.map((item) => ({ ...item }));
    for (const item of group) Object.assign(item, { launch, column: 'waiting', note: `Starting ${name}. If interrupted, check the worker before retrying.` });
    return { items, run: flags.run ?? randomUUID() };
  });
  let started;
  try {
    const prompt = workerPrompt({ items, space, orchestrator, packet, owns: splitList(flags.owns), avoid: splitList(flags.avoid), hooks: tool.reportsByHook });
    started = startWorker({ name, label: `hws.todo=${ids.join(',')}`, cwd: folder, argv: [...agentArgv(worker), ...(session ? [tool.sessionFlag, session.id] : []), prompt] });
    updateTodos(board, (current) => {
      const group = ids.map((id) => findOpenItem(current, id));
      if (group.some((x) => x.launch?.worker !== launch.worker || x.owner !== 'agent' || x.column !== 'waiting')) {
        throw new HwsError('A reserved card changed during launch');
      }
      for (const item of group) {
        delete item.launch;
        claim(item, started.address, { session, run, worker: launch.worker, parent: orchestrator });
      }
    });
  } catch (error) {
    if (!started && error.uncertain) throw new HwsError(`Launch outcome unknown. Check ${name} before moving the cards back to To do.`);
    if (started && !killTerminal(started.address)) throw new HwsError(`Check worker ${started.address} before retrying. ${error.message}`);
    updateTodos(board, (current) => {
      for (const previous of items) {
        const item = current.items.find((x) => x.id === previous.id && x.launch?.worker === launch.worker);
        if (!item) continue;
        delete item.launch;
        if (item.column === 'waiting') Object.assign(item, { column: previous.column, note: previous.note });
      }
    });
    throw error;
  }
  if (tool.reportsByHook) expectCapture(started.address);
  return { data: { ...started, cards: ids, run, worker: launch.worker, tool: worker.tool, model: worker.model } };
}

export function todoNote(flags) {
  const id = requireFlag(flags, 'id');
  return { data: changeOpenItem(resolveBoard(flags), id, { note: textFrom(flags) }, true) };
}

export function todoNext(flags) {
  const terminal = requireFlag(flags, 'terminal');
  const fields = ownSession(terminal);
  const item = updateTodos(resolveBoard(flags), (todos) => {
    const ready = oldestReady(todos.items);
    return ready && claim(ready, terminal, fields);
  });
  return { data: item };
}

export function todoClaim(flags) {
  const id = requireFlag(flags, 'id');
  const terminal = requireFlag(flags, 'terminal');
  const fields = ownSession(terminal);
  const item = updateTodos(resolveBoard(flags), (todos) => claim(findClaimableItem(todos, id), terminal, fields));
  return { data: item };
}

function requireAgent(terminal, saved, expected) {
  const info = terminalInfo(terminal, true);
  if (!info || info.exit_code != null || info.state !== 'live') throw new HwsError(`terminal ${terminal} is not live`);
  const recipient = surfaceRecipient(terminal, info);
  if (!recipient || (expected && !sameRecipient(expected, recipient))) throw new HwsError(`Cannot verify the original agent in ${terminal}. Nothing sent.`);
  const id = recipient.session;
  const session = id ? { tool: recipient.tool, id, folder: info.foreground.cwd ?? null } : null;
  if (saved && (recipient.tool !== saved.tool || id !== saved.id)) {
    throw new HwsError(`The session in ${terminal} changed or cannot be verified. Nothing sent.`);
  }
  return { recipient, session, status: info.status };
}

export function todoSend(flags) {
  const id = requireFlag(flags, 'id');
  const terminal = requireFlag(flags, 'terminal');
  const board = resolveBoard(flags);
  const item = findChangeableItem(readTodos(board), id);
  if (item.launch) throw new HwsError('Check the interrupted worker before reassigning.');
  if (item.owner !== 'agent') refuseAgentAssigning(id);
  const { recipient, session, status } = requireAgent(terminal);
  sendText(terminal, textToSend(item), status);
  return { data: changeOpenItem(board, id, { terminal, column: 'doing', owner: 'agent', session, recipient }) };
}

const matches = (a, b) => a?.id === b.id && (a.tool ?? 'claude') === (b.tool ?? 'claude');

// All entry points share the same lock and address book, including tabs still
// starting up. Never treat an unresponsive core as proof the session ended.
function reachSession(space, board, session, title, text, cardId) {
  if (!['claude', 'codex'].includes(session.tool) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(session.id)) {
    throw new HwsError('Invalid saved provider or session id.');
  }
  const key = createHash('sha256').update(JSON.stringify([board, session.tool, session.id])).digest('hex');
  return withLock(`open-${key}`, () => {
    const manifest = readManifest(board);
    if (!manifest?.spaces.includes(space)) throw new HwsError('Workspace changed. Reopen the card.');
    const todos = readTodos(board);
    const card = cardId && findChangeableItem(todos, cardId);
    if (card && !matches(card.session, session)) throw new HwsError('Card session changed. Reopen the card.');
    const terminals = new Set([
      ...manifest.terminals.filter((x) => x.sessionId === session.id && (x.tool ?? 'claude') === session.tool).map((x) => x.terminal),
      ...todos.items.filter((x) => matches(x.session, session)).map((x) => x.terminal),
    ]);
    let uncertain = false;
    for (const terminal of terminals) {
      if (!terminal) continue;
      const info = terminalInfo(terminal, true);
      if (!info || info.exit_code != null || info.state !== 'live') continue;
      const agent = surfaceRecipient(terminal, info);
      const known = agent?.session;
      if (!agent || !known) { uncertain = true; continue; }
      if (agent.tool !== session.tool || known !== session.id) {
        if (terminal === card?.terminal && text) throw new HwsError('The card agent changed. Nothing sent.');
        continue;
      }
      if (text) {
        const { status } = requireAgent(terminal, session, card?.terminal === terminal && card.recipient);
        sendText(terminal, text, status);
      } else if (info.labels?.['hws.todo'] && !info.labels?.['herdr.chat']) {
        act('terminal.peek', { terminal });
      } else focusTerminal(terminal);
      return terminal;
    }
    if (uncertain) throw new HwsError('Could not verify the original agent. Check the terminal before retrying.');
    const open = () => act('tab.new', { name: title.slice(0, 40), space, folder: session.folder ?? manifest.folder, argv: resumeArgv(session, text) });
    const opened = text ? keepingSelection(open) : open();
    if (!opened.terminal) throw new HwsError('Herdr did not return a terminal');
    updateManifest(board, (draft) => {
      if (!draft.terminals.some((t) => t.terminal === opened.terminal)) {
        draft.terminals.push({ terminal: opened.terminal, tabId: opened.tab ?? null, sessionId: session.id, tool: session.tool });
      }
    });
    return opened.terminal;
  }, 180000);
}

export function sessionOpen(flags) {
  const space = resolveSpace(flags);
  const board = boardOf(space);
  const id = requireFlag(flags, 'session');
  const manifest = readManifest(board);
  const agents = workspaceAgents(manifest).filter((a) => a.session === id);
  const cards = readTodos(board).items.filter((x) => x.session?.id === id);
  const sources = manifest.artifacts.flatMap((a) => a.sessions ?? []).filter((s) => s.id === id);
  const providers = new Set([...agents, ...cards.map((x) => x.session), ...sources].map((a) => a.tool ?? 'claude'));
  if (!flags.tool && providers.size > 1) throw new HwsError('Choose a provider with --tool');
  const tool = flags.tool ?? [...providers][0];
  const agent = agents.find((a) => (a.tool ?? 'claude') === tool);
  const saved = cards.find((x) => x.session.tool === tool)?.session;
  if (!providers.has(tool) || !['claude', 'codex'].includes(tool)) throw new HwsError('No such session in this workspace');
  const terminal = reachSession(space, board, saved ?? { id, tool, folder: agent?.folder }, `Resume ${id.slice(0, 8)}`);
  return { data: { terminal }, text: terminal };
}

export function todoReply(flags) {
  const id = requireFlag(flags, 'id');
  const text = textFrom(flags);
  const space = resolveSpace(flags);
  const board = boardOf(space);
  const { title, terminal, note, session, recipient } = findChangeableItem(readTodos(board), id);
  if (!terminal && !session) throw new HwsError(`to-do ${id} has no terminal`);
  let reached = terminal;
  if (session) reached = reachSession(space, board, session, title, text, id);
  else {
    const target = requireAgent(terminal, null, recipient);
    if (!recipient) throw new HwsError('No verified recipient for this card. Reassign it before replying.');
    sendText(terminal, text, target.status);
  }
  return { data: updateTodos(board, (todos) => {
    const item = findChangeableItem(todos, id);
    if (item.terminal !== terminal || (session && !matches(item.session, session))) throw new HwsError('Reply sent but card changed. Check Tasks.');
    item.replies.push({ question: note, answer: text, at: Date.now() });
    if (reached !== terminal) delete item.recipient;
    return Object.assign(item, { terminal: reached, note: '', column: 'doing', updatedAt: Date.now() });
  }) };
}

export function todoResume(flags) {
  const id = requireFlag(flags, 'id');
  const space = resolveSpace(flags);
  const board = boardOf(space);
  const item = findChangeableItem(readTodos(board), id);
  if (!item.session) throw new HwsError(`to-do ${id} has no saved session`);
  const terminal = reachSession(space, board, item.session, item.title, null, id);
  return { data: updateTodos(board, (todos) => {
    const current = findChangeableItem(todos, id);
    if (!matches(current.session, item.session)) throw new HwsError('Card session changed');
    if (terminal !== current.terminal) delete current.recipient;
    return Object.assign(current, { terminal, updatedAt: Date.now() });
  }) };
}

// What an orchestrator needs on each wake, without the text of every finished card.
export function todoStatus(flags) {
  const space = resolveSpace(flags);
  const todos = readTodos(boardOf(space));
  const open = todos.items.filter((item) => !item.archived);
  const inColumn = (column) => open.filter((item) => item.column === column);
  const live = new Map();
  const running = (terminal) => {
    if (!terminal) return false;
    if (!live.has(terminal)) live.set(terminal, isTerminalAlive(terminal));
    return live.get(terminal);
  };
  const ready = inColumn('todo').filter((item) => item.owner === 'agent').sort((a, b) => a.createdAt - b.createdAt);
  const data = {
    ready: ready.map(({ id, title, notes, note, worktree }) => ({ id, title, notes, note, worktree })),
    inFlight: inColumn('doing').map(({ id, title, terminal }) => ({ id, title, terminal, live: running(terminal) })),
    waiting: inColumn('waiting').map(({ id, title, note }) => ({ id, title, note })),
    needsAllow: inColumn('todo').filter((item) => item.owner === 'unassigned').length,
    done: inColumn('done').length,
    orchestrator: orchestratorState(todos),
  };
  return { data, text: `${data.ready.length} ready, ${data.inFlight.length} in flight, ${data.waiting.length} waiting, ${data.needsAllow} need Allow` };
}

// An agent leaves the person's own cards alone.
function archiveDone(flags) {
  if (flags.id !== undefined) throw new UsageError('pass --id or --done, not both');
  const archived = updateTodos(resolveBoard(flags), (todos) => {
    const done = todos.items.filter((item) => item.column === 'done' && !item.archived && !(item.owner === 'mine' && callerIsAgent()));
    if (done.length === 0) return null;
    const now = Date.now();
    for (const item of done) Object.assign(item, { archived: true, updatedAt: now });
    return done.map((item) => item.id);
  });
  const ids = archived ?? [];
  return { data: { archived: ids }, text: `archived ${ids.length} done ${ids.length === 1 ? 'card' : 'cards'}` };
}

export function todoArchive(flags) {
  if (flags.done) return archiveDone(flags);
  const id = requireFlag(flags, 'id');
  const item = updateTodos(resolveBoard(flags), (todos) => {
    const found = findItem(todos, id);
    if (found.launch) throw new HwsError('Move the interrupted worker back to To do before archiving');
    refuseAgentOnMine(found);
    if (!found.archived) Object.assign(found, { archived: true, updatedAt: Date.now() });
    return found;
  });
  return { data: item };
}
