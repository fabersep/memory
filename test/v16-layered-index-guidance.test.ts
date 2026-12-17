import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ALL_EXPANDED_NOTE,
  CLOSING_LINE,
  compileGlobalL0,
  compileProjectIndex,
  estimateTokens,
  LAYER_NOTE,
  PARTIAL_EXPANDED_NOTE,
  PRECEDENCE_LINE,
  renderEntryL0,
  renderSpacesIndex,
  SEARCH_ONLY_LINE,
} from '../src/compiler.js';
import { getCompiledL0Path, loadConfig } from '../src/config.js';
import {
  ALL_EXPANDED_TOOL_GUIDANCE_LINE,
  BLOCK_END,
  BLOCK_START,
  MCP_LAYER_INSTRUCTIONS,
  PROJECT_INDEX_LINE,
  TOOL_GUIDANCE_LINE,
} from '../src/engines.js';
import { gitInitSoloRepo } from '../src/index.js';
import { FaberMemoryMcpServer } from '../src/mcp.js';
import { TREE_GUIDANCE_LINE } from '../src/tree.js';
import { SummaryTree } from '../src/summary-tree/types.js';
import { MemoryEntry } from '../src/types.js';
import { commitMarkdownFile, makeTempDir, runCli } from './helpers.js';

function initDefaultSpace(tmp: string): { homeDir: string; userHome: string; personalDir: string } {
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const personalDir = path.join(tmp, 'personal');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  return { homeDir, userHome, personalDir };
}

function rule(id: string, opts: { l0?: string; body?: string } = {}): string {
  return `---\nsummary: Rule ${id}\ntype: rule\n${opts.l0 ? `l0: ${opts.l0}\n` : ''}---\n\n${opts.body ?? `Body of ${id}.`}\n`;
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function entry(id: string, l0: MemoryEntry['l0'] = 'line'): MemoryEntry {
  return {
    id,
    type: 'rule',
    summary: `Rule ${id}`,
    body: `Body of ${id}.`,
    status: 'active',
    l0,
    tags: [],
    scope: 'personal',
  } as unknown as MemoryEntry;
}

test('LIG-01, LIG-04: global index with a one-line entry carries the layer note once, under the precedence line', () => {
  const { homeDir, personalDir } = initDefaultSpace(makeTempDir());
  commitMarkdownFile(personalDir, 'a.md', rule('a'));
  const cfg = loadConfig(homeDir);
  cfg.l0Expand = false;
  const res = compileGlobalL0(cfg, { homeDir, checkOnly: true });
  assert.equal(res.ok, true);
  const lines = res.output!.split('\n').filter((l) => l !== '');
  assert.equal(lines[lines.indexOf(PRECEDENCE_LINE) + 1], LAYER_NOTE, res.output);
  assert.equal(count(res.output!, LAYER_NOTE), 1);
  assert.notEqual(lines[lines.length - 1], LAYER_NOTE);
});

test('LIG-02: project index with a one-line entry carries the layer note', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = initDefaultSpace(tmp);
  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  assert.equal(runCli(['space', 'add', 'team', '--yes'], { homeDir, userHome }).status, 0);
  const team = loadConfig(homeDir).spaces!.find((s) => s.name === 'team')!;
  commitMarkdownFile(team.path, 't1.md', rule('t1'));
  assert.equal(runCli(['space', 'enable', 'team'], { homeDir, userHome, cwd: projDir }).status, 0);
  const cfg = loadConfig(homeDir);
  cfg.l0Expand = false;
  const projIdx = compileProjectIndex(cfg, Object.keys(cfg.projects!)[0]);
  assert.equal(projIdx.ok, true);
  const lines = projIdx.output!.split('\n').filter((l) => l !== '');
  assert.equal(lines[lines.indexOf(PRECEDENCE_LINE) + 1], LAYER_NOTE, projIdx.output);
});

test('LIG-03: tree-mode index carries the layer note; tree guidance and closing line stay at the end', () => {
  const tree: SummaryTree = {
    formatVersion: 1,
    categories: [
      {
        slug: 'group',
        title: 'Group',
        description: 'Grouped rules.',
        members: ['a', 'b'],
        fingerprint: '00000000',
        origin: 'build',
      },
    ],
  };
  const rendered = renderSpacesIndex(
    [{ name: 'personal', label: 'Personal', entries: [entry('a'), entry('b'), entry('c')], tree }],
    { budget: 5, treeBudget: 400, guidanceScope: 'global' },
  );
  assert.ok(rendered.treeSpaces.length > 0, rendered.output);
  assert.equal(count(rendered.output, LAYER_NOTE), 1);
  const blocks = rendered.output.trimEnd().split('\n\n');
  assert.equal(blocks[3], LAYER_NOTE);
  const tail = blocks.slice(-2);
  assert.ok(tail.includes(TREE_GUIDANCE_LINE) || blocks[blocks.length - 1] === TREE_GUIDANCE_LINE, rendered.output);

  // With a second, flat space that overflows, the closing line follows the tree guidance line.
  const withClosing = renderSpacesIndex(
    [
      { name: 'personal', label: 'Personal', entries: [entry('a'), entry('b'), entry('c')], tree },
      { name: 'team', label: 'team', entries: [entry('t1'), entry('t2'), entry('t3')] },
    ],
    { budget: 5, treeBudget: 400, guidanceScope: 'global' },
  );
  assert.equal(withClosing.hasClosingLine, true, withClosing.output);
  const closingBlocks = withClosing.output.trimEnd().split('\n\n');
  assert.equal(closingBlocks[3], LAYER_NOTE);
  assert.equal(closingBlocks[closingBlocks.length - 2], TREE_GUIDANCE_LINE);
  assert.equal(closingBlocks[closingBlocks.length - 1], CLOSING_LINE);
});

test('LIG-01, LIG-08: on the overflow path a pinned one-line entry still gets the layer note, not the search-only line', () => {
  const pinned = entry('p', 'always');
  const budget = estimateTokens(renderEntryL0(pinned));
  const rendered = renderSpacesIndex(
    [{ name: 'personal', label: 'Personal', entries: [pinned, entry('a'), entry('b'), entry('h', 'none')] }],
    { budget, guidanceScope: 'global' },
  );
  assert.ok(rendered.omittedBySpace.length > 0, rendered.output);
  assert.ok(rendered.output.includes('- `p` (rule): Rule p'), rendered.output);
  assert.equal(count(rendered.output, LAYER_NOTE), 1);
  assert.ok(!rendered.output.includes(SEARCH_ONLY_LINE), rendered.output);
});

test('LIG-05: empty global and project indexes carry neither the layer note nor the search-only line', () => {
  const global = renderSpacesIndex([], { guidanceScope: 'global' });
  const project = renderSpacesIndex([], {
    guidanceScope: 'project',
    emptyText: '_No active entries in enabled spaces._',
  });
  for (const r of [global, project]) {
    assert.ok(!r.output.includes(LAYER_NOTE));
    assert.ok(!r.output.includes(SEARCH_ONLY_LINE));
  }
  assert.ok(project.output.includes('_No active entries in enabled spaces._'));
});

test('LIG-06: fully whole index carries no layer note and keeps the full-coverage note', () => {
  const { homeDir, personalDir } = initDefaultSpace(makeTempDir());
  commitMarkdownFile(personalDir, 'a.md', rule('a'));
  const res = compileGlobalL0(loadConfig(homeDir), { homeDir, checkOnly: true });
  assert.ok(!res.output!.includes(LAYER_NOTE));
  assert.ok(res.output!.trimEnd().endsWith(ALL_EXPANDED_NOTE), res.output);
});

test('LIG-07: the layer note replaces the partial-expansion note', () => {
  const { homeDir, personalDir } = initDefaultSpace(makeTempDir());
  commitMarkdownFile(personalDir, 'a.md', rule('a'));
  commitMarkdownFile(personalDir, 'b-long.md', rule('b-long', { body: 'word '.repeat(250) }));
  const cfg = loadConfig(homeDir);
  cfg.tokenBudget = 120;
  const res = compileGlobalL0(cfg, { homeDir, checkOnly: true });
  assert.ok((res.expandedCount ?? 0) >= 1);
  assert.ok(res.output!.includes(LAYER_NOTE));
  assert.ok(!res.output!.includes(PARTIAL_EXPANDED_NOTE));
});

test('LIG-08: global index with only search-only entries carries the search-only line', () => {
  const { homeDir, personalDir } = initDefaultSpace(makeTempDir());
  commitMarkdownFile(personalDir, 'hidden.md', rule('hidden', { l0: 'none' }));
  const res = compileGlobalL0(loadConfig(homeDir), { homeDir, checkOnly: true });
  assert.ok(res.output!.includes(SEARCH_ONLY_LINE), res.output);
  assert.ok(!res.output!.includes(LAYER_NOTE));
  assert.ok(!res.output!.includes('_No active L0 memory entries._'));
});

test('LIG-09: project index with only search-only entries carries the search-only line, not "no active entries"', () => {
  const rendered = renderSpacesIndex(
    [{ name: 'team', label: 'team', entries: [entry('hidden', 'none')] }],
    { guidanceScope: 'project', emptyText: '_No active entries in enabled spaces._' },
  );
  assert.ok(rendered.output.includes(SEARCH_ONLY_LINE));
  assert.ok(!rendered.output.includes(LAYER_NOTE));
  assert.ok(!rendered.output.includes('_No active entries in enabled spaces._'));
});

test('LIG-10: a whole entry plus a search-only entry gives the search-only line, not the layer note', () => {
  const rendered = renderSpacesIndex(
    [{ name: 'personal', label: 'Personal', entries: [entry('pinned', 'body'), entry('hidden', 'none')] }],
    { guidanceScope: 'global' },
  );
  assert.ok(rendered.output.includes(SEARCH_ONLY_LINE), rendered.output);
  assert.ok(!rendered.output.includes(LAYER_NOTE));
});

test('LIG-11, LIG-12: init writes the new instruction line; inline and import engines carry the same layer note', () => {
  const { homeDir, userHome, personalDir } = initDefaultSpace(makeTempDir());
  commitMarkdownFile(personalDir, 'a.md', rule('a'));
  commitMarkdownFile(personalDir, 'b-long.md', rule('b-long', { body: 'word '.repeat(2000) }));
  for (const engine of ['claude-code', 'antigravity', 'codex']) {
    assert.equal(runCli(['init', '--apply', '--engine', engine], { homeDir, userHome }).status, 0);
  }
  assert.equal(runCli(['compile'], { homeDir, userHome }).status, 0);
  assert.ok(fs.readFileSync(getCompiledL0Path(homeDir), 'utf8').includes(LAYER_NOTE));
  const claudeMd = fs.readFileSync(path.join(userHome, '.claude', 'CLAUDE.md'), 'utf8');
  assert.ok(claudeMd.includes(TOOL_GUIDANCE_LINE));
  assert.match(TOOL_GUIDANCE_LINE, /memory_get for the full text of entries the startup index lists as one line/);
  for (const file of [path.join(userHome, '.gemini', 'GEMINI.md'), path.join(userHome, '.codex', 'AGENTS.md')]) {
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(count(text, LAYER_NOTE), 1, file);
    assert.ok(text.includes(TOOL_GUIDANCE_LINE), file);
  }
});

test('LIG-13: Codex project-index line and full-coverage instruction line are unchanged', () => {
  assert.equal(
    PROJECT_INDEX_LINE,
    'When this session is inside a Git repository, call memory_get with id "index:project" once at the start to load the project index; outside a Git repository skip it.',
  );
  assert.ok(
    ALL_EXPANDED_TOOL_GUIDANCE_LINE.startsWith(
      'All active entries in this index are shown in full above — apply them directly; use memory_search or memory_get only for pending proposals.',
    ),
  );
  const { homeDir, userHome, personalDir } = initDefaultSpace(makeTempDir());
  commitMarkdownFile(personalDir, 'a.md', rule('a'));
  assert.equal(runCli(['init', '--apply', '--engine', 'codex'], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['compile'], { homeDir, userHome }).status, 0);
  const codex = fs.readFileSync(path.join(userHome, '.codex', 'AGENTS.md'), 'utf8');
  assert.ok(codex.includes(ALL_EXPANDED_TOOL_GUIDANCE_LINE));
  assert.ok(!codex.includes(LAYER_NOTE));
});

test('LIG-15, LIG-16: damaged instruction file: initialize holds layer guidance then the warning; first tool call repeats only the warning', () => {
  const root = makeTempDir();
  const homeDir = path.join(root, 'state-home');
  const userHome = path.join(root, 'user');
  const file = path.join(userHome, '.claude', 'CLAUDE.md');
  fs.mkdirSync(homeDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const serve = () => {
    const requests = [
      { method: 'initialize' },
      { method: 'tools/call', params: { name: 'memory_get', arguments: {} } },
      { method: 'tools/call', params: { name: 'memory_search', arguments: { query: 'test' } } },
    ];
    const r = runCli(['serve'], {
      homeDir,
      userHome,
      input: requests.map((v, id) => JSON.stringify({ ...v, id, jsonrpc: '2.0' })).join('\n') + '\n',
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).result);
  };
  fs.writeFileSync(file, [BLOCK_START, 'healthy '.repeat(60), BLOCK_END, ''].join('\n'));
  assert.equal(serve()[0].instructions, MCP_LAYER_INSTRUCTIONS);
  fs.writeFileSync(file, 'broken');
  const [init, first, second] = serve();
  const prefix = `${MCP_LAYER_INSTRUCTIONS}\n\n`;
  assert.ok(init.instructions.startsWith(prefix), init.instructions);
  const warning = init.instructions.slice(prefix.length);
  assert.match(warning, /restore claude-code/);
  const firstText = JSON.stringify(first);
  assert.equal(count(firstText, JSON.stringify(warning).slice(1, -1)), 1);
  assert.ok(!firstText.includes('keeps rules in layers'));
  assert.ok(!JSON.stringify(second).includes('restore claude-code'));
});

test('LIG-14, LIG-16: initialize carries the layer guidance; tool responses never repeat it', () => {
  const { homeDir, personalDir } = initDefaultSpace(makeTempDir());
  const srv = new FaberMemoryMcpServer({ homeDir, cwd: personalDir });
  const init = srv.handleJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) as {
    result: { instructions?: string };
  };
  assert.equal(init.result.instructions, MCP_LAYER_INSTRUCTIONS);
  const first = srv.handleToolCall('memory_search', { query: 'anything' });
  assert.ok(!JSON.stringify(first).includes('keeps rules in layers'));
});

test('LIG-17, LIG-18: the note takes no room from entries and the same content compiles to the same bytes', () => {
  const sections = [{ name: 'personal', label: 'Personal', entries: [entry('a'), entry('b'), entry('c')] }];
  const withNote = renderSpacesIndex(sections, { budget: 40, guidanceScope: 'global' });
  const withoutNote = renderSpacesIndex(sections, { budget: 40 });
  assert.ok(withNote.output.includes(LAYER_NOTE));
  assert.ok(!withoutNote.output.includes(LAYER_NOTE));
  assert.equal(withNote.entryTokens, withoutNote.entryTokens);
  assert.deepEqual(withNote.omittedBySpace, withoutNote.omittedBySpace);
  assert.deepEqual(
    [...withNote.shownEntryIdsBySpace.get('personal')!],
    [...withoutNote.shownEntryIdsBySpace.get('personal')!],
  );
  assert.equal(renderSpacesIndex(sections, { budget: 40, guidanceScope: 'global' }).output, withNote.output);
});
