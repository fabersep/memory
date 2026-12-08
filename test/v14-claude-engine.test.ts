import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as compiler from '../src/compiler.js';
import * as configModule from '../src/config.js';
import * as engines from '../src/engines.js';
import * as frontmatter from '../src/frontmatter.js';
import * as mcp from '../src/mcp.js';
import { BLOCK_START } from '../src/index.js';
import {
  checkClaude, claudeProfile, claudeSession, claudeUsage, configureClaude, inspectClaude, inspectClaudeRequest,
  NATIVE_INDEX_LINES, nativeReachability, parseClaudeEvents, projectSlug, withClaudeAuth, type ClaudeWorkspace,
} from '../bench/claude-session.js';
import { claudeMain, claudePlan, corpus, offlineArtifact, offlineSession, parseCliArgs } from '../bench/codex-pilot.js';
import { cell } from '../bench/pilot-plan.js';
import { hash, nativeMemoryOrder, runScenario, scalePrompt, scoreArtifact } from '../bench/pilot-scenarios.js';
import { type PublishedMemory } from '../bench/published.js';
import { cachedInputTokens, uncachedInputTokens } from '../bench/usage.js';
import { makeTempDir } from './helpers.js';

// Feature 14 FR-07: Claude Code as a benchmark engine, with its own memory as setup B (FRT-40..FRT-43).

const localMemory = {
  compiler, config: configModule, engines, frontmatter, mcp,
  metadata: { files: { cli: fileURLToPath(new URL('../src/cli.js', import.meta.url)) } },
} as unknown as PublishedMemory;

/** A stream-json transcript: two model requests (the first split over two content blocks) and a result. */
function claudeStream(answer: string, options: { model?: string; mcp?: boolean; nativeRead?: boolean } = {}): string {
  const model = options.model ?? claudeProfile.model;
  const usage = (input: number, created: number, read: number, output: number) => ({
    input_tokens: input, cache_creation_input_tokens: created, cache_read_input_tokens: read, output_tokens: output,
  });
  const toolName = options.nativeRead ? 'Read' : 'mcp__faber-memory__memory_search';
  const toolInput = options.nativeRead ? { file_path: '/tmp/h/.claude/projects/x/memory/billing-timeout.md' } : { query: 'billing timeout' };
  return [
    { type: 'system', subtype: 'init', model, tools: [], mcp_servers: options.mcp ? [{ name: 'faber-memory', status: 'connected' }] : [] },
    { type: 'assistant', message: { id: 'm1', model, content: [{ type: 'text', text: 'Looking.' }], usage: usage(10, 2000, 15000, 30) }, parent_tool_use_id: null },
    { type: 'assistant', message: { id: 'm1', model, content: [{ type: 'tool_use', id: 't1', name: toolName, input: toolInput }], usage: usage(10, 2000, 15000, 30) }, parent_tool_use_id: null },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
    { type: 'assistant', message: { id: 'm2', model, content: [{ type: 'text', text: answer }], usage: usage(5, 300, 17000, 20) }, parent_tool_use_id: null },
    { type: 'result', subtype: 'success', is_error: false, result: answer, total_cost_usd: 0.0021,
      usage: usage(15, 2300, 32000, 50) },
  ].map((event) => JSON.stringify(event)).join('\n') + '\n';
}

test('FRT-40: Claude scale cells run in an isolated home with the same task, check and accounting', () => {
  assert.deepEqual(claudePlan([]).remaining.flat().map(({ id }) => id), [
    'S-scale-20-C', 'S-scale-20-B', 'S-scale-100-C', 'S-scale-100-B',
    'S-scale-300-C', 'S-scale-300-B', 'S-scale-1000-C', 'S-scale-1000-B',
  ]);
  assert.deepEqual(claudePlan(['S-scale-300']).remaining.flat().map(({ id }) => id), ['S-scale-300-C', 'S-scale-300-B']);
  assert.deepEqual(claudePlan(['S-scale-20-A', 'S-scale-20-C']).remaining.flat().map(({ id }) => id), ['S-scale-20-C', 'S-scale-20-A'],
    'a selected C does not bring B2 in; A or B2 runs only when named');
  assert.throws(() => claudePlan(['S-new-chat-20']), /Unknown --only selector/);
  assert.equal(parseCliArgs(['--package-prefix', '/tmp/p', '--engine', 'claude']).engine, 'claude');
  assert.throws(() => parseCliArgs(['--package-prefix', '/tmp/p', '--engine', 'claude', '--full']), /Usage:/);

  const tmp = makeTempDir('faber-frt-claude-');
  const realHome = path.join(tmp, 'real-home');
  const configure = (options: Parameters<typeof configureClaude>[0]) => configureClaude({ ...options, realHome });
  for (const size of [20, 300]) {
    const entries = corpus(localMemory, size);
    for (const setup of ['C', 'B', 'A'] as const) {
      const candidate = cell('S-scale', setup, size);
      const root = fs.mkdtempSync(path.join(tmp, `${setup}-${size}-`));
      const seen: string[] = [];
      const outcome = runScenario(candidate, root, '/usr/bin/false', localMemory, entries, (name, prepared, prompt) => {
        const claudeHome = prepared as ClaudeWorkspace;
        assert.equal(prepared.env.HOME, root, 'HOME is the temporary root, never the real home');
        assert.equal(prepared.env.CLAUDE_CONFIG_DIR, path.join(root, '.claude'));
        inspectClaude(claudeHome, setup);
        const config = path.join(root, '.claude');
        const settings = JSON.parse(fs.readFileSync(path.join(config, 'settings.json'), 'utf8'));
        assert.ok(settings.permissions.deny.some((rule: string) => rule.includes(realHome)), 'writes under the real home are denied');
        const nativeIndex = path.join(config, 'projects', projectSlug(prepared.workspace), 'memory', 'MEMORY.md');
        if (setup === 'C') {
          const block = fs.readFileSync(path.join(config, 'CLAUDE.md'), 'utf8');
          assert.match(block, new RegExp(BLOCK_START));
          const l0 = localMemory.config.getCompiledL0Path(prepared.env.FABER_MEMORY_HOME);
          assert.ok(block.includes(`@${l0}`) && fs.existsSync(l0), 'the imported index file exists');
          const servers = JSON.parse(fs.readFileSync(claudeHome.mcpConfig!, 'utf8')).mcpServers;
          assert.deepEqual(Object.keys(servers), ['faber-memory']);
          assert.equal(servers['faber-memory'].env.FABER_MEMORY_HOME, prepared.env.FABER_MEMORY_HOME);
        } else {
          assert.equal(claudeHome.mcpConfig, undefined);
        }
        if (setup === 'B') {
          const lines = fs.readFileSync(nativeIndex, 'utf8').trimEnd().split('\n');
          assert.equal(lines.length, size, 'one index line per rule, in corpus order');
          assert.equal(lines[0], `- [${entries[0].id}](${entries[0].id}.md) — ${entries[0].summary}`);
          assert.match(fs.readFileSync(path.join(path.dirname(nativeIndex), `${entries[0].id}.md`), 'utf8'), /^---\nname: /);
        }
        const evidence = fs.mkdtempSync(path.join(tmp, 'evidence-'));
        const answer = offlineArtifact(name, prepared, localMemory, setup);
        const session = claudeSession(claudeHome, prompt, evidence, (executable, args, options) => {
          assert.equal(executable, '/usr/bin/false');
          assert.equal(args[args.indexOf('--model') + 1], claudeProfile.model);
          assert.equal(args[args.indexOf('--effort') + 1], claudeProfile.effort);
          assert.ok(args.includes('--strict-mcp-config'));
          assert.equal(args.includes('--mcp-config'), setup === 'C');
          assert.equal(options.env.HOME, root);
          return { status: 0, stdout: claudeStream(answer, { mcp: setup === 'C', nativeRead: setup === 'B' }), stderr: '' };
        });
        assert.equal(session.state, 'valid');
        assert.equal(session.requests, 2, 'blocks of one request share a message ID');
        assert.equal(session.costUsd, 0.0021);
        assert.equal(session.nativeReads, setup === 'B' ? 1 : 0);
        assert.equal(session.memoryCalls, setup === 'B' ? 0 : 1);
        seen.push(prompt);
        return session;
      }, undefined, configure);
      assert.equal(outcome.status, 'passed', `${candidate.id}: ${outcome.reason}`);
      assert.deepEqual(seen, [scalePrompt], 'the same task as the Codex cells');
      assert.equal(outcome.taskHash, hash(scalePrompt));
      if (setup === 'B') {
        assert.deepEqual((outcome.targets as Array<{ stratum: string }>).map(({ stratum }) => stratum), ['index-reachable', 'index-reachable']);
      }
    }
  }
  // Codex has no verified native memory: setup B stays unavailable there.
  assert.equal(runScenario(cell('S-scale', 'B', 20), fs.mkdtempSync(path.join(tmp, 'codex-')), '/usr/bin/false', localMemory,
    corpus(localMemory, 20), () => assert.fail('no session')).status, 'unavailable');
  // A session on another model, or a C session without its connected memory server, is not valid.
  const prepared = configureClaude({ executable: '/usr/bin/false', root: fs.mkdtempSync(path.join(tmp, 'p-')), workspace: tmp,
    memoryHome: path.join(tmp, 'mh'), memory: localMemory, index: '# Memory (L0)\n', realHome });
  const evidence = fs.mkdtempSync(path.join(tmp, 'profile-'));
  assert.equal(claudeSession(prepared, 'x', evidence,
    () => ({ status: 0, stdout: claudeStream('{}', { model: 'claude-sonnet-5-5', mcp: true }), stderr: '' })).state, 'invalid-profile');
  assert.equal(claudeSession(prepared, 'x', fs.mkdtempSync(path.join(tmp, 'mcp-')),
    () => ({ status: 0, stdout: claudeStream('{}', { mcp: false }), stderr: '' })).state, 'failed');
});

test('FRT-41: missing Claude Code or sign-in marks every cell unavailable before any session', async () => {
  const tmp = makeTempDir('faber-frt-claude-');
  assert.deepEqual(checkClaude(null, tmp), { available: false, reason: 'Claude Code (claude) is not installed' });
  assert.deepEqual(checkClaude('/usr/bin/false', tmp, () => '2.1.337 (Claude Code)\n'),
    { available: false, reason: 'Claude Code (claude) is not signed in with a credentials file' });
  assert.deepEqual(checkClaude('/usr/bin/false', tmp, () => 'oops'),
    { available: false, reason: 'Claude Code (claude) version could not be read' });
  fs.mkdirSync(path.join(tmp, '.claude'));
  fs.writeFileSync(path.join(tmp, '.claude', '.credentials.json'), '{"token":"a"}');
  assert.deepEqual(checkClaude('/usr/bin/false', tmp, () => '2.1.337 (Claude Code)\n'), { available: true, cliVersion: 'claude 2.1.337 (Claude Code)' });

  // The sign-in is in the isolated home only during the session; a refreshed sign-in is written back.
  const prepared = configureClaude({ executable: '/usr/bin/false', root: fs.mkdtempSync(path.join(tmp, 'p-')), workspace: tmp,
    memoryHome: path.join(tmp, 'mh'), memory: localMemory, realHome: tmp });
  const isolated = path.join(prepared.env.CLAUDE_CONFIG_DIR, '.credentials.json');
  withClaudeAuth(prepared, () => {
    assert.equal(fs.readFileSync(isolated, 'utf8'), '{"token":"a"}');
    fs.writeFileSync(isolated, '{"token":"b"}');
  }, tmp);
  assert.equal(fs.existsSync(isolated), false);
  assert.equal(fs.readFileSync(path.join(tmp, '.claude', '.credentials.json'), 'utf8'), '{"token":"b"}');
  await withClaudeAuth(prepared, async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.ok(fs.existsSync(isolated), 'an asynchronous action keeps the sign-in until it settles');
  }, tmp);
  assert.equal(fs.existsSync(isolated), false);

  // With claude missing, the run reports every planned cell unavailable and starts no session.
  const printed: string[] = [];
  const log = console.log;
  const pathBefore = process.env.PATH;
  const homeBefore = process.env.HOME;
  process.env.PATH = fs.mkdtempSync(path.join(tmp, 'empty-path-'));
  process.env.HOME = fs.mkdtempSync(path.join(tmp, 'empty-home-'));
  console.log = (text: string) => printed.push(text);
  try {
    await claudeMain(parseCliArgs(['--package-prefix', '/nonexistent', '--engine', 'claude', '--live']));
  } finally {
    console.log = log;
    process.env.PATH = pathBefore;
    process.env.HOME = homeBefore;
  }
  const report = JSON.parse(printed.join('\n'));
  assert.equal(report.liveSessions, 0);
  assert.equal(report.results.length, 8);
  assert.ok(report.results.every((r: { status: string; reason: string }) =>
    r.status === 'unavailable' && r.reason === 'Claude Code (claude) is not installed'));
});

test('FRT-42: the wire check sees the native index cut at its limit and the FaberSEP index and tools', () => {
  const entries = corpus(localMemory, 300);
  assert.equal(nativeReachability(entries, 'billing-timeout'), 'index-reachable');
  assert.equal(nativeReachability(entries, entries[NATIVE_INDEX_LINES].id), 'file-only');
  assert.equal(nativeReachability(entries, 'missing'), 'file-only');
  const nativeText = entries.slice(0, NATIVE_INDEX_LINES).map((e) => `> - [${e.id}](${e.id}.md) — ${e.summary}`).join('\\n');
  const nativeBody = JSON.stringify({
    model: claudeProfile.model, system: [{ type: 'text', text: 'You are Claude Code.' }],
    tools: [{ name: 'Read' }, { name: 'ToolSearch' }], messages: [{ role: 'user', content: [{ type: 'text', text: nativeText }] }],
  });
  assert.deepEqual(inspectClaudeRequest(nativeBody, entries), {
    model: claudeProfile.model, nativeIndexLines: NATIVE_INDEX_LINES, ruleBodies: 0, faberIndex: false, memoryTools: [], otherMcpTools: [],
  });
  const faberBody = JSON.stringify({
    model: claudeProfile.model, system: [{ type: 'text', text: 'You are Claude Code.' }], tools: [{ name: 'ToolSearch' }],
    messages: [{ role: 'user', content: [{ type: 'text', text: '# Memory (L0)\n- `billing-timeout` (rule)\nDeferred: mcp__faber-memory__memory_get\nmcp__faber-memory__memory_search' }] }],
  });
  const seen = inspectClaudeRequest(faberBody, entries);
  assert.equal(seen.faberIndex, true);
  assert.equal(seen.nativeIndexLines, 0);
  assert.deepEqual(seen.memoryTools, ['mcp__faber-memory__memory_search', 'mcp__faber-memory__memory_get'],
    'deferred MCP tools are found by their listed names');
});

test('FRT-43: Claude usage counts cache writes as uncached input and keeps unreported fields n/a', () => {
  const usage = claudeUsage({ input_tokens: 15, cache_creation_input_tokens: 2300, cache_read_input_tokens: 32000, output_tokens: 50 });
  assert.deepEqual(usage, { input_tokens: 34315, cached_input_tokens: 32000, cache_creation_input_tokens: 2300, output_tokens: 50 });
  assert.equal(cachedInputTokens(usage), 32000);
  assert.equal(uncachedInputTokens(usage), 2315);
  const partial = claudeUsage({ input_tokens: 15, output_tokens: 5 });
  assert.equal(partial?.input_tokens, null);
  assert.equal(uncachedInputTokens(partial), null);
  assert.equal(claudeUsage(undefined), null);
  const parsed = parseClaudeEvents(claudeStream('{}'));
  assert.equal(parsed.requestRecords?.requests, 2);
  assert.deepEqual(parsed.requestModels, [claudeProfile.model]);
  // Sub-agent requests are not counted as the main conversation's requests.
  const sub = JSON.stringify({ type: 'assistant', parent_tool_use_id: 't1', message: { id: 'm9', model: 'claude-haiku-5-5', content: [],
    usage: { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 } } });
  assert.equal(parseClaudeEvents(`${claudeStream('{}')}${sub}\n`).requestRecords?.requests, 2);
  assert.equal(parseClaudeEvents('{"type":"result","subtype":"success","result":"{}"}').requestRecords, null);
});

test('FRT-40: a single code fence around the JSON answer is accepted; other wrapping is not', () => {
  const expected = { accounts: 'orbit-28-7', billing: 'orbit-23-2' };
  const json = JSON.stringify(expected);
  assert.equal(scoreArtifact(json, expected), true);
  assert.equal(scoreArtifact(`\`\`\`json\n${json}\n\`\`\``, expected), true);
  assert.equal(scoreArtifact(`\`\`\`\n${json}\n\`\`\`\n`, expected), true);
  assert.equal(scoreArtifact(`Here it is:\n\`\`\`json\n${json}\n\`\`\``, expected), false);
  assert.equal(scoreArtifact(`\`\`\`json\n{"accounts":"orbit-28-7"}\n\`\`\``, expected), false);
});

test('FRT-44: the late variant puts the target rules last in the native index, outside the part a session sees', () => {
  assert.deepEqual(claudePlan(['late']).remaining.flat().map(({ id }) => id), ['S-scale-300-B-late', 'S-scale-1000-B-late']);
  assert.deepEqual(claudePlan(['S-scale-300']).remaining.flat().map(({ id }) => id), ['S-scale-300-C', 'S-scale-300-B'],
    'a size selector does not bring the late variant in');
  assert.ok(claudePlan([]).remaining.flat().every(({ nativeOrder }) => nativeOrder === undefined));
  assert.throws(() => claudePlan(['S-scale-100-B-late']), /Unknown --only selector/, 'no late variant where every line is seen');

  const entries = corpus(localMemory, 300);
  const late = nativeMemoryOrder(entries, 'late');
  assert.equal(late.length, entries.length);
  assert.deepEqual(late.slice(-2).map(({ id }) => id).sort(), ['accounts-timeout', 'billing-timeout']);
  assert.deepEqual(nativeMemoryOrder(entries).map(({ id }) => id), entries.map(({ id }) => id));

  const tmp = makeTempDir('faber-frt-claude-late-');
  const candidate = claudePlan(['S-scale-300-B-late']).remaining.flat()[0];
  const root = fs.mkdtempSync(path.join(tmp, 'late-'));
  const outcome = runScenario(candidate, root, '/usr/bin/false', localMemory, entries, (name, prepared, prompt) => {
    const index = path.join(prepared.env.CLAUDE_CONFIG_DIR!, 'projects', projectSlug(prepared.workspace), 'memory', 'MEMORY.md');
    const lines = fs.readFileSync(index, 'utf8').trimEnd().split('\n');
    assert.ok(lines.findIndex((line) => line.includes('[billing-timeout]')) >= NATIVE_INDEX_LINES);
    assert.equal(prompt, scalePrompt);
    return offlineSession(offlineArtifact(name, prepared, localMemory, 'B'));
  }, undefined, (options) => configureClaude({ ...options, realHome: tmp }));
  assert.equal(outcome.status, 'passed');
  assert.deepEqual((outcome.targets as Array<{ stratum: string }>).map(({ stratum }) => stratum), ['file-only', 'file-only']);
});
