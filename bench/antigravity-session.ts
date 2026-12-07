// 14 FR-06: Antigravity (`agy`) as a second protocol v2 engine for the 20- and 100-rule scale cells.
// Checked against Antigravity CLI 1.5.25 (DEP-01 in docs/features/14-fewer-round-trips/prd.md):
// - `agy --print <prompt> --output-format stream-json` runs one non-interactive session and prints one JSON
//   event per line: `init` (with the model), `step_update` per step, and a final `result` (status, response,
//   usage). Every `agent_response` step that finishes carries that model request's usage.
// - Usage keys are `input_tokens` (input not read from the cache), `cache_read_tokens`, `output_tokens`,
//   `thinking_tokens` and `total_tokens`; the result's usage is the sum over the steps.
// - The cheapest model at its lowest effort is the model ID `gemini-4-hydrogen-low` (effort is part of the ID).
// - Everything agy reads lives under `$HOME/.gemini` (`GEMINI.md`, `config/mcp_config.json`,
//   `antigravity-cli/`); the sign-in is a token in the macOS keychain, found through `$HOME/Library/Keychains`.
//   A temporary HOME with only that keychain link is signed in and has no MCP servers, plugins or instructions.
// - `agy models` prints "Please sign in" (and still exits 0) when no sign-in is found.
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { type officialSession } from './codex-session.js';
import { type PublishedMemory } from './published.js';
import { type RequestRecords, type Usage } from './usage.js';

export const antigravityProfile = { engine: 'antigravity', model: 'gemini-4-hydrogen-low', effort: 'low' } as const;

/** The real `agy` executable, or `null` when Antigravity is not installed. */
export function antigravityExecutable(): string | null {
  try {
    const found = execFileSync('/usr/bin/which', ['agy'], { encoding: 'utf8', timeout: 5_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return found ? fs.realpathSync(found) : null;
  } catch {
    return null;
  }
}

export interface AntigravityWorkspaceOptions {
  executable: string;
  root: string;
  workspace: string;
  memoryHome: string;
  memory: PublishedMemory;
  index?: string;
  /** The maintainer's real home; only its keychain folder is linked into the temporary home. */
  realHome?: string;
}

/** Links the real keychain folder into a temporary home, so agy finds its sign-in and nothing else. */
function linkKeychain(home: string, realHome: string) {
  const keychains = path.join(realHome, 'Library', 'Keychains');
  if (!fs.existsSync(keychains)) return;
  fs.mkdirSync(path.join(home, 'Library'), { recursive: true, mode: 0o700 });
  fs.symlinkSync(keychains, path.join(home, 'Library', 'Keychains'));
}

/**
 * 14 FR-06: an isolated Antigravity home under `root` (HOME = root). Setup `C` gets the global instruction block
 * with the inline index in `.gemini/GEMINI.md` and the FaberSEP Memory MCP server in
 * `.gemini/config/mcp_config.json`, as `faber-memory init` writes them; `A` and `B2` get neither.
 */
export function configureAntigravity(options: AntigravityWorkspaceOptions) {
  const { executable, root, workspace, memoryHome, memory, index } = options;
  const gemini = path.join(root, '.gemini');
  fs.rmSync(gemini, { recursive: true, force: true });
  fs.rmSync(path.join(root, 'Library'), { recursive: true, force: true });
  fs.mkdirSync(path.join(gemini, 'config'), { recursive: true, mode: 0o700 });
  linkKeychain(root, options.realHome ?? os.homedir());
  const env = {
    PATH: process.env.PATH, HOME: root,
    FABER_MEMORY_HOME: memoryHome, FABER_USER_HOME: root,
    XDG_CONFIG_HOME: path.join(root, '.config'),
    XDG_DATA_HOME: path.join(root, '.local', 'share'), XDG_STATE_HOME: path.join(root, '.local', 'state'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Benchmark', GIT_AUTHOR_EMAIL: 'bench@example.invalid',
    GIT_COMMITTER_NAME: 'Benchmark', GIT_COMMITTER_EMAIL: 'bench@example.invalid',
  };
  if (index !== undefined) {
    const spec = memory.engines.getEngineSpecs().antigravity;
    const block = spec.renderBlock!(memory.config.getCompiledL0Path(memoryHome), index);
    fs.writeFileSync(path.join(gemini, 'GEMINI.md'), `${block}\n`, { mode: 0o600 });
    const serverEnv = Object.fromEntries(Object.entries(env)
      .filter(([key, value]) => typeof value === 'string' && key !== 'PATH'));
    fs.writeFileSync(path.join(gemini, 'config', 'mcp_config.json'), JSON.stringify({
      mcpServers: {
        'faber-memory': {
          command: process.execPath,
          args: [memory.metadata.files.cli, 'serve'],
          env: serverEnv,
          disabled: false,
        },
      },
    }, null, 2) + '\n', { mode: 0o600 });
  }
  return { engine: 'antigravity' as const, executable, env, workspace };
}

export type AntigravityWorkspace = ReturnType<typeof configureAntigravity>;

type Exec = (args: string[], options: { env: NodeJS.ProcessEnv; cwd: string }) => { status: number | null; stdout: string; stderr: string };

const execAgy = (executable: string): Exec => (args, options) => {
  const run = spawnSync(executable, args, { ...options, encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' });
  return { status: run.status, stdout: run.stdout ?? '', stderr: run.stderr ?? '' };
};

export type Availability = { available: true; cliVersion: string } | { available: false; reason: string };

/**
 * 14 FR-06 (FRT-28): whether Antigravity can run the cells, decided before any session starts. Missing `agy`,
 * an unreadable version, a missing sign-in, or a missing profile model each make it unavailable. The check
 * lists models from a temporary home; it starts no model session.
 */
export function checkAntigravity(executable: string | null, root: string, exec?: Exec, realHome = os.homedir()): Availability {
  if (executable === null) return { available: false, reason: 'Antigravity (agy) is not installed' };
  const run = exec ?? execAgy(executable);
  const home = fs.mkdtempSync(path.join(root, 'agy-check-'));
  try {
    const workspace = path.join(home, 'workspace');
    fs.mkdirSync(workspace);
    linkKeychain(home, realHome);
    const env = { PATH: process.env.PATH, HOME: home };
    const version = run(['--version'], { env, cwd: workspace });
    const cliVersion = version.stdout.trim().split('\n')[0] ?? '';
    if (version.status !== 0 || !/^\d+\.\d+\.\d+/.test(cliVersion)) {
      return { available: false, reason: 'Antigravity (agy) version could not be read' };
    }
    const models = run(['models'], { env, cwd: workspace });
    const output = `${models.stdout}\n${models.stderr}`;
    if (/sign in|not logged in|log in/i.test(output)) return { available: false, reason: 'Antigravity (agy) is not signed in' };
    if (models.status !== 0) return { available: false, reason: 'Antigravity (agy) models could not be listed' };
    if (!new RegExp(`^${antigravityProfile.model}\\s`, 'm').test(models.stdout)) {
      return { available: false, reason: `Antigravity model ${antigravityProfile.model} is not offered` };
    }
    return { available: true, cliVersion: `agy ${cliVersion}` };
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

/**
 * 14 FR-06: checks the isolated home before a session: only FaberSEP Memory as MCP server in `C` (none
 * otherwise), no plugins, and no instruction file outside `C`'s global block.
 */
export function inspectAntigravity(prepared: AntigravityWorkspace, memoryEnabled: boolean, exec?: Exec) {
  const run = exec ?? execAgy(prepared.executable);
  const options = { env: prepared.env, cwd: prepared.workspace };
  const servers = run(['mcp', 'list'], options).stdout;
  const listed = servers.split('\n').slice(1).map((line) => line.trim().split(/\s+/)[0]).filter(Boolean);
  if (memoryEnabled ? !(listed.length === 1 && listed[0] === 'faber-memory' && /\benabled\b/.test(servers))
    : !/No MCP servers configured/.test(servers)) {
    throw new Error('Unexpected configured Antigravity MCP servers');
  }
  if (!/No plugins installed/.test(run(['plugin', 'list'], options).stdout)) {
    throw new Error('Antigravity isolation check failed for plugins');
  }
  const home = prepared.env.HOME;
  for (const rel of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', path.join('.gemini', 'skills')]) {
    if (fs.existsSync(path.join(home, rel))) throw new Error(`Antigravity isolation check failed for ${rel}`);
  }
  if (fs.existsSync(path.join(home, '.gemini', 'GEMINI.md')) !== memoryEnabled) {
    throw new Error('Antigravity global instruction file does not match the setup');
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
}

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * 14 FR-06 (FRT-29): Antigravity usage in the benchmark's Codex-style keys. agy's `input_tokens` excludes cache
 * reads, so total input is input plus `cache_read_tokens`. A field agy does not report stays `null` (`n/a`),
 * never `0`: without `cache_read_tokens`, total, cache-read and uncached input are all unknown.
 */
export function antigravityUsage(raw: unknown): Record<string, unknown> | null {
  const usage = record(raw);
  if (!usage) return null;
  const input = num(usage.input_tokens);
  const cacheRead = num(usage.cache_read_tokens);
  return {
    input_tokens: input === null || cacheRead === null ? null : input + cacheRead,
    cached_input_tokens: cacheRead,
    output_tokens: num(usage.output_tokens),
    reasoning_output_tokens: num(usage.thinking_tokens),
  };
}

export interface AntigravityEvents {
  model: string | null;
  result: Record<string, unknown> | undefined;
  requestRecords: RequestRecords | null;
  toolCalls: number;
  memoryCalls: number;
  searched: boolean;
}

const MEMORY_TOOL = /(?:^|_)(memory_(?:search|get|propose))$/;

/** 14 FR-06: session facts from agy's stream-json output. Request records come only from finished model steps. */
export function parseAntigravityEvents(stdout: string): AntigravityEvents {
  let model: string | null = null;
  let result: Record<string, unknown> | undefined;
  const requests = new Map<number, Usage>();
  const tools = new Map<number, string>();
  for (const line of stdout.split('\n')) {
    let event: Record<string, unknown> | undefined;
    try {
      event = record(JSON.parse(line));
    } catch {
      continue;
    }
    if (!event) continue;
    if (event.event === 'init') {
      const init = record(event.init);
      if (typeof init?.model === 'string') model = init.model;
    } else if (event.event === 'result') {
      result = record(event.result);
    } else if (event.event === 'step_update') {
      const step = record(event.step_update);
      const index = num(step?.step_index);
      if (!step || index === null || (step.state !== 'DONE' && step.state !== 'ERROR')) continue;
      if (step.step_type === 'agent_response' && step.state === 'DONE' && record(step.usage)) {
        requests.set(index, antigravityUsage(step.usage));
      } else if (step.step_type === 'tool') {
        tools.set(index, typeof step.tool_name === 'string' ? step.tool_name : '');
      }
    }
  }
  const memoryTools = [...tools.values()].map((name) => name.match(MEMORY_TOOL)?.[1]).filter((name) => name !== undefined);
  const usage = [...requests.entries()].sort(([a], [b]) => a - b).map(([, value]) => value);
  return {
    model, result,
    requestRecords: usage.length > 0 ? { requests: usage.length, usage } : null,
    toolCalls: tools.size,
    memoryCalls: memoryTools.length,
    searched: memoryTools.includes('memory_search'),
  };
}

type Session = ReturnType<typeof officialSession>;
type Spawn = (executable: string, args: string[], options: { env: NodeJS.ProcessEnv; cwd: string })
  => { status: number | null; stdout: string; stderr: string; error?: Error };

const LIMIT = /quota|resource[_ ]exhausted|rate.?limit|usage limit|insufficient credits|out of credits/i;

const spawnAgy: Spawn = (executable, args, options) => spawnSync(executable, args, {
  ...options, encoding: 'utf8', timeout: 90_000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024,
  stdio: ['ignore', 'pipe', 'pipe'],
});

/** 14 FR-06: one Antigravity task session in print mode, with the same record as a Codex session. */
export function antigravitySession(prepared: AntigravityWorkspace, prompt: string, evidenceDir: string, spawn: Spawn = spawnAgy): Session {
  const started = Date.now();
  // The same print-mode form an earlier benchmark ran on this CLI; the session stops after 60 seconds. Tool
  // permissions are skipped because nobody can answer a prompt; the real-home guard stays the boundary.
  const run = spawn(prepared.executable, ['--print', prompt, '--output-format', 'stream-json',
    '--model', antigravityProfile.model, '--dangerously-skip-permissions', '--disable-slash-commands',
    '--print-timeout', '60s'], { env: prepared.env, cwd: prepared.workspace });
  const elapsedMs = Date.now() - started;
  const stdout = run.stdout ?? '';
  const stderr = run.stderr ?? '';
  fs.writeFileSync(path.join(evidenceDir, 'events.jsonl'), stdout, { mode: 0o600 });
  fs.writeFileSync(path.join(evidenceDir, 'diagnostics.log'), stderr, { mode: 0o600 });
  const parsed = parseAntigravityEvents(stdout);
  fs.writeFileSync(path.join(evidenceDir, 'requests.json'), JSON.stringify(parsed.requestRecords, null, 2), { mode: 0o600 });
  const status = typeof parsed.result?.status === 'string' ? parsed.result.status : '';
  const response = typeof parsed.result?.response === 'string' ? parsed.result.response : undefined;
  const limitReported = LIMIT.test(stderr) || (status !== 'SUCCESS' && LIMIT.test(JSON.stringify(parsed.result ?? {})));
  const timedOut = (run.error && 'code' in run.error && run.error.code === 'ETIMEDOUT') || /timeout|timed out/i.test(status);
  const state = parsed.model !== null && parsed.model !== antigravityProfile.model ? 'invalid-profile'
    : run.status === 0 && status === 'SUCCESS' && response !== undefined && parsed.model !== null ? 'valid'
    : timedOut ? 'timed-out' : 'failed';
  return {
    state, elapsedMs, limitReported, toolCalls: parsed.toolCalls, memoryCalls: parsed.memoryCalls,
    searched: parsed.searched,
    answer: state === 'valid' ? response ?? null : null,
    usage: parsed.result ? antigravityUsage(parsed.result.usage) : null,
    requests: parsed.requestRecords?.requests ?? null,
    requestUsage: parsed.requestRecords?.usage ?? null,
  };
}
