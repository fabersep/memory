import { type MemoryEntry } from '../src/types.js';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createServer } from 'node:http';
import * as path from 'node:path';
import { type PublishedMemory } from './published.js';
import { parseCodexRequestRecords, type RequestRecords } from './usage.js';

export const profile = { engine: 'codex', model: 'gpt-6-luna', speed: 'standard', effort: 'low' } as const;
export const docLimitBytes = 128 * 1024;

export function assertProfile(value: { engine: string; model: string; speed: string; effort: string }) {
  if (Object.entries(profile).some(([key, expected]) => value[key as keyof typeof profile] !== expected)) {
    throw new Error('Protocol v2 requires Codex CLI, GPT-6 Luna, Standard speed and low effort');
  }
}

export function executablePath(): string {
  return fs.realpathSync(execFileSync('/usr/bin/which', ['codex'], { encoding: 'utf8', timeout: 5_000 }).trim());
}

interface WorkspaceOptions {
  executable: string;
  root: string;
  workspace: string;
  memoryHome: string;
  memory: PublishedMemory;
  index?: string;
  writeInstructions?: boolean;
  proposals?: boolean;
  /** 14 FR-07: setup `B` rules for an engine with its own memory; Codex has none and ignores them. */
  nativeMemory?: readonly MemoryEntry[];
}

export function configureCodex(options: WorkspaceOptions) {
  assertProfile(profile);
  const { executable, root, workspace, memoryHome, memory, index, writeInstructions, proposals } = options;
  const codexHome = path.join(root, '.codex');
  fs.rmSync(codexHome, { recursive: true, force: true });
  fs.mkdirSync(codexHome, { mode: 0o700 });
  const env = {
    PATH: process.env.PATH, HOME: root, CODEX_HOME: codexHome,
    FABER_MEMORY_HOME: memoryHome, FABER_USER_HOME: root,
    XDG_CONFIG_HOME: path.join(root, '.config'),
    XDG_DATA_HOME: path.join(root, '.local', 'share'), XDG_STATE_HOME: path.join(root, '.local', 'state'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Benchmark', GIT_AUTHOR_EMAIL: 'bench@example.invalid',
    GIT_COMMITTER_NAME: 'Benchmark', GIT_COMMITTER_EMAIL: 'bench@example.invalid',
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
    `${JSON.stringify(workspace)} = "${writeInstructions ? 'write' : 'read'}"`,
    `${JSON.stringify(executable)} = "read"`,
    '[permissions.pilot.network]',
    'enabled = false',
    `[projects.${JSON.stringify(workspace)}]`,
    'trust_level = "trusted"',
  ];
  if (index !== undefined) {
    const indexPath = memory.config.getCompiledL0Path(memoryHome);
    const block = memory.engines.getEngineSpecs().codex.renderBlock!(indexPath, index);
    fs.writeFileSync(path.join(codexHome, 'AGENTS.md'), block, { mode: 0o600 });
    const tools = ['memory_search', 'memory_get', ...(proposals ? ['memory_propose'] : [])];
    config.push(
      '[mcp_servers.faber-memory]',
      `command = ${JSON.stringify(process.execPath)}`,
      `args = ${JSON.stringify([memory.metadata.files.cli, 'serve'])}`,
      `cwd = ${JSON.stringify(workspace)}`,
      `enabled_tools = ${JSON.stringify(tools)}`,
      'required = true',
      '[mcp_servers.faber-memory.env]',
      ...Object.entries(env).filter(([key, value]) => typeof value === 'string' && key !== 'PATH')
        .map(([key, value]) => `${key} = ${JSON.stringify(value)}`),
      ...tools.flatMap((name) => [`[mcp_servers.faber-memory.tools.${name}]`, 'approval_mode = "approve"']),
    );
  }
  fs.writeFileSync(path.join(codexHome, 'config.toml'), config.join('\n') + '\n', { mode: 0o600 });
  return { executable, env, workspace };
}

type CodexWorkspace = ReturnType<typeof configureCodex>;

export function inspectCodex(prepared: CodexWorkspace, memoryEnabled: boolean) {
  const options = { env: prepared.env, cwd: prepared.workspace, encoding: 'utf8', timeout: 10_000 } as const;
  const inspect = (...args: string[]) => execFileSync(prepared.executable, args, options).trim();
  const cliVersion = inspect('--version');
  if (!cliVersion.startsWith('codex-cli ')) throw new Error('Expected the Codex CLI executable');
  const featureList = inspect('features', 'list');
  for (const feature of ['memories', 'fast_mode', 'ultrafast_mode', 'hooks', 'plugins', 'remote_plugin']) {
    if (!new RegExp(`^${feature}\\s+.+\\s+false$`, 'm').test(featureList)) {
      throw new Error(`Codex isolation check failed for ${feature}`);
    }
  }
  const servers: unknown = JSON.parse(inspect('mcp', 'list', '--json'));
  if (!Array.isArray(servers) || servers.length !== Number(memoryEnabled)
    || (memoryEnabled && (servers[0]?.name !== 'faber-memory' || servers[0]?.enabled !== true))) {
    throw new Error('Unexpected configured MCP servers');
  }
  return cliVersion;
}

export async function probeRequest(prepared: CodexWorkspace, layout: string, markdown: string) {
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
      const child = spawn(prepared.executable, ['exec', '--strict-config', '--ephemeral', '--skip-git-repo-check',
        '-c', 'model_provider="offline_probe"',
        '-c', `${provider}.name="Offline preflight"`,
        '-c', `${provider}.base_url="http://127.0.0.1:${port}/v1"`,
        '-c', `${provider}.supports_websockets=false`,
        '-c', `${provider}.request_max_retries=0`,
        '-c', `${provider}.stream_max_retries=0`,
        '--json', 'Return a JSON object.'], {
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
  return verifyOfflineRequest(request ?? '', layout, markdown);
}

export function verifyOfflineRequest(request: string, layout: string, markdown: string) {
  const payload: unknown = JSON.parse(request);
  if (typeof payload !== 'object' || payload === null || !('model' in payload)
    || payload.model !== profile.model || !('reasoning' in payload)
    || typeof payload.reasoning !== 'object' || payload.reasoning === null
    || !('effort' in payload.reasoning) || payload.reasoning.effort !== profile.effort
    || ('service_tier' in payload && payload.service_tier !== null
      && payload.service_tier !== 'default' && payload.service_tier !== 'standard')) {
    throw new Error('Codex offline request did not use the declared profile');
  }
  const trimmedMarkdown = markdown.trimEnd();
  const seenMarkdown = trimmedMarkdown.length > 0
    && request.includes(JSON.stringify(trimmedMarkdown).slice(1, -1));
  const toolDefinitions = 'tools' in payload ? JSON.stringify(payload.tools) : '';
  const seenFaberTools = ['memory_search', 'memory_get'].every((name) => toolDefinitions.includes(`${name}"`));
  const seenFaberBlock = request.includes('<!-- faber-memory:start -->');
  if (seenMarkdown !== (layout === 'B2') || seenFaberBlock !== (layout === 'C') || (layout !== 'C' && seenFaberTools)) {
    throw new Error(`Codex offline request layout mismatch for ${layout}`);
  }
  return {
    fullMarkdown: seenMarkdown,
    faberInstructions: seenFaberBlock,
    faberToolVisibility: seenFaberTools ? 'observed' : layout === 'C' ? 'unverified' : 'absent',
  };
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

export function officialSession(prepared: CodexWorkspace, prompt: string, evidenceDir: string) {
  const artifact = path.join(evidenceDir, 'result.json');
  const started = Date.now();
  // 14 FR-05: no --ephemeral, so Codex writes its session log (per-request usage) into the isolated CODEX_HOME.
  const run = spawnSync(prepared.executable, ['exec', '--strict-config', '--skip-git-repo-check', '--json',
    '--output-last-message', artifact, '-'], {
    env: prepared.env,
    cwd: prepared.workspace,
    encoding: 'utf8',
    timeout: 60_000,
    input: prompt,
    killSignal: 'SIGKILL',
    maxBuffer: 4 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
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
  const approvalDenied = memoryCalls.some(({ error }) => {
    const message = record(error)?.message;
    return typeof message === 'string' && message.includes('requires approval');
  });
  const toolCalls = completedItems.filter(({ type }) => type === 'command_execution' || type === 'mcp_tool_call');
  const limitReported = /usage limit|rate limit|insufficient credits|out of credits/i.test(stderr)
    || events.some(({ type, message }) => type === 'error' && typeof message === 'string'
      && /usage limit|rate limit|insufficient credits|out of credits/i.test(message));
  const requestRecords = readCodexRequestRecords(prepared.env.CODEX_HOME);
  fs.writeFileSync(path.join(evidenceDir, 'requests.json'), JSON.stringify(requestRecords, null, 2), { mode: 0o600 });
  const observedAnswer = fs.existsSync(artifact) ? fs.readFileSync(artifact, 'utf8') : undefined;
  const reportedProfileMismatch = /(?:^|\n)model:\s*(?!gpt-6-luna(?:\s|$))\S+/i.test(stderr)
    || /(?:^|\n)service tier:\s*(?:fast|priority)\b/i.test(stderr);
  const state = reportedProfileMismatch ? 'invalid-profile' : approvalDenied ? 'invalid-approval'
    : run.status === 0 && completion && observedAnswer !== undefined ? 'valid'
    : run.error && 'code' in run.error && run.error.code === 'ETIMEDOUT' ? 'timed-out' : 'failed';
  return {
    state, elapsedMs, limitReported, toolCalls: toolCalls.length, memoryCalls: memoryCalls.length,
    searched: memoryCalls.some(({ tool }) => tool === 'memory_search'),
    answer: state === 'valid' ? observedAnswer ?? null : null,
    usage: usage ?? null,
    requests: requestRecords?.requests ?? null,
    requestUsage: requestRecords?.usage ?? null,
  };
}

/** 14 FR-05: per-request usage from the session logs under an isolated CODEX_HOME, or `null` when absent. */
export function readCodexRequestRecords(codexHome: string): RequestRecords | null {
  const sessions = path.join(codexHome, 'sessions');
  if (!fs.existsSync(sessions)) return null;
  try {
    const logs = (fs.readdirSync(sessions, { recursive: true, encoding: 'utf8' }) as string[])
      .filter((name) => path.basename(name).startsWith('rollout-') && name.endsWith('.jsonl'))
      .sort();
    if (logs.length === 0) return null;
    return parseCodexRequestRecords(logs.map((name) => fs.readFileSync(path.join(sessions, name), 'utf8')).join('\n'));
  } catch {
    // FR-05 / FRT-23: an unreadable log leaves the request count n/a; the session itself stays valid.
    return null;
  }
}
