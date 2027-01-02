import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  ClientDefinition,
  DetectedClient,
  HygieneChecker,
  ModelCallOptions,
  ModelClient,
} from './types.js';

export const DEFAULT_CALL_TIMEOUT_MS = 120_000;

export const BUILTIN_CLIENTS: readonly ClientDefinition[] = [
  {
    name: 'claude',
    label: 'Claude Code',
    command: 'claude',
    args: ['-p', '--output-format', 'text'],
    modelFlag: ['--model'],
    // No built-in tools, and no MCP servers from the user's configuration.
    disableToolsArgs: ['--tools', '', '--strict-mcp-config'],
    effortArgs: ['--effort', '{effort}'],
    isolateArgs: ['--safe-mode'],
    promptMode: 'stdin',
    outputFormat: 'text',
    models: [
      { id: 'haiku', label: 'Claude Haiku', cheapest: true },
      { id: 'sonnet', label: 'Claude Sonnet', balanced: true },
      { id: 'opus', label: 'Claude Opus' },
    ],
    builtIn: true,
  },
  {
    name: 'agy',
    label: 'Antigravity',
    command: 'agy',
    // Print mode: with stdin not a terminal, agy reads the prompt from stdin and prints the answer.
    args: ['--mode', 'plan'],
    modelFlag: ['--model'],
    disableToolsArgs: ['--sandbox'],
    listModels: { args: ['models'], format: 'tab-lines' },
    promptMode: 'stdin',
    outputFormat: 'text',
    models: [
      { id: 'gemini-helium-low', label: 'Gemini Helium (Low)', cheapest: true },
      { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)', balanced: true },
    ],
    builtIn: true,
  },
  {
    name: 'codex',
    label: 'Codex',
    command: 'codex',
    args: ['exec', '--skip-git-repo-check'],
    modelFlag: ['-m'],
    disableToolsArgs: ['--sandbox', 'read-only'],
    effortArgs: ['-c', 'model_reasoning_effort={effort}'],
    listModels: { args: ['debug', 'models'], format: 'codex-json' },
    promptMode: 'stdin',
    outputFormat: 'text',
    models: [
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', cheapest: true },
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', balanced: true },
    ],
    builtIn: true,
  },
];

export function validateClientDefinition(raw: unknown, index?: number): string[] {
  const prefix = index !== undefined ? `treeClients[${index}]` : 'treeClients entry';
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return [`${prefix} must be an object.`];
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];
  if (typeof obj.name !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,40}$/i.test(obj.name.trim())) {
    errors.push(`${prefix} must have a valid "name" string.`);
  }
  if (typeof obj.command !== 'string' || obj.command.trim().length === 0) {
    errors.push(`${prefix} (${String(obj.name || 'unnamed')}) must have a non-empty "command" string.`);
  }
  if (obj.args !== undefined && (!Array.isArray(obj.args) || obj.args.some((a) => typeof a !== 'string'))) {
    errors.push(`${prefix} (${String(obj.name || 'unnamed')}) "args" must be an array of strings.`);
  }
  if (
    obj.modelFlag !== undefined &&
    (!Array.isArray(obj.modelFlag) || obj.modelFlag.some((a) => typeof a !== 'string'))
  ) {
    errors.push(`${prefix} (${String(obj.name || 'unnamed')}) "modelFlag" must be an array of strings.`);
  }
  if (
    obj.disableToolsArgs !== undefined &&
    (!Array.isArray(obj.disableToolsArgs) || obj.disableToolsArgs.some((a) => typeof a !== 'string'))
  ) {
    errors.push(
      `${prefix} (${String(obj.name || 'unnamed')}) "disableToolsArgs" must be an array of strings.`,
    );
  }
  for (const field of ['effortArgs', 'isolateArgs'] as const) {
    const value = obj[field];
    if (value !== undefined && (!Array.isArray(value) || value.some((a) => typeof a !== 'string'))) {
      errors.push(`${prefix} (${String(obj.name || 'unnamed')}) "${field}" must be an array of strings.`);
    }
  }
  if (obj.promptMode !== undefined && obj.promptMode !== 'stdin' && obj.promptMode !== 'arg') {
    errors.push(`${prefix} (${String(obj.name || 'unnamed')}) "promptMode" must be "stdin" or "arg".`);
  }
  if (obj.outputFormat !== undefined && obj.outputFormat !== 'text' && obj.outputFormat !== 'json-result') {
    errors.push(
      `${prefix} (${String(obj.name || 'unnamed')}) "outputFormat" must be "text" or "json-result".`,
    );
  }
  return errors;
}

/**
 * Merges built-in client definitions with user-defined `treeClients`.
 * A user definition with the same name as a built-in one replaces it in place.
 */
export function mergeClientDefinitions(userClients: ClientDefinition[] = []): ClientDefinition[] {
  const result: ClientDefinition[] = BUILTIN_CLIENTS.map((c) => ({ ...c, builtIn: true }));
  for (const userDef of userClients) {
    const normalized: ClientDefinition = { ...userDef, builtIn: false };
    const idx = result.findIndex((c) => c.name === normalized.name);
    if (idx >= 0) {
      result[idx] = normalized;
    } else {
      result.push(normalized);
    }
  }
  return result;
}

export function getCheapestModel(def: ClientDefinition): string | undefined {
  if (!def.models || def.models.length === 0) return undefined;
  const marked = def.models.find((m) => m.cheapest);
  return marked ? marked.id : def.models[0].id;
}

/** 18 FR-05: the mid-range model of a client, or its cheapest when none is marked. */
export function getBalancedModel(def: ClientDefinition): string | undefined {
  return def.models?.find((m) => m.balanced)?.id ?? getCheapestModel(def);
}

export function isClientUnrestricted(def: ClientDefinition): boolean {
  if (def.builtIn) return false;
  return !def.disableToolsArgs || def.disableToolsArgs.length === 0;
}

export function clientDefinitionHash(def: ClientDefinition): string {
  const canonical = JSON.stringify({
    name: def.name,
    command: def.command,
    args: def.args || [],
    modelFlag: def.modelFlag || [],
    promptMode: def.promptMode || 'stdin',
    disableToolsArgs: def.disableToolsArgs || [],
    outputFormat: def.outputFormat || 'text',
    // Only when set, so confirmations given before these fields existed stay valid.
    ...(def.effortArgs ? { effortArgs: def.effortArgs } : {}),
    ...(def.isolateArgs ? { isolateArgs: def.isolateArgs } : {}),
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
}

export function findExecutableOnPath(command: string, envPath = process.env.PATH || ''): string | undefined {
  if (!command) return undefined;
  if (command.includes(path.sep) || command.includes('/')) {
    try {
      fs.accessSync(command, fs.constants.X_OK);
      return path.resolve(command);
    } catch {
      return undefined;
    }
  }
  const dirs = envPath.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, command);
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      }
    } catch {
      // keep searching
    }
  }
  return undefined;
}

export function detectInstalledClients(
  defs: ClientDefinition[],
  envPath = process.env.PATH || '',
): DetectedClient[] {
  return defs.map((def) => {
    const resolvedPath = findExecutableOnPath(def.command, envPath);
    return {
      definition: def,
      installed: Boolean(resolvedPath),
      ...(resolvedPath ? { resolvedPath } : {}),
    };
  });
}

export function extractOutputText(raw: string, format: 'text' | 'json-result' = 'text'): string {
  if (format === 'json-result') {
    const trimmed = raw.trim();
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof parsed.result === 'string') return parsed.result;
      if (typeof parsed.text === 'string') return parsed.text;
      if (typeof parsed.content === 'string') return parsed.content;
    } catch {
      // fall back to raw
    }
  }
  return raw;
}

export function createCliModelClient(
  def: ClientDefinition,
  options: {
    model?: string;
    /** 18 FR-05: passed only when the client has an effort setting. */
    effort?: string;
    /** 18 FR-06: leave the user's own instruction files out, where the client can. */
    isolate?: boolean;
    timeoutMs?: number;
    checkHygiene?: HygieneChecker;
    env?: NodeJS.ProcessEnv;
  } = {},
): ModelClient {
  const model = options.model || getCheapestModel(def);
  const defaultTimeout = options.timeoutMs ?? def.timeoutMs ?? DEFAULT_CALL_TIMEOUT_MS;

  return {
    name: def.name,
    model,
    async call(prompt: string, callOpts?: ModelCallOptions): Promise<string> {
      // FR-07 / CTI-211: hygiene scan on outgoing prompt before spawning any client.
      if (options.checkHygiene) {
        const findings = options.checkHygiene(prompt);
        if (findings.length > 0) {
          const detail = findings
            .map((f) => `${f.message}${f.redactedSnippet ? ` (${f.redactedSnippet})` : ''}`)
            .join('; ');
          throw new Error(`Outgoing prompt failed hygiene check: ${detail}`);
        }
      }

      const timeoutMs = callOpts?.timeoutMs ?? defaultTimeout;
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-tree-'));
      const args: string[] = [...(def.args || []), ...(def.disableToolsArgs || [])];
      if (model && def.modelFlag && def.modelFlag.length > 0) {
        args.push(...def.modelFlag, model);
      }
      if (options.effort && def.effortArgs) {
        const effort = options.effort;
        args.push(...def.effortArgs.map((a) => a.replace('{effort}', effort)));
      }
      if (options.isolate && def.isolateArgs) {
        args.push(...def.isolateArgs);
      }
      const promptMode = def.promptMode || 'stdin';
      if (promptMode === 'arg') {
        args.push(prompt);
      }

      try {
        const stdout = await new Promise<string>((resolve, reject) => {
          const child = spawn(def.command, args, {
            cwd: tmpDir,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: options.env || process.env,
          });

          let out = '';
          let err = '';
          let settled = false;

          const finish = (error: Error | null, result?: string) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (callOpts?.signal) {
              callOpts.signal.removeEventListener('abort', onAbort);
            }
            if (error) reject(error);
            else resolve(result || '');
          };

          const killChild = () => {
            try {
              child.kill('SIGTERM');
            } catch {
              // ignore
            }
            setTimeout(() => {
              try {
                child.kill('SIGKILL');
              } catch {
                // ignore
              }
            }, 250).unref();
          };

          const timer = setTimeout(() => {
            killChild();
            finish(
              new Error(
                `Model client "${def.name}" timed out after ${Math.round(timeoutMs / 1000)}s.`,
              ),
            );
          }, timeoutMs);
          timer.unref?.();

          const onAbort = () => {
            killChild();
            finish(new Error(`Model client "${def.name}" call was interrupted.`));
          };
          if (callOpts?.signal) {
            if (callOpts.signal.aborted) {
              onAbort();
              return;
            }
            callOpts.signal.addEventListener('abort', onAbort, { once: true });
          }

          child.stdout.setEncoding('utf8');
          child.stderr.setEncoding('utf8');
          child.stdout.on('data', (chunk: string) => {
            out += chunk;
          });
          child.stderr.on('data', (chunk: string) => {
            err += chunk;
          });
          child.on('error', (spawnErr) => {
            finish(new Error(`Failed to start model client "${def.name}": ${spawnErr.message}`));
          });
          child.on('close', (code) => {
            if (code === 0) {
              finish(null, extractOutputText(out, def.outputFormat));
            } else {
              const detail = (err || out).trim().slice(0, 400);
              finish(
                new Error(
                  `Model client "${def.name}" exited with code ${code}${detail ? `: ${detail}` : ''}`,
                ),
              );
            }
          });

          // A client that exits before reading stdin makes the pipe fail (EPIPE); without a
          // listener that error would crash the process. The exit code is reported on 'close'.
          child.stdin.on('error', () => {});
          if (promptMode === 'stdin') {
            child.stdin.write(prompt, 'utf8');
          }
          child.stdin.end();
        });

        return stdout;
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    },
  };
}

export interface RecordedCall {
  prompt: string;
  index: number;
  /** The per-call timeout the caller asked for, if any. */
  timeoutMs?: number;
}

/**
 * Deterministic stand-in client for tests (FR-14 / BDD).
 */
export class ScriptedModelClient implements ModelClient {
  public readonly name: string;
  public readonly model?: string;
  public readonly calls: RecordedCall[] = [];
  private readonly handler: (prompt: string, callIndex: number) => string | Promise<string>;

  constructor(
    handler: ((prompt: string, callIndex: number) => string | Promise<string>) | string[],
    options: { name?: string; model?: string } = {},
  ) {
    this.name = options.name || 'scripted';
    this.model = options.model || 'scripted-v1';
    if (Array.isArray(handler)) {
      const queue = [...handler];
      this.handler = (_prompt, idx) => {
        if (idx >= queue.length) {
          throw new Error(`ScriptedModelClient ran out of responses at call ${idx + 1}.`);
        }
        return queue[idx];
      };
    } else {
      this.handler = handler;
    }
  }

  public async call(prompt: string, options?: ModelCallOptions): Promise<string> {
    if (options?.signal?.aborted) {
      throw new Error('Model call was interrupted.');
    }
    const idx = this.calls.length;
    this.calls.push({ prompt, index: idx, ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}) });
    return await this.handler(prompt, idx);
  }
}
