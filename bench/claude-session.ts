// 14 FR-07: Claude Code as a protocol v2 engine for the flat scale cells, with Claude's own memory as setup `B`.
// Checked against Claude Code 2.1.337 on Linux (DEP-02 in docs/features/14-fewer-round-trips/prd.md):
// - `claude -p <prompt> --output-format stream-json --verbose` runs one non-interactive session and prints one
//   JSON event per line: `system`/`init` (model, tools, MCP servers), one `assistant` event per content block
//   (blocks of one model request share `message.id` and `message.usage`), and a final `result`.
// - Usage keys follow the Messages API: `input_tokens` excludes cache reads and cache writes, which are
//   `cache_read_input_tokens` and `cache_creation_input_tokens`.
// - Everything Claude Code reads lives under `CLAUDE_CONFIG_DIR` (default `$HOME/.claude`): `CLAUDE.md`,
//   `settings.json`, `.credentials.json` (the Linux sign-in) and the auto memory of a project in
//   `projects/<cwd with every non-alphanumeric character replaced by "-">/memory/MEMORY.md`.
// - The auto-memory index (`MEMORY.md`) is put into the first user message of every session, cut after about
//   200 lines; the files it links to are read only when the model opens them.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createServer } from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { type MemoryEntry } from '../src/types.js';
import { type officialSession } from './codex-session.js';
import { denyRealHome } from './guard.js';
import { type PublishedMemory } from './published.js';
import { type RequestRecords, type Usage } from './usage.js';

export const claudeProfile = { engine: 'claude', model: 'claude-haiku-5-5', effort: 'low' } as const;

/** The lines of an auto-memory index Claude Code puts into a session (DEP-02). */
export const NATIVE_INDEX_LINES = 200;

/** The real `claude` executable, or `null` when Claude Code is not installed. */
export function claudeExecutable(): string | null {
  const candidates = [path.join(os.homedir(), '.local', 'bin', 'claude')];
  try {
    candidates.unshift(execFileSync('/usr/bin/which', ['claude'], { encoding: 'utf8', timeout: 5_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim());
  } catch {
    // Not on PATH; the native installer's location is tried next.
  }
  const found = candidates.find((candidate) => candidate && fs.existsSync(candidate));
  return found ? fs.realpathSync(found) : null;
}

/** Claude Code's project folder name for a working directory. */
export function projectSlug(workspace: string): string {
  return workspace.replace(/[^A-Za-z0-9]/g, '-');
}

/**
 * 14 FR-07: setup `B`. One Markdown file per rule, with the frontmatter Claude Code writes, and one index line per
 * rule in `MEMORY.md`, in corpus order (the oldest rule first), as Claude Code's auto memory keeps them.
 */
export function seedNativeMemory(dir: string, entries: readonly MemoryEntry[]) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lines: string[] = [];
  for (const entry of entries) {
    fs.writeFileSync(path.join(dir, `${entry.id}.md`), [
      '---', `name: ${entry.id}`, `description: ${entry.summary}`, 'metadata:', '  type: project', '---', '', entry.body, '',
    ].join('\n'), { mode: 0o600 });
    lines.push(`- [${entry.id}](${entry.id}.md) — ${entry.summary}`);
  }
  fs.writeFileSync(path.join(dir, 'MEMORY.md'), `${lines.join('\n')}\n`, { mode: 0o600 });
}

/** 14 FR-07: whether a rule's line is inside the part of the native index a session sees. */
export function nativeReachability(entries: readonly MemoryEntry[], id: string): 'index-reachable' | 'file-only' {
  const line = entries.findIndex((entry) => entry.id === id);
  return line >= 0 && line < NATIVE_INDEX_LINES ? 'index-reachable' : 'file-only';
}

export interface ClaudeWorkspaceOptions {
  executable: string;
  root: string;
  workspace: string;
  memoryHome: string;
  memory: PublishedMemory;
  index?: string;
  /** 14 FR-07: setup `B`: the rules seeded into Claude Code's own memory for this workspace. */
  nativeMemory?: readonly MemoryEntry[];
  /** The maintainer's real home; file writes under it are denied in the isolated settings. */
  realHome?: string;
}

/**
 * 14 FR-07: an isolated Claude Code home under `root` (HOME = root, `CLAUDE_CONFIG_DIR` = root/.claude). Setup `C`
 * gets the global instruction block in `CLAUDE.md` and the FaberSEP Memory MCP server, as `faber-memory init`
 * writes them; setup `B` gets the rules in Claude Code's auto memory; `A` and `B2` get neither.
 */
export function configureClaude(options: ClaudeWorkspaceOptions) {
  const { executable, root, workspace, memoryHome, memory, index, nativeMemory } = options;
  const config = path.join(root, '.claude');
  fs.rmSync(config, { recursive: true, force: true });
  fs.mkdirSync(config, { recursive: true, mode: 0o700 });
  const env = {
    PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config,
    FABER_MEMORY_HOME: memoryHome, FABER_USER_HOME: root,
    XDG_CONFIG_HOME: path.join(root, '.config'),
    XDG_DATA_HOME: path.join(root, '.local', 'share'), XDG_STATE_HOME: path.join(root, '.local', 'state'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Benchmark', GIT_AUTHOR_EMAIL: 'bench@example.invalid',
    GIT_COMMITTER_NAME: 'Benchmark', GIT_COMMITTER_EMAIL: 'bench@example.invalid',
    DISABLE_AUTOUPDATER: '1',
  };
  fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({
    permissions: { deny: denyRealHome(options.realHome ?? os.homedir()) },
  }, null, 2) + '\n', { mode: 0o600 });
  let mcpConfig: string | undefined;
  if (index !== undefined) {
    const spec = memory.engines.getEngineSpecs()['claude-code'];
    // Claude Code's block imports the compiled index file (`@<path>`), which `faber-memory compile` writes.
    const l0Path = memory.config.getCompiledL0Path(memoryHome);
    fs.mkdirSync(path.dirname(l0Path), { recursive: true });
    fs.writeFileSync(l0Path, index);
    const block = spec.renderBlock!(l0Path, index);
    fs.writeFileSync(path.join(config, 'CLAUDE.md'), `${block}\n`, { mode: 0o600 });
    const serverEnv = Object.fromEntries(Object.entries(env)
      .filter(([key, value]) => typeof value === 'string' && key !== 'PATH' && key !== 'CLAUDE_CONFIG_DIR'));
    mcpConfig = path.join(root, 'mcp.json');
    fs.writeFileSync(mcpConfig, JSON.stringify({
      mcpServers: {
        'faber-memory': { type: 'stdio', command: process.execPath, args: [memory.metadata.files.cli, 'serve'], env: serverEnv },
      },
    }, null, 2) + '\n', { mode: 0o600 });
  }
  if (nativeMemory !== undefined) {
    seedNativeMemory(path.join(config, 'projects', projectSlug(workspace), 'memory'), nativeMemory);
  }
  return { engine: 'claude' as const, executable, env, workspace, mcpConfig };
}

export type ClaudeWorkspace = ReturnType<typeof configureClaude>;

/** The real sign-in file Claude Code keeps on Linux. */
export const realCredentials = (realHome = os.homedir()) => path.join(realHome, '.claude', '.credentials.json');

/**
 * 14 FR-07: copies the sign-in into the isolated home for one session and removes it afterwards. A session that
 * refreshed its token leaves a newer sign-in behind; that one is written back, since the old one no longer works.
 */
export function withClaudeAuth<T>(prepared: Pick<ClaudeWorkspace, 'env'>, action: () => T, realHome = os.homedir()): T {
  const source = realCredentials(realHome);
  const isolated = path.join(prepared.env.CLAUDE_CONFIG_DIR, '.credentials.json');
  const before = fs.readFileSync(source);
  fs.writeFileSync(isolated, before, { mode: 0o600, flag: 'wx' });
  const cleanUp = () => {
    const after = fs.existsSync(isolated) ? fs.readFileSync(isolated) : before;
    if (!after.equals(before)) fs.writeFileSync(source, after, { mode: 0o600 });
    fs.rmSync(isolated, { force: true });
  };
  let result: T;
  try {
    result = action();
  } catch (error) {
    cleanUp();
    throw error;
  }
  // An asynchronous action (the wire probe) keeps the sign-in until it settles.
  if (result instanceof Promise) return result.finally(cleanUp) as T;
  cleanUp();
  return result;
}

export type Availability = { available: true; cliVersion: string } | { available: false; reason: string };

/**
 * 14 FR-07 (FRT-41): whether Claude Code can run the cells, decided before any session starts: the executable,
 * a readable version and the sign-in file. It starts no model session.
 */
export function checkClaude(executable: string | null, realHome = os.homedir(),
  version: (exe: string) => string = (exe) => execFileSync(exe, ['--version'], { encoding: 'utf8', timeout: 30_000, env: { PATH: process.env.PATH, HOME: realHome, DISABLE_AUTOUPDATER: '1' } })): Availability {
  if (executable === null) return { available: false, reason: 'Claude Code (claude) is not installed' };
  let cliVersion = '';
  try {
    cliVersion = version(executable).trim().split('\n')[0] ?? '';
  } catch {
    cliVersion = '';
  }
  if (!/^\d+\.\d+\.\d+/.test(cliVersion)) return { available: false, reason: 'Claude Code (claude) version could not be read' };
  if (!fs.existsSync(realCredentials(realHome))) return { available: false, reason: 'Claude Code (claude) is not signed in with a credentials file' };
  return { available: true, cliVersion: `claude ${cliVersion}` };
}

/**
 * 14 FR-07: checks the isolated home before a session: an MCP configuration only in `C`, `CLAUDE.md` only in `C`,
 * auto memory only in `B`, and no plugins, skills, agents or instruction files anywhere else.
 */
export function inspectClaude(prepared: ClaudeWorkspace, setup: 'A' | 'B' | 'B2' | 'C') {
  const home = prepared.env.HOME;
  const config = prepared.env.CLAUDE_CONFIG_DIR;
  if ((prepared.mcpConfig !== undefined) !== (setup === 'C')) throw new Error('Claude MCP configuration does not match the setup');
  if (fs.existsSync(path.join(config, 'CLAUDE.md')) !== (setup === 'C')) throw new Error('Claude global instruction file does not match the setup');
  const memoryDir = path.join(config, 'projects', projectSlug(prepared.workspace), 'memory', 'MEMORY.md');
  if (fs.existsSync(memoryDir) !== (setup === 'B')) throw new Error('Claude auto memory does not match the setup');
  for (const rel of ['plugins', 'skills', 'agents', 'commands']) {
    if (fs.existsSync(path.join(config, rel))) throw new Error(`Claude isolation check failed for ${rel}`);
  }
  for (const rel of ['AGENTS.md', 'CLAUDE.md', '.claude.json']) {
    if (fs.existsSync(path.join(home, rel))) throw new Error(`Claude isolation check failed for ${rel}`);
  }
}

/** The session arguments shared by task sessions and the wire probe. */
function sessionArgs(prepared: ClaudeWorkspace, prompt: string): string[] {
  return ['-p', prompt, '--output-format', 'stream-json', '--verbose',
    '--model', claudeProfile.model, '--effort', claudeProfile.effort,
    '--strict-mcp-config', ...(prepared.mcpConfig ? ['--mcp-config', prepared.mcpConfig] : []),
    '--disable-slash-commands', '--dangerously-skip-permissions'];
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
}

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * 14 FR-07: Claude usage in the benchmark's Codex-style keys: total input is uncached input plus cache writes plus
 * cache reads, and cache-read input is `cached_input_tokens`, so uncached input = input + cache writes. Cache writes
 * stay visible as `cache_creation_input_tokens`. An unreported field stays `null` (`n/a`).
 */
export function claudeUsage(raw: unknown): Record<string, unknown> | null {
  const usage = record(raw);
  if (!usage) return null;
  const input = num(usage.input_tokens);
  const created = num(usage.cache_creation_input_tokens);
  const read = num(usage.cache_read_input_tokens);
  return {
    input_tokens: input === null || created === null || read === null ? null : input + created + read,
    cached_input_tokens: read,
    cache_creation_input_tokens: created,
    output_tokens: num(usage.output_tokens),
  };
}

export interface ClaudeEvents {
  model: string | null;
  mcpServers: Array<{ name: string; status: string }>;
  result: Record<string, unknown> | undefined;
  requestRecords: RequestRecords | null;
  requestModels: string[];
  toolCalls: number;
  memoryCalls: number;
  searched: boolean;
  nativeReads: number;
}

const MEMORY_TOOL = /^mcp__faber-memory__(memory_(?:search|get|propose))$/;

/** 14 FR-07: session facts from Claude Code's stream-json output; one request record per assistant message ID. */
export function parseClaudeEvents(stdout: string): ClaudeEvents {
  let model: string | null = null;
  let mcpServers: ClaudeEvents['mcpServers'] = [];
  let result: Record<string, unknown> | undefined;
  const requests = new Map<string, { model: string; usage: Usage }>();
  const tools = new Map<string, { name: string; input: Record<string, unknown> | undefined }>();
  for (const line of stdout.split('\n')) {
    let event: Record<string, unknown> | undefined;
    try {
      event = record(JSON.parse(line));
    } catch {
      continue;
    }
    if (!event) continue;
    if (event.type === 'system' && event.subtype === 'init') {
      if (typeof event.model === 'string') model = event.model;
      if (Array.isArray(event.mcp_servers)) {
        mcpServers = event.mcp_servers.map(record).filter((value) => value !== undefined)
          .map((value) => ({ name: String(value.name), status: String(value.status) }));
      }
    } else if (event.type === 'result') {
      result = event;
    } else if (event.type === 'assistant' && event.parent_tool_use_id == null) {
      const message = record(event.message);
      if (!message || typeof message.id !== 'string') continue;
      requests.set(message.id, { model: String(message.model ?? ''), usage: claudeUsage(message.usage) });
      for (const block of Array.isArray(message.content) ? message.content : []) {
        const content = record(block);
        if (content?.type === 'tool_use' && typeof content.id === 'string') {
          tools.set(content.id, { name: String(content.name ?? ''), input: record(content.input) });
        }
      }
    }
  }
  const calls = [...tools.values()];
  const memoryTools = calls.map(({ name }) => name.match(MEMORY_TOOL)?.[1]).filter((name) => name !== undefined);
  const nativeReads = calls.filter(({ name, input }) => name === 'Read'
    && typeof input?.file_path === 'string' && /\/memory\/[^/]+\.md$/.test(input.file_path)).length;
  const own = [...requests.values()];
  return {
    model, mcpServers, result,
    requestRecords: own.length > 0 ? { requests: own.length, usage: own.map(({ usage }) => usage) } : null,
    requestModels: [...new Set(own.map(({ model: name }) => name))],
    toolCalls: calls.length, memoryCalls: memoryTools.length, searched: memoryTools.includes('memory_search'), nativeReads,
  };
}

type Session = ReturnType<typeof officialSession>;
type Spawn = (executable: string, args: string[], options: { env: NodeJS.ProcessEnv; cwd: string })
  => { status: number | null; stdout: string; stderr: string; error?: Error };

const LIMIT = /usage limit|rate.?limit|quota|limit reached|overloaded|credit balance/i;

const spawnClaude: Spawn = (executable, args, options) => spawnSync(executable, args, {
  ...options, encoding: 'utf8', timeout: 180_000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024,
  stdio: ['ignore', 'pipe', 'pipe'],
});

/**
 * 14 FR-07: one Claude Code task session in print mode, with the same record as a Codex session. A session whose
 * main requests ran on another model is `invalid-profile`; requests and usage come from the main conversation only.
 */
export function claudeSession(prepared: ClaudeWorkspace, prompt: string, evidenceDir: string, spawnRun: Spawn = spawnClaude): Session & { costUsd: number | null; nativeReads: number } {
  const started = Date.now();
  const run = spawnRun(prepared.executable, sessionArgs(prepared, prompt), { env: prepared.env, cwd: prepared.workspace });
  const elapsedMs = Date.now() - started;
  const stdout = run.stdout ?? '';
  const stderr = run.stderr ?? '';
  fs.writeFileSync(path.join(evidenceDir, 'events.jsonl'), stdout, { mode: 0o600 });
  fs.writeFileSync(path.join(evidenceDir, 'diagnostics.log'), stderr, { mode: 0o600 });
  const parsed = parseClaudeEvents(stdout);
  fs.writeFileSync(path.join(evidenceDir, 'requests.json'), JSON.stringify(parsed.requestRecords, null, 2), { mode: 0o600 });
  const response = typeof parsed.result?.result === 'string' ? parsed.result.result : undefined;
  const succeeded = parsed.result?.subtype === 'success' && parsed.result.is_error !== true;
  const limitReported = LIMIT.test(stderr) || (!succeeded && LIMIT.test(JSON.stringify(parsed.result ?? {})));
  const timedOut = run.error !== undefined && 'code' in run.error && run.error.code === 'ETIMEDOUT';
  const offProfile = (parsed.model !== null && parsed.model !== claudeProfile.model)
    || parsed.requestModels.some((name) => name !== claudeProfile.model);
  const memoryMissing = prepared.mcpConfig !== undefined
    && !parsed.mcpServers.some(({ name, status }) => name === 'faber-memory' && status === 'connected');
  const state = offProfile ? 'invalid-profile'
    : memoryMissing ? 'failed'
    : run.status === 0 && succeeded && response !== undefined && parsed.model !== null ? 'valid'
    : timedOut ? 'timed-out' : 'failed';
  const costUsd = num(parsed.result?.total_cost_usd);
  return {
    state, elapsedMs, limitReported, toolCalls: parsed.toolCalls, memoryCalls: parsed.memoryCalls,
    searched: parsed.searched,
    answer: state === 'valid' ? response ?? null : null,
    usage: parsed.result ? claudeUsage(parsed.result.usage) : null,
    requests: parsed.requestRecords?.requests ?? null,
    requestUsage: parsed.requestRecords?.usage ?? null,
    costUsd, nativeReads: parsed.nativeReads,
  };
}

/**
 * 14 FR-07 (FRT-42): sends one session's first model request to a loopback receiver with no upstream and returns
 * its body (system prompt, tools and messages), so the runner can check what reaches the model without a model
 * call. The sign-in header is never stored.
 */
export async function probeClaudeRequest(prepared: ClaudeWorkspace): Promise<string> {
  let request: string | undefined;
  let child: ReturnType<typeof spawn> | undefined;
  const server = createServer((incoming, response) => {
    let body = '';
    incoming.setEncoding('utf8');
    incoming.on('data', (chunk: string) => {
      body += chunk;
      if (body.length > 8_000_000) incoming.destroy();
    });
    incoming.on('end', () => {
      if (incoming.method === 'POST' && incoming.url?.startsWith('/v1/messages') && !incoming.url.includes('count_tokens')
        && request === undefined) {
        try {
          const parsed = record(JSON.parse(body));
          if (parsed?.model === claudeProfile.model && Array.isArray(parsed.messages)) {
            request = body;
            child?.kill('SIGKILL');
          }
        } catch {
          // Not a Messages request body; ignored.
        }
      }
      response.writeHead(400, { 'content-type': 'application/json' })
        .end('{"type":"error","error":{"type":"invalid_request_error","message":"Offline preflight captured the request."}}');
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
    await new Promise<void>((resolve) => {
      child = spawn(prepared.executable, sessionArgs(prepared, 'Return a JSON object.'), {
        cwd: prepared.workspace,
        env: { ...prepared.env, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` },
        stdio: ['ignore', 'ignore', 'ignore'],
        timeout: 60_000,
      });
      child.once('exit', () => resolve());
      child.once('error', () => resolve());
    });
  } finally {
    server.close();
  }
  if (request === undefined) throw new Error('Claude wire probe captured no request');
  return request;
}

/** 14 FR-07 (FRT-42): what one captured request shows about the setup's memory. */
export function inspectClaudeRequest(body: string, rules: readonly MemoryEntry[]) {
  const parsed = record(JSON.parse(body)) ?? {};
  const text = JSON.stringify([parsed.system, parsed.messages]);
  const tools = Array.isArray(parsed.tools) ? parsed.tools.map((tool) => String(record(tool)?.name ?? '')) : [];
  const indexLines = rules.filter(({ id }) => text.includes(`[${id}](${id}.md)`)).length;
  const bodies = rules.filter(({ body: ruleBody }) => text.includes(ruleBody.slice(0, 60))).length;
  // Claude Code defers MCP tools: their names are listed in the first request and loaded through ToolSearch.
  const named = ['memory_search', 'memory_get', 'memory_propose'].map((name) => `mcp__faber-memory__${name}`)
    .filter((name) => tools.includes(name) || text.includes(name));
  return {
    model: parsed.model,
    nativeIndexLines: indexLines,
    ruleBodies: bodies,
    faberIndex: text.includes('# Memory (L0)'),
    memoryTools: named,
    otherMcpTools: tools.filter((name) => name.startsWith('mcp__') && !MEMORY_TOOL.test(name)),
  };
}

