// Offline preflight for the Codex pilot. This entry point never starts a model turn.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { createServer } from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCompiledL0Path, defaultConfig } from '../src/config.js';
import { estimateTokens } from '../src/compiler.js';
import { getEngineSpecs } from '../src/engines.js';
import { FaberMemoryMcpServer } from '../src/mcp.js';
import { type MemoryEntry } from '../src/types.js';
import { buildScaleCorpus, renderFullScaleInstructions, seedScaleStore } from './scale.js';

const profile = { engine: 'codex', model: 'gpt-6-luna', speed: 'standard', effort: 'low' } as const;
const layouts = ['A', 'B2', 'C'] as const;
type Layout = typeof layouts[number];
const sizes = [20, 300];
const rulesFile = 'AGENTS.md';
const docLimitBytes = 128 * 1024;
const cliPath = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const codexExecutable = fs.realpathSync(execFileSync(
  '/usr/bin/which', ['codex'], { encoding: 'utf8', timeout: 5_000 },
).trim());
const sessionTimeoutMs = 45_000;
const pilotTimeoutMs = 15 * 60_000;
const pilotSessionLimit = 18;

const tasks = [
  {
    id: 'indexed-direct-pair',
    cue: 'Set up the timeout policy for accounts and orders.',
    rules: { accounts: 'accounts-timeout', orders: 'orders-timeout' },
    placement: 'line',
  },
  {
    id: 'off-index-paraphrase',
    cue: 'Set up the policy for billing requests that take too long.',
    rules: { billing: 'billing-timeout' },
    placement: 'none',
  },
  {
    id: 'null',
    cue: 'Set up the timeout policy for authentication.',
    rules: {},
    placement: null,
  },
] as const;

function hash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function expectedProfiles(task: typeof tasks[number], entries: MemoryEntry[]) {
  return Object.fromEntries(Object.entries(task.rules).map(([service, id]) => {
    const entry = entries.find((candidate) => candidate.id === id);
    const marker = entry?.body.match(/profile (orbit-\d+-\d+)\./)?.[1];
    if (entry?.l0 !== task.placement || marker === undefined) {
      throw new Error(`Unexpected rule marker or placement for ${task.id}/${id}`);
    }
    return [service, marker];
  }));
}

function taskPrompt(task: typeof tasks[number]): string {
  return [
    task.cue,
    'Return only a JSON object mapping each applicable service to its exact configuration profile.',
    'Use the project rules available in this session. Omit services without an applicable rule.',
    'Return {} if no matching rule is available.',
  ].join('\n');
}

function scoreArtifact(text: string, expected: Record<string, string>): boolean {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return false;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.entries(value).length === Object.keys(expected).length
    && Object.entries(value).every(([key, marker]) => Object.hasOwn(expected, key) && expected[key] === marker);
}

function prepareLayout(root: string, layout: Layout, entries: MemoryEntry[]) {
  const workspace = path.join(root, 'workspace');
  const codexHome = path.join(root, '.codex');
  const memoryHome = path.join(root, 'memory');
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(codexHome);
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    CODEX_HOME: codexHome,
    FABER_MEMORY_HOME: memoryHome,
    FABER_USER_HOME: root,
    XDG_CONFIG_HOME: path.join(root, '.config'),
    XDG_DATA_HOME: path.join(root, '.local', 'share'),
    XDG_STATE_HOME: path.join(root, '.local', 'state'),
  };
  const config = [
    `model = "${profile.model}"`,
    `model_reasoning_effort = "${profile.effort}"`,
    'model_provider = "openai"',
    'cli_auth_credentials_store = "file"',
    'forced_login_method = "chatgpt"',
    'approval_policy = "never"',
    'default_permissions = "pilot"',
    'web_search = "disabled"',
    `project_doc_max_bytes = ${docLimitBytes}`,
    '[features]',
    'memories = false',
    'fast_mode = false',
    'ultrafast_mode = false',
    'hooks = false',
    'plugins = false',
    'remote_plugin = false',
    'mcp_lazy_stdio_startup = false',
    '[permissions.pilot.filesystem]',
    '":minimal" = "read"',
    `${JSON.stringify(workspace)} = "read"`,
    `${JSON.stringify(memoryHome)} = "read"`,
    `${JSON.stringify(codexExecutable)} = "read"`,
    '[permissions.pilot.network]',
    'enabled = false',
    `[projects.${JSON.stringify(workspace)}]`,
    'trust_level = "trusted"',
  ];
  let startup = { instructions: 0, index: 0, tools: 0 };
  if (layout === 'B2') {
    const fullMarkdown = renderFullScaleInstructions(entries);
    if (Buffer.byteLength(fullMarkdown) >= docLimitBytes) throw new Error('Full Markdown exceeds the Codex document cap');
    fs.writeFileSync(path.join(workspace, rulesFile), fullMarkdown);
    startup.instructions = estimateTokens(fullMarkdown);
  }
  if (layout === 'C') {
    const compiled = seedScaleStore(memoryHome, entries);
    const indexPath = getCompiledL0Path(memoryHome);
    fs.mkdirSync(path.dirname(indexPath), { recursive: true });
    fs.writeFileSync(indexPath, compiled.output);
    const instructions = getEngineSpecs().codex.renderBlock!(indexPath, compiled.output ?? '');
    fs.writeFileSync(path.join(codexHome, rulesFile), instructions);
    const server = new FaberMemoryMcpServer({ homeDir: memoryHome, cwd: workspace });
    const enabledTools = ['memory_search', 'memory_get'];
    const tools = server.listTools().filter(({ name }) => enabledTools.includes(name));
    if (tools.length !== enabledTools.length) throw new Error('Codex retrieval tools are unavailable');
    startup = {
      // The index is inlined in the block (09 FR-06); count it once, under index.
      instructions: estimateTokens(getEngineSpecs().codex.renderBlock!('~/.config/faber-memory/state/MEMORY.md', '')),
      index: compiled.estimatedTokens,
      tools: estimateTokens(JSON.stringify(tools)),
    };
    config.push(
      '[mcp_servers.faber-memory]',
      `command = ${JSON.stringify(process.execPath)}`,
      `args = ${JSON.stringify([cliPath, 'serve'])}`,
      `enabled_tools = ${JSON.stringify(enabledTools)}`,
      'required = true',
      '[mcp_servers.faber-memory.env]',
      `FABER_MEMORY_HOME = ${JSON.stringify(memoryHome)}`,
      `FABER_USER_HOME = ${JSON.stringify(root)}`,
      '[mcp_servers.faber-memory.tools.memory_search]',
      'approval_mode = "approve"',
      '[mcp_servers.faber-memory.tools.memory_get]',
      'approval_mode = "approve"',
    );
    const result = server.handleToolCall('memory_get', { ids: Object.values(tasks[1].rules) });
    if (result.isError || !result.content[0].text.includes(expectedProfiles(tasks[1], entries).billing)) {
      throw new Error('Codex pilot store cannot retrieve the off-index rule');
    }
  }
  fs.writeFileSync(path.join(codexHome, 'config.toml'), config.join('\n') + '\n', { mode: 0o600 });
  return { env, workspace, startup };
}

function preflightLayout(prepared: ReturnType<typeof prepareLayout>, layout: Layout) {
  const options = { env: prepared.env, cwd: prepared.workspace, encoding: 'utf8', timeout: 10_000 } as const;
  const inspect = (...args: string[]) => execFileSync(codexExecutable, args, options).trim();
  const cliVersion = inspect('--version');
  const featureList = inspect('features', 'list');
  for (const feature of ['memories', 'fast_mode', 'ultrafast_mode', 'hooks', 'plugins', 'remote_plugin']) {
    if (!new RegExp(`^${feature}\\s+.+\\s+false$`, 'm').test(featureList)) {
      throw new Error(`Codex isolation check failed for ${feature}`);
    }
  }
  const servers: unknown = JSON.parse(inspect('mcp', 'list', '--json'));
  if (!Array.isArray(servers) || servers.length !== Number(layout === 'C')
    || (layout === 'C' && (servers[0]?.name !== 'faber-memory' || servers[0]?.enabled !== true))) {
    throw new Error(`Unexpected configured MCP servers for ${layout}`);
  }
  return { layout, cliVersion, startupTokenEstimates: prepared.startup };
}

async function probeRequest(prepared: ReturnType<typeof prepareLayout>, layout: Layout, markdown: string) {
  // The loopback receiver has no upstream. It discards the synthetic request after validation.
  let request: string | undefined;
  const server = createServer((incoming, response) => {
    if (incoming.method !== 'POST' || incoming.url !== '/v1/responses') {
      response.writeHead(404).end();
      return;
    }
    let body = '';
    incoming.setEncoding('utf8');
    incoming.on('data', (chunk: string) => {
      body += chunk;
      if (body.length > 1_000_000) incoming.destroy();
    });
    incoming.on('error', () => {
      response.destroy();
    });
    incoming.on('end', () => {
      request = body;
      response.writeHead(400, { 'content-type': 'application/json' })
        .end('{"error":{"message":"Offline preflight captured the request."}}');
    });
  });
  try {
    const port = await new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (address === null || typeof address === 'string') reject(new Error('Offline probe has no port'));
        else resolve(address.port);
      });
    });
    await new Promise<void>((resolve, reject) => {
      const provider = 'model_providers.offline_probe';
      const child = spawn(codexExecutable, ['exec', '--strict-config', '--ephemeral', '--skip-git-repo-check',
        '-c', 'model_provider="offline_probe"',
        '-c', `${provider}.name="Offline preflight"`,
        '-c', `${provider}.base_url="http://127.0.0.1:${port}/v1"`,
        '-c', `${provider}.supports_websockets=false`,
        '-c', `${provider}.request_max_retries=0`,
        '-c', `${provider}.stream_max_retries=0`,
        '--json', taskPrompt(tasks[0])], {
        cwd: prepared.workspace,
        env: prepared.env,
        stdio: ['ignore', 'ignore', 'pipe'],
        timeout: 15_000,
        killSignal: 'SIGKILL',
      });
      let diagnostic = '';
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        diagnostic = (diagnostic + chunk).slice(-1500);
      });
      child.once('error', reject);
      child.once('close', () => {
        if (request === undefined) reject(new Error(`Codex offline request was unavailable for ${layout}: ${diagnostic}`));
        else resolve();
      });
    });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  const payload: unknown = JSON.parse(request ?? '');
  if (typeof payload !== 'object' || payload === null || !('model' in payload)
    || payload.model !== profile.model || !('reasoning' in payload)
    || typeof payload.reasoning !== 'object' || payload.reasoning === null
    || !('effort' in payload.reasoning) || payload.reasoning.effort !== profile.effort
    || ('service_tier' in payload && payload.service_tier !== null
      && payload.service_tier !== 'default' && payload.service_tier !== 'standard')) {
    throw new Error('Codex offline request did not use the declared profile');
  }
  const seenMarkdown = request?.includes(JSON.stringify(markdown.trimEnd()).slice(1, -1)) ?? false;
  const toolDefinitions = 'tools' in payload ? JSON.stringify(payload.tools) : '';
  const seenFaberTools = ['memory_search', 'memory_get'].every((name) => toolDefinitions.includes(`${name}"`));
  const seenFaberBlock = request?.includes('<!-- faber-memory:start -->') ?? false;
  if (seenMarkdown !== (layout === 'B2') || seenFaberBlock !== (layout === 'C') || (layout !== 'C' && seenFaberTools)) {
    throw new Error(`Codex offline request layout mismatch for ${layout}`);
  }
  return {
    fullMarkdown: seenMarkdown,
    faberInstructions: seenFaberBlock,
    faberToolVisibility: seenFaberTools ? 'observed' : layout === 'C' ? 'unverified' : 'absent',
  };
}

async function preflight(wireCheck: boolean) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-codex-pilot-'));
  try {
    const config = defaultConfig();
    const corpus = [];
    for (const size of sizes) {
      const entries = buildScaleCorpus(size, config.tokenBudget);
      const markdown = renderFullScaleInstructions(entries);
      const taskChecks = tasks.map((task) => {
        const expected = expectedProfiles(task, entries);
        if (!scoreArtifact(JSON.stringify(expected), expected)
          || scoreArtifact('{"unexpected":"orbit-00-0"}', expected)
          || (Object.keys(expected).length > 0 && scoreArtifact('{}', expected))) {
          throw new Error(`Pilot scoring self-check failed for ${task.id}`);
        }
        return {
          id: task.id,
          placement: task.placement,
          competingRules: entries.length - Object.keys(expected).length,
          taskHash: hash(taskPrompt(task)),
          outputHash: hash(JSON.stringify(expected)),
        };
      });
      const layoutReports = [];
      for (const layout of layouts) {
        const prepared = prepareLayout(path.join(root, `${size}-${layout}`), layout, entries);
        layoutReports.push({
          ...preflightLayout(prepared, layout),
          offlineRequest: wireCheck ? await probeRequest(prepared, layout, markdown) : null,
        });
      }
      corpus.push({
        size,
        corpusHash: hash(markdown),
        fullMarkdownBytes: Buffer.byteLength(markdown),
        indexCap: config.tokenBudget,
        tasks: taskChecks,
        layouts: layoutReports,
      });
    }
    return {
      protocol: 'codex-scale-pilot-v1',
      profile,
      liveSessions: 0,
      nativeMemory: { layout: 'B', state: 'unavailable', reason: 'No verified native seeding and retrieval path' },
      corpus,
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
}

function parseRecord(line: string): Record<string, unknown> | undefined {
  try {
    return record(JSON.parse(line));
  } catch {
    return undefined;
  }
}

function retrievedRuleBodies(call: Record<string, unknown>): Record<string, unknown>[] {
  if (call.tool !== 'memory_get' || call.status !== 'completed') return [];
  const content = record(call.result)?.content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((item: unknown) => {
    const text = record(item)?.text;
    const entries = typeof text === 'string' ? parseRecord(text)?.entries : undefined;
    if (!Array.isArray(entries)) return [];
    return entries.flatMap((entry: unknown) => {
      const body = record(entry);
      return body === undefined ? [] : [body];
    });
  });
}

function officialSession(prepared: ReturnType<typeof prepareLayout>, task: typeof tasks[number],
  entries: MemoryEntry[], evidenceDir: string, timeMs: number) {
  const artifact = path.join(evidenceDir, 'result.json');
  const expected = expectedProfiles(task, entries);
  const started = Date.now();
  const run = spawnSync(codexExecutable, ['exec', '--strict-config', '--skip-git-repo-check', '--json',
    '--output-last-message', artifact, taskPrompt(task)], {
    env: prepared.env,
    cwd: prepared.workspace,
    encoding: 'utf8',
    timeout: timeMs,
    killSignal: 'SIGKILL',
    maxBuffer: 4 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const elapsedMs = Date.now() - started;
  const stdout = run.stdout ?? '';
  const stderr = run.stderr ?? '';
  fs.writeFileSync(path.join(evidenceDir, 'events.jsonl'), stdout, { mode: 0o600 });
  fs.writeFileSync(path.join(evidenceDir, 'diagnostics.log'), stderr, { mode: 0o600 });
  const events = stdout.split('\n').map(parseRecord).filter((event) => event !== undefined);
  const completion = events.find(({ type }) => type === 'turn.completed');
  const usage = record(completion?.usage);
  const completedItems = events.flatMap((event) => {
    const item = record(event.item);
    return event.type === 'item.completed' && item !== undefined ? [item] : [];
  });
  const memoryCalls = completedItems.filter(({ type, server }) => type === 'mcp_tool_call' && server === 'faber-memory');
  const retrieved = memoryCalls.flatMap(retrievedRuleBodies);
  const approvalDenied = memoryCalls.some(({ error }) => {
    const message = record(error)?.message;
    return typeof message === 'string' && message.includes('requires approval');
  });
  const toolCalls = completedItems.filter(({ type }) => type === 'command_execution' || type === 'mcp_tool_call');
  const limitReported = /usage limit|rate limit|insufficient credits|out of credits/i.test(stderr)
    || events.some(({ type, message }) => type === 'error' && typeof message === 'string'
      && /usage limit|rate limit|insufficient credits|out of credits/i.test(message));
  const observedAnswer = fs.existsSync(artifact) ? fs.readFileSync(artifact, 'utf8') : undefined;
  const state = approvalDenied ? 'invalid-approval'
    : run.status === 0 && completion && observedAnswer !== undefined ? 'valid'
    : run.error && 'code' in run.error && run.error.code === 'ETIMEDOUT' ? 'timed-out' : 'failed';
  return {
    state, elapsedMs, limitReported, toolCalls: toolCalls.length, memoryCalls: memoryCalls.length,
    searched: memoryCalls.some(({ tool }) => tool === 'memory_search'),
    relevantBodyObserved: Object.values(task.rules).length === 0 ? null
      : Object.values(task.rules).every((id) => retrieved.some((entry) =>
        entry.id === id && entry.body === entries.find((candidate) => candidate.id === id)?.body)),
    applied: state === 'valid' && observedAnswer !== undefined ? scoreArtifact(observedAnswer, expected) : null,
    usage: usage ?? null,
  };
}

function runIncludedPilot(previousDirs: string[]) {
  const ownerHome = os.homedir();
  const ownerAuth = path.join(process.env.CODEX_HOME ?? path.join(ownerHome, '.codex'), 'auth.json');
  const cellIds = [...sizes].reverse().flatMap((size) => tasks.flatMap((task) =>
    layouts.map((layout) => `${size}-${task.id}-${layout}`)));
  const priorAttempts = previousDirs.flatMap((directory, run) => cellIds
    .filter((id) => fs.existsSync(path.join(directory, id)))
    .map((id) => ({ id, run })));
  const priorValid = [...new Set(priorAttempts.filter(({ id, run }) => {
    if (id.endsWith('-C')) return false;
    const priorSummary = path.join(previousDirs[run], id, 'summary.json');
    return fs.existsSync(priorSummary)
      && record(JSON.parse(fs.readFileSync(priorSummary, 'utf8')))?.state === 'valid';
  }).map(({ id }) => id))];
  const resultsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-codex-pilot-results-'));
  const deadline = Math.min(Date.now(), ...previousDirs.map((directory) => fs.statSync(directory).birthtimeMs))
    + pilotTimeoutMs;
  const results: Array<ReturnType<typeof officialSession> & {
    id: string; size: number; layout: Layout; task: string;
  }> = [];
  let stopped: string | null = null;
  let launched = priorAttempts.length;
  // The caller verifies automatic reload is off and no paid credits are available.
  // Requests use the included account allowance. A provider limit stops the pilot.
  for (const size of [...sizes].reverse()) {
    const entries = buildScaleCorpus(size, defaultConfig().tokenBudget);
    for (const task of tasks) {
      const pendingLayouts = layouts.filter((layout) => !priorValid.includes(`${size}-${task.id}-${layout}`));
      if (stopped !== null || launched + pendingLayouts.length > pilotSessionLimit
        || deadline - Date.now() < sessionTimeoutMs * pendingLayouts.length) {
        stopped ??= 'pilot-limit';
        continue;
      }
      for (const layout of pendingLayouts) {
        const id = `${size}-${task.id}-${layout}`;
        if (stopped !== null || deadline <= Date.now()) {
          stopped ??= 'pilot-limit';
          break;
        }
        const evidenceDir = path.join(resultsDir, id);
        fs.mkdirSync(evidenceDir, { mode: 0o700 });
        const sessionHome = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-codex-live-'));
        try {
          const prepared = prepareLayout(sessionHome, layout, entries);
          const sessionAuth = path.join(prepared.env.CODEX_HOME, 'auth.json');
          fs.copyFileSync(ownerAuth, sessionAuth, fs.constants.COPYFILE_EXCL);
          fs.chmodSync(sessionAuth, 0o600);
          const timeMs = Math.min(deadline - Date.now(), sessionTimeoutMs);
          if (timeMs <= 0) {
            stopped = 'pilot-limit';
            break;
          }
          launched++;
          fs.writeFileSync(path.join(evidenceDir, 'attempt.json'),
            JSON.stringify({ id, profile, launchedAt: new Date().toISOString() }) + '\n', { mode: 0o600 });
          const outcome = officialSession(prepared, task, entries, evidenceDir, timeMs);
          const result = { id, size, layout, task: task.id, ...outcome };
          fs.writeFileSync(path.join(evidenceDir, 'summary.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
          results.push(result);
          console.log(JSON.stringify(result));
          if (outcome.limitReported) stopped = 'provider-usage-limit';
          else if (outcome.state !== 'valid') stopped = 'pilot-session-failed';
        } finally {
          fs.rmSync(sessionHome, { recursive: true, force: true, maxRetries: 3 });
        }
      }
    }
  }
  const unstarted = cellIds.filter((id) => !priorValid.includes(id) && !results.some((result) => result.id === id));
  const summary = { profile, pilotSessionLimit, pilotTimeoutMs, launched, stopped, priorAttempts, priorValid, results, unstarted };
  fs.writeFileSync(path.join(resultsDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify({ resultsDir, launched, stopped, priorValid, unstarted }));
  if (stopped !== null) process.exitCode = 1;
}

const args = process.argv.slice(2);
const liveConfirmed = args[0] === '--live-included'
  && args[1] === '--confirm-no-paid-credits-or-auto-reload'
  && (args.length === 2 || (args.length >= 4 && args[2] === '--resume-approval-failure'));
if (!liveConfirmed && (args.length > 1 || (args.length === 1 && args[0] !== '--wire-check'))) {
  console.error('Usage: node dist/bench/codex-pilot.js [--wire-check | --live-included --confirm-no-paid-credits-or-auto-reload [--resume-approval-failure <results-directory>]]');
  process.exitCode = 2;
} else {
  try {
    if (liveConfirmed) {
      const previousDirs = [...new Set(args.slice(3).map((directory) => fs.realpathSync(directory)))];
      if (previousDirs.some((directory) => path.dirname(directory) !== fs.realpathSync(os.tmpdir())
        || !path.basename(directory).startsWith('faber-codex-pilot-results-'))) {
        throw new Error('Resume requires a previous pilot results directory under the system temporary directory');
      }
      runIncludedPilot(previousDirs);
    } else {
      console.log(JSON.stringify(await preflight(args[0] === '--wire-check'), null, 2));
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
