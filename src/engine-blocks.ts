import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getCompiledL0Path } from './config.js';
import {
  BLOCK_END,
  BLOCK_START,
  EngineBlockContext,
  EngineName,
  EngineSpec,
  getEngineSpecs,
  instructionSizeWarning,
} from './engines.js';
import { engines as historyEngines, historyKeep, InstructionHistory, withHistoryLock } from './instruction-history.js';
import { projectFoldersWithEnabledSpaces } from './spaces.js';
import { UserConfig } from './types.js';

/**
 * The user home whose engine files belong to this memory home. Engine files are only
 * touched for the default memory home or when the caller names the user home
 * (FABER_USER_HOME or an explicit option), so a test or a second memory home never
 * rewrites the real engine files.
 */
export function resolveEngineUserHome(homeDir: string, explicit?: string): string | undefined {
  if (explicit) return explicit;
  if (process.env.FABER_USER_HOME) return process.env.FABER_USER_HOME;
  const defaultHome = path.join(os.homedir(), '.config', 'faber-memory');
  return path.resolve(homeDir) === path.resolve(defaultHome) ? os.homedir() : undefined;
}

/** Engines whose managed block holds the compiled startup index (09 FR-06). */
export function inlineIndexEngines(): EngineSpec[] {
  return Object.values(getEngineSpecs()).filter((s) => s.inlineIndex && s.instructionFile && s.renderBlock);
}

/** 14 FR-01: what an engine block depends on besides the compiled index. */
export function engineBlockContext(config?: UserConfig | null): EngineBlockContext {
  return { projectFolders: config ? projectFoldersWithEnabledSpaces(config) : [] };
}

/** Replaces the first managed block, leaving every other byte as it is; null when there is no block. */
export function replaceManagedBlockExact(content: string, block: string): string | null {
  const start = content.indexOf(BLOCK_START);
  if (start === -1) return null;
  const end = content.indexOf(BLOCK_END, start + BLOCK_START.length);
  if (end === -1) return null;
  return content.slice(0, start) + block + content.slice(end + BLOCK_END.length);
}

export function extractManagedBlockText(content: string): string | null {
  const start = content.indexOf(BLOCK_START);
  if (start === -1) return null;
  const end = content.indexOf(BLOCK_END, start + BLOCK_START.length);
  if (end === -1) return null;
  return content.slice(start, end + BLOCK_END.length);
}

/** Atomic write that follows symlinks (the link stays a link) and keeps the file mode. */
function writeThroughSymlink(filePath: string, content: string): void {
  const dest = fs.realpathSync(filePath);
  fs.accessSync(dest, fs.constants.W_OK);
  const mode = fs.statSync(dest).mode & 0o777;
  const tmp = path.join(path.dirname(dest), `.${path.basename(dest)}.faber-tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`);
  try {
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode });
    fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, dest);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

export interface InlineBlockRefresh {
  engine: EngineName;
  filePath: string;
  state: 'updated' | 'unchanged' | 'no-file' | 'no-block' | 'stale';
}

/**
 * 09 FR-06: after a compile, rewrite the inlined block of every engine without file
 * import whose instruction file already holds a managed block and differs from the
 * block to write. Never creates a file or a block; a failed write leaves a warning.
 */
export function refreshInlineIndexBlocks(
  compiledL0Path: string,
  compiledL0Text: string,
  options: { homeDir: string; userHome: string; config?: UserConfig },
): { results: InlineBlockRefresh[]; warnings: string[] } {
  const results: InlineBlockRefresh[] = [];
  const warnings: string[] = [];
  for (const spec of inlineIndexEngines()) {
    const filePath = spec.instructionFile!(options.userHome);
    let before: string;
    try {
      before = fs.readFileSync(filePath, 'utf8');
    } catch {
      results.push({ engine: spec.name, filePath, state: 'no-file' });
      continue;
    }
    const block = spec.renderBlock!(compiledL0Path, compiledL0Text, engineBlockContext(options.config));
    const after = replaceManagedBlockExact(before, block);
    if (after === null) {
      results.push({ engine: spec.name, filePath, state: 'no-block' });
      continue;
    }
    if (after === before) {
      results.push({ engine: spec.name, filePath, state: 'unchanged' });
      continue;
    }
    try {
      writeWithHistory(spec.name, filePath, after, options);
      results.push({ engine: spec.name, filePath, state: 'updated' });
      const size = instructionSizeWarning(spec, filePath, after);
      if (size) warnings.push(size);
    } catch (e) {
      results.push({ engine: spec.name, filePath, state: 'stale' });
      warnings.push(
        `${spec.label}: the memory block in ${filePath} is stale (${e instanceof Error ? e.message : String(e)}). ` +
          'Make the file writable, then run "faber-memory compile".',
      );
    }
  }
  return { results, warnings };
}

/**
 * 14 FR-01: rewrites the inlined blocks from the current compiled index after the set of
 * project folders with enabled spaces changed (space enable/disable, MCP server start).
 * No compiled index yet: nothing to rewrite.
 */
export function refreshInlineIndexBlocksForProjects(
  config: UserConfig,
  options: { homeDir: string; userHome?: string },
): { results: InlineBlockRefresh[]; warnings: string[] } {
  const userHome = resolveEngineUserHome(options.homeDir, options.userHome);
  const l0Path = getCompiledL0Path(options.homeDir);
  if (!userHome || !fs.existsSync(l0Path)) return { results: [], warnings: [] };
  const l0Text = fs.readFileSync(l0Path, 'utf8');
  return refreshInlineIndexBlocks(l0Path, l0Text, { homeDir: options.homeDir, userHome, config });
}

function writeWithHistory(
  engine: EngineName,
  filePath: string,
  content: string,
  options: { homeDir: string; userHome: string; config?: UserConfig },
): void {
  const historyEngine = historyEngines.find((e) => e === engine);
  if (!historyEngine || !options.config) {
    writeThroughSymlink(filePath, content);
    return;
  }
  // Keep feature 07's history in step, like init does: record before, write, promote after.
  const keep = historyKeep(options.config);
  let entered = false;
  try {
    withHistoryLock(options.homeDir, () => {
      entered = true;
      const snapshot = (promote: boolean, hold = false): string | undefined => {
        try {
          const history = new InstructionHistory(options.homeDir, historyEngine, options.userHome);
          if (!promote) history.recoverRestore(history.live());
          return history.snapshot('compile', keep, promote, hold);
        } catch {
          // History is best effort here; the write itself decides success.
        }
      };
      // 07 FR-04: our own rewrite becomes the baseline, unless the file was already damaged.
      const damaged = snapshot(false);
      writeThroughSymlink(filePath, content);
      snapshot(!damaged, Boolean(damaged));
    });
  } catch (e) {
    if (entered) throw e;
    writeThroughSymlink(filePath, content);
  }
}
