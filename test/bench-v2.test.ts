import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { corpus, parseCliArgs } from '../bench/codex-pilot.js';
import { assertProfile, profile, verifyOfflineRequest } from '../bench/codex-session.js';
import { HomeGuard, snapshotHome } from '../bench/guard.js';
import { cell, compareFlatAndTreeTargets, core, coreStops, createLedger, createRunDirectory, executePlan, filterPlan, FULL_SESSION_LIMIT, fullRemaining, remaining, scoreNewChat, scoreNoise, scoreSpaces, summarizeScaleStrata, treeBuildSessionBudget } from '../bench/pilot-plan.js';
import { hasLine, noiseRule, scalePrompt, scoreArtifact, spaceRules } from '../bench/pilot-scenarios.js';
import { loadPublished, resolvePublishedFile, type PublishedMemory, VERSION } from '../bench/published.js';
import { buildScaleCorpus, queries, seedScaleStore } from '../bench/scale-fixture.js';
import * as compiler from '../src/compiler.js';
import * as config from '../src/config.js';
import * as frontmatter from '../src/frontmatter.js';

function fixture(run: (root: string) => void) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-bench-test-'));
  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('AC-41, AC-78: reject an unapproved profile and a component resolving to the checkout', () => {
  assert.doesNotThrow(() => assertProfile(profile));
  for (const mismatch of [{ engine: 'claude' }, { model: 'other' }, { speed: 'fast' }]) {
    assert.throws(() => assertProfile({ ...profile, ...mismatch }), /GPT-6 Luna/);
  }
  fixture((root) => {
    const packageDir = path.join(root, 'package');
    fs.mkdirSync(packageDir);
    const local = path.join(root, 'local-mcp.js');
    fs.writeFileSync(local, '');
    fs.symlinkSync(local, path.join(packageDir, 'mcp.js'));
    assert.throws(() => resolvePublishedFile(packageDir, 'mcp.js', 'MCP server'), /MCP server/);
  });
});

test('AC-43, AC-56: mark before launch, keep changed copy, restore, and preserve marker if restore fails', () => {
  fixture((root) => {
    const home = path.join(root, 'home');
    const state = path.join(root, 'guard');
    const evidence = path.join(root, 'evidence');
    const protectedFile = path.join(home, 'AGENTS.md');
    const marker = path.join(state, 'unfinished.json');
    fs.mkdirSync(home);
    fs.writeFileSync(protectedFile, 'original');
    const guard = new HomeGuard(home, state, ['AGENTS.md']);
    const result = guard.run(evidence, () => {
      assert.ok(fs.existsSync(marker));
      fs.writeFileSync(protectedFile, 'changed');
      return 'result';
    });
    assert.deepEqual(result, { result: 'result', changedRoles: ['home agent instructions'] });
    assert.equal(fs.readFileSync(protectedFile, 'utf8'), 'original');
    assert.equal(fs.readFileSync(path.join(evidence, 'real-home-after', 'AGENTS.md'), 'utf8'), 'changed');
    assert.equal(fs.existsSync(marker), false);

    fs.writeFileSync(path.join(root, 'blocked'), 'regular file');
    assert.throws(() => guard.run(path.join(root, 'blocked'), () => {
      fs.writeFileSync(protectedFile, 'changed again');
    }), /restore failed/);
    assert.ok(fs.existsSync(marker));
  });
});

test('AC-70, AC-79: unfinished session keeps the later owner edit and the before copy', () => {
  fixture((root) => {
    const home = path.join(root, 'home');
    const state = path.join(root, 'guard');
    fs.mkdirSync(home);
    const protectedFile = path.join(home, 'AGENTS.md');
    fs.writeFileSync(protectedFile, 'original');
    const guard = new HomeGuard(home, state, ['AGENTS.md']);
    const pid = Number(execFileSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }));
    const before = snapshotHome(home, ['AGENTS.md']);
    fs.writeFileSync(path.join(state, 'unfinished.json'), JSON.stringify({ pid, before }));
    fs.writeFileSync(protectedFile, 'owner edit');
    assert.throws(() => guard.reconcile(), /owner recovery.*home agent instructions/);
    assert.equal(fs.readFileSync(protectedFile, 'utf8'), 'owner edit');
    const recoveryDir = fs.readdirSync(state).find((name) => name.startsWith('recovery-'));
    assert.ok(recoveryDir);
    const observed = JSON.parse(fs.readFileSync(path.join(state, recoveryDir, 'observed.json'), 'utf8'));
    const saved = JSON.parse(fs.readFileSync(path.join(state, recoveryDir, 'before.json'), 'utf8'));
    assert.equal(Buffer.from(observed.files['AGENTS.md'], 'base64').toString(), 'owner edit');
    assert.deepEqual(saved, before);
  });
});

test('AC-57: persistent reservations count, and a two-session cell needs both slots before starting', () => {
  fixture((root) => {
    const ledger = createLedger(root, 2);
    ledger.reserve('interrupted');
    const resumed = createLedger(root, 2);
    assert.equal(resumed.available(), 1);
    const next = cell('S-new-chat', 'C', 300);
    const results: string[] = [];
    executePlan(() => assert.fail('Must not start the cell'), resumed.available,
      (result) => results.push(result.status), () => assert.fail('Must not build a tree'), [next], []);
    assert.deepEqual(results, ['unstarted']);
    resumed.reserve('last');
    assert.throws(() => resumed.reserve('overrun'), /ceiling/);
  });
});

test('AC-81: every unsuccessful core result stops the core and every later block', () => {
  const first = cell('S-new-chat', 'C', 300);
  const next = cell('S-scale', 'C', 300);
  const later = cell('S-scale', 'C', 300, 'tree');
  for (const status of ['failed', 'invalid', 'unavailable'] as const) {
    const results: string[] = [];
    const stop = executePlan((candidate) => {
      assert.equal(candidate, first);
      return { status };
    }, () => 30, (result) => results.push(result.status),
    () => assert.fail('Must not build a tree'), [first, next], [[later]]);
    assert.match(stop ?? '', /Core block stopped/);
    assert.deepEqual(results, [status, 'unstarted', 'unstarted']);
  }
});

test('AC-81: a valid failed A control is a measurement, an invalid one stops the core', () => {
  const control = cell('S-new-chat', 'A', 300);
  const treatment = cell('S-new-chat', 'C', 300);
  assert.equal(coreStops(control, { status: 'failed', reason: 'Application miss' }), false);
  assert.equal(coreStops(control, { status: 'invalid' }), true);
  assert.equal(coreStops(control, { status: 'unavailable' }), true);
  assert.equal(coreStops(control, { status: 'failed', stop: true }), true);
  assert.equal(coreStops(treatment, { status: 'failed' }), true);
  const results: string[] = [];
  const stop = executePlan((candidate) => ({ status: candidate.setup === 'A' ? 'failed' : 'passed' }), () => 30,
    (result) => results.push(`${result.id}:${result.status}`), () => assert.fail('Must not build a tree'),
    [treatment, control], [[cell('S-noise', 'C', 20)]]);
  assert.equal(stop, undefined);
  assert.deepEqual(results, ['S-new-chat-300-C:passed', 'S-new-chat-300-A:failed', 'S-noise-20-C:passed']);
});

test('AC-57, AC-81: a rerun gets its own run directory and keeps the shared session count', () => {
  fixture((root) => {
    createLedger(path.join(root, 'sessions'), 30).reserve('first-run');
    assert.equal(path.basename(createRunDirectory(root)), 'run-01');
    assert.equal(path.basename(createRunDirectory(root)), 'run-02');
    assert.equal(createLedger(path.join(root, 'sessions'), 30).available(), 29);
  });
});

test('AC-47, AC-63, AC-64, AC-73, AC-77: artifact and capture verdicts stay independent', () => {
  assert.equal(scoreArtifact('{"one":"two"}', { one: 'two', another: 'one' }), false);
  assert.equal(scoreArtifact('{"one":"two","unrelated":"marker"}', { one: 'two' }), false);
  assert.equal(scoreArtifact('{"one":"two"}', { one: 'two' }), true);
  assert.equal(scoreNewChat(true, null).status, 'passed');
  assert.equal(scoreNewChat(false, null).status, 'failed');
  assert.equal(scoreNewChat(false, false).reason, 'Capture miss');
  assert.deepEqual(scoreNewChat(true, false),
    { status: 'failed', reason: 'Capture miss', capture: false, application: true });
  assert.equal(scoreNoise('missing', false, false, false, true).reason, 'no proposal');
  assert.equal(scoreNoise('pending', false, false, true, false).status, 'failed');
  assert.equal(scoreNoise('pending', false, false, false, true).status, 'passed');
});

test('AC-61, AC-62, AC-72, AC-76: missing space probes remain unknown and one leak fails the cell', () => {
  const x = { index: 'present', search: 'present', fetch: 'present', global: 'absent' } as const;
  const y = { index: 'absent', search: 'absent', fetch: 'absent', global: 'absent' } as const;
  assert.equal(scoreSpaces(x, y, true, true).status, 'passed');
  assert.equal(scoreSpaces(x, y, false, true).status, 'failed');
  for (const route of ['index', 'search', 'fetch', 'global'] as const) {
    assert.equal(scoreSpaces(x, { ...y, [route]: 'unknown' }, true, true).status, 'invalid');
    assert.equal(scoreSpaces(x, { ...y, [route]: 'present' }, true, true).reason, `Space leak on ${route} route`);
  }
});

test('AC-74, AC-78: loadPublished defaults to 0.11.0, rejects mismatched versions and in-checkout prefixes', async () => {
  assert.equal(VERSION, '0.11.0');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-bench-published-'));
  try {
    const checkout = path.join(root, 'checkout');
    const insidePrefix = path.join(checkout, 'prefix');
    const outsidePrefix = path.join(root, 'outside-prefix');
    const pkgDir = path.join(outsidePrefix, 'node_modules', '@fabersep', 'memory');
    fs.mkdirSync(insidePrefix, { recursive: true });
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({
      name: '@fabersep/memory',
      version: '0.7.0',
      bin: { 'faber-memory': 'dist/src/cli.js' },
    }));
    await assert.rejects(
      () => loadPublished(insidePrefix, checkout),
      /outside the checkout/,
    );
    await assert.rejects(
      () => loadPublished(outsidePrefix, checkout),
      /Expected published @fabersep\/memory@0\.11\.0/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('AC-60, AC-71: scale summary reports counts per stratum and separates differing reachability pairs', () => {
  const flatTargets = [
    { id: 'accounts-timeout', stratum: 'index-reachable', applied: true },
    { id: 'billing-timeout', stratum: 'search-only', applied: false },
    { id: 'orders-timeout', stratum: 'index-reachable', applied: true },
  ];
  const treeTargets = [
    { id: 'accounts-timeout', stratum: 'index-reachable', applied: true },
    { id: 'billing-timeout', stratum: 'search-only', applied: true },
    { id: 'orders-timeout', stratum: 'search-only', applied: false },
  ];
  assert.deepEqual(summarizeScaleStrata(flatTargets), {
    'index-reachable': { applied: 2, total: 2 },
    'search-only': { applied: 0, total: 1 },
  });
  const compared = compareFlatAndTreeTargets(flatTargets, treeTargets);
  assert.deepEqual(compared.flatStrata, {
    'index-reachable': { applied: 2, total: 2 },
    'search-only': { applied: 0, total: 1 },
  });
  assert.deepEqual(compared.treeStrata, {
    'index-reachable': { applied: 1, total: 1 },
    'search-only': { applied: 1, total: 2 },
  });
  assert.deepEqual(compared.matchedReachability.map(({ id }) => id), ['accounts-timeout', 'billing-timeout']);
  assert.deepEqual(compared.differingReachability, [{
    id: 'orders-timeout',
    flatStratum: 'index-reachable',
    treeStratum: 'search-only',
    flatApplied: true,
    treeApplied: false,
  }]);
});

test('AC-57: session ledger counts reservations past 99 slots', () => {
  fixture((root) => {
    const ledger = createLedger(root, 105);
    for (let i = 1; i <= 100; i += 1) {
      ledger.reserve(`slot-${i}`);
    }
    assert.equal(ledger.used(), 100);
    assert.equal(ledger.available(), 5);
  });
});

test('AC-43: HomeGuard.runAsync restores real-home edits after an async probe', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-bench-async-guard-'));
  try {
    const home = path.join(root, 'home');
    const state = path.join(root, 'guard');
    const evidence = path.join(root, 'evidence');
    const protectedFile = path.join(home, 'AGENTS.md');
    fs.mkdirSync(home);
    fs.writeFileSync(protectedFile, 'original');
    const guard = new HomeGuard(home, state, ['AGENTS.md']);
    const { result, changedRoles } = await guard.runAsync(evidence, async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      fs.writeFileSync(protectedFile, 'async-changed');
      return 'ok';
    });
    assert.equal(result, 'ok');
    assert.deepEqual(changedRoles, ['home agent instructions']);
    assert.equal(fs.readFileSync(protectedFile, 'utf8'), 'original');
    assert.equal(fs.readFileSync(path.join(evidence, 'real-home-after', 'AGENTS.md'), 'utf8'), 'async-changed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('wire-check: empty Markdown does not false-match layout A or C, and B2 requires non-empty Markdown', () => {
  const basePayload = {
    model: profile.model,
    reasoning: { effort: profile.effort },
    service_tier: 'default',
    input: 'Return a JSON object.',
  };
  assert.deepEqual(verifyOfflineRequest(JSON.stringify(basePayload), 'A', ''), {
    fullMarkdown: false,
    faberInstructions: false,
    faberToolVisibility: 'absent',
  });
  assert.deepEqual(verifyOfflineRequest(JSON.stringify(basePayload), 'A', '   \n'), {
    fullMarkdown: false,
    faberInstructions: false,
    faberToolVisibility: 'absent',
  });
  const cPayload = {
    ...basePayload,
    instructions: '<!-- faber-memory:start -->\n# Memory\n<!-- faber-memory:end -->',
    tools: [{ name: 'memory_search' }, { name: 'memory_get' }],
  };
  assert.deepEqual(verifyOfflineRequest(JSON.stringify(cPayload), 'C', ''), {
    fullMarkdown: false,
    faberInstructions: true,
    faberToolVisibility: 'observed',
  });
  const rules = '# Scale Rules\nUse header X-Test: 1\n';
  const b2Payload = {
    ...basePayload,
    instructions: rules,
  };
  assert.deepEqual(verifyOfflineRequest(JSON.stringify(b2Payload), 'B2', rules), {
    fullMarkdown: true,
    faberInstructions: false,
    faberToolVisibility: 'absent',
  });
  assert.throws(() => verifyOfflineRequest(JSON.stringify(basePayload), 'B2', ''), /layout mismatch for B2/);
  assert.throws(() => verifyOfflineRequest(JSON.stringify(b2Payload), 'A', rules), /layout mismatch for A/);
});

test('S-noise and S-spaces rule keywords are disjoint from the 300-rule scale corpus and S-scale requests bare profile IDs', () => {
  const entries = buildScaleCorpus(300, config.defaultConfig().tokenBudget, { compiler, config, frontmatter }, true);
  assert.equal(entries.length, 300);
  assert.equal(
    entries.some((entry) => entry.id.startsWith(`${noiseRule.key}-`) || entry.tags.includes(noiseRule.key)),
    false,
  );
  const spaceWords = [...spaceRules.project.label.split(' '), ...spaceRules.global.label.split(' ')];
  for (const word of spaceWords) {
    assert.equal(
      entries.some((entry) => entry.id.split('-').includes(word) || entry.tags.some((t) => t === word || t.startsWith(word) || word.startsWith(t))),
      false,
      `Expected S-spaces word "${word}" to be disjoint from scale corpus`,
    );
  }
  assert.match(scalePrompt, /only the configuration profile ID/i);
});

test('progressive L0 reachability recognizes expanded entry headings and legacy references', () => {
  assert.equal(hasLine('### ledger-folio (rule)\n\nEntry body.', 'ledger-folio'), true);
  assert.equal(hasLine('See `ledger-folio` for details.', 'ledger-folio'), true);
  assert.equal(hasLine('### ledger-folio-extra (rule)', 'ledger-folio'), false);
});

test('FR-08, FR-10: fullRemaining covers 20/100/300/1000 with per-size trees inside FULL_SESSION_LIMIT', () => {
  const builtSizes: number[] = [];
  const saved: Array<{ id: string; status: string }> = [];
  let used = 0;
  const stopped = executePlan(
    (candidate) => {
      used += candidate.sessions;
      return { status: 'passed' };
    },
    () => FULL_SESSION_LIMIT - used,
    (result) => saved.push({ id: result.id, status: result.status }),
    (size) => {
      used += treeBuildSessionBudget(size);
      builtSizes.push(size);
      return { status: 'passed' };
    },
    core,
    fullRemaining,
  );
  assert.equal(stopped, undefined);
  assert.deepEqual(builtSizes, [300, 100, 1000]);
  assert.equal(saved.some(({ status }) => status === 'unstarted'), false);
  assert.ok(used <= FULL_SESSION_LIMIT, `Expected ${used} <= ${FULL_SESSION_LIMIT}`);
});

test('protocol v2: 20-rule corpus sets all 20 entries to l0: line while 100/300/1000 keep 5 search-only targets', () => {
  const localMemory = { compiler, config, frontmatter } as unknown as PublishedMemory;
  const entries20 = corpus(localMemory, 20);
  assert.equal(entries20.length, 20);
  assert.equal(entries20.every(({ l0 }) => l0 === 'line'), true);
  assert.equal(entries20.find(({ id }) => id === 'billing-timeout')?.l0, 'line');

  fixture((root) => {
    const compiled = seedScaleStore(root, entries20, localMemory);
    assert.equal(compiled.shownEntryIdsBySpace?.get('scale')?.has('accounts-timeout'), true);
    assert.equal(compiled.shownEntryIdsBySpace?.get('scale')?.has('billing-timeout'), true);
    assert.match(compiled.output, /orbit-23-2/);
    assert.match(compiled.output, /orbit-28-7/);
  });

  const reservedIds = new Set(queries.map(({ direct }) => direct.replace(' ', '-')));
  for (const size of [100, 300, 1000]) {
    const entries = corpus(localMemory, size);
    assert.equal(entries.length, size);
    const noneIds = entries.filter(({ l0 }) => l0 === 'none').map(({ id }) => id);
    assert.equal(noneIds.length, reservedIds.size, `Expected ${reservedIds.size} l0: none entries at size ${size}`);
    assert.deepEqual(new Set(noneIds), reservedIds);
    assert.equal(entries.filter(({ l0 }) => l0 === 'line').length, size - reservedIds.size);
  }
});

// 14 FR-05 (FRT-25): a selected scale C cell, flat or tree, brings its same-size B2 baseline into the run.
test('protocol v2: --only parses selectors and filters to targeted rerun blocks without 300-rule flat C or A cells', () => {
  const parsed = parseCliArgs([
    '--package-prefix', '/tmp/prefix',
    '--full',
    '--only', 'S-scale-20,S-scale-100-C-tree',
    '--only', 'S-scale-300-C-tree,S-scale-1000,S-scale-20',
  ]);
  assert.deepEqual(parsed.only, ['S-scale-20', 'S-scale-100-C-tree', 'S-scale-300-C-tree', 'S-scale-1000']);
  assert.throws(() => parseCliArgs(['--package-prefix', '/tmp/prefix', '--only']), /Usage:/);
  assert.throws(() => parseCliArgs(['--package-prefix', '/tmp/prefix', '--only', 'S-scale-20,']), /Usage:/);

  const allFullCells = [...core, ...fullRemaining.flat()];
  const targeted = filterPlan(core, fullRemaining, parsed.only, allFullCells);
  assert.deepEqual(targeted.core, []);
  assert.deepEqual(
    targeted.remaining.map((block) => block.map(({ id }) => id)),
    [
      ['S-scale-300-B2', 'S-scale-300-C-tree'],
      ['S-scale-100-B2', 'S-scale-100-C-tree'],
      ['S-scale-20-C', 'S-scale-20-B2', 'S-scale-20-A'],
      ['S-scale-1000-C', 'S-scale-1000-B2', 'S-scale-1000-A', 'S-scale-1000-C-tree'],
    ],
  );

  const viaTreeKeyword = filterPlan(core, fullRemaining, ['S-scale-20', 'tree', 'S-scale-1000'], allFullCells);
  assert.deepEqual(viaTreeKeyword, targeted);

  const builtSizes: number[] = [];
  const ranIds: string[] = [];
  let used = 0;
  const stopped = executePlan(
    (candidate) => {
      used += candidate.sessions;
      ranIds.push(candidate.id);
      return { status: 'passed' };
    },
    () => 30 - used,
    () => {},
    (size) => {
      used += treeBuildSessionBudget(size);
      builtSizes.push(size);
      return { status: 'passed' };
    },
    targeted.core,
    targeted.remaining,
  );
  assert.equal(stopped, undefined);
  assert.deepEqual(builtSizes, [300, 100, 1000]);
  assert.equal(ranIds.some((id) => id.includes('-300-') && !id.endsWith('-tree') && !id.endsWith('-B2')), false);
  assert.equal(ranIds.length, 11);

  assert.throws(
    () => filterPlan(core, remaining, ['S-scale-1000'], allFullCells),
    /pass --full/,
  );
  assert.throws(
    () => filterPlan(core, fullRemaining, ['S-scale-500'], allFullCells),
    /Unknown --only selector "S-scale-500"/,
  );
});
