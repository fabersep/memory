import { engines as historyEngines, historyKeep, InstructionHistory, withHistoryLock } from './instruction-history.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getCompiledL0Path, getHomeDir } from './config.js';
import { compileGlobalL0 } from './compiler.js';
import { engineBlockContext } from './engine-blocks.js';
import { c, hr, shouldUseColor } from './ui.js';
import { UserConfig } from './types.js';

import {
  BLOCK_START,
  BLOCK_END,
  getEngineSpecs,
  getUserHome,
  instructionSizeWarning,
  PROJECT_HINT_LINE,
  type EngineName,
} from './engines.js';
export * from './engines.js';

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
  /** Set when the file cannot be edited safely and is left as it is: what to tell the user. */
  skipped?: string;
  backupPath?: string;
}

export interface InitPlanResult {
  plans: FilePlan[];
  backups: string[];
  notes: string[];
  /** 09 FR-06: instruction files over an engine's known size limit. */
  warnings: string[];
  /** 09 FR-07: read-only tools init pre-approves (or would). */
  approvals: string[];
  projectHint?: string;
}

function instructionBytes(filePath: string): Buffer | null {
  try {
    return fs.readFileSync(filePath);
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return null;
    throw e;
  }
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

const MCP_COMMAND = 'faber-memory';
const MCP_ARGS = ['serve'];
const LEGACY_MCP_COMMAND = 'npx';
const LEGACY_MCP_ARGS = ['-y', '@fabersep/memory', 'serve'];

/** How an existing `faber-memory` MCP entry relates to this tool (decided by command text only). */
export type McpEntryKind = 'global' | 'legacy-npx' | 'other';

export function classifyMcpEntry(command: unknown, args: unknown): McpEntryKind {
  if (typeof command !== 'string' || !Array.isArray(args)) return 'other';
  const same = (a: string[]) => JSON.stringify(args) === JSON.stringify(a);
  if (command === LEGACY_MCP_COMMAND && same(LEGACY_MCP_ARGS)) return 'legacy-npx';
  const base = command.split(/[\\/]/).pop() ?? '';
  if (/^faber-memory(\.cmd|\.exe)?$/i.test(base) && same(MCP_ARGS)) return 'global';
  return 'other';
}

/**
 * Absolute path of the global `faber-memory` command on PATH, or null when it is not installed.
 * `npx` and `npm run` put a `node_modules/.bin` folder on PATH for one run; that copy is not global.
 */
export function resolveGlobalCommand(pathEnv: string | undefined = process.env.PATH): string | null {
  const names = process.platform === 'win32' ? ['faber-memory.cmd', 'faber-memory.exe'] : ['faber-memory'];
  for (const dir of (pathEnv ?? '').split(path.delimiter)) {
    if (!dir || /[\\/]node_modules[\\/]\.bin$/.test(path.resolve(dir))) continue;
    for (const name of names) {
      const candidate = path.join(dir, name);
      try {
        if (!fs.statSync(candidate).isFile()) continue;
        if (process.platform !== 'win32') fs.accessSync(candidate, fs.constants.X_OK);
        return path.resolve(candidate);
      } catch {
        // not here
      }
    }
  }
  return null;
}

export const MISSING_GLOBAL_COMMAND_MESSAGE =
  'The global "faber-memory" command was not found on your PATH, so nothing was changed. ' +
  'Install it with "npm install -g @fabersep/memory", open a new terminal, and run "faber-memory init" again.';

/**
 * The command an engine's MCP entry should start. Assistants started from a
 * terminal find "faber-memory" on PATH; GUI apps (Claude Desktop, Cursor) may
 * have a different PATH, so they get the absolute path.
 */
function wantedCommand(engine: EngineName, globalPath: string): string {
  return engine === 'claude-desktop' || engine === 'cursor' ? globalPath : MCP_COMMAND;
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Why a JSON config must not be edited, or null when it is safe. Never quotes the file, which may hold keys. */
function unsafeJsonReason(raw: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 'it is not plain JSON (for example comments, trailing commas, a byte order mark or broken text)';
  }
  if (!isJsonObject(parsed)) return 'its top level is not a JSON object';
  if (!('mcpServers' in parsed)) return null;
  if (!isJsonObject(parsed.mcpServers)) return 'its "mcpServers" is not a JSON object';
  const servers = parsed.mcpServers;
  if ('faber-memory' in servers && !isJsonObject(servers['faber-memory'])) {
    return 'its "faber-memory" entry is not a JSON object';
  }
  return null;
}

function getJsonMcpEntry(raw: string | null): unknown {
  const obj = parseJsonObject(raw);
  const servers = obj?.mcpServers;
  if (!servers || typeof servers !== 'object') return undefined;
  return (servers as Record<string, unknown>)['faber-memory'];
}

function upsertMcpJson(existingRaw: string | null, command: string): string {
  const existing = getJsonMcpEntry(existingRaw);
  const e = existing && typeof existing === 'object' ? (existing as Record<string, unknown>) : undefined;
  const kind = e ? classifyMcpEntry(e.command, e.args) : undefined;
  // A user's own entry stays. An entry that is already right leaves the file
  // byte-for-byte alone, so a second init never reformats a file the assistant owns.
  if (e && (kind === 'other' || (kind === 'global' && e.command === command))) return existingRaw as string;
  const obj: Record<string, unknown> = parseJsonObject(existingRaw) ?? {};
  const servers =
    obj.mcpServers && typeof obj.mcpServers === 'object'
      ? { ...(obj.mcpServers as Record<string, unknown>) }
      : {};
  // Replacing our own older entry keeps any other keys (such as env) the user added.
  servers['faber-memory'] = { ...(e ?? {}), command, args: [...MCP_ARGS] };
  obj.mcpServers = servers;
  return JSON.stringify(obj, null, 2) + '\n';
}

function removeMcpJson(existingRaw: string): string {
  const entry = getJsonMcpEntry(existingRaw);
  if (entry === undefined) return existingRaw;
  const e = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
  // Only an entry this tool wrote is removed; a user's own "faber-memory" entry stays.
  if (classifyMcpEntry(e.command, e.args) === 'other') return existingRaw;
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

/** 09 FR-07: the read-only tools pre-approved on a new Codex connection (never memory_propose). */
export const PREAPPROVED_TOOLS = ['memory_search', 'memory_get'] as const;

export function renderCodexApprovalLines(): string {
  return PREAPPROVED_TOOLS.map(
    (t) => `[mcp_servers.faber-memory.tools.${t}]\napproval_mode = "approve"`,
  ).join('\n\n');
}

export function renderCodexTomlTable(command: string = MCP_COMMAND): string {
  return [
    '[mcp_servers.faber-memory]',
    `command = ${JSON.stringify(command)}`,
    `args = [${MCP_ARGS.map((a) => JSON.stringify(a)).join(', ')}]`,
    '',
    renderCodexApprovalLines(),
  ].join('\n');
}

/** 09 FR-07: the pre-approved read tools that an existing faber-memory table lacks. */
export function missingCodexApprovals(raw: string | null): string[] {
  if (!raw || !hasCodexTomlEntry(raw)) return [];
  const lines = raw.split('\n');
  return PREAPPROVED_TOOLS.filter((tool) => {
    const header = new RegExp(
      `^\\s*\\[\\s*mcp_servers\\s*\\.\\s*(?:faber-memory|"faber-memory"|'faber-memory')\\s*\\.\\s*tools\\s*\\.\\s*(?:${tool}|"${tool}")\\s*\\]`,
    );
    const idx = lines.findIndex((l) => header.test(l));
    if (idx === -1) return true;
    for (let i = idx + 1; i < lines.length && !TOML_ANY_TABLE.test(lines[i]); i++) {
      if (/^\s*approval_mode\s*=\s*["']approve["']/.test(lines[i])) return false;
    }
    return true;
  });
}

export function hasCodexTomlEntry(raw: string | null): boolean {
  return Boolean(raw) && raw!.split('\n').some((l) => TOML_FABER_TABLE.test(l));
}

const TOML_MAIN_TABLE = /^\s*\[\s*mcp_servers\s*\.\s*(?:faber-memory|"faber-memory"|'faber-memory')\s*\]/;

const TOML_SERVERS_NAME = `(?:mcp_servers|"mcp_servers"|'mcp_servers')`;
const TOML_FABER_NAME = `(?:faber-memory|"faber-memory"|'faber-memory')`;
const TOML_HEADER = /^\s*\[.*\]\s*(?:#.*)?$/;
const TOML_SERVERS_HEADER = new RegExp(`^\\s*\\[\\s*${TOML_SERVERS_NAME}\\s*\\]`);
// `mcp_servers = ...` or `mcp_servers.faber-memory...`, as a top-level key or (quoted) as a header.
const TOML_TOP_LEVEL_FORM = new RegExp(`^\\s*${TOML_SERVERS_NAME}\\s*(?:=|\\.\\s*${TOML_FABER_NAME}\\s*[.=])`);
const TOML_HEADER_FORM = new RegExp(`^\\s*\\[\\s*${TOML_SERVERS_NAME}\\s*\\.\\s*${TOML_FABER_NAME}\\s*[.\\]]`);
const TOML_KEY_FORM = new RegExp(`^\\s*${TOML_FABER_NAME}\\s*[.=]`);

/**
 * True when the config already sets `faber-memory` in a form other than the main
 * `[mcp_servers.faber-memory]` table, so appending that table would define the key twice.
 */
function hasOtherCodexForm(raw: string | null): boolean {
  if (!raw) return false;
  const lines = raw.split('\n');
  if (lines.some((l) => TOML_MAIN_TABLE.test(l))) return false;
  let table: 'top' | 'servers' | 'other' = 'top';
  for (const line of lines) {
    if (TOML_HEADER_FORM.test(line)) return true;
    if (TOML_HEADER.test(line)) table = TOML_SERVERS_HEADER.test(line) ? 'servers' : 'other';
    else if (table === 'top' && TOML_TOP_LEVEL_FORM.test(line)) return true;
    else if (table === 'servers' && TOML_KEY_FORM.test(line)) return true;
  }
  return false;
}

/** What to tell the user about an MCP config init leaves alone, or undefined when it can be edited safely. */
function skipMessage(raw: string | null, toml: boolean, filePath: string, undo: boolean, command: string): string | undefined {
  const reason = toml
    ? hasOtherCodexForm(raw)
      ? 'it sets "faber-memory" or "mcp_servers" in a form init does not edit'
      : null
    : unsafeJsonReason(raw);
  if (!reason) return undefined;
  const mentioned = raw!.includes('faber-memory');
  const left = `${filePath} was left as it is, because ${reason}.`;
  if (undo) {
    return mentioned ? `${left} Remove its "faber-memory" entry by hand if it has one.` : undefined;
  }
  const fix = toml
    ? 'Turn that setting into [mcp_servers.<name>] tables and run "faber-memory init" again.'
    : 'Make it plain JSON with an "mcpServers" object and run "faber-memory init" again, or add this entry to "mcpServers" by hand: ' +
      `"faber-memory": ${JSON.stringify({ command, args: MCP_ARGS })}`;
  return `${left} ${fix}${mentioned ? ' If the faber-memory entry already in the file works, nothing is needed.' : ''}`;
}

/** Line range and parsed command/args of the main `[mcp_servers.faber-memory]` table, if present. */
function findCodexMainTable(lines: string[]) {
  const start = lines.findIndex((l) => TOML_MAIN_TABLE.test(l));
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length && !TOML_ANY_TABLE.test(lines[end])) end++;
  let commandLine = -1;
  let argsLine = -1;
  let argsEnd = -1;
  let command: unknown;
  let args: unknown;
  for (let i = start + 1; i < end; i++) {
    const eq = lines[i].indexOf('=');
    const key = eq === -1 ? '' : lines[i].slice(0, eq).trim();
    if (key !== 'command' && key !== 'args') continue;
    const first = i;
    let raw = lines[i].slice(eq + 1).trim();
    // A formatter may have split the array over lines, up to the one with "]".
    if (raw === '[') while (i + 1 < end && !raw.includes(']')) raw += lines[++i].trim();
    const value = parseTomlValue(raw);
    if (key === 'command') { commandLine = first; command = value; } else { argsLine = first; argsEnd = i; args = value; }
  }
  return { start, end, commandLine, argsLine, argsEnd, command, args, kind: classifyMcpEntry(command, args) };
}

/** A plain TOML string or array of strings (trailing comment allowed); undefined for anything else. */
function parseTomlValue(raw: string): unknown {
  const str = String.raw`"(?:[^"\\]|\\.)*"|'[^']*'`;
  const m = new RegExp(`^(\\[\\s*(?:(?:${str})\\s*(?:,\\s*(?:${str})\\s*)*(?:,\\s*)?)?\\]|${str})\\s*(?:#.*)?$`).exec(raw);
  if (!m) return undefined;
  const items = m[1].match(new RegExp(str, 'g')) ?? [];
  const decoded = items.map((t) => {
    if (t.startsWith("'")) return t.slice(1, -1);
    try { return JSON.parse(t) as string; } catch { return undefined; }
  });
  return m[1].startsWith('[') ? decoded : decoded[0];
}

/** The command and args of an existing Codex `faber-memory` table, or null when there is none. */
export function codexMcpEntry(raw: string | null): { command: unknown; args: unknown } | null {
  const table = raw ? findCodexMainTable(raw.split('\n')) : null;
  return table ? { command: table.command, args: table.args } : null;
}

export function upsertMcpToml(existingRaw: string | null, command: string = MCP_COMMAND): string {
  if (existingRaw !== null && hasCodexTomlEntry(existingRaw)) {
    const lines = existingRaw.split('\n');
    const table = findCodexMainTable(lines);
    // The user's own table (or one the Codex app rewrote) is kept as-is, and so is a right one.
    if (!table || table.kind === 'other') return existingRaw;
    if (table.kind === 'global' && table.command === command) return existingRaw;
    const cr = lines[table.commandLine].endsWith('\r') ? '\r' : '';
    lines[table.commandLine] = `command = ${JSON.stringify(command)}${cr}`;
    const argsText = `args = [${MCP_ARGS.map((a) => JSON.stringify(a)).join(', ')}]${cr}`;
    lines.splice(table.argsLine, table.argsEnd - table.argsLine + 1, argsText);
    return lines.join('\n');
  }
  const trimmed = (existingRaw ?? '').trimEnd();
  const table = renderCodexTomlTable(command);
  return trimmed ? `${trimmed}\n\n${table}\n` : `${table}\n`;
}

export function removeMcpToml(existingRaw: string): string {
  if (!hasCodexTomlEntry(existingRaw)) return existingRaw;
  const table = findCodexMainTable(existingRaw.split('\n'));
  // Only a table this tool wrote is removed; a user's own faber-memory table stays.
  if (!table || table.kind === 'other') return existingRaw;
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
    resetting?: boolean;
  } = {},
): InitPlanResult {
  const homeDir = options.homeDir || getHomeDir();
  const userHome = options.userHome || getUserHome();
  const specs = getEngineSpecs();
  const engines = detectTargetEngines(userHome, options.engines);
  // Wiring starts the global command, so stop before writing anything when it is missing.
  // Undo needs no command: it only removes what an earlier init wrote.
  const globalPath = options.undo ? null : resolveGlobalCommand();
  if (!options.undo && !globalPath) throw new Error(MISSING_GLOBAL_COMMAND_MESSAGE);
  const compiledL0Path = getCompiledL0Path(homeDir);
  const notes: string[] = [];
  const warnings: string[] = [];
  const approvals: string[] = [];
  const plans: FilePlan[] = [];
  const originalInstructions = new Map<FilePlan, Buffer | null>();
  const backups: string[] = [];

  // 09 FR-06: engines without file import get the compiled index text in their block.
  let compiledL0Text = '';
  if (options.apply && !options.undo) {
    // Always compile L0 BEFORE writing any user-level pointer (AC-19b1); a failed
    // compile writes no block (09 FR-06).
    const comp = compileGlobalL0(config, { homeDir, trigger: 'init', refreshEngineBlocks: false });
    if (!comp.ok) {
      throw new Error(`L0 compilation failed before init:\n${comp.errors.join('\n')}`);
    }
    compiledL0Text = comp.output ?? '';
  } else if (!options.undo) {
    const comp = compileGlobalL0(config, { homeDir, checkOnly: true });
    compiledL0Text =
      comp.output ?? (fs.existsSync(compiledL0Path) ? fs.readFileSync(compiledL0Path, 'utf8') : '');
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
      const original = instructionBytes(filePath);
      const before = original?.toString('utf8') ?? null;
      const after = options.undo
        ? before !== null
          ? removeManagedBlock(before)
          : ''
        : upsertManagedBlock(before || '', spec.renderBlock(compiledL0Path, compiledL0Text, engineBlockContext(config)));
      if (!options.undo) {
        const sizeWarning = instructionSizeWarning(spec, filePath, after);
        if (sizeWarning) warnings.push(sizeWarning);
      }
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
      originalInstructions.set(plan, original);
      plans.push(plan);
    }

    if (spec.mcpConfigFile) {
      const filePath = spec.mcpConfigFile(userHome);
      const exists = fs.existsSync(filePath);
      const before = exists ? fs.readFileSync(filePath, 'utf8') : null;
      const toml = spec.mcpFormat === 'toml';
      const command = globalPath ? wantedCommand(engineName, globalPath) : MCP_COMMAND;
      const skipped = skipMessage(before, toml, filePath, Boolean(options.undo), command);
      const after = skipped
        ? before!
        : options.undo
        ? before !== null
          ? toml
            ? removeMcpToml(before)
            : removeMcpJson(before)
          : ''
        : toml
          ? upsertMcpToml(before, command)
          : upsertMcpJson(before, command);
      const changed = (before ?? '') !== after;
      const hadEntry = toml ? hasCodexTomlEntry(before) : getJsonMcpEntry(before) !== undefined;
      if (!options.undo && !skipped && spec.perToolApproval && toml && !hadEntry) {
        approvals.push(
          `${spec.label}: pre-approves the read-only tools ${PREAPPROVED_TOOLS.join(' and ')} in ${filePath}, so lookups never wait for permission (memory_propose still asks).`,
        );
      }
      const plan: FilePlan = {
        filePath,
        kind: 'mcp-config',
        engine: engineName,
        before,
        after,
        changed,
        action: planAction(changed, Boolean(options.undo), hadEntry),
        skipped,
      };
      if (options.undo && fs.existsSync(`${filePath}.bak`)) {
        plan.backupPath = `${filePath}.bak`;
        backups.push(`${filePath}.bak`);
      }
      plans.push(plan);
    }
  }

  if (options.apply || options.undo) {
    const historyErrors = new Set<string>();
    let retention: number | undefined;
    for (const p of plans) {
      if (!p.changed) continue;
      if (options.undo && p.before === null) continue;
      const write = () => {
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
      };
      const engine = historyEngines.find(name => name === p.engine);
      if (!engine || p.kind !== 'instruction' || options.resetting) {
        write();
        continue;
      }
      const trigger = options.undo ? 'init-undo' : 'init';
      const original = originalInstructions.get(p) ?? null;
      const verifyPlan = () => {
        const current = instructionBytes(p.filePath);
        if (original !== current && (original === null || current === null || !original.equals(current)))
          throw new Error('Instruction file changed. Re-run init: ' + p.filePath);
      };
      let entered = false;
      try {
        withHistoryLock(homeDir, () => {
          entered = true;
          const keep = retention ??= historyKeep(config);
          const snapshot = (promote: boolean) => {
            try {
              const history = new InstructionHistory(homeDir, engine, userHome);
              if (!promote) history.recoverRestore(history.live());
              history.snapshot(trigger, keep, promote);
            } catch (e) { historyErrors.add(String(e)); }
          };
          verifyPlan();
          snapshot(false);
          verifyPlan();
          write();
          snapshot(true);
        });
      } catch (e) {
        if (entered) throw e;
        historyErrors.add(String(e));
        verifyPlan();
        write();
      }
    }
    if (historyErrors.size) console.error('Instruction history: ' + [...historyErrors].join('\n'));
  }

  return {
    plans,
    backups,
    notes,
    warnings,
    approvals,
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

  if (plan.skipped) {
    lines.push(c.yellow('  (skipped: the file was left as it is)', useColor));
    return lines.join('\n');
  }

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

const SKIPPED_BLOCK_TEXT: Record<InitMode, string> = {
  apply: '; instruction block written',
  preview: '; instruction block would be written',
  undo: '; instruction block removed',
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
      const label = (specs[engine]?.label ?? engine).padEnd(width);
      if (mine.some((p) => p.skipped)) {
        const block = mine.find((p) => p.kind === 'instruction');
        const blockText = block?.changed
          ? SKIPPED_BLOCK_TEXT[mode]
          : block && mode !== 'undo'
            ? '; instruction block already in place'
            : '';
        return `  ${c.yellow('!', useColor)} ${c.bold(label, useColor)}MCP config skipped, see below${blockText}`;
      }
      const actions = mine.map((p) => p.action ?? (p.changed ? 'updated' : 'unchanged'));
      const key: SummaryKey = actions.every((a) => a === 'unchanged')
        ? 'same'
        : actions.some((a) => a === 'added')
          ? 'connect'
          : 'update';
      const toolsOnly = specs[engine]?.gap && mode !== 'undo' ? ' (memory tools only)' : '';
      const mark = key === 'same' ? c.dim('·', useColor) : c.green('✓', useColor);
      return `  ${mark} ${c.bold(label, useColor)}${SUMMARY_TEXT[mode][key]}${toolsOnly}`;
    })
    .join('\n');
}
