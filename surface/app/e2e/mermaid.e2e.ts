import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ReadResponse } from '../src/protocol';
import { PALETTE } from '../src/board/palette';
import { backend, launch, RESULTS, ROOT, sceneElements, showPanel, tempDataDir, type Launched } from './helpers';

let ctx: Launched;
let dataDir: string;

test.beforeAll(async () => {
  dataDir = tempDataDir();
  ctx = await launch(dataDir);
  await showPanel(ctx.app, ctx.page);
});

test.afterAll(async () => {
  await ctx.app.close();
});

const FLOW = `flowchart TD
  subgraph BUILD["Build time"]
    YAML["access.yaml"] --> CFG["gate/generated/config.js"]
  end
  B(["Browser request"]) --> MW["middleware.js"]
  CFG -.-> MW
  MW --> S1{"GATE_SECRET set?"}
  S1 -- no --> X1["Misconfigured page"]
  S1 -- yes --> SERVE["Serve the file"]
`;

const draw = (mermaid: string) => backend(ctx.app, 'draw', 'current', { elements: [], mermaid });
const read = async () => {
  const r: ReadResponse = await backend(ctx.app, 'read', 'current');
  return r;
};

test('a Mermaid flowchart becomes shapes that keep their names, labels and arrows', async () => {
  await backend(ctx.app, 'open', { board: 'mermaid-flow' });
  const res = await draw(FLOW);
  expect(res.warnings).toBeUndefined();

  const board = await read();
  const byId = Object.fromEntries(board.elements.map((e) => [e.id, e]));
  expect(byId.MW).toMatchObject({ type: 'rectangle', label: 'middleware.js', by: 'claude', color: 'violet' });
  expect(byId.S1).toMatchObject({ type: 'diamond', label: 'GATE_SECRET set?' });
  expect(byId.BUILD).toMatchObject({ type: 'rectangle', label: 'Build time' });
  expect(board.bounds).toMatchObject({ x: 0, y: 0 });

  const arrows = board.elements.filter((e) => e.type === 'arrow');
  expect(arrows).toHaveLength(6);
  expect(arrows).toContainEqual(expect.objectContaining({ startId: 'S1', endId: 'X1', label: 'no' }));
  expect(res.ids).toEqual(expect.arrayContaining(['MW', 'S1', 'BUILD', ...arrows.map((a) => a.id)]));

  const scene = await sceneElements(ctx.page);
  const node = scene.find((e) => e.id === 'MW')!;
  expect(node).toMatchObject({ strokeColor: PALETTE.violet.stroke, roughness: 0 });
  expect(node.customData).toMatchObject({ by: 'claude', batchId: res.batchId });

  const png = await backend(ctx.app, 'png', 'current', {});
  writeFileSync(join(RESULTS, 'mermaid-flow.png'), Buffer.from((png as unknown as { base64: string }).base64, 'base64'));
});

test('a second diagram lands below the first with ids of its own', async () => {
  await backend(ctx.app, 'open', { board: 'mermaid-twice' });
  const first = await draw(FLOW);
  const before = await read();
  const second = await draw(FLOW);
  expect(second.ids.filter((id) => first.ids.includes(id))).toEqual([]);

  const after = await read();
  const added = after.elements.filter((e) => second.ids.includes(e.id));
  const floor = before.bounds.y + before.bounds.height;
  expect(Math.min(...added.map((e) => e.y))).toBeGreaterThanOrEqual(floor + 60);
  expect(after.elements).toHaveLength(before.elements.length * 2);
});

test('a kind the converter cannot shape becomes one picture, with a warning', async () => {
  await backend(ctx.app, 'open', { board: 'mermaid-pie' });
  const res = await draw('pie title Pets\n  "Dogs" : 6\n  "Cats" : 4\n');
  expect(res.ids).toHaveLength(1);
  expect(res.warnings?.[0]).toContain('one picture');
  expect((await read()).elements[0]).toMatchObject({ type: 'image', by: 'claude' });
});

test('text that is not Mermaid is refused and leaves the board as it was', async () => {
  await backend(ctx.app, 'open', { board: 'mermaid-bad' });
  await expect(draw('flowchart TD\n  A --> ')).rejects.toThrow(/Mermaid could not read the diagram/);
  expect((await read()).elements).toEqual([]);
});

test('a sequence diagram becomes shapes', async () => {
  await backend(ctx.app, 'open', { board: 'mermaid-sequence' });
  const res = await draw('sequenceDiagram\n  Browser->>Gate: GET /page\n  Gate-->>Browser: 302 to sign-in\n');
  expect(res.warnings).toBeUndefined();
  expect(res.ids.length).toBeGreaterThan(2);
});

test('the command line draws a Mermaid file and reports what it drew', async () => {
  await backend(ctx.app, 'open', { board: 'mermaid-cli' });
  const socket = join(dataDir, 'companion.sock');
  await expect.poll(() => existsSync(socket)).toBe(true);
  writeFileSync(join(dataDir, 'flow.md'), `# Gate\n\n\`\`\`mermaid\n${FLOW}\`\`\`\n`);
  const cli = (file: string) =>
    promisify(execFile)('node', [join(ROOT, 'bin/agent-brief.mjs'), 'draw', '--mermaid', file], { cwd: dataDir, env: { ...process.env, COMPANION_SOCKET: socket } });

  const { stdout } = await cli('flow.md');
  expect(stdout).toMatch(/^drew 14 elements, batch /);
  expect(stdout).toContain('MW rectangle "middleware.js"');

  writeFileSync(join(dataDir, 'bad.mmd'), 'flowchart TD\n  A --> \n');
  await expect(cli('bad.mmd')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('Mermaid could not read the diagram') });
});
