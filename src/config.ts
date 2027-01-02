import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  DEFAULT_LEAF_BUDGET,
  DEFAULT_SIMILARITY_THRESHOLD,
  DEFAULT_STALE_DAYS,
  DEFAULT_TOKEN_BUDGET,
  DEFAULT_TREE_BUDGET,
  DEFAULT_TREE_INPUT_CAP,
  MAX_LEAF_BUDGET,
  MAX_TREE_BUDGET,
  MAX_TREE_INPUT_CAP,
  MIN_LEAF_BUDGET,
  MIN_TREE_BUDGET,
  MIN_TREE_INPUT_CAP,
  ProjectConfig,
  UserConfig,
} from './types.js';
import { mergeClientDefinitions, validateClientDefinition } from './summary-tree/clients.js';

export function getHomeDir(): string {
  return process.env.FABER_MEMORY_HOME || path.join(os.homedir(), '.config', 'faber-memory');
}

export function getConfigPath(homeDir = getHomeDir()): string {
  return path.join(homeDir, 'config.json');
}

export function getStateDir(homeDir = getHomeDir()): string {
  return path.join(homeDir, 'state');
}

export function getCompiledL0Path(homeDir = getHomeDir()): string {
  return path.join(getStateDir(homeDir), 'MEMORY.md');
}

export function getPreMemoryRootDir(rootUuid: string, homeDir = getHomeDir()): string {
  return path.join(getStateDir(homeDir), 'pre-memory', rootUuid);
}

export function getAllPreMemoryBaseDir(homeDir = getHomeDir()): string {
  return path.join(getStateDir(homeDir), 'pre-memory');
}

export function getDefaultPersonalPath(): string {
  const userHome = process.env.FABER_USER_HOME || os.homedir();
  return path.join(userHome, '.faber', 'memory');
}

export function getDefaultSpacePath(name: string): string {
  if (name === 'personal') return getDefaultPersonalPath();
  const userHome = process.env.FABER_USER_HOME || os.homedir();
  return path.join(userHome, '.faber', 'spaces', name);
}

export function getProjectRootUuid(projectRootPath: string): string {
  const normalized = path.resolve(projectRootPath);
  const hash = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
  return `proj-${hash}`;
}

export function sanitizeUserTag(raw?: string): string {
  const source = raw || safeUsername();
  const cleaned = source.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
  return cleaned || 'dev';
}

function safeUsername(): string {
  try {
    return os.userInfo().username || 'dev';
  } catch {
    return process.env.USER || process.env.USERNAME || 'dev';
  }
}

export function defaultConfig(): UserConfig {
  return {
    version: 1,
    userTag: sanitizeUserTag(),
    tokenBudget: DEFAULT_TOKEN_BUDGET,
    staleDays: DEFAULT_STALE_DAYS,
    similarityThreshold: DEFAULT_SIMILARITY_THRESHOLD,
    roots: {},
  };
}

/** Hosts whose repository paths are case-insensitive (11 FR-05): the project id is lower-cased. */
export const CASE_INSENSITIVE_HOSTS = new Set(['github.com', 'gitlab.com']);

/** Project id for a normalized `host/path` remote: lower-cases the path on case-insensitive hosts. */
export function canonicalProjectId(id: string): string {
  const slash = id.indexOf('/');
  if (slash <= 0) return id;
  const host = id.slice(0, slash).toLowerCase();
  return CASE_INSENSITIVE_HOSTS.has(host) ? `${host}/${id.slice(slash + 1).toLowerCase()}` : id;
}

/**
 * 11 FR-05: re-keys remote-based project entries stored under an older, case-sensitive id to the
 * canonical lower-case id and merges entries that collapse onto the same id. Path-based ids are
 * left alone. Returns true when a key changed.
 */
export function migrateProjectIds(
  projects: Record<string, ProjectConfig>,
): { projects: Record<string, ProjectConfig>; changed: boolean } {
  const out: Record<string, ProjectConfig> = {};
  let changed = false;
  for (const [key, raw] of Object.entries(projects)) {
    if (!raw || typeof raw !== 'object') {
      out[key] = raw; // not ours to repair; keep what was written
      continue;
    }
    const proj: ProjectConfig = {
      ...raw,
      enabledSpaces: Array.isArray(raw.enabledSpaces) ? raw.enabledSpaces : [],
      lastFolders: Array.isArray(raw.lastFolders) ? raw.lastFolders : [],
    };
    const id = proj.isPathBased ? key : canonicalProjectId(key);
    if (id !== key) changed = true;
    const prev = out[id];
    if (!prev) {
      out[id] = { ...proj, id, enabledSpaces: [...proj.enabledSpaces], lastFolders: [...proj.lastFolders] };
    } else {
      prev.enabledSpaces = [...new Set([...prev.enabledSpaces, ...proj.enabledSpaces])].sort();
      prev.lastFolders = [...new Set([...prev.lastFolders, ...proj.lastFolders])];
    }
  }
  return { projects: out, changed };
}

/** 11 FR-05: keeps one copy of the settings as they were before project ids are first re-keyed. */
function backupBeforeRekey(cfgPath: string): void {
  const bakPath = `${cfgPath}.pre-lowercase.bak`;
  if (!fs.existsSync(cfgPath)) return;
  const original = fs.readFileSync(cfgPath, 'utf8');
  let projects: unknown;
  try {
    projects = (JSON.parse(original) as Partial<UserConfig>).projects;
  } catch {
    return; // unreadable settings cannot hold ids to preserve
  }
  if (!projects || typeof projects !== 'object') return;
  if (!migrateProjectIds(projects as Record<string, ProjectConfig>).changed) return;
  try {
    // Exclusive create: a second process never replaces the first copy with re-keyed settings.
    fs.writeFileSync(bakPath, original, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
}

export function loadConfig(homeDir = getHomeDir()): UserConfig {
  const cfgPath = getConfigPath(homeDir);
  if (!fs.existsSync(cfgPath)) {
    return defaultConfig();
  }
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<UserConfig>;
  return {
    version: 1,
    userTag: raw.userTag || sanitizeUserTag(),
    tokenBudget: typeof raw.tokenBudget === 'number' ? raw.tokenBudget : DEFAULT_TOKEN_BUDGET,
    staleDays: typeof raw.staleDays === 'number' ? raw.staleDays : DEFAULT_STALE_DAYS,
    similarityThreshold:
      typeof raw.similarityThreshold === 'number'
        ? raw.similarityThreshold
        : DEFAULT_SIMILARITY_THRESHOLD,
    ...(typeof raw.similarityHintFloor === 'number' ? { similarityHintFloor: raw.similarityHintFloor } : {}),
    ...(typeof raw.directUserSave === 'boolean' ? { directUserSave: raw.directUserSave } : {}),
    ...(typeof raw.l0Expand === 'boolean' ? { l0Expand: raw.l0Expand } : {}),
    ...(raw.history !== undefined ? { history: raw.history } : {}),
    roots: raw.roots || {},
    ...(Array.isArray(raw.spaces) ? { spaces: raw.spaces } : {}),
    ...(raw.projects && typeof raw.projects === 'object'
      ? { projects: migrateProjectIds(raw.projects).projects }
      : {}),
    ...(raw.tree && typeof raw.tree === 'object' ? { tree: raw.tree } : {}),
    ...(raw.treeBudget !== undefined ? { treeBudget: raw.treeBudget as number } : {}),
    ...(raw.leafBudget !== undefined ? { leafBudget: raw.leafBudget as number } : {}),
    ...(raw.treeInputCap !== undefined ? { treeInputCap: raw.treeInputCap as number } : {}),
    ...(typeof raw.treeClient === 'string' ? { treeClient: raw.treeClient } : {}),
    ...(typeof raw.treeModel === 'string' ? { treeModel: raw.treeModel } : {}),
    ...(typeof raw.treeEffort === 'string' ? { treeEffort: raw.treeEffort } : {}),
    ...(raw.analysis && typeof raw.analysis === 'object' ? { analysis: raw.analysis } : {}),
    ...(raw.treeClients !== undefined ? { treeClients: raw.treeClients } : {}),
    ...(raw.treeAuto && typeof raw.treeAuto === 'object' ? { treeAuto: raw.treeAuto } : {}),
    ...(raw.treeConfirmedClients && typeof raw.treeConfirmedClients === 'object'
      ? { treeConfirmedClients: raw.treeConfirmedClients }
      : {}),
    ...(typeof raw.spacesMigrated === 'boolean' ? { spacesMigrated: raw.spacesMigrated } : {}),
  };
}

/**
 * 10 FR-15: validates tree configuration values. Out-of-range budgets/caps, malformed
 * user client definitions, or an unknown client name fail compile.
 */
export function validateTreeConfig(config: UserConfig): string[] {
  const errors: string[] = [];

  if (config.treeBudget !== undefined) {
    if (
      typeof config.treeBudget !== 'number' ||
      !Number.isFinite(config.treeBudget) ||
      config.treeBudget < MIN_TREE_BUDGET ||
      config.treeBudget > MAX_TREE_BUDGET
    ) {
      errors.push(
        `Configuration error: treeBudget (${String(config.treeBudget)}) must be between ${MIN_TREE_BUDGET} and ${MAX_TREE_BUDGET} (default ${DEFAULT_TREE_BUDGET}).`,
      );
    }
  }

  if (config.leafBudget !== undefined) {
    if (
      typeof config.leafBudget !== 'number' ||
      !Number.isFinite(config.leafBudget) ||
      config.leafBudget < MIN_LEAF_BUDGET ||
      config.leafBudget > MAX_LEAF_BUDGET
    ) {
      errors.push(
        `Configuration error: leafBudget (${String(config.leafBudget)}) must be between ${MIN_LEAF_BUDGET} and ${MAX_LEAF_BUDGET} (default ${DEFAULT_LEAF_BUDGET}).`,
      );
    }
  }

  if (config.treeInputCap !== undefined) {
    if (
      typeof config.treeInputCap !== 'number' ||
      !Number.isFinite(config.treeInputCap) ||
      config.treeInputCap < MIN_TREE_INPUT_CAP ||
      config.treeInputCap > MAX_TREE_INPUT_CAP
    ) {
      errors.push(
        `Configuration error: treeInputCap (${String(config.treeInputCap)}) must be between ${MIN_TREE_INPUT_CAP} and ${MAX_TREE_INPUT_CAP} (default ${DEFAULT_TREE_INPUT_CAP}).`,
      );
    }
  }

  const validUserClients = [];
  if (config.treeClients !== undefined) {
    if (!Array.isArray(config.treeClients)) {
      errors.push('Configuration error: treeClients must be an array of client definitions.');
    } else {
      for (let i = 0; i < config.treeClients.length; i++) {
        const defErrors = validateClientDefinition(config.treeClients[i], i);
        if (defErrors.length > 0) {
          errors.push(...defErrors.map((e) => `Configuration error: ${e}`));
        } else {
          validUserClients.push(config.treeClients[i]);
        }
      }
    }
  }

  const chosenClient = config.treeClient ?? config.tree?.client;
  if (chosenClient !== undefined && chosenClient !== '' && chosenClient !== 'none') {
    const allDefs = mergeClientDefinitions(validUserClients);
    if (!allDefs.some((d) => d.name === chosenClient)) {
      errors.push(
        `Configuration error: unknown treeClient "${chosenClient}". Supported clients: ${allDefs.map((d) => d.name).join(', ')}.`,
      );
    }
  }

  return errors;
}

/**
 * Mirrors the spaces into the legacy `roots` fields. Spaces are the source of truth: every writer
 * updates the space, so values only flow space -> roots (a reverse copy would undo space edits).
 */
export function syncLegacyRootsFromSpaces(config: UserConfig): void {
  if (!config.spaces) return;
  const personal = config.spaces.find((s) => s.isDefault || s.name === 'personal');
  const team = config.spaces.find((s) => !s.isDefault && s.name === 'team');
  // Safety exception: a read-only marker set on the legacy root is never dropped.
  if (personal && config.roots.personal?.readOnly) personal.readOnly = true;
  config.roots = {
    ...(personal
      ? {
          personal: {
            uuid: personal.uuid,
            path: personal.path,
            scope: 'personal' as const,
            ...(personal.remote ? { remote: personal.remote } : {}),
            ...(personal.defaultBranch ? { defaultBranch: personal.defaultBranch } : {}),
            ...(personal.pushMode ? { pushMode: personal.pushMode } : {}),
            ...(personal.readOnly ? { readOnly: personal.readOnly } : {}),
          },
        }
      : {}),
    ...(team
      ? {
          team: {
            uuid: team.uuid,
            path: team.path,
            scope: 'team' as const,
            ...(team.remote ? { remote: team.remote } : {}),
            ...(team.defaultBranch ? { defaultBranch: team.defaultBranch } : {}),
            ...(team.submitMode ? { submitMode: team.submitMode } : {}),
            ...(team.readOnly ? { readOnly: team.readOnly } : {}),
          },
        }
      : {}),
  };
}

export function saveConfig(config: UserConfig, homeDir = getHomeDir()): void {
  syncLegacyRootsFromSpaces(config);
  fs.mkdirSync(homeDir, { recursive: true });
  const cfgPath = getConfigPath(homeDir);
  backupBeforeRekey(cfgPath);
  const tmpPath = `${cfgPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, cfgPath);
}

export function generateUuid(): string {
  return crypto.randomUUID();
}

export function generateProposalId(userTag: string): string {
  const tag = sanitizeUserTag(userTag);
  const suffix = crypto.randomBytes(2).toString('hex');
  return `p-${tag}-${suffix}`;
}

/**
 * Per-state-directory advisory lock using atomic mkdir with bounded retry.
 * Ensures concurrent compile/approve calls never interleave writes.
 */
export function withStateLock<T>(fn: () => T, homeDir = getHomeDir(), timeoutMs = 10000): T {
  const stateDir = getStateDir(homeDir);
  fs.mkdirSync(stateDir, { recursive: true });
  const lockDir = path.join(stateDir, '.state.lock');
  const deadline = Date.now() + timeoutMs;

  while (true) {
    try {
      fs.mkdirSync(lockDir);
      fs.writeFileSync(path.join(lockDir, 'pid'), String(process.pid), 'utf8');
      break;
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') throw err;
      // Clear stale locks older than 30s
      try {
        const stat = fs.statSync(lockDir);
        if (Date.now() - stat.mtimeMs > 30000) {
          fs.rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for state lock at ${lockDir}`);
      }
      sleepSync(15 + Math.floor(Math.random() * 25));
    }
  }

  try {
    return fn();
  } finally {
    fs.rmSync(lockDir, { recursive: true, force: true });
  }
}

function sleepSync(ms: number): void {
  const buf = new SharedArrayBuffer(4);
  const arr = new Int32Array(buf);
  Atomics.wait(arr, 0, 0, ms);
}
