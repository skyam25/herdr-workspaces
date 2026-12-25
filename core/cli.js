import { parseArgs } from 'node:util';

import { artifactAdd, artifactKeep, artifactList, artifactMove, artifactScan, artifactSet, artifactTerminal, artifactTrash, artifactUntrack, link, review } from './commands/artifact.js';
import { context } from './commands/context.js';
import { installCodexHook } from './commands/codex.js';
import { agentAdd, agentRemove, agentsList } from './commands/agents.js';
import { ask } from './commands/ask.js';
import { archive, unarchive } from './commands/archive.js';
import { doctor } from './commands/doctor.js';
import { migrate } from './commands/migrate.js';
import { update } from './commands/update.js';
import { current, list, parent, register } from './commands/info.js';
import { close, place, promote, prune, resume, setWorkspace } from './commands/lifecycle.js';
import { newTerminal, newThrowaway, newWorkspace } from './commands/new.js';
import { outlineNew } from './commands/outline.js';
import { outputAdd, outputs, outputTouch } from './commands/outputs.js';
import { orchestratorStart, orchestratorStatus, orchestratorStop } from './commands/orchestrator.js';
import { find, reopen } from './commands/retired.js';
import { decisionAdd, decisionList } from './commands/decision.js';
import { reviewChanges } from './commands/review-changes.js';
import { search } from './commands/search.js';
import { scratchReview } from './commands/scratch.js';
import { sessionRead, sessionSearch } from './commands/session.js';
import { tidyApply, tidyStart, tidyStatus, tidyStop } from './commands/tidy.js';
import { boardAdd, boardOpen, spaceAdd, spaceMatch, spaceMove, spaceRemove, spaceReorder } from './commands/spaces.js';
import { surfaceDock, surfaceDiscard, surfaceDone, surfaceFocus, surfaceList, surfaceMode, surfaceMove, surfaceOpen, surfacePop, surfaceResume, surfaceCli, surfaceSave, surfaceSocket, surfaceTargets, unfiledList } from './commands/surface.js';
import { todoArchive, todoAdd, todoCapture, todoClaim, todoEdit, todoList, todoMove, todoNext, todoNote, todoReply, todoResume, sessionOpen, todoSend, todoStart, todoStatus } from './commands/todo.js';
import { view } from './commands/view.js';
import { modelsSet, modelsShow } from './commands/models.js';
import { HwsError, UsageError } from './errors.js';

const text = { type: 'string' };
const flag = { type: 'boolean' };
const repeated = { type: 'string', multiple: true };

// Sidebar refreshes must still work while the optional browser command is being installed.
async function runBrowser(flags, positionals) {
  const { browser } = await import('./commands/browser.js');
  return browser(flags, positionals);
}

// Keep optional discovery code out of high-frequency workspace list calls.
const project = name => async (...args) => (await import('./commands/project.js'))[name](...args);
const ROUTES = [
  { path: ['connect'], run: project('connect'), options: { workspace: text, folder: text, files: text, history: text, startup: text, disconnect: flag, exclude: text, include: text } },
  { path: ['recall'], run: async (...args) => (await import('./history.js')).recall(...args), options: { workspace: text, focus: text }, positionals: 'any' },
  { path: ['sources'], run: async (...args) => (await import('./sources.js')).sources(...args), options: { workspace: text, file: text, input: text, section: text, ack: text, version: text } },
  { path: ['brief'], run: project('brief'), options: { workspace: text, focus: text } },
  { path: ['catch-up'], run: project('catchUp'), options: { workspace: text, focus: text, tool: text, model: text, mode: text, save: flag, config: flag, open: flag, space: text } },
  { path: ['new', 'terminal'], run: newTerminal, prunes: true, options: { folder: text } },
  {
    path: ['new', 'workspace'],
    run: newWorkspace,
    prunes: true,
    options: { name: text, folder: text, home: text, kind: text, tabs: text, instructions: text, space: text },
  },
  { path: ['new', 'throwaway'], run: newThrowaway, prunes: true, options: { name: text } },
  { path: ['board', 'add'], run: boardAdd, options: { workspace: text } },
  { path: ['board', 'open'], run: boardOpen, options: { space: text } },
  { path: ['space', 'add'], run: spaceAdd, options: { workspace: text, name: text, folder: text } },
  { path: ['space', 'move'], run: spaceMove, options: { space: text, workspace: text } },
  { path: ['space', 'reorder'], run: spaceReorder, options: { workspace: text, space: text, before: text, after: text } },
  { path: ['space', 'remove'], run: spaceRemove, options: { space: text } },
  { path: ['space', 'match'], run: spaceMatch, options: { space: text } },
  { path: ['current'], run: current, prunes: true, options: { terminal: text, line: flag } },
  { path: ['list'], run: list, prunes: true, options: { archived: flag } },
  { path: ['register'], run: register, options: { terminal: text, session: text, role: text, folder: text, tool: text } },
  { path: ['codex', 'install-hook'], run: installCodexHook, options: {} },
  { path: ['outputs'], run: outputs, options: { terminals: text } },
  { path: ['output', 'add'], run: outputAdd, options: { title: text, path: text, url: text, status: text } },
  { path: ['output', 'touch'], run: outputTouch, hidden: true, options: { path: text, origin: text } },
  { path: ['outline', 'new'], run: outlineNew, options: { target: text, path: text, kind: text, terminal: text }, positionals: 'any' },
  { path: ['context'], run: context, options: { workspace: text, space: text, ref: text } },
  { path: ['agents'], run: agentsList, options: { workspace: text, session: text, context: flag } },
  { path: ['session', 'open'], run: sessionOpen, options: { space: text, session: text, tool: text } },
  { path: ['search'], run: search, options: { workspace: text }, positionals: 'any' },
  { path: ['session', 'read'], run: sessionRead, options: { workspace: text, tool: text, turns: text, tools: flag }, positionals: 1 },
  { path: ['session', 'search'], run: sessionSearch, options: { workspace: text }, positionals: 'any' },
  { path: ['agent', 'add'], run: agentAdd, options: { session: text, folder: text, tool: text, workspace: text } },
  { path: ['agent', 'remove'], run: agentRemove, options: { session: text, workspace: text } },
  {
    path: ['surface', 'open'],
    run: surfaceOpen,
    options: {
      type: text,
      title: text,
      file: text,
      artifact: text,
      terminal: text,
      standalone: flag,
      'in-pane': flag,
      window: flag,
      'beside-pane': text,
      space: text,
    },
  },
  { path: ['surface', 'done'], run: surfaceDone, options: { id: text, bundle: text } },
  { path: ['surface', 'focus'], run: surfaceFocus, options: { id: text } },
  { path: ['surface', 'list'], run: surfaceList, options: {} },
  { path: ['surface', 'dock'], run: surfaceDock, hidden: true, options: { id: text, terminal: text } },
  { path: ['surface', 'resume'], run: surfaceResume, options: { id: text } },
  { path: ['surface', 'discard'], run: surfaceDiscard, options: { id: text } },
  { path: ['surface', 'save'], run: surfaceSave, options: { id: text, workspace: text, off: flag } },
  { path: ['surface', 'mode'], run: surfaceMode, hidden: true, options: { id: text, to: text } },
  { path: ['surface', 'pop'], run: surfacePop, options: { id: text, to: text } },
  { path: ['surface', 'socket'], run: surfaceSocket, options: { terminal: text, title: text } },
  { path: ['surface', 'cli'], run: surfaceCli, options: { terminal: text, title: text, type: text } },
  { path: ['surface', 'move'], run: surfaceMove, options: { id: text, workspace: text } },
  { path: ['surface', 'targets'], run: surfaceTargets, options: { id: text } },
  { path: ['unfiled'], run: unfiledList, options: {} },
  { path: ['artifact', 'move'], run: artifactMove, options: { workspace: text }, positionals: 1 },
  { path: ['artifact', 'trash'], run: artifactTrash, options: {}, positionals: 1 },
  { path: ['artifact', 'untrack'], run: artifactUntrack, options: {}, positionals: 1 },
  { path: ['artifact', 'changes'], run: reviewChanges, options: { workspace: text }, positionals: 1 },
  { path: ['artifact', 'keep'], run: artifactKeep, options: { workspace: text }, positionals: 1 },
  { path: ['artifact', 'list'], run: artifactList, options: { workspace: text } },
  { path: ['artifact', 'terminal'], run: artifactTerminal, options: {}, positionals: 1 },
  { path: ['artifact', 'set'], run: artifactSet, options: { status: text, supersedes: text }, positionals: 1 },
  { path: ['artifact', 'add'], run: artifactAdd, options: { file: text, url: text, 'in-place': flag, title: text, workspace: text, shared: flag, scope: text } },
  { path: ['artifact', 'scan'], run: artifactScan, options: { workspace: text } },
  { path: ['link'], run: link, options: {}, positionals: 1 },
  { path: ['review'], run: review, options: { title: text, terminal: text, 'in-pane': flag, window: flag }, positionals: 1 },
  { path: ['view'], run: view, options: { terminal: text, 'in-pane': flag, window: flag, raw: flag }, positionals: 'any' },
  { path: ['browser'], run: runBrowser, options: { terminal: text, standalone: flag, 'chat-tab': text }, positionals: 'any', usage: '[URL|FILE]' },
  { path: ['ask'], run: ask, options: { title: text, file: text, terminal: text, 'in-pane': flag, window: flag } },
  { path: ['todo', 'list'], run: todoList, options: { archived: flag, reports: flag, counts: flag, space: text } },
  {
    path: ['todo', 'add'],
    run: todoAdd,
    options: { title: text, titles: text, notes: text, owner: text, worktree: flag, space: text },
  },
  {
    path: ['todo', 'edit'],
    run: todoEdit,
    options: { id: text, title: text, notes: text, owner: text, worktree: text, space: text },
  },
  { path: ['todo', 'move'], run: todoMove, options: { id: text, column: text, note: text, report: text, space: text } },
  { path: ['todo', 'status'], run: todoStatus, options: { space: text } },
  { path: ['todo', 'resume'], run: todoResume, options: { id: text, space: text } },
  { path: ['todo', 'start'], run: todoStart, options: { ids: text, folder: text, owns: text, avoid: text, run: text, 'packet-file': text, space: text } },
  { path: ['todo', 'capture'], run: todoCapture, options: { terminal: text, text, space: text } },
  { path: ['todo', 'note'], run: todoNote, options: { id: text, text, space: text } },
  { path: ['todo', 'next'], run: todoNext, options: { terminal: text, space: text } },
  { path: ['todo', 'claim'], run: todoClaim, options: { id: text, terminal: text, space: text } },
  { path: ['todo', 'send'], run: todoSend, options: { id: text, terminal: text, space: text } },
  { path: ['todo', 'reply'], run: todoReply, options: { id: text, text, space: text } },
  { path: ['todo', 'archive'], run: todoArchive, options: { id: text, done: flag, space: text } },
  { path: ['orchestrator', 'start'], run: orchestratorStart, options: { space: text, folder: text } },
  { path: ['models', 'set'], run: modelsSet, options: { role: text, tool: text, model: text, effort: text } },
  { path: ['models'], run: modelsShow, options: {} },
  { path: ['orchestrator', 'stop'], run: orchestratorStop, options: { space: text } },
  { path: ['orchestrator', 'status'], run: orchestratorStatus, options: { space: text } },
  {
    path: ['promote'],
    run: promote,
    options: { name: text, folder: text, kind: text, workspace: text },
  },
  {
    path: ['set'],
    run: setWorkspace,
    options: { workspace: text, name: text, kind: text, instructions: text, stage: text, home: text, place: repeated, writer: repeated },
  },
  { path: ['place'], run: place, options: { workspace: text }, positionals: 1 },
  { path: ['scratch', 'review'], run: scratchReview, options: { workspace: text } },
  { path: ['tidy', 'status'], run: tidyStatus, options: { workspace: text, line: flag } },
  { path: ['tidy', 'start'], run: tidyStart, options: { workspace: text, pane: text, here: flag } },
  { path: ['tidy', 'apply'], run: tidyApply, options: { file: text, skip: text, workspace: text } },
  { path: ['tidy', 'stop'], run: tidyStop, options: { workspace: text } },
  { path: ['decision', 'add'], run: decisionAdd, options: { title: text, why: text, scope: text, 'decided-at': text, cites: text, replaces: text, workspace: text } },
  { path: ['decision', 'list'], run: decisionList, options: { workspace: text } },
  { path: ['parent'], run: parent, options: {} },
  { path: ['close'], run: close, prunes: true, options: { workspace: text, keep: flag, trash: flag } },
  { path: ['archive'], run: archive, options: { workspace: text } },
  { path: ['unarchive'], run: unarchive, options: { workspace: text } },
  { path: ['resume'], run: resume, options: { workspace: text } },
  { path: ['find'], run: find, options: {}, positionals: 'any' },
  { path: ['reopen'], run: reopen, options: {}, positionals: 1 },
  { path: ['prune'], run: prune, options: {} },
  { path: ['doctor'], run: doctor, options: { record: flag } },
  { path: ['update'], run: update, options: {} },
  { path: ['migrate', 'agent-brief'], run: migrate, options: { apply: flag, import: flag, scan: repeated } },
];

const USAGE = `Usage: hws <command> [--json]

${ROUTES.filter((route) => !route.hidden).map((route) => `  ${route.path.join(' ')}`).join('\n')}

The contract in docs/CONTRACT.md lists every option.`;

function helpFor(words) {
  // A hidden route shows only when its whole path is asked for.
  const routes = ROUTES.filter(({ path, hidden }) => words.every((word, index) => path[index] === word) && (!hidden || words.length === path.length));
  if (routes.length === 0) return USAGE;
  const describe = ({ type }, name) => (type === 'boolean' ? `--${name}` : `--${name} X`);
  return routes.map(({ path, options, usage }) => `hws ${[...path, usage, ...Object.entries(options).map(([name, option]) => describe(option, name))].filter(Boolean).join(' ')}`).join('\n');
}

function findRoute(args) {
  const route = ROUTES.find(({ path }) => path.every((word, index) => args[index] === word));
  if (!route) throw new UsageError(`unknown command: ${args.join(' ') || '(none)'}`);
  return route;
}

function parseRouteArgs(route, args) {
  const rest = args.slice(route.path.length);
  try {
    const { values, positionals } = parseArgs({
      args: rest,
      options: route.options,
      allowPositionals: true,
      strict: true,
    });
    if (route.positionals !== 'any' && positionals.length !== (route.positionals ?? 0)) throw new UsageError(`wrong arguments for hws ${route.path.join(' ')}`);
    return { flags: values, positionals };
  } catch (error) {
    if (error.code?.startsWith('ERR_PARSE_ARGS')) throw new UsageError(error.message);
    throw error;
  }
}

function printResult({ data, text: humanText }, json) {
  if (!json && humanText !== undefined) {
    if (humanText) console.log(humanText);
  } else {
    console.log(JSON.stringify(data));
  }
}

function printFailure(message, json) {
  if (json) console.log(JSON.stringify({ error: message }));
  else console.error(message);
}

// `hws surface cli [flags] -- VERB [ARGS...]` passes everything after `--` to the surface's CLI, `--json` and `--help` included.
function runSurfaceCli(argv) {
  const split = argv.indexOf('--');
  const own = split === -1 ? argv : argv.slice(0, split);
  if (own.includes('--help') || own.includes('-h')) {
    console.log(`${helpFor(['surface', 'cli'])} -- VERB [ARGS...]`);
    return;
  }
  try {
    if (split === -1) throw new UsageError('put -- before the agent-brief verb, such as: hws surface cli -- status');
    const path = ['surface', 'cli'];
    const { flags } = parseRouteArgs(findRoute(path), [...path, ...own]);
    assertOwnStateRoot();
    process.exitCode = surfaceCli(flags, argv.slice(split + 1));
  } catch (error) {
    console.error(error.message);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  }
}

// Another Herdr core has its own terminals, so the default state root is not its to write.
// A hook or command that reached it would file that core's sessions among the person's own.
function assertOwnStateRoot() {
  const session = process.env.HC_SESSION;
  if (!session || session === 'default' || process.env.HWS_HOME) return;
  throw new HwsError(`HC_SESSION is ${session}, a separate Herdr core, and HWS_HOME is not set. Set HWS_HOME to a state folder for that core, so its work stays out of the default one`);
}

export async function main(argv) {
  process.stdout.on('error', () => {});
  if (argv[0] === 'surface' && argv[1] === 'cli') return runSurfaceCli(argv.slice(2));
  const json = argv.includes('--json');
  const args = argv.filter((arg) => arg !== '--json');
  if (args[0] === '--help' || args[0] === '-h') {
    console.log(USAGE);
    return;
  }
  const helpAt = args.findIndex((arg) => arg === '--help' || arg === '-h');
  if (helpAt > 0) {
    console.log(helpFor(args.slice(0, helpAt)));
    return;
  }
  try {
    const route = findRoute(args);
    const { flags, positionals } = parseRouteArgs(route, args);
    assertOwnStateRoot();
    if (process.env.HWS_CATCH_UP_MODE === 'brief') {
      const name = route.path.join(' ');
      const read = ['list', 'current', 'register', 'context', 'agents', 'decision list', 'search', 'session read',
        'session search', 'brief', 'recall', 'tidy status', 'todo list', 'artifact list', 'artifact scan', 'space match'];
      if (!read.includes(name) && !(name === 'catch-up' && !flags.open && !flags.save) &&
          !(name === 'sources' && !flags.ack && !flags.input)) {
        throw new HwsError('Brief-only sessions cannot apply workspace changes.');
      }
    } else if (route.prunes) prune();
    const result = await route.run(flags, positionals);
    printResult(result, json);
  } catch (error) {
    printFailure(error.message, json);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  }
}
