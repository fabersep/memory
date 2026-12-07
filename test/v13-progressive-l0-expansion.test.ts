import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  COMPILER_VERSION,
  compileGlobalL0,
  estimateTokens,
  FaberMemoryMcpServer,
  getCompiledL0Path,
  loadConfig,
  PRECEDENCE_LINE,
  renderEntryFullBody,
  renderEntryL0,
  renderSpacesIndex,
} from '../src/index.js';
import type { L0Mode, MemoryEntry } from '../src/index.js';
import { commitMarkdownFile, createBareRemoteWithMain, git, makeTempDir, runCli } from './helpers.js';

// Feature 13: progressive full-body L0 expansion (PLE-01..PLE-21).

const BUDGET = 1500;

/**
 * An entry whose summary line and whole text have exact estimated token sizes (4 bytes per token).
 * Identifiers are three characters, so the fixed parts are "- `e01` (rule): " and "### e01 (rule)\n\n", 16 bytes each.
 */
function sized(id: string, lineTokens: number, wholeTokens: number, l0: L0Mode = 'line'): MemoryEntry {
  assert.equal(id.length, 3);
  const entry = entry0(id, 'x'.repeat(lineTokens * 4 - 16), 'y'.repeat(wholeTokens * 4 - 16), l0);
  if (l0 !== 'body') assert.equal(estimateTokens(renderEntryL0(entry)), lineTokens);
  assert.equal(estimateTokens(renderEntryFullBody(entry)), wholeTokens);
  return entry;
}

function entry0(id: string, summary: string, body: string, l0: L0Mode = 'line', space = 'personal'): MemoryEntry {
  return {
    id,
    scope: 'personal',
    space,
    filePath: `${id}.md`,
    summary,
    body,
    type: 'rule',
    tags: [],
    status: 'active',
    l0,
    links: [],
  };
}

function ids(n: number, prefix = 'e'): string[] {
  return Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1).padStart(2, '0')}`);
}

function render(entries: MemoryEntry[], expand: boolean, budget = BUDGET) {
  return renderSpacesIndex([{ name: 'personal', label: 'Personal (default)', entries }], { budget, expand });
}

function wholeIds(output: string): string[] {
  return [...output.matchAll(/^### (\S+) \(/gm)].map((m) => m[1]);
}

function lineIds(output: string): string[] {
  return [...output.matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);
}

test('PLE-01: a small store shows every entry whole', () => {
  const entries = ids(20).map((id) => sized(id, 15, 74));
  const r = render(entries, true);
  assert.equal(wholeIds(r.output).length, 20);
  assert.equal(lineIds(r.output).length, 0);
  assert.equal(r.expandedCount, 20);
});

test('PLE-02: entries set to stay out remain out', () => {
  const entries = [sized('e01', 15, 40), sized('e02', 15, 40, 'none')];
  const r = render(entries, true);
  assert.deepEqual(wholeIds(r.output), ['e01']);
  assert.ok(!r.output.includes('e02'));
});

test('PLE-04: an overflowing store is unchanged', () => {
  const entries = ids(30).map((id) => sized(id, 15, 40));
  const on = render(entries, true, 300);
  const off = render(entries, false, 300);
  assert.equal(on.output, off.output);
  assert.equal(on.expandedCount, 0);
});

test('PLE-05: a store just over the whole-entry size shows most entries whole', () => {
  const entries = ids(21).map((id) => sized(id, 15, 74));
  const r = render(entries, true);
  assert.deepEqual(wholeIds(r.output), ids(20));
  assert.deepEqual(lineIds(r.output), ['e21']);
});

test('PLE-06: a long entry stays one line and later entries can still be whole', () => {
  const entries = [sized('a01', 15, 1480), sized('b01', 15, 60), sized('b02', 15, 60)];
  const r = render(entries, true);
  assert.deepEqual(lineIds(r.output), ['a01']);
  assert.deepEqual(wholeIds(r.output), ['b01', 'b02']);
});

test('PLE-07: the same store compiles to the same bytes', () => {
  const entries = ids(21).map((id) => sized(id, 15, 74));
  assert.equal(render(entries, true).output, render(entries, true).output);
});

test('PLE-08: adding one entry does not turn all whole entries back into lines', () => {
  const twenty = ids(20).map((id) => sized(id, 15, 74));
  assert.equal(render(twenty, true).expandedCount, 20);
  const more = [...twenty, sized('e21', 15, 74)];
  assert.equal(render(more, true).expandedCount, 20);
});

test('PLE-09: the index never exceeds the budget', () => {
  // Deterministic pseudo-random sizes (linear congruential generator).
  let seed = 7;
  const next = (lo: number, hi: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return lo + (seed % (hi - lo + 1));
  };
  for (let n = 1; n <= 30; n++) {
    const entries = ids(n).map((id) => {
      const line = next(8, 30);
      return sized(id, line, line + next(1, 200));
    });
    const r = render(entries, true);
    if (r.treeSpaces.length > 0 || r.hasClosingLine) continue;
    // Measure the entry texts as they appear in the output, not the renderer's own accounting.
    let used = 0;
    for (const e of entries) {
      const whole = renderEntryFullBody(e);
      used += estimateTokens(r.output.includes(whole) ? whole : renderEntryL0(e));
    }
    assert.ok(used <= BUDGET, `n=${n}: ${used} > ${BUDGET}`);
  }
});

test('PLE-10: a whole entry has the same form as a pinned whole entry', () => {
  const expanded = render([sized('e01', 15, 50)], true).output;
  const pinned = render([sized('e01', 15, 50, 'body')], false).output;
  assert.equal(expanded, pinned);
});

test('PLE-11: a mixed index adds no new line', () => {
  const entries = [sized('a01', 15, 1480), sized('b01', 15, 60)];
  const r = render(entries, true);
  let rest = r.output;
  for (const e of entries) {
    rest = rest.replace(renderEntryFullBody(e), '').replace(renderEntryL0(e), '');
  }
  const leftover = rest
    .split('\n')
    .filter((l) => l.trim() !== '')
    .filter((l) => !l.startsWith('<!-- generated by') && l !== '# Memory (L0)' && !l.startsWith('> Precedence:'))
    .filter((l) => !l.startsWith('## '));
  assert.deepEqual(leftover, []);
});

test('PLE-12: expansion off gives the previous output', () => {
  const entries = ids(5).map((id) => sized(id, 15, 40));
  const off = render(entries, false);
  // The flat output as written before this feature (feature 11 FR-07 layout).
  const legacy = [
    `<!-- generated by @fabersep/memory v${COMPILER_VERSION} — do not edit manually -->`,
    '# Memory (L0)',
    PRECEDENCE_LINE,
    `## Personal (default)\n\n${entries.map((e) => `- \`${e.id}\` (rule): ${e.summary}`).join('\n')}`,
  ].join('\n\n') + '\n';
  assert.equal(off.output, legacy);
});

test('PLE-15: pinned entries over budget still stop the compile', () => {
  const { homeDir, userHome, personal } = setupHome();
  const body = 'q'.repeat(1600 * 4);
  commitMarkdownFile(personal, 'big-pin.md', `---\nsummary: Big pinned rule\ntype: rule\nl0: body\n---\n\n${body}\n`);
  const res = runCli(['compile'], { homeDir, userHome });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /exceeds token budget/);
  assert.match(res.stderr + res.stdout, /big-pin/);
});

test('PLE-19: the 80% warning ignores whole entries', () => {
  // Summary lines at about 50% of the budget, expanded to fill it.
  const { homeDir, userHome, personal } = setupHome();
  for (const id of ids(10)) {
    commitMarkdownFile(personal, `${id}.md`, `---\nsummary: ${'s'.repeat(280)}\ntype: rule\n---\n\n${'b'.repeat(560)}\n`);
  }
  const res = runCli(['compile'], { homeDir, userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /[1-9]\d* entries shown whole in the global index/);
  assert.ok(!/nearly full/.test(res.stdout + res.stderr), res.stdout + res.stderr);
});

test('PLE-20: a fitting store with expansion on and nothing expanded keeps the flat bytes', () => {
  // Lines use 1,480 of 1,500 tokens; no whole text fits in the 20 left.
  const entries = ids(20).map((id) => sized(id, 74, 120));
  const on = render(entries, true);
  assert.equal(on.expandedCount, 0);
  assert.equal(on.output, render(entries, false).output);
});

// CLI and MCP scenarios ---------------------------------------------------------------

function setupHome(): { tmp: string; homeDir: string; userHome: string; personal: string } {
  const tmp = makeTempDir('faber-ple-');
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const personal = path.join(tmp, 'personal');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', personal], { homeDir, userHome }).status, 0);
  git(['-C', personal, 'config', 'user.name', 'Test User']);
  git(['-C', personal, 'config', 'user.email', 'test@example.com']);
  return { tmp, homeDir, userHome, personal };
}

function commitSized(dir: string, id: string, wholeTokens: number): void {
  // "### <id> (rule)\n\n" is 16 bytes for a three-character id; the file adds a trailing newline to the body.
  const body = 'z'.repeat(wholeTokens * 4 - 16);
  commitMarkdownFile(dir, `${id}.md`, `---\nsummary: Rule ${id}\ntype: rule\n---\n\n${body}\n`);
}

function setConfigField(homeDir: string, field: string, value: unknown): void {
  const cfgPath = path.join(homeDir, 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<string, unknown>;
  cfg[field] = value;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
}

test('PLE-13 + PLE-21: compile reports the whole-entry count for the global index only, outside a project', () => {
  const { tmp, homeDir, userHome, personal } = setupHome();
  for (const id of ids(21)) commitSized(personal, id, 77);
  const notProject = path.join(tmp, 'plain');
  fs.mkdirSync(notProject);
  const res = runCli(['compile'], { homeDir, userHome, cwd: notProject });
  assert.equal(res.status, 0, res.stderr);
  const expected = compileGlobalL0(loadConfig(homeDir), { homeDir, checkOnly: true }).expandedCount;
  assert.ok(expected && expected > 0 && expected < 21);
  assert.match(res.stdout, new RegExp(`${expected} entries shown whole in the global index`));
  assert.ok(!res.stdout.includes('Project index:'));
});

test('PLE-03 + PLE-18: the project index expands and compile reports its count', () => {
  const { tmp, homeDir, userHome } = setupHome();
  const { bareDir } = createBareRemoteWithMain(path.join(tmp, 'acme-remote'));
  assert.equal(runCli(['space', 'add', 'acme', '--remote', bareDir, '--yes'], { homeDir, userHome }).status, 0);
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;
  for (const id of ['p01', 'p02', 'p03']) commitSized(acmePath, id, 40);
  const projDir = path.join(tmp, 'proj');
  fs.mkdirSync(projDir);
  git(['init', '-q', '-b', 'main'], projDir);
  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: projDir }).status, 0);

  const res = runCli(['compile'], { homeDir, userHome, cwd: projDir });
  assert.equal(res.status, 0, res.stderr);
  // The acme remote also holds its seed entry, so the count covers every acme entry.
  const m = res.stdout.match(/Project index: (\d+) entries shown whole\./);
  assert.ok(m, res.stdout);

  const srv = new FaberMemoryMcpServer({ homeDir, cwd: projDir });
  const got = JSON.parse(srv.handleToolCall('memory_get', { id: 'index:project' }).content[0].text) as {
    entries: { id: string; body: string }[];
  };
  const body = got.entries.find((e) => e.id === 'index:project')?.body ?? '';
  for (const id of ['p01', 'p02', 'p03']) assert.match(body, new RegExp(`### ${id} \\(rule\\)`));
  assert.equal(Number(m[1]), wholeIds(body).length);
});

test('PLE-14: doctor warns about an invalid setting', () => {
  const { homeDir, userHome } = setupHome();
  assert.equal(runCli(['compile'], { homeDir, userHome }).status, 0);
  setConfigField(homeDir, 'l0Expand', 'yes');
  const res = runCli(['doctor'], { homeDir, userHome });
  assert.match(res.stdout + res.stderr, /l0Expand is "yes", not true or false/);
});

test('PLE-17: compile uses the default for an invalid setting', () => {
  const { homeDir, userHome, personal } = setupHome();
  commitSized(personal, 'e01', 40);
  assert.equal(runCli(['compile'], { homeDir, userHome }).status, 0);
  const withDefault = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
  setConfigField(homeDir, 'l0Expand', 'yes');
  const res = runCli(['compile'], { homeDir, userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(fs.readFileSync(getCompiledL0Path(homeDir), 'utf8'), withDefault);
  assert.match(withDefault, /### e01 \(rule\)/);
});

test('PLE-16: a whole entry counts as shown for direct save', () => {
  const { homeDir, personal } = setupHome();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const res = server.handleToolCall('memory_propose', {
    action: 'create',
    summary: 'Release notes are written in English',
    type: 'rule',
    body: 'Write every release note in English, even when the change came from a Turkish discussion.',
    source: 'user',
    user_quote: 'remember that release notes are always in English',
  });
  const r = JSON.parse(res.content[0].text) as Record<string, unknown>;
  assert.equal(r.status, 'saved');
  assert.match(JSON.stringify(r), /It is in the startup index from your next session\./);
  const l0 = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
  assert.match(l0, /### release-notes-are-written-in-english \(rule\)/);
});
