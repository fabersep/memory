import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getCompiledL0Path, getHomeDir } from './config.js';
import { compileGlobalL0 } from './compiler.js';
import { c, hr, shouldUseColor } from './ui.js';
import { UserConfig } from './types.js';

export const BLOCK_START = '<!-- faber-memory:start -->';
export const BLOCK_END = '<!-- faber-memory:end -->';
export const TOOL_GUIDANCE_LINE =
  'Use the faber-memory MCP tools: memory_search and memory_get for the details behind these lines; when you learn a durable rule, decision, lesson or preference, call memory_propose (the user approves it later; never edit memory files directly). When the user explicitly asks you to remember something, call memory_propose with source "user" and their exact words in user_quote; it is saved at once.';
export const PROJECT_HINT_LINE = 'Project memory: run npx @fabersep/memory init';

export type EngineName = 'claude-code' | 'claude-desktop' | 'antigravity' | 'cursor' | 'codex';

export interface EngineSpec {
  name: EngineName;
  label: string;
  verifiedImport: boolean;
  gap: boolean;
  instructionFile?: (userHome: string) => string;
  mcpConfigFile?: (userHome: string) => string;
  mcpFormat?: 'json' | 'toml';
  renderBlock?: (compiledL0Path: string) => string;
}

function renderReadInstructionBlock(l0Path: string): string {
  return `${BLOCK_START}\nAt session start, read ${l0Path} (global L0 memory).\n${TOOL_GUIDANCE_LINE}\n${BLOCK_END}`;
}

export function getEngineSpecs(): Record<EngineName, EngineSpec> {
  return {
    'claude-code': {
      name: 'claude-code',
      label: 'Claude Code',
      verifiedImport: true,
      gap: false,
      instructionFile: (home) => path.join(home, '.claude', 'CLAUDE.md'),
      mcpConfigFile: (home) => path.join(home, '.claude.json'),
      renderBlock: (l0Path) =>
        `${BLOCK_START}\n@${l0Path}\n${TOOL_GUIDANCE_LINE}\n${BLOCK_END}`,
    },
    'claude-desktop': {
      name: 'claude-desktop',
      label: 'Claude Desktop',
      verifiedImport: false,
      gap: false,
      mcpConfigFile: (home) =>
        process.platform === 'darwin'
          ? path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
          : path.join(home, '.config', 'Claude', 'claude_desktop_config.json'),
    },
    antigravity: {
      name: 'antigravity',
      label: 'Antigravity',
      verifiedImport: true,
      gap: false,
      instructionFile: (home) => path.join(home, '.gemini', 'GEMINI.md'),
      mcpConfigFile: (home) => path.join(home, '.gemini', 'config', 'mcp_config.json'),
      renderBlock: renderReadInstructionBlock,
    },
    cursor: {
      name: 'cursor',
      label: 'Cursor',
      verifiedImport: false,
      gap: true,
      mcpConfigFile: (home) => path.join(home, '.cursor', 'mcp.json'),
    },
    // Codex CLI and the Codex desktop app share ~/.codex: global AGENTS.md
    // (no @-import, so an explicit read instruction like Antigravity) and
    // MCP servers in config.toml.
    codex: {
      name: 'codex',
      label: 'Codex',
      verifiedImport: false,
      gap: false,
      instructionFile: (home) => path.join(home, '.codex', 'AGENTS.md'),
      mcpConfigFile: (home) => path.join(home, '.codex', 'config.toml'),
      mcpFormat: 'toml',
      renderBlock: renderReadInstructionBlock,
    },
  };
}

export type PlanAction = 'added' | 'updated' | 'unchanged' | 'removed';

export interface FilePlan {
  filePath: string;
  kind: 'instruction' | 'mcp-config';
  engine: EngineName;
  before: string | null;
  after: string;
  changed: boolean;
  /** What init does to faber-memory's part of the file; omitted plans count as added/updated by `changed`. */
  action?: PlanAction;
  backupPath?: string;
}

export interface InitPlanResult {
  plans: FilePlan[];
  backups: string[];
  notes: string[];
  projectHint?: string;
}

export function getUserHome(): string {
  return process.env.FABER_USER_HOME || os.homedir();
}

export function upsertManagedBlock(existing: string, block: string): string {
  const escapedStart = escapeRegex(BLOCK_START);
  const escapedEnd = escapeRegex(BLOCK_END);
  const regex = new RegExp(`${escapedStart}[\\s\\S]*?${escapedEnd}`, 'g');
  if (regex.test(existing)) {
    let first = true;
    const replaced = existing.replace(regex, () => {
      if (first) {
        first = false;
        return block;
      }
      return '';
    });
    return replaced.replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  }
  const trimmed = existing.trimEnd();
  return trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`;
}

export function removeManagedBlock(existing: string): string {
  const escapedStart = escapeRegex(BLOCK_START);
  const escapedEnd = escapeRegex(BLOCK_END);
  const regex = new RegExp(`\\n?${escapedStart}[\\s\\S]*?${escapedEnd}\\n?`, 'g');
  const next = existing.replace(regex, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return next ? `${next}\n` : '';
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const MCP_COMMAND = 'npx';
const MCP_ARGS = ['-y', '@fabersep/memory', 'serve'];

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function getJsonMcpEntry(raw: string | null): unknown {
  const obj = parseJsonObject(raw);
  const servers = obj?.mcpServers;
  if (!servers || typeof servers !== 'object') return undefined;
  return (servers as Record<string, unknown>)['faber-memory'];
}

function isWantedMcpEntry(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const e = entry as Record<string, unknown>;
  return (
    e.command === MCP_COMMAND &&
    Array.isArray(e.args) &&
    JSON.stringify(e.args) === JSON.stringify(MCP_ARGS)
  );
}

function upsertMcpJson(existingRaw: string | null): string {
  // Leave the file byte-for-byte alone when the entry is already right, so a
  // second init never rewrites (and reformats) a file the assistant owns.
  if (existingRaw !== null && isWantedMcpEntry(getJsonMcpEntry(existingRaw))) {
    return existingRaw;
  }
  const obj: Record<string, unknown> = parseJsonObject(existingRaw) ?? {};
  const servers =
    obj.mcpServers && typeof obj.mcpServers === 'object'
      ? { ...(obj.mcpServers as Record<string, unknown>) }
      : {};
  servers['faber-memory'] = {
    command: MCP_COMMAND,
    args: [...MCP_ARGS],
  };
  obj.mcpServers = servers;
  return JSON.stringify(obj, null, 2) + '\n';
}

function removeMcpJson(existingRaw: string): string {
  if (getJsonMcpEntry(existingRaw) === undefined) return existingRaw;
  let obj: Record<string, unknown> = {};
  try {
    obj = JSON.parse(existingRaw) as Record<string, unknown>;
  } catch {
    return existingRaw;
  }
  if (obj.mcpServers && typeof obj.mcpServers === 'object') {
    const servers = { ...(obj.mcpServers as Record<string, unknown>) };
    delete servers['faber-memory'];
    obj.mcpServers = servers;
  }
  return JSON.stringify(obj, null, 2) + '\n';
}

// Codex keeps MCP servers in TOML (`[mcp_servers.<name>]`). The Codex app
// rewrites config.toml itself and drops comments, so the table header is the
// only marker init relies on; zero-dependency line handling, no TOML parser.
const TOML_FABER_TABLE = /^\s*\[\s*mcp_servers\s*\.\s*(?:faber-memory|"faber-memory"|'faber-memory')\s*(\]|\.)/;
const TOML_ANY_TABLE = /^\s*\[/;

export function renderCodexTomlTable(): string {
  return [
    '[mcp_servers.faber-memory]',
    `command = ${JSON.stringify(MCP_COMMAND)}`,
    `args = [${MCP_ARGS.map((a) => JSON.stringify(a)).join(', ')}]`,
  ].join('\n');
}

export function hasCodexTomlEntry(raw: string | null): boolean {
  return Boolean(raw) && raw!.split('\n').some((l) => TOML_FABER_TABLE.test(l));
}

export function upsertMcpToml(existingRaw: string | null): string {
  // An existing faber-memory table (ours, or edited by the user or the app) is kept as-is.
  if (existingRaw !== null && hasCodexTomlEntry(existingRaw)) return existingRaw;
  const trimmed = (existingRaw ?? '').trimEnd();
  return trimmed ? `${trimmed}\n\n${renderCodexTomlTable()}\n` : `${renderCodexTomlTable()}\n`;
}

export function removeMcpToml(existingRaw: string): string {
  if (!hasCodexTomlEntry(existingRaw)) return existingRaw;
  const out: string[] = [];
  let skipping = false;
  for (const line of existingRaw.split('\n')) {
    if (TOML_FABER_TABLE.test(line)) {
      skipping = true;
      continue;
    }
    if (skipping && TOML_ANY_TABLE.test(line)) skipping = false;
    if (!skipping) out.push(line);
  }
  const next = out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  return next ? `${next}\n` : '';
}

export function detectTargetEngines(
  userHome: string,
  requested?: EngineName[],
): EngineName[] {
  if (requested && requested.length > 0) return requested;
  const detected: EngineName[] = [];
  if (fs.existsSync(path.join(userHome, '.claude'))) detected.push('claude-code');
  if (fs.existsSync(path.join(userHome, '.gemini'))) detected.push('antigravity');
  if (fs.existsSync(path.join(userHome, '.cursor'))) detected.push('cursor');
  if (fs.existsSync(path.join(userHome, '.codex'))) detected.push('codex');
  if (detected.length === 0) detected.push('claude-code');
  return detected;
}

export function planOrApplyInit(
  config: UserConfig,
  options: {
    apply?: boolean;
    undo?: boolean;
    engines?: EngineName[];
    projectHint?: boolean;
    homeDir?: string;
    userHome?: string;
  } = {},
): InitPlanResult {
  const homeDir = options.homeDir || getHomeDir();
  const userHome = options.userHome || getUserHome();
  const specs = getEngineSpecs();
  const engines = detectTargetEngines(userHome, options.engines);
  const compiledL0Path = getCompiledL0Path(homeDir);
  const notes: string[] = [];
  const plans: FilePlan[] = [];
  const backups: string[] = [];

  if (options.apply && !options.undo) {
    // Always compile L0 BEFORE writing any user-level pointer (AC-19b1)
    const comp = compileGlobalL0(config, { homeDir, trigger: 'init' });
    if (!comp.ok) {
      throw new Error(`L0 compilation failed before init:\n${comp.errors.join('\n')}`);
    }
  }

  for (const engineName of engines) {
    const spec = specs[engineName];
    if (!spec) continue;

    if (spec.gap) {
      notes.push(
        `Engine "${engineName}" is marked GAP for user-level instruction import; wiring MCP-only delivery.`,
      );
    }

    if (spec.instructionFile && spec.renderBlock && !spec.gap) {
      const filePath = spec.instructionFile(userHome);
      const exists = fs.existsSync(filePath);
      const before = exists ? fs.readFileSync(filePath, 'utf8') : null;
      const after = options.undo
        ? before !== null
          ? removeManagedBlock(before)
          : ''
        : upsertManagedBlock(before || '', spec.renderBlock(compiledL0Path));
      const changed = (before ?? '') !== after;
      const plan: FilePlan = {
        filePath,
        kind: 'instruction',
        engine: engineName,
        before,
        after,
        changed,
        action: planAction(changed, Boolean(options.undo), (before ?? '').includes(BLOCK_START)),
      };
      if (options.undo && fs.existsSync(`${filePath}.bak`)) {
        plan.backupPath = `${filePath}.bak`;
        backups.push(`${filePath}.bak`);
      }
      plans.push(plan);
    }

    if (spec.mcpConfigFile) {
      const filePath = spec.mcpConfigFile(userHome);
      const exists = fs.existsSync(filePath);
      const before = exists ? fs.readFileSync(filePath, 'utf8') : null;
      const toml = spec.mcpFormat === 'toml';
      const after = options.undo
        ? before !== null
          ? toml
            ? removeMcpToml(before)
            : removeMcpJson(before)
          : ''
        : toml
          ? upsertMcpToml(before)
          : upsertMcpJson(before);
      const changed = (before ?? '') !== after;
      const hadEntry = toml ? hasCodexTomlEntry(before) : getJsonMcpEntry(before) !== undefined;
      const plan: FilePlan = {
        filePath,
        kind: 'mcp-config',
        engine: engineName,
        before,
        after,
        changed,
        action: planAction(changed, Boolean(options.undo), hadEntry),
      };
      if (options.undo && fs.existsSync(`${filePath}.bak`)) {
        plan.backupPath = `${filePath}.bak`;
        backups.push(`${filePath}.bak`);
      }
      plans.push(plan);
    }
  }

  if (options.apply || options.undo) {
    for (const p of plans) {
      if (!p.changed) continue;
      if (options.undo && p.before === null) continue;
      fs.mkdirSync(path.dirname(p.filePath), { recursive: true });
      if (!options.undo && p.before !== null) {
        const bakPath = `${p.filePath}.bak`;
        if (!fs.existsSync(bakPath)) {
          fs.writeFileSync(bakPath, p.before, 'utf8');
          p.backupPath = bakPath;
          backups.push(bakPath);
        }
      }
      fs.writeFileSync(p.filePath, p.after, 'utf8');
    }
  }

  return {
    plans,
    backups,
    notes,
    projectHint: options.projectHint ? PROJECT_HINT_LINE : undefined,
  };
}

function planAction(changed: boolean, undo: boolean, hadEntry: boolean): PlanAction {
  if (!changed) return 'unchanged';
  if (undo) return 'removed';
  return hadEntry ? 'updated' : 'added';
}

export function formatUnifiedDiff(plan: FilePlan): string {
  const beforeLines = (plan.before ?? '').split('\n');
  const afterLines = plan.after.split('\n');
  const header = `--- ${plan.filePath} (before)\n+++ ${plan.filePath} (after)`;
  if (!plan.changed) {
    return `${header}\n (no changes)`;
  }
  const out: string[] = [header];
  for (const line of beforeLines) {
    if (line && !afterLines.includes(line)) out.push(`- ${line}`);
  }
  for (const line of afterLines) {
    if (line && !beforeLines.includes(line)) out.push(`+ ${line}`);
  }
  return out.join('\n');
}

export function formatPlanBeforeAfter(plan: FilePlan, useColor = shouldUseColor()): string {
  const lines: string[] = [];
  lines.push(c.dim(hr('═', 64), useColor));
  lines.push(
    `${c.bold(c.cyan(`[${plan.engine}]`, useColor), useColor)} ${c.bold(plan.kind, useColor)} — ${plan.filePath}`,
  );
  lines.push(c.dim(hr('─', 64), useColor));

  if (!plan.changed) {
    const present = (plan.before ?? '').includes(plan.kind === 'instruction' ? BLOCK_START : 'faber-memory');
    lines.push(
      c.dim(
        present ? '  (no changes: the faber-memory part is already in place)' : '  (no changes)',
        useColor,
      ),
    );
    return lines.join('\n');
  }

  const beforeLines = (plan.before ?? '').split('\n');
  const afterLines = plan.after.split('\n');
  const removed = beforeLines.filter((l) => l && !afterLines.includes(l));
  const added = afterLines.filter((l) => l && !beforeLines.includes(l));

  lines.push(c.bold(c.red('Before:', useColor), useColor));
  if (plan.before === null) {
    lines.push(c.dim('  (file does not exist yet)', useColor));
  } else if (removed.length === 0) {
    lines.push(c.dim('  (no lines removed)', useColor));
  } else {
    for (const l of removed) {
      lines.push(c.red(`  - ${l}`, useColor));
    }
  }

  lines.push('');
  lines.push(c.bold(c.green('After:', useColor), useColor));
  if (added.length === 0) {
    lines.push(c.dim('  (no lines added)', useColor));
  } else {
    for (const l of added) {
      lines.push(c.green(`  + ${l}`, useColor));
    }
  }
  if (plan.backupPath) {
    lines.push('');
    lines.push(c.dim(`Backup: ${plan.backupPath}`, useColor));
  }

  return lines.join('\n');
}

export type InitMode = 'apply' | 'preview' | 'undo';

type SummaryKey = 'connect' | 'update' | 'same';

const SUMMARY_TEXT: Record<InitMode, Record<SummaryKey, string>> = {
  apply: { connect: 'connected', update: 'updated', same: 'already connected, nothing changed' },
  preview: {
    connect: 'would be connected',
    update: 'would be updated',
    same: 'already connected, nothing to change',
  },
  undo: { connect: 'disconnected', update: 'disconnected', same: 'was not connected' },
};

/** One plain line per assistant: what init did (or would do) there. */
export function formatInitSummary(
  plans: FilePlan[],
  mode: InitMode,
  useColor = shouldUseColor(),
): string {
  const specs = getEngineSpecs();
  const engines = [...new Set(plans.map((p) => p.engine))];
  if (engines.length === 0) return c.dim('  No assistants found to connect.', useColor);
  const width = Math.max(...engines.map((e) => (specs[e]?.label ?? e).length)) + 2;
  return engines
    .map((engine) => {
      const mine = plans.filter((p) => p.engine === engine);
      const actions = mine.map((p) => p.action ?? (p.changed ? 'updated' : 'unchanged'));
      const key: SummaryKey = actions.every((a) => a === 'unchanged')
        ? 'same'
        : actions.some((a) => a === 'added')
          ? 'connect'
          : 'update';
      const label = (specs[engine]?.label ?? engine).padEnd(width);
      const toolsOnly = specs[engine]?.gap && mode !== 'undo' ? ' (memory tools only)' : '';
      const mark = key === 'same' ? c.dim('·', useColor) : c.green('✓', useColor);
      return `  ${mark} ${c.bold(label, useColor)}${SUMMARY_TEXT[mode][key]}${toolsOnly}`;
    })
    .join('\n');
}
