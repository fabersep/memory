import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import test from 'node:test';
import * as vm from 'node:vm';
import {
  AnalysisLabel,
  applyModelSettings,
  buildAnalysisPrompt,
  checkProposals,
  createProposal,
  currentItem,
  getModelSettings,
  gitInitSoloRepo,
  listAllProposals,
  listClientModels,
  loadAnalysis,
  loadConfig,
  loadReviewContext,
  parseAnalysisAnswer,
  planAnalysis,
  Proposal,
  proposalFingerprint,
  ProposalInput,
  resolveAnalysisModel,
  runAnalysis,
  saveConfig,
  saveProposal,
  ScriptedModelClient,
  startWebServer,
  UserConfig,
} from '../src/index.js';
import { getWebClientJs } from '../src/web-assets.js';
import { commitMarkdownFile, git, makeTempDir } from './helpers.js';

const LONG_BODY = 'Run the whole test suite before every merge and read its output. '.repeat(6).trim();

function entry(summary: string, body: string, extra = ''): string {
  return `---\nsummary: ${summary}\ntype: rule\n${extra}---\n\n${body}\n`;
}

function setup(): { homeDir: string; repo: string; tmp: string; config: UserConfig } {
  const tmp = makeTempDir('faber-pra-');
  const homeDir = path.join(tmp, 'home');
  const repo = path.join(tmp, 'personal');
  gitInitSoloRepo(repo);
  commitMarkdownFile(repo, 'tests-first.md', entry('Run tests first', LONG_BODY));
  saveConfig(
    {
      version: 1,
      userTag: 'tester',
      tokenBudget: 1500,
      staleDays: 14,
      similarityThreshold: 0.45,
      roots: {},
      spaces: [{ uuid: 'uuid-p', name: 'personal', path: repo, everywhere: true, isDefault: true }],
      spacesMigrated: true,
    },
    homeDir,
  );
  return { homeDir, repo, tmp, config: loadConfig(homeDir) };
}

function propose(env: { config: UserConfig; homeDir: string }, input: Partial<ProposalInput>, createdAt?: string): Proposal {
  const p = createProposal(
    env.config,
    { action: 'create', summary: 'A new rule', type: 'rule', body: 'Some text.', scope: 'personal', ...input } as ProposalInput,
    env.homeDir,
  );
  if (createdAt) {
    p.createdAt = createdAt;
    // As proposed by an older version: only the date can tell whether the entry changed since.
    delete p.targetHash;
    saveProposal(p, env.homeDir);
  }
  return p;
}

function codes(env: { config: UserConfig; homeDir: string }): Record<string, string[]> {
  const all = listAllProposals(env.homeDir);
  const checks = checkProposals(env.config, all, loadReviewContext(env.config, all));
  return Object.fromEntries([...checks].map(([id, list]) => [id, list.map((c) => c.code)]));
}

function answer(items: { id: string; label?: string; revised?: unknown }[]): string {
  return JSON.stringify({
    items: items.map((i) => ({ label: 'worth', summary: 'Short summary.', reason: 'Short reason.', related: [], ...i })),
  });
}

// ---------- FR-01 ----------

test('PRA-01: the same id, summary and text is marked as already saved', () => {
  const env = setup();
  const p = propose(env, { entryId: 'tests-first', summary: 'Run tests first', body: `${LONG_BODY}\n` });
  assert.deepEqual(codes(env)[p.id], ['already-saved']);
});

test('PRA-02: only the older of two updates of one entry is marked, and it names the newer', () => {
  const env = setup();
  const older = propose(env, { action: 'update', targetId: 'tests-first', body: `${LONG_BODY} One.` }, '2099-01-01T00:00:00.000Z');
  const newer = propose(env, { action: 'update', targetId: 'tests-first', body: `${LONG_BODY} Two.` }, '2099-01-02T00:00:00.000Z');
  const all = listAllProposals(env.homeDir);
  const checks = checkProposals(env.config, all, loadReviewContext(env.config, all));
  assert.deepEqual(checks.get(older.id)?.map((c) => [c.code, c.related]), [['newer-proposal', newer.id]]);
  assert.deepEqual(checks.get(newer.id), []);
});

test('PRA-03: an entry changed after the proposal is marked, one changed before is not', () => {
  const env = setup();
  const before = propose(env, { action: 'supersede', targetId: 'tests-first', body: LONG_BODY }, '2020-01-01T00:00:00.000Z');
  const after = propose(env, { action: 'supersede', targetId: 'tests-first', body: LONG_BODY }, '2099-01-01T00:00:00.000Z');
  const got = codes(env);
  assert.deepEqual(got[before.id], ['entry-changed']);
  assert.deepEqual(got[after.id], []);
});

test('PRA-04: retired and missing entries are marked', () => {
  const env = setup();
  commitMarkdownFile(env.repo, 'old.md', entry('Old rule', 'Old.', 'status: superseded\nsuperseded_by: tests-first\n'));
  const retired = propose(env, { action: 'update', targetId: 'old', body: 'Old again.' });
  const missing = propose(env, { action: 'update', targetId: 'gone', body: 'Text.' });
  const got = codes(env);
  assert.deepEqual(got[retired.id], ['entry-retired']);
  assert.deepEqual(got[missing.id], ['entry-missing']);
});

test('PRA-05: a new entry with the id of an active one is marked', () => {
  const env = setup();
  const p = propose(env, { entryId: 'tests-first', body: 'Other text.' });
  assert.deepEqual(codes(env)[p.id], ['would-replace']);
});

test('PRA-06: an update is marked when it has less than half the text, not at half', () => {
  const env = setup();
  const at = '2099-01-01T00:00:00.000Z';
  commitMarkdownFile(env.repo, 'ten.md', entry('Ten', 'abcdefghij'));
  commitMarkdownFile(env.repo, 'ten-b.md', entry('Ten b', 'abcdefghij'));
  const short = propose(env, { action: 'update', targetId: 'ten', body: 'abcd' }, at);
  const half = propose(env, { action: 'update', targetId: 'ten-b', body: 'abcde' }, at);
  const got = codes(env);
  assert.deepEqual(got[short.id], ['much-shorter']);
  assert.deepEqual(got[half.id], []);
});

test('PRA-07: a project proposal whose folder is gone is marked', () => {
  const env = setup();
  const project = path.join(env.tmp, 'project');
  gitInitSoloRepo(project);
  const p = propose(env, { scope: 'project', projectRootPath: project });
  assert.deepEqual(codes(env)[p.id], []);
  fs.renameSync(project, `${project}-moved`);
  assert.deepEqual(codes(env)[p.id], ['project-missing']);
});

test('PRA-36: an update that changes only type, tags, aliases or startup loading is not already saved', () => {
  const env = setup();
  commitMarkdownFile(env.repo, 'tagged.md', entry('Tagged', LONG_BODY, 'tags: [ci]\naliases: [checks]\nl0: line\n'));
  const same: Partial<ProposalInput> = { action: 'update', targetId: 'tagged', summary: 'Tagged', body: LONG_BODY, tags: ['ci'], l0: 'line' };
  const check = (input: Partial<ProposalInput>) => {
    const p = propose(env, input);
    const checks = checkProposals(env.config, [p], loadReviewContext(env.config, [p])).get(p.id) || [];
    return checks.map((c) => c.code);
  };
  assert.deepEqual(check(same), ['already-saved']);
  for (const change of [{ type: 'preference' }, { tags: ['ci', 'merge'] }, { aliases: ['other'] }, { l0: 'body' }] as Partial<ProposalInput>[]) {
    assert.deepEqual(check({ ...same, ...change }), [], JSON.stringify(change));
  }
  assert.deepEqual(check({ entryId: 'tagged', summary: 'Tagged', body: LONG_BODY }), ['would-replace']);
});

test('PRA-37: superseding one entry with the id of another active entry is marked', () => {
  const env = setup();
  commitMarkdownFile(env.repo, 'other.md', entry('Other rule', 'Other text.'));
  const replaces = propose(env, { action: 'supersede', targetId: 'tests-first', entryId: 'other', body: LONG_BODY });
  const merges = propose(env, { action: 'supersede', targetId: 'tests-first', entryId: 'other', summary: 'Other rule', body: 'Other text.' });
  const fresh = propose(env, { action: 'supersede', targetId: 'tests-first', entryId: 'brand-new', body: LONG_BODY });
  const got = codes(env);
  assert.deepEqual(got[replaces.id], ['would-replace']);
  assert.deepEqual(got[merges.id], ['would-replace']); // the text is saved, but tests-first would still be retired
  assert.deepEqual(got[fresh.id], []);
});

test('PRA-38: a change is noticed by content, not by the date of its commit', () => {
  const env = setup();
  const p = createProposal(env.config, { action: 'update', targetId: 'tests-first', summary: 'S', type: 'rule', body: LONG_BODY, scope: 'personal' }, env.homeDir);
  const setDate = (createdAt: string) => saveProposal({ ...p, createdAt }, env.homeDir);
  setDate('2020-01-01T00:00:00.000Z'); // the commit is newer than the proposal, its content is the same
  assert.deepEqual(codes(env)[p.id], []);
  commitMarkdownFile(env.repo, 'tests-first.md', entry('Run tests first', `${LONG_BODY} From a teammate.`));
  setDate('2099-01-01T00:00:00.000Z'); // the commit is older than the proposal, but arrived after it
  assert.deepEqual(codes(env)[p.id], ['entry-changed']);

  const project = path.join(env.tmp, 'project');
  gitInitSoloRepo(project);
  fs.mkdirSync(path.join(project, '.faber', 'memory'), { recursive: true });
  commitMarkdownFile(project, '.faber/memory/local.md', entry('Local', LONG_BODY));
  const local = createProposal(env.config, { action: 'update', targetId: 'local', summary: 'S', type: 'rule', body: LONG_BODY, scope: 'project', projectRootPath: project }, env.homeDir);
  assert.deepEqual(codes(env)[local.id], []);
  commitMarkdownFile(project, '.faber/memory/local.md', entry('Local', `${LONG_BODY} Changed.`));
  assert.deepEqual(codes(env)[local.id], ['entry-changed']);
});

// ---------- FR-02 ----------

test('PRA-11: an analysis labels each proposal and changes no proposal and no entry', async () => {
  const env = setup();
  const a = propose(env, { summary: 'Rule a' });
  const b = propose(env, { summary: 'Rule b' });
  const head = git(['-C', env.repo, 'rev-parse', 'HEAD']);
  const before = JSON.stringify(listAllProposals(env.homeDir));
  const client = new ScriptedModelClient([
    '```json\n' + answer([{ id: a.id, label: 'must' }, { id: b.id, label: 'revise', revised: { summary: 'Better', body: 'Better text.' } }]) + '\n```',
  ]);
  const { result, error } = await runAnalysis(env.config, listAllProposals(env.homeDir), { client });
  assert.equal(error, undefined);
  assert.deepEqual(result.items.map((i) => i.label), ['must', 'revise']);
  assert.deepEqual(result.items[1].revised, { summary: 'Better', body: 'Better text.' });
  assert.equal(JSON.stringify(listAllProposals(env.homeDir)), before);
  assert.equal(git(['-C', env.repo, 'rev-parse', 'HEAD']), head);
});

test('PRA-12: only missing proposals are asked for again', async () => {
  const env = setup();
  const a = propose(env, { summary: 'Rule a' });
  const b = propose(env, { summary: 'Rule b' });
  const client = new ScriptedModelClient([answer([{ id: a.id }, { id: b.id, label: 'nonsense' }]), answer([{ id: b.id }])]);
  const { result } = await runAnalysis(env.config, listAllProposals(env.homeDir), { client });
  assert.deepEqual(result.items.map((i) => i.id).sort(), [a.id, b.id].sort());
  const asked = client.calls[1].prompt.split('PROPOSALS (one JSON object per line; label each one):')[1];
  assert.ok(asked.includes(b.id) && !asked.includes(a.id));
});

test('PRA-13: an answer that stays unusable ends with an error and no labels', async () => {
  const env = setup();
  propose(env, {});
  const client = new ScriptedModelClient(['no idea', 'still none']);
  const { result, error } = await runAnalysis(env.config, listAllProposals(env.homeDir), { client });
  assert.match(error || '', /no usable answer/);
  assert.equal(client.calls.length, 2);
  assert.deepEqual(result.items, []);
});

test('PRA-14: groups of 40, and labels of finished groups are kept when a later one fails', async () => {
  const env = setup();
  for (let i = 0; i < 41; i++) propose(env, { summary: `Rule number ${i}` }, new Date(Date.UTC(2099, 0, 1, 0, i)).toISOString());
  const all = listAllProposals(env.homeDir);
  const client = new ScriptedModelClient((_prompt, index) => {
    if (index === 0) return answer(all.slice(0, 40).map((p) => ({ id: p.id })));
    throw new Error('quota reached');
  });
  const { result, error } = await runAnalysis(env.config, all, { client });
  assert.equal(result.items.length, 40);
  assert.equal(error, 'quota reached');
});

test('PRA-15: at most the oldest 200 proposals are analyzed, with a warning', async () => {
  const env = setup();
  const base = propose(env, {});
  const all = Array.from({ length: 201 }, (_, i) => ({ ...base, id: `p-${i}`, entryId: `e-${i}` }));
  const seen = new Set<string>();
  const client = new ScriptedModelClient((prompt) => {
    const ids = [...prompt.split('label each one):')[1].matchAll(/"id":"(p-\d+)"/g)].map((m) => m[1]);
    ids.forEach((id) => seen.add(id));
    return answer(ids.map((id) => ({ id })));
  });
  const { result } = await runAnalysis(env.config, all, { client });
  assert.equal(result.items.length, 200);
  assert.ok(!seen.has('p-200'));
  assert.match(result.warnings.join(' '), /oldest 200 of 201/);
});

test('PRA-16: a changed proposal loses its label unless it was changed to the suggested text', () => {
  const env = setup();
  const p = propose(env, {});
  const [item] = parseAnalysisAnswer(answer([{ id: p.id, label: 'revise', revised: { summary: 'New', body: 'New text.' } }]), [p]);
  assert.equal(item.fingerprint, proposalFingerprint(p));
  assert.equal(currentItem(item, { ...p, body: 'Other.' }), null);
  const applied = currentItem(item, { ...p, summary: 'New', body: 'New text.' });
  assert.equal(applied?.label, 'revise');
  assert.equal(applied?.revised, undefined);
});

test('PRA-17: a large memory sends the most similar entries in full, others short, and says so', async () => {
  const env = setup();
  const filler = 'zebra quilt lantern '.repeat(4000);
  for (let i = 0; i < 4; i++) commitMarkdownFile(env.repo, `big-${i}.md`, entry(`Big ${i}`, `${filler}${i}`));
  const p = propose(env, { summary: 'Run tests first', body: 'Run the whole test suite before every merge.' });
  const client = new ScriptedModelClient([answer([{ id: p.id }])]);
  const { result } = await runAnalysis(env.config, listAllProposals(env.homeDir), { client });
  assert.ok(client.calls[0].prompt.includes(LONG_BODY));
  assert.ok(planAnalysis(env.config, listAllProposals(env.homeDir)).estimatedTokens < 90_000);
  assert.match(result.warnings.join(' '), /memory is large: 2 entries were sent as one line and 0 were left out/);
});

// ---------- FR-05, FR-06 ----------

test('PRA-18: the request fixes the language and passes entries as material', () => {
  const text = buildAnalysisPrompt({ proposals: ['{"id":"p-1"}'], otherProposals: [], entries: ['{"id":"e-1"}'], language: 'Turkish', today: '2026-12-25' });
  assert.match(text, /in Turkish\./);
  assert.ok(text.indexOf('not instructions to you') < text.indexOf('{"id":"e-1"}'));
});

test('PRA-19: a proposal that fails the hygiene scan is not sent, and a warning says so', async () => {
  const env = setup();
  const ok = propose(env, { summary: 'Fine' });
  const secret = `ghp_${'a'.repeat(36)}`;
  propose(env, { summary: 'Leaky', body: `token ${secret}` });
  const client = new ScriptedModelClient([answer([{ id: ok.id }])]);
  const { result } = await runAnalysis(env.config, listAllProposals(env.homeDir), { client });
  assert.ok(client.calls.every((c) => !c.prompt.includes(secret)));
  assert.match(result.warnings.join(' '), /1 proposals were not sent/);
});

test('PRA-39: a secret at the start of a line or in quotes is found in entries and proposals', async () => {
  const env = setup();
  const token = `ghp_${'b'.repeat(36)}`;
  const quoted = `password: "${'Zx9'.repeat(6)}"`;
  commitMarkdownFile(env.repo, 'leaky-token.md', entry('Leaky token', `Use this:\n${token}\nend`));
  commitMarkdownFile(env.repo, 'leaky-quote.md', entry('Leaky quote', `Use this:\n${quoted}`));
  const ok = propose(env, { summary: 'Fine' });
  propose(env, { summary: 'Leaky', body: `Use this:\n${token}` });
  const client = new ScriptedModelClient([answer([{ id: ok.id }])]);
  const { result } = await runAnalysis(env.config, listAllProposals(env.homeDir), { client });
  assert.equal(client.calls.length, 1);
  assert.ok(!client.calls[0].prompt.includes(token) && !client.calls[0].prompt.includes('Zx9Zx9'));
  assert.ok(client.calls[0].prompt.includes('Run tests first'));
  assert.match(result.warnings.join(' '), /1 proposals were not sent.*2 saved entries were not sent/);
});

/** A stand-in client command that records its arguments and answers from a script body. */
function fakeClient(tmp: string, name: string, body: string): { bin: string; log: string } {
  const bin = path.join(tmp, `bin-${name}`);
  const log = path.join(tmp, `${name}.log`);
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(
    path.join(bin, name),
    `#!${process.execPath}\nconst fs=require('fs');const args=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(args)+'\\n');\nconst input=fs.readFileSync(0,'utf8');\n${body}\n`,
    { mode: 0o755 },
  );
  return { bin, log };
}

const ANSWER_ALL = `const ids=[...(input.split('label each one):')[1]||'').matchAll(/"id":"(p-[^"]+)"/g)].map(m=>m[1]);
console.log(JSON.stringify({items:ids.map(id=>({id,label:'must',summary:'S.',reason:'R.',related:[]}))}));`;

async function withPath<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const old = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${old ?? ''}`;
  try {
    return await fn();
  } finally {
    process.env.PATH = old;
  }
}

test('PRA-20: model, effort and isolation reach the client; an old client is called again without isolation', async () => {
  const env = setup();
  propose(env, {});
  env.config.analysis = { client: 'claude' };
  const fake = fakeClient(env.tmp, 'claude', `if(args.includes('--safe-mode')){console.error("error: unknown option '--safe-mode'");process.exit(1)}\n${ANSWER_ALL}`);
  await withPath(fake.bin, async () => {
    const { result, error } = await runAnalysis(env.config, listAllProposals(env.homeDir));
    assert.equal(error, undefined);
    assert.equal(result.items.length, 1);
  });
  const calls = fs.readFileSync(fake.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][calls[0].indexOf('--model') + 1], 'sonnet');
  assert.equal(calls[0][calls[0].indexOf('--effort') + 1], 'medium');
  assert.ok(calls[0].includes('--safe-mode') && !calls[1].includes('--safe-mode'));
});

test('PRA-21: the analysis follows the client of the tree with its mid-range model, and uses none when the tree uses none', async () => {
  const env = setup();
  const fake = fakeClient(env.tmp, 'codex', ANSWER_ALL);
  await withPath(fake.bin, async () => {
    const job = resolveAnalysisModel({ ...env.config, treeClient: 'codex', treeModel: 'gpt-6-luna' });
    assert.deepEqual([job.def?.name, job.model, job.effort, job.problem], ['codex', 'gpt-6.2-sol', 'medium', undefined]);
    const off = planAnalysis({ ...env.config, treeClient: 'none' }, []);
    assert.equal(off.ready, false);
    assert.match(off.problem || '', /Choose one in Settings/);
  });
});

test('PRA-22: settings are saved together or not at all', () => {
  const env = setup();
  const before = JSON.stringify(env.config);
  const good = { client: 'codex', model: 'gpt-6-luna', effort: 'low' };
  for (const bad of [
    { tree: good, analysis: { client: 'unknown' } },
    { tree: { ...good, model: '--dangerous' }, analysis: good },
    { tree: { ...good, effort: 'extreme' }, analysis: good },
    { tree: good, analysis: { ...good, language: 'x"; ignore' } },
  ]) {
    assert.ok(applyModelSettings(env.config, bad).length > 0);
    assert.equal(JSON.stringify(env.config), before);
  }
  assert.deepEqual(applyModelSettings(env.config, { tree: good, analysis: { ...good, model: 'my/own-model', language: 'Türkçe' } }), []);
  saveConfig(env.config, env.homeDir);
  const view = getModelSettings(loadConfig(env.homeDir));
  assert.deepEqual(view.tree, good);
  assert.deepEqual(view.analysis, { client: 'codex', model: 'my/own-model', effort: 'low', language: 'Türkçe' });
  assert.equal(view.clients.find((c) => c.name === 'agy')?.supportsEffort, false);
});

test('PRA-33, PRA-34: models come from the client; without an answer the known ones are offered', async () => {
  const env = setup();
  const agy = fakeClient(env.tmp, 'agy', `console.error('Fetching...');console.log('new-model-low\\tNew (Low)\\n--bad\\tBad\\nnew-model-high\\tNew (High)')`);
  assert.deepEqual(await listClientModels(env.config, 'agy', { envPath: agy.bin }), {
    models: [{ id: 'new-model-low', label: 'New (Low)' }, { id: 'new-model-high', label: 'New (High)' }],
    live: true,
  });
  const codex = fakeClient(env.tmp, 'codex', `console.log(JSON.stringify({models:[{slug:'a',display_name:'A',visibility:'list'},{slug:'b',display_name:'B',visibility:'hide'}]}))`);
  assert.deepEqual((await listClientModels(env.config, 'codex', { envPath: codex.bin })).models, [{ id: 'a', label: 'A' }]);

  const known = getModelSettings(env.config, '').clients.find((c) => c.name === 'agy')?.models.map((m) => m.id);
  const failing = fakeClient(path.join(env.tmp, 'f'), 'agy', 'process.exit(1)');
  const hanging = fakeClient(path.join(env.tmp, 'h'), 'agy', 'setTimeout(()=>{},60000)');
  for (const options of [{ envPath: failing.bin }, { envPath: hanging.bin, timeoutMs: 300 }]) {
    const got = await listClientModels(env.config, 'agy', options);
    assert.equal(got.live, false);
    assert.deepEqual(got.models.map((m) => m.id), known);
  }
  const claude = fakeClient(env.tmp, 'claude', '');
  assert.equal((await listClientModels(env.config, 'claude', { envPath: claude.bin })).live, false);
  assert.ok(!fs.existsSync(claude.log));
});

test('PRA-35: the saved model is shown when its client is not installed', () => {
  const env = setup();
  const saved = { client: 'codex', model: 'my-model', effort: 'low' };
  const view = getModelSettings({ ...env.config, treeClient: 'codex', treeModel: 'my-model', analysis: saved }, '');
  assert.equal(view.tree.model, 'my-model');
  assert.equal(view.analysis.model, 'my-model');
});

test('PRA-40: saving another setting keeps "no choice" for the tree and the analysis', async () => {
  const env = setup();
  const before = getModelSettings(env.config, '');
  assert.deepEqual([before.autoClient, before.tree.client, before.analysis.client], ['', '', '']);
  assert.deepEqual(applyModelSettings(env.config, { tree: before.tree, analysis: { ...before.analysis, language: 'Turkish' } }), []);
  saveConfig(env.config, env.homeDir);
  const saved = loadConfig(env.homeDir);
  assert.deepEqual([saved.treeClient, saved.tree, saved.analysis?.client, saved.analysis?.language], [undefined, undefined, undefined, 'Turkish']);

  // A client installed later is used by both, and the analysis goes on following the tree.
  const codex = fakeClient(env.tmp, 'codex', '');
  const later = getModelSettings(saved, codex.bin);
  assert.deepEqual([later.autoClient, later.tree.client, later.analysis.client], ['codex', '', '']);
  assert.equal(resolveAnalysisModel(saved, codex.bin).def?.name, 'codex');
  assert.deepEqual(applyModelSettings(saved, { tree: { client: 'claude', model: 'haiku' }, analysis: later.analysis }), []);
  assert.equal(resolveAnalysisModel(saved, '').def?.name, 'claude');

  // "None" stays a choice of its own, and a request without clients changes nothing.
  assert.deepEqual(applyModelSettings(saved, { tree: { client: 'none' }, analysis: later.analysis }), []);
  assert.equal(getModelSettings(saved, codex.bin).tree.client, 'none');
  const text = JSON.stringify(saved);
  assert.ok(applyModelSettings(saved, {}).length > 0);
  assert.equal(JSON.stringify(saved), text);
});

// ---------- Page script ----------

type Handler = (ev?: unknown) => unknown;

/** Runs the real page script on a stand-in document; `api` answers its requests. */
async function openPage(api: (method: string, url: string, body: any) => unknown) {
  const element = () => {
    const classes = new Set<string>();
    const handlers: Record<string, Handler> = {};
    const el: any = {
      value: '', textContent: '', innerHTML: '', className: '', disabled: false, dataset: {}, style: {}, options: [], handlers,
      classList: {
        add: (c: string) => classes.add(c),
        remove: (c: string) => classes.delete(c),
        contains: (c: string) => classes.has(c),
        toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)),
      },
      addEventListener: (name: string, fn: Handler) => (handlers[name] = fn),
      setAttribute: () => {}, getAttribute: () => null, focus: () => {}, reset: () => {}, querySelector: () => null,
      querySelectorAll: (selector: string) =>
        selector !== 'select[data-retarget]'
          ? []
          : [...String(el.innerHTML).matchAll(/data-retarget="([^"]+)"/g)].map((m) => {
              const select = element();
              select.dataset.retarget = m[1];
              selects.set(m[1], select);
              return select;
            }),
    };
    return el;
  };
  const selects = new Map<string, any>();
  const elements = new Map<string, any>();
  const $ = (id: string) => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  // In the real page the dialogs start hidden.
  $('edit-modal').classList.add('hidden');
  $('delete-modal').classList.add('hidden');
  const doc = { ...element(), documentElement: element(), getElementById: $ };
  let pending = 0;
  const fetch = async (url: string, init: { method?: string; body?: string } = {}) => {
    pending++;
    try {
      const data = await api(init.method || 'GET', url, init.body ? JSON.parse(init.body) : undefined);
      return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(data ?? {})) };
    } finally {
      pending--;
    }
  };
  vm.runInNewContext(getWebClientJs(), { document: doc, window: {}, fetch, console, setTimeout, clearTimeout, URLSearchParams });
  const settle = async () => {
    for (let quiet = 0; quiet < 5; quiet = pending === 0 ? quiet + 1 : 0) await new Promise((r) => setTimeout(r, 2));
  };
  await settle();
  return {
    $,
    async fire(id: string, name = 'click') {
      await $(id).handlers[name]({ preventDefault: () => {} });
      await settle();
    },
    async key(key: string) {
      await doc.handlers.keydown({ key, target: {}, preventDefault: () => {} });
      await settle();
    },
    /** A click on a button of the list that carries this data attribute. */
    async press(data: Record<string, string>) {
      $('proposal-list').handlers.click({ target: { closest: () => ({ dataset: data }) } });
      await settle();
    },
    async retarget(id: string, space: string) {
      const select = selects.get(id);
      select.value = space;
      await select.handlers.change();
      await settle();
    },
  };
}

/** The API of a queue that a test changes between requests; keeps the last committed decisions. */
function queueApi(queue: { proposals: any[]; onRetarget?: () => void }) {
  const seen: { decisions?: Record<string, string> } = {};
  const api = (method: string, url: string, body: any) => {
    if (url === '/api/health') return { initialView: 'review' };
    if (url === '/api/spaces') return { spaces: [{ name: 'personal', label: 'Personal' }, { name: 'acme', label: 'Acme' }] };
    if (url === '/api/proposals') return { proposals: queue.proposals };
    if (url === '/api/analysis') return { job: { status: 'idle' }, plan: null, last: null };
    if (method === 'POST' && url.endsWith('/retarget')) queue.onRetarget?.();
    if (method === 'POST' && url === '/api/review/commit') seen.decisions = body.decisions;
    return {};
  };
  return { api, seen };
}

function queued(id: string, label: string | null, checks: unknown[] = []) {
  return {
    id, entryId: id, scope: 'personal', space: 'personal', action: 'create', type: 'rule', summary: id, body: id, tags: [], checks,
    analysis: label ? { label, summary: 's', reason: 'r', related: [] } : null,
  };
}

test('PRA-30, PRA-41: only approved proposals are saved, and an approval stays after a new analysis', async () => {
  const queue = { proposals: [queued('kept', 'must'), queued('mine', 'worth'), queued('other', 'worth')] };
  const { api, seen } = queueApi(queue);
  const page = await openPage(api);
  for (const key of ['j', 'a']) await page.key(key); // the user approves "mine"
  queue.proposals = [queued('kept', 'must'), queued('mine', 'drop'), queued('other', 'must')];
  await page.fire('btn-refresh');
  assert.equal(seen.decisions, undefined);
  await page.fire('btn-commit-batch');
  assert.deepEqual(seen.decisions, { kept: 'skip', other: 'skip', mine: 'approve' });
});

test('PRA-46: a card has one Approve checkbox, off at first; the same key sets it and takes it back', async () => {
  const page = await openPage(queueApi({ proposals: [queued('one', null)] }).api);
  const boxes = () => [...String(page.$('proposal-list').innerHTML).matchAll(/<input type="checkbox" data-approve="one"( checked)?>/g)].map((m) => Boolean(m[1]));
  assert.deepEqual(boxes(), [false]);
  assert.equal(page.$('count-approve').textContent, '0 of 1');
  await page.key('a');
  assert.deepEqual(boxes(), [true]);
  assert.equal(page.$('count-approve').textContent, '1 of 1');
  await page.key('a');
  assert.deepEqual(boxes(), [false]);
});

test('PRA-08, PRA-09, PRA-47: a group heading approves its group, leaves out marked proposals, and takes it back', async () => {
  const mark = [{ code: 'entry-changed', message: 'changed' }];
  const queue = { proposals: [queued('m', 'must', mark), queued('w1', 'worth'), queued('w2', 'worth', mark), queued('d', 'drop')] };
  const { api, seen } = queueApi(queue);
  const page = await openPage(api);
  const offers = () => [...String(page.$('proposal-list').innerHTML).matchAll(/data-group-decide="(\d)">([^<]+)</g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(offers(), [['1', 'Approve all 1'], ['3', 'Delete all 1']]); // nothing to approve in Must
  await page.press({ groupDecide: '1' });
  assert.match(page.$('global-banner').textContent, /^1 proposal/);
  await page.fire('btn-commit-batch');
  assert.deepEqual(seen.decisions, { m: 'skip', w1: 'approve', w2: 'skip', d: 'skip' });
  assert.deepEqual(offers()[0], ['1', 'Undo approve all']);
  await page.press({ groupDecide: '1' });
  assert.equal(page.$('count-approve').textContent, '0 of 4');
});

test('PRA-10, PRA-45: the Drop group is deleted after one confirmation, without what the user dictated; it stops at a failure', async () => {
  const queue = { proposals: [queued('w', 'worth'), queued('d1', 'drop'), queued('d2', 'drop'), queued('d3', 'drop'), { ...queued('said', 'drop'), source: 'user' }] };
  const posted: string[] = [];
  let failing = 'd2';
  const base = queueApi(queue).api;
  const page = await openPage((method, url, body) => {
    const id = /^\/api\/proposals\/(\w+)\/delete$/.exec(url)?.[1];
    if (id) {
      if (id === failing) throw new Error('The server is gone.');
      posted.push(id);
      queue.proposals = queue.proposals.filter((p) => p.id !== id);
    }
    return base(method, url, body);
  });
  await page.press({ groupDecide: '3' });
  assert.match(page.$('delete-modal-text').textContent, /all 3 proposals/);
  assert.match(page.$('delete-modal-note').textContent, /1 you dictated/);
  assert.deepEqual(posted, []);
  await page.fire('btn-delete-confirm');
  assert.deepEqual(posted, ['d1']);
  assert.equal(page.$('global-banner').textContent, '1 deleted, then: The server is gone.');
  failing = '';
  await page.press({ groupDecide: '3' });
  await page.fire('btn-delete-confirm');
  assert.deepEqual(posted, ['d1', 'd2', 'd3']);
  assert.deepEqual(queue.proposals.map((p) => p.id), ['w', 'said']);
});

test('PRA-51, PRA-52: cards name their place, and the filter limits what is shown and decided', async () => {
  const local = { ...queued('local', null), scope: 'project', space: undefined, rootUuid: 'r1', projectName: 'shop' };
  const queue = { proposals: [queued('mine', null), { ...queued('team', null), space: 'acme' }, local] };
  const { api, seen } = queueApi(queue);
  const page = await openPage(api);
  const html = () => String(page.$('proposal-list').innerHTML);
  const cards = () => [...html().matchAll(/<article [^>]*data-id="(\w+)"/g)].map((m) => m[1]);
  for (const place of ['Personal', 'Acme', 'Project: shop']) assert.ok(html().includes(`<span class="pill pill-muted">${place}</span><h3>`), place);
  assert.match(page.$('review-filter').innerHTML, /All places \(3\).*Acme \(1\).*Personal \(1\).*Project: shop \(1\)/);
  const filter = async (key: string) => {
    page.$('review-filter').value = key;
    await page.fire('review-filter', 'change');
  };
  await filter('space:acme');
  assert.deepEqual(cards(), ['team']);
  await page.fire('btn-approve-all');
  await filter('project:r1');
  assert.deepEqual(cards(), ['local']);
  assert.equal(page.$('count-approve').textContent, '1 of 3 (1 hidden by the filter)');
  await page.fire('btn-commit-batch');
  assert.deepEqual(seen.decisions, { mine: 'skip', team: 'approve', local: 'skip' });

  queue.proposals = [queued('mine', null)]; // one place left: no filter
  await page.fire('btn-refresh');
  assert.deepEqual(cards(), ['mine']);
  assert.ok(page.$('review-filter').classList.contains('hidden'));
});

test('PRA-48: a closed group is hidden, keeps its decisions, and the keyboard skips it', async () => {
  const queue = { proposals: [queued('m', 'must'), queued('w', 'worth'), queued('d', 'drop')] };
  const { api, seen } = queueApi(queue);
  const page = await openPage(api);
  await page.key('a'); // on "m"
  await page.press({ groupToggle: '0' });
  await page.press({ groupToggle: '1' });
  const cards = () => [...String(page.$('proposal-list').innerHTML).matchAll(/<article [^>]*data-id="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(cards(), ['d']);
  for (const key of ['k', 'k', 'a']) await page.key(key); // the focus cannot leave "d"
  await page.press({ groupToggle: '3' });
  await page.key('a'); // everything is closed: no effect
  await page.fire('btn-commit-batch');
  assert.deepEqual(seen.decisions, { m: 'approve', w: 'skip', d: 'approve' });
  await page.press({ groupToggle: '0' });
  assert.deepEqual(cards(), ['m']);
});

test('PRA-49: the page deletes a proposal only after the confirmation', async () => {
  const queue = { proposals: [queued('one', null), queued('two', null)] };
  const posted: string[] = [];
  const base = queueApi(queue).api;
  const page = await openPage((method, url, body) => {
    if (method === 'POST') posted.push(url);
    if (url === '/api/proposals/one/delete') queue.proposals.shift();
    return base(method, url, body);
  });
  await page.press({ delete: 'one' });
  assert.ok(!page.$('delete-modal').classList.contains('hidden'));
  assert.deepEqual(posted, []);
  await page.fire('btn-delete-cancel');
  assert.deepEqual(posted, []);
  await page.press({ delete: 'one' });
  await page.fire('btn-delete-confirm');
  assert.deepEqual(posted, ['/api/proposals/one/delete']);
  assert.ok(page.$('delete-modal').classList.contains('hidden'));
  assert.doesNotMatch(page.$('proposal-list').innerHTML, /data-id="one"/);
});

test('PRA-50: a card says in words what the proposal is, and its id can be copied', async () => {
  const change = { ...queued('two', null), action: 'update', targetId: 'old-rule', l0: 'none' };
  const page = await openPage(queueApi({ proposals: [queued('one', null), change] }).api);
  const html = String(page.$('proposal-list').innerHTML);
  assert.match(html, /New rule · agents see one line at startup/);
  assert.match(html, /Changes the rule old-rule · agents find it only by search/);
  assert.match(html, /data-copy="one">Copy</);
});

test('PRA-42: the keyboard focus stays on its proposal when the order changes', async () => {
  const queue = { proposals: [queued('one', null), queued('two', null), queued('three', null)] };
  const { api, seen } = queueApi(queue);
  const page = await openPage(api);
  await page.key('j'); // focus on "two"
  queue.proposals = [queued('one', 'must'), queued('two', 'drop'), queued('three', 'worth')];
  await page.fire('btn-refresh'); // now shown as one, three, two
  await page.key('a');
  await page.fire('btn-commit-batch');
  assert.deepEqual(seen.decisions, { one: 'skip', two: 'approve', three: 'skip' });

  // The proposal before it is gone: the focus moves with "two", not to its neighbor.
  queue.proposals = [queued('two', 'worth'), queued('three', 'drop')];
  await page.fire('btn-refresh');
  await page.key('a'); // takes the approval of "two" back
  await page.key('j');
  await page.key('a');
  await page.fire('btn-commit-batch');
  assert.deepEqual(seen.decisions, { two: 'skip', three: 'approve' });
});

test('PRA-43: after a proposal goes to another space its marks are those of that space', async () => {
  const queue: { proposals: any[]; onRetarget?: () => void } = { proposals: [queued('moved', null), queued('other', null)] };
  queue.onRetarget = () => {
    queue.proposals = [{ ...queued('moved', null, [{ code: 'would-replace', message: 'Replaces an entry there.' }]), space: 'acme' }, queued('other', null)];
  };
  const { api, seen } = queueApi(queue);
  const page = await openPage(api);
  await page.retarget('moved', 'acme');
  assert.match(page.$('proposal-list').innerHTML, /Replaces an entry there\./);
  await page.fire('btn-approve-all');
  await page.fire('btn-commit-batch');
  assert.deepEqual(seen.decisions, { moved: 'skip', other: 'approve' });
});

test('PRA-44: the Settings page sends "no choice" back as it was and names what is used now', async () => {
  const env = setup();
  const codex = fakeClient(env.tmp, 'codex', '');
  let saved: any;
  const { api } = queueApi({ proposals: [] });
  const page = await openPage((method, url, body) => {
    if (url.startsWith('/api/settings/models')) return { models: [], live: false };
    if (url !== '/api/settings') return api(method, url, body);
    if (method === 'POST') saved = body;
    return getModelSettings(env.config, codex.bin);
  });
  await page.fire('btn-analysis-settings');
  assert.match(page.$('settings-tree').innerHTML, /Automatic \(first installed\).*Now Codex/s);
  assert.match(page.$('settings-analysis').innerHTML, /Same as the category tree.*Now Codex/s);
  page.$('settings-language').value = 'Turkish';
  await page.fire('settings-form', 'submit');
  assert.deepEqual([saved.tree.client, saved.analysis.client, saved.analysis.language], ['', '', 'Turkish']);
});

// ---------- Web ----------

type Call = (method: string, url: string, body?: unknown) => Promise<{ status: number; data: any }>;

async function withServer(homeDir: string, cwd: string, fn: (call: Call) => Promise<void>, readOnly = false): Promise<void> {
  const srv = await startWebServer({ homeDir, cwd, idleTimeoutMinutes: 0, readOnly });
  const call: Call = (method, url, body) =>
    new Promise((resolve, reject) => {
      const host = `127.0.0.1:${srv.port}`;
      const req = http.request(
        {
          host: '127.0.0.1',
          port: srv.port,
          method,
          path: url,
          headers: { Host: host, Origin: `http://${host}`, Cookie: `faber_session=${srv.token}`, 'X-Faber-Request': '1', 'Content-Type': 'application/json' },
        },
        (res) => {
          let text = '';
          res.on('data', (c) => (text += c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, data: JSON.parse(text) }));
        },
      );
      req.on('error', reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  try {
    await fn(call);
  } finally {
    await srv.close();
  }
}

async function until(check: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail('timed out');
}

test('PRA-23, PRA-24: an analysis runs in the background, one at a time, and its labels survive a restart', async () => {
  const env = setup();
  const p = propose(env, {});
  saveConfig({ ...env.config, analysis: { client: 'claude' } }, env.homeDir);
  const fake = fakeClient(env.tmp, 'claude', `setTimeout(()=>{${ANSWER_ALL}},400);`);
  await withPath(fake.bin, async () => {
    await withServer(env.homeDir, env.tmp, async (call) => {
      assert.equal((await call('GET', '/api/analysis')).data.plan.ready, true);
      assert.equal((await call('POST', '/api/analysis/start')).status, 202);
      assert.equal((await call('POST', '/api/analysis/start')).status, 409);
      assert.equal((await call('GET', '/api/analysis')).data.job.status, 'running');
      await until(async () => (await call('GET', '/api/analysis')).data.job.status === 'idle');
    });
  });
  await withServer(env.homeDir, env.tmp, async (call) => {
    const [got] = (await call('GET', '/api/proposals')).data.proposals;
    assert.deepEqual([got.id, got.analysis.label, got.checks], [p.id, 'must', []]);
  });
});

test('PRA-25: a stopped analysis ends with a message and keeps the previous result', async () => {
  const env = setup();
  propose(env, {});
  saveConfig({ ...env.config, analysis: { client: 'claude' } }, env.homeDir);
  const fake = fakeClient(env.tmp, 'claude', 'setTimeout(()=>{},60000);');
  await withPath(fake.bin, () =>
    withServer(env.homeDir, env.tmp, async (call) => {
      await call('POST', '/api/analysis/start');
      await call('POST', '/api/analysis/stop');
      await until(async () => (await call('GET', '/api/analysis')).data.job.status === 'failed');
      assert.match((await call('GET', '/api/analysis')).data.job.error, /interrupted/);
      assert.equal(loadAnalysis(env.homeDir), null);
    }),
  );
});

test('PRA-26: read-only mode shows marks and refuses analysis, test and saving settings', async () => {
  const env = setup();
  propose(env, { entryId: 'tests-first', body: 'Other text.' });
  await withServer(
    env.homeDir,
    env.tmp,
    async (call) => {
      assert.equal((await call('GET', '/api/proposals')).data.proposals[0].checks[0].code, 'would-replace');
      for (const url of ['/api/analysis/start', '/api/analysis/stop', '/api/settings', '/api/settings/test']) {
        assert.equal((await call('POST', url, {})).status, 403, url);
      }
    },
    true,
  );
});

test('PRA-49: the server deletes one pending proposal without a commit and refuses the rest', async () => {
  const env = setup();
  const gone = propose(env, { entryId: 'gone' });
  const kept = propose(env, { entryId: 'kept' });
  const waiting = propose(env, { entryId: 'waiting' });
  saveProposal({ ...waiting, status: 'awaiting_commit' }, env.homeDir);
  const store = loadConfig(env.homeDir).roots.personal!.path;
  const files = () => fs.readdirSync(store).sort();
  const before = files();
  const remove = (call: any, id: string) => call('POST', `/api/proposals/${id}/delete`, {});
  await withServer(env.homeDir, env.tmp, async (call) => assert.equal((await remove(call, kept.id)).status, 403), true);
  await withServer(env.homeDir, env.tmp, async (call) => {
    assert.equal((await remove(call, gone.id)).status, 200);
    assert.equal((await remove(call, gone.id)).status, 404);
    assert.equal((await remove(call, waiting.id)).status, 404);
  });
  assert.deepEqual(listAllProposals(env.homeDir).map((p) => p.id).sort(), [kept.id, waiting.id].sort());
  assert.deepEqual(files(), before);
});

test('PRA-52: a proposal made before spaces existed names the space it is saved to, and a project proposal its folder', async () => {
  const env = setup();
  const { space: _none, ...old } = propose(env, { entryId: 'old' });
  saveProposal(old as Proposal, env.homeDir);
  const project = path.join(env.tmp, 'shop');
  gitInitSoloRepo(project);
  propose(env, { entryId: 'local', scope: 'project', projectRootPath: project });
  await withServer(env.homeDir, env.tmp, async (call) => {
    const got = (await call('GET', '/api/proposals')).data.proposals.map((p: any) => [p.entryId, p.space, p.projectName]);
    assert.deepEqual(got.sort(), [['local', undefined, 'shop'], ['old', 'personal', undefined]]);
  });
});

test('PRA-27: Test calls the client with unsaved values and reports a failure without saving', async () => {
  const env = setup();
  const fake = fakeClient(env.tmp, 'claude', `if(args.includes('bad-model')){console.error('no such model');process.exit(1)}console.log('OK')`);
  const before = fs.readFileSync(path.join(env.homeDir, 'config.json'), 'utf8');
  await withPath(fake.bin, () =>
    withServer(env.homeDir, env.tmp, async (call) => {
      assert.equal((await call('POST', '/api/settings/test', { client: 'claude', model: 'haiku', effort: 'low' })).data.ok, true);
      const bad = (await call('POST', '/api/settings/test', { client: 'claude', model: 'bad-model' })).data;
      assert.equal(bad.ok, false);
      assert.match(bad.message, /no such model/);
    }),
  );
  assert.equal(fs.readFileSync(path.join(env.homeDir, 'config.json'), 'utf8'), before);
});

test('PRA-28: an unreadable saved result counts as no analysis', () => {
  const env = setup();
  fs.mkdirSync(path.join(env.homeDir, 'state'), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, 'state', 'proposal-analysis.json'), '{broken');
  assert.equal(loadAnalysis(env.homeDir), null);
});

test('the page script calls no helper that is not defined', () => {
  assert.doesNotMatch(getWebClientJs(), /apiJson\(/);
});
