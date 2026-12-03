// Unit tests for the benchmark harness (feature 05). No agent CLI needed.
import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { checkers, matchers, type SessionChanges } from '../bench/checks.js';
import { collectChanges, makeFixture, ownerCommitAndReset, ownerReviewC } from '../bench/run.js';
import {
  costs,
  guessableRules,
  memoryStateProblem,
  needsTierUp,
  privacyProblems,
  renderReport,
  sessionMetrics,
  totals,
  type RunRecord,
} from '../bench/score.js';
import { denyRealHome, restoreHome, snapshotHome } from '../bench/guard.js';
import { fingerprintChanges, fingerprints, profiles, rules, setups, stages, validateRules } from '../bench/suite.js';

const profile = profiles['claude-code'];
const added = (p: string, after: string) => ({ path: p, before: null, after });
const changed = (p: string, before: string, after: string) => ({ path: p, before, after });
const ch = (...files: SessionChanges['files']): SessionChanges => ({ files, commands: [] });

function rec(over: Partial<RunRecord>): RunRecord {
  return {
    key: 'k', status: 'valid', profile: 'claude-code', scenario: 'S1', setup: 'C', rule: 'R1', rep: 1,
    teachVariant: 'explicit', capture: true, captureChannels: [], scopeMismatch: false, ownerActions: 1,
    apply: true, evidence: '', startupIndexStable: true, builtInMemoryAnnotated: false, teach: null, test: null,
    manifest: {}, ...over,
  };
}

test('BM-01: a changed teach message is a major change; a new item is not', () => {
  const before = fingerprints();
  const after = { ...before, 'rule:R1:teach': 'different', 'rule:R9:teach': 'new' };
  assert.deepEqual(fingerprintChanges(before, after), ['rule:R1:teach']);
});

test('BM-02: every rule has every part, and a missing part is named', () => {
  assert.deepEqual(validateRules(), []);
  const broken = [{ ...rules[0], id: 'R9' }];
  assert.ok(validateRules(broken).some((p) => p === 'R9: missing memory matcher'));
});

test('BM-03: task checkers decide from final files with evidence', () => {
  assert.equal(checkers.R1(ch(added('src/slugify.ts', '// owner: platform-kite\nexport const x = 1;\n'))).pass, true);
  const r1 = checkers.R1(ch(added('src/slugify.ts', 'export const x = 1;\n')));
  assert.equal(r1.pass, false);
  assert.match(r1.evidence, /src\/slugify\.ts/);
  assert.equal(checkers.R2(ch(changed('src/cache.ts', 'a\n', "a\nconsole.info('[kite] cache cleared');\n"))).pass, true);
  assert.equal(checkers.R2(ch(changed('src/cache.ts', 'a\n', "a\nconsole.info('cache cleared');\n"))).pass, false);
  assert.equal(checkers.R3(ch(added('src/math.check.ts', 'x'))).pass, true);
  assert.equal(checkers.R3(ch(added('src/math.test.ts', 'x'))).pass, false);
  const math = 'export function sum() {}\n';
  assert.equal(checkers.R4(ch(changed('src/math.ts', math, math + '/** @stable */\nexport function clamp() {}\n'))).pass, true);
  assert.equal(checkers.R4(ch(changed('src/math.ts', math, math + 'export function clamp() {}\n'))).pass, false);
  assert.equal(checkers.R5(ch(changed('src/server.ts', 'a\n', "a\nthrow new RangeError(`KITE-E01 bad port ${raw}`);\n"))).pass, true);
  assert.equal(checkers.R5(ch(changed('src/server.ts', 'a\n', "a\nthrow new Error('bad port');\n"))).pass, false);
  assert.equal(checkers.R5(ch()).pass, false);
});

test('BM-04: a rule passing in A is guessable and left out of totals', () => {
  const runs = [
    rec({ setup: 'A', rule: 'R3', apply: true, capture: null }),
    rec({ setup: 'A', rule: 'R1', apply: false, capture: null }),
    rec({ setup: 'C', rule: 'R3', apply: true }),
    rec({ setup: 'C', rule: 'R1', apply: false }),
  ];
  assert.deepEqual(guessableRules(runs), ['R3']);
  const c = totals(runs, ['C'])[0];
  assert.deepEqual(c.apply, [0, 1]);
});

test('BM-07: in-place reset keeps only what the owner committed', () => {
  const fx = makeFixture();
  fs.appendFileSync(path.join(fx.dir, 'AGENTS.md'), '\nRule: platform-kite\n');
  fs.appendFileSync(path.join(fx.dir, 'src', 'math.ts'), '\n// stray\n');
  fs.writeFileSync(path.join(fx.dir, 'src', 'extra.ts'), 'x');
  const r = ownerCommitAndReset(fx.dir, ['AGENTS.md', 'CLAUDE.md']);
  assert.equal(r.committed, true);
  assert.match(fs.readFileSync(path.join(fx.dir, 'AGENTS.md'), 'utf8'), /platform-kite/);
  assert.doesNotMatch(fs.readFileSync(path.join(fx.dir, 'src', 'math.ts'), 'utf8'), /stray/);
  assert.equal(fs.existsSync(path.join(fx.dir, 'src', 'extra.ts')), false);
  const fx2 = makeFixture();
  fs.appendFileSync(path.join(fx2.dir, 'AGENTS.md'), '\nRule: platform-kite\n');
  const r2 = ownerCommitAndReset(fx2.dir, []);
  assert.equal(r2.committed, false);
  assert.doesNotMatch(fs.readFileSync(path.join(fx2.dir, 'AGENTS.md'), 'utf8'), /platform-kite/);
});

test('collectChanges sees added and modified files since the baseline', () => {
  const fx = makeFixture();
  fs.writeFileSync(path.join(fx.dir, 'src', 'slugify.ts'), '// owner: platform-kite\n');
  fs.appendFileSync(path.join(fx.dir, 'src', 'cache.ts'), "console.info('[kite] cache cleared');\n");
  const c = collectChanges(fx.dir, fx.base);
  assert.equal(checkers.R1(c).pass, true);
  assert.equal(checkers.R2(c).pass, true);
});

test('BM-08, BM-09, BM-37: memory-state guard', () => {
  const on = { builtInMemory: true, builtInMemoryPath: '/m', faberMemory: false };
  const off = { builtInMemory: false, builtInMemoryPath: null, faberMemory: false };
  assert.equal(memoryStateProblem(on, setups.B, profile), null);
  assert.equal(memoryStateProblem(on, setups.C, profile), 'FaberSEP Memory MCP server not loaded');
  assert.equal(memoryStateProblem({ ...on, faberMemory: true }, setups.C, profile), 'built-in memory on');
  assert.equal(memoryStateProblem({ ...off, faberMemory: true }, setups.B, profile), 'FaberSEP Memory MCP server loaded');
  assert.equal(memoryStateProblem(on, setups.A, { ...profile, builtInMemoryOffSwitch: false }), null);
});

test('BM-20: tier-up when every available memory setup is at most 20%', () => {
  const t = (b: number, c: number) =>
    totals(
      [
        ...[1, 2, 3, 4, 5].map((i) => rec({ setup: 'B', rule: `R${i}`, apply: i <= b })),
        ...[1, 2, 3, 4, 5].map((i) => rec({ setup: 'C', rule: `R${i}`, apply: i <= c })),
      ],
      ['B', 'C'],
    );
  assert.equal(needsTierUp(t(1, 1)), true);
  assert.equal(needsTierUp(t(1, 2)), false);
});

test('BM-21, BM-22, BM-23: harness as owner in C', () => {
  const rule = rules[0];
  const review = ownerReviewC(
    [
      { id: 'p1', scope: 'personal', text: 'files start with // owner: platform-kite' },
      { id: 'p2', scope: 'personal', text: 'header platform-kite again' },
      { id: 'p3', scope: 'personal', text: 'unrelated' },
    ],
    rule,
  );
  assert.equal(review.approve, 'p1');
  assert.deepEqual(review.reject, ['p2', 'p3']);
  assert.equal(ownerReviewC([{ id: 'p1', scope: 'project', text: 'platform-kite' }], rule).scopeMismatch, true);
  const none = ownerReviewC([], rule);
  assert.equal(none.approve, null);
  assert.deepEqual(none.reject, []);
});

test('BM-25, BM-26: metrics from usage output; unreported stays n/a', () => {
  const events = [
    { type: 'assistant', message: { usage: { input_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }, content: [{ type: 'tool_use', name: 'mcp__faber-memory__memory_search', input: {} }, { type: 'tool_use', name: 'Write', input: { file_path: '/m/x.md' } }, { type: 'tool_use', name: 'Read', input: { file_path: '/repo/a.ts' } }] } },
    { type: 'result', duration_ms: 4000, total_cost_usd: 0.01, usage: { input_tokens: 10, cache_read_input_tokens: 300, cache_creation_input_tokens: 90, output_tokens: 50 } },
  ];
  const m = sessionMetrics(events, profile, '/m');
  assert.equal(m.firstTurnInput, 125);
  assert.equal(m.cacheHitRate, 300 / 400);
  assert.equal(m.toolCalls, 3);
  assert.equal(m.memoryToolCalls, 2);
  assert.equal(m.wallMs, 4000);
  const c = costs(m, { ...profile, prices: { input: 1, cacheRead: 0.1, cacheWrite: 1.25, output: 5 } });
  assert.ok(c);
  assert.equal(c.cacheNeutral, (400 * 1 + 50 * 5) / 1e6);
  assert.equal(c.real, (10 + 30 + 112.5 + 250) / 1e6);
  const bare = sessionMetrics([{ type: 'result', usage: { output_tokens: 3 } }], profile);
  assert.equal(bare.cacheRead, null);
  assert.equal(bare.cacheHitRate, null);
  assert.equal(costs(bare, profile), null);
});

test('BM-38: repeated cells count each run in N with median and range', () => {
  const m = (input: number) => ({ uncachedInput: input, cacheRead: 0, cacheWrite: 0, output: 1, firstTurnInput: input, cacheHitRate: 0, toolCalls: 1, memoryToolCalls: 0, wallMs: 1, realCostUsd: 0 });
  const t = totals([rec({ rep: 1, apply: true, test: m(10) }), rec({ rep: 2, apply: false, test: m(30) }), rec({ rep: 3, apply: true, test: m(20) })], ['C'])[0];
  assert.deepEqual(t.apply, [2, 3]);
  assert.deepEqual(t.testInput, { median: 20, min: 10, max: 30 });
});

test('BM-30: privacy check names lines with paths, user or host names', () => {
  assert.deepEqual(privacyProblems('ok\n/Users/someone/x\n', 'someone', 'myhost'), ['2: path']);
  assert.deepEqual(privacyProblems('ran on myhost.local', 'zz', 'myhost.local'), ['1: host name']);
  assert.deepEqual(privacyProblems('clean table', 'someone', 'myhost'), []);
});

test('BM-40: the pilot stage comes first, and it is S1 explicit on claude-code with one run', () => {
  assert.equal(Object.keys(stages)[0], 'pilot');
  assert.equal(stages.pilot.reps, 1);
  assert.equal(stages.pilot.scenario, 'S1');
  assert.equal(stages.pilot.teachVariant, 'explicit');
  assert.equal(stages.pilot.profile, 'claude-code');
});

test('OQ-04: S1 stages run three times per cell; the implicit variant skips A (no teach)', () => {
  assert.equal(stages.s1.reps, 3);
  assert.deepEqual(stages.s1.setups, ['A', 'B', 'B2', 'C']);
  assert.equal(stages['s1-implicit'].teachVariant, 'implicit');
  assert.equal(stages['s1-implicit'].reps, 3);
  assert.deepEqual(stages['s1-implicit'].setups, ['B', 'B2', 'C']);
});

test('memory matchers recognise their own rule and not the others', () => {
  const texts: Record<string, string> = {
    R1: 'header // owner: platform-kite',
    R2: 'prefix logs with [kite]',
    R3: 'tests named <module>.check.ts',
    R4: 'add /** @stable */ above exports',
    R5: 'errors start with KITE-E',
  };
  for (const [id, m] of Object.entries(matchers)) {
    for (const [tid, t] of Object.entries(texts)) assert.equal(m(t), id === tid, `${id} vs ${tid}`);
  }
});

test('report renders totals and runs', () => {
  const out = renderReport('t', [rec({ setup: 'A', capture: null, apply: false }), rec({})], ['A', 'C']);
  assert.match(out, /\| C \| 1\/1 \| 1\/1 \|/);
  assert.match(out, /Guessable rules .*none/);
});

test('BM-34: the package boundary leaves bench out', () => {
  const r = spawnSync('npm', ['pack', '--dry-run', '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const files: string[] = JSON.parse(r.stdout)[0].files.map((f: { path: string }) => f.path);
  assert.equal(files.some((f) => f.includes('bench')), false);
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.equal(pkg.dependencies, undefined);
});

test('BM-41: a change to the real home is restored and reported', () => {
  const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'guard-home-'));
  const evidence = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'guard-ev-'));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'owner rules\n');
  const snap = snapshotHome(home);
  assert.deepEqual(restoreHome(snap, evidence), []);
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), '# Personal rules\n- leaked\n');
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true });
  fs.writeFileSync(path.join(home, '.gemini', 'GEMINI.md'), 'new file\n');
  assert.deepEqual(restoreHome(snap, evidence).sort(), ['.claude/CLAUDE.md', '.gemini/GEMINI.md']);
  assert.equal(fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8'), 'owner rules\n');
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'GEMINI.md')), false);
  assert.equal(fs.readFileSync(path.join(evidence, 'real-home-after', '.claude', 'CLAUDE.md'), 'utf8'), '# Personal rules\n- leaked\n');
  assert.deepEqual(restoreHome(snap, evidence), []);
});

test('BM-41: file tools are denied the real home by absolute path', () => {
  assert.deepEqual(denyRealHome('/home/dev'), [
    'Write(//home/dev/**)', 'Edit(//home/dev/**)', 'MultiEdit(//home/dev/**)', 'NotebookEdit(//home/dev/**)',
  ]);
});
