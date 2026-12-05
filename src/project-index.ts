import * as fs from 'node:fs';
import * as path from 'node:path';
import { compileProjectIndex } from './compiler.js';
import { getHomeDir, saveConfig } from './config.js';
import { resolveEngineUserHome } from './engine-blocks.js';
import { getEngineSpecs } from './engines.js';
import { gitSync, isGitRepo } from './git.js';
import { detectProjectIdentity, getProjectEnabledSpacesInSectionOrder, rememberProjectFolder } from './spaces.js';
import { UserConfig } from './types.js';

export const PROJECT_BLOCK_START = '<!-- faber-memory:project:start -->';
export const PROJECT_BLOCK_END = '<!-- faber-memory:project:end -->';
const PROJECT_ID_MARKER_RE = /<!-- project: ([^>]+) -->/;

export const CLAUDE_LOCAL_REL = 'CLAUDE.local.md';
export const ANTIGRAVITY_RULE_REL = '.agents/rules/faber-memory-spaces.md';
const ANTIGRAVITY_FRONTMATTER = '---\ntrigger: always_on\n---';

export interface ProjectEngineTarget {
  engine: 'claude-code' | 'antigravity';
  label: string;
  relPath: string;
  sizeLimit?: number;
  withAntigravityFrontmatter?: boolean;
}

export function getInstalledProjectTargets(userHome: string): ProjectEngineTarget[] {
  const targets: ProjectEngineTarget[] = [];
  const specs = getEngineSpecs();
  if (fs.existsSync(path.join(userHome, '.claude'))) {
    targets.push({
      engine: 'claude-code',
      label: 'Claude Code',
      relPath: CLAUDE_LOCAL_REL,
    });
  }
  if (fs.existsSync(path.join(userHome, '.gemini'))) {
    targets.push({
      engine: 'antigravity',
      label: 'Antigravity',
      relPath: ANTIGRAVITY_RULE_REL,
      sizeLimit: specs.antigravity.instructionSizeLimit,
      withAntigravityFrontmatter: true,
    });
  }
  return targets;
}

export function renderProjectBlock(projectId: string, compiledIndex: string): string {
  return [
    PROJECT_BLOCK_START,
    `<!-- project: ${projectId} -->`,
    `> Project spaces for \`${projectId}\`. Ignore this block if this repository's remote differs.`,
    '',
    compiledIndex.trimEnd(),
    PROJECT_BLOCK_END,
  ].join('\n');
}

export function extractProjectBlockId(content: string): string | null {
  const start = content.indexOf(PROJECT_BLOCK_START);
  if (start === -1) return null;
  const end = content.indexOf(PROJECT_BLOCK_END, start + PROJECT_BLOCK_START.length);
  if (end === -1) return null;
  const block = content.slice(start, end + PROJECT_BLOCK_END.length);
  const m = PROJECT_ID_MARKER_RE.exec(block);
  return m ? m[1].trim() : null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function upsertProjectBlock(
  existing: string | null,
  block: string,
  withAntigravityFrontmatter = false,
): string {
  if (existing !== null) {
    const start = existing.indexOf(PROJECT_BLOCK_START);
    const end = start !== -1 ? existing.indexOf(PROJECT_BLOCK_END, start + PROJECT_BLOCK_START.length) : -1;
    if (start !== -1 && end !== -1) {
      return existing.slice(0, start) + block + existing.slice(end + PROJECT_BLOCK_END.length);
    }
    const trimmed = existing.trimEnd();
    return trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`;
  }
  if (withAntigravityFrontmatter) {
    return `${ANTIGRAVITY_FRONTMATTER}\n\n${block}\n`;
  }
  return `${block}\n`;
}

export function removeProjectBlock(existing: string): string {
  const re = new RegExp(
    `\\n?${escapeRegex(PROJECT_BLOCK_START)}[\\s\\S]*?${escapeRegex(PROJECT_BLOCK_END)}\\n?`,
    'g',
  );
  const next = existing.replace(re, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return next ? `${next}\n` : '';
}

function isToolOnlyContentAfterRemoval(remaining: string, withAntigravityFrontmatter = false): boolean {
  const trimmed = remaining.trim();
  if (!trimmed) return true;
  if (withAntigravityFrontmatter && trimmed === ANTIGRAVITY_FRONTMATTER.trim()) return true;
  return false;
}

function isFileTrackedByGit(projectRoot: string, relPath: string): boolean {
  const res = gitSync(['-C', projectRoot, 'ls-files', '--error-unmatch', '--', relPath]);
  return res.ok;
}

function getGitCommonDir(projectRoot: string): string | null {
  const res = gitSync(['-C', projectRoot, 'rev-parse', '--git-common-dir']);
  if (!res.ok || !res.stdout.trim()) return null;
  const raw = res.stdout.trim();
  return path.isAbsolute(raw) ? raw : path.resolve(projectRoot, raw);
}

function getGitWorktreeFolders(projectRoot: string): string[] {
  const res = gitSync(['-C', projectRoot, 'worktree', 'list', '--porcelain']);
  if (!res.ok) return [projectRoot];
  const folders: string[] = [];
  for (const line of res.stdout.split('\n')) {
    if (line.startsWith('worktree ')) {
      folders.push(line.slice('worktree '.length).trim());
    }
  }
  return folders.length > 0 ? folders : [projectRoot];
}

function addGitExcludeLine(projectRoot: string, relPath: string): void {
  const commonDir = getGitCommonDir(projectRoot);
  if (!commonDir) return;
  const excludePath = path.join(commonDir, 'info', 'exclude');
  fs.mkdirSync(path.dirname(excludePath), { recursive: true });
  const existing = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, 'utf8') : '';
  const lines = existing.split('\n').map((l) => l.trim());
  if (lines.includes(relPath)) return;
  const prefix = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
  fs.appendFileSync(excludePath, `${prefix}${relPath}\n`, 'utf8');
}

function removeGitExcludeLineIfUnused(projectRoot: string, relPath: string): void {
  const commonDir = getGitCommonDir(projectRoot);
  if (!commonDir) return;
  // SPC-104: keep exclude line if any other linked worktree still has the file with a managed block
  const worktrees = getGitWorktreeFolders(projectRoot);
  for (const wt of worktrees) {
    if (!fs.existsSync(wt)) continue;
    const fp = path.join(wt, relPath);
    if (!fs.existsSync(fp)) continue;
    try {
      const content = fs.readFileSync(fp, 'utf8');
      if (content.includes(PROJECT_BLOCK_START)) {
        return; // Still in use by another worktree
      }
    } catch {
      // Ignore unreadable file
    }
  }

  const excludePath = path.join(commonDir, 'info', 'exclude');
  if (!fs.existsSync(excludePath)) return;
  const existing = fs.readFileSync(excludePath, 'utf8');
  const nextLines = existing.split('\n').filter((l) => l.trim() !== relPath);
  const next = nextLines.join('\n');
  if (next !== existing) {
    fs.writeFileSync(excludePath, next, 'utf8');
  }
}

export interface ProjectSyncResult {
  warnings: string[];
  written: string[];
  removed: string[];
}

/** Removes any faber-memory project blocks and tool-created files in `projectRoot`. */
export function removeProjectFilesInFolder(projectRoot: string): { removed: string[] } {
  const removed: string[] = [];
  const allTargets: ProjectEngineTarget[] = [
    { engine: 'claude-code', label: 'Claude Code', relPath: CLAUDE_LOCAL_REL },
    {
      engine: 'antigravity',
      label: 'Antigravity',
      relPath: ANTIGRAVITY_RULE_REL,
      withAntigravityFrontmatter: true,
    },
  ];
  for (const t of allTargets) {
    const absPath = path.join(projectRoot, t.relPath);
    if (!fs.existsSync(absPath)) continue;
    if (isFileTrackedByGit(projectRoot, t.relPath)) continue;
    const raw = fs.readFileSync(absPath, 'utf8');
    if (!raw.includes(PROJECT_BLOCK_START)) continue;
    const after = removeProjectBlock(raw);
    if (isToolOnlyContentAfterRemoval(after, t.withAntigravityFrontmatter)) {
      fs.unlinkSync(absPath);
      removed.push(absPath);
      removeGitExcludeLineIfUnused(projectRoot, t.relPath);
    } else {
      fs.writeFileSync(absPath, after, 'utf8');
      removed.push(absPath);
    }
  }
  return { removed };
}

/** Writes or removes per-engine project index files in `projectRoot` for `projectId`. */
export function syncProjectIndexFilesForFolder(
  config: UserConfig,
  projectId: string,
  projectRoot: string,
  options: { homeDir?: string; userHome?: string } = {},
): ProjectSyncResult {
  const homeDir = options.homeDir || getHomeDir();
  const userHome = resolveEngineUserHome(homeDir, options.userHome);
  const warnings: string[] = [];
  const written: string[] = [];
  const removed: string[] = [];

  if (!fs.existsSync(projectRoot) || !isGitRepo(projectRoot)) {
    return { warnings, written, removed };
  }

  const enabledSpaces = getProjectEnabledSpacesInSectionOrder(config, projectId);
  if (enabledSpaces.length === 0) {
    const res = removeProjectFilesInFolder(projectRoot);
    removed.push(...res.removed);
    return { warnings, written, removed };
  }

  const compiled = compileProjectIndex(config, projectId);
  warnings.push(...compiled.warnings);
  if (!compiled.ok || !compiled.output) {
    if (compiled.errors.length > 0) {
      warnings.push(...compiled.errors);
    }
    return { warnings, written, removed };
  }

  if (!userHome) {
    return { warnings, written, removed };
  }

  const targets = getInstalledProjectTargets(userHome);
  const block = renderProjectBlock(projectId, compiled.output);

  for (const t of targets) {
    // SPC-103: never write a file tracked by Git
    if (isFileTrackedByGit(projectRoot, t.relPath)) {
      warnings.push(
        `${t.label}: ${t.relPath} is tracked by Git; enabled spaces will not load automatically for ${t.label} in this project.`,
      );
      continue;
    }

    const absPath = path.join(projectRoot, t.relPath);
    const existed = fs.existsSync(absPath);
    const existing = existed ? fs.readFileSync(absPath, 'utf8') : null;
    const next = upsertProjectBlock(existing, block, t.withAntigravityFrontmatter);

    if (existing !== next) {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, next, 'utf8');
      written.push(absPath);
    }
    addGitExcludeLine(projectRoot, t.relPath);

    if (t.sizeLimit) {
      const bytes = Buffer.byteLength(next, 'utf8');
      if (bytes > t.sizeLimit * 0.85) {
        warnings.push(
          `${t.label}: ${t.relPath} is ${bytes.toLocaleString('en-US')} bytes (limit: ${t.sizeLimit.toLocaleString('en-US')} bytes); consider reducing enabled spaces or entries.`,
        );
      }
    }
  }

  return { warnings, written, removed };
}

/**
 * 11 FR-08 (SPC-43, SPC-44, SPC-45, SPC-104): refreshes every remembered project folder.
 * - Deleted folders are forgotten silently.
 * - Folders whose Git identity changed lose their managed blocks and tool-created files with a warning.
 * - Valid folders get their project index files updated.
 */
export function refreshAllRememberedProjectIndexes(
  config: UserConfig,
  options: { homeDir?: string; userHome?: string } = {},
): ProjectSyncResult {
  const homeDir = options.homeDir || getHomeDir();
  const warnings: string[] = [];
  const written: string[] = [];
  const removed: string[] = [];
  if (!config.projects) return { warnings, written, removed };

  let configChanged = false;
  for (const [projectId, proj] of Object.entries(config.projects)) {
    const keptFolders: string[] = [];
    for (const folder of proj.lastFolders) {
      if (!fs.existsSync(folder) || !isGitRepo(folder)) {
        // SPC-44: deleted folder forgotten silently
        configChanged = true;
        continue;
      }
      const current = detectProjectIdentity(folder);
      if (current.id !== projectId) {
        // SPC-45: folder's identity changed -> remove old blocks & warn
        const rem = removeProjectFilesInFolder(folder);
        removed.push(...rem.removed);
        warnings.push(
          `Folder "${folder}" now belongs to project "${current.id}" (was "${projectId}"); removed its old project space blocks.`,
        );
        configChanged = true;
        continue;
      }
      keptFolders.push(folder);
      const res = syncProjectIndexFilesForFolder(config, projectId, folder, options);
      warnings.push(...res.warnings);
      written.push(...res.written);
      removed.push(...res.removed);
    }
    if (keptFolders.length !== proj.lastFolders.length) {
      proj.lastFolders = keptFolders;
      configChanged = true;
    }
  }

  if (configChanged) {
    saveConfig(config, homeDir);
  }

  return { warnings, written, removed };
}

/**
 * 11 FR-08 (SPC-131, SPC-138): called on MCP server start inside a Git repository.
 * - Removes blocks written for another project identity in this folder.
 * - Writes/refreshes project files if this project has enabled spaces (e.g. a fresh clone).
 */
export function syncProjectOnMcpStart(
  config: UserConfig,
  projectRoot: string,
  options: { homeDir?: string; userHome?: string } = {},
): ProjectSyncResult {
  const homeDir = options.homeDir || getHomeDir();
  const warnings: string[] = [];
  const written: string[] = [];
  const removed: string[] = [];

  if (!fs.existsSync(projectRoot) || !isGitRepo(projectRoot)) {
    return { warnings, written, removed };
  }

  const identity = detectProjectIdentity(projectRoot);

  // SPC-138: check if existing project files belong to a different project identity
  for (const rel of [CLAUDE_LOCAL_REL, ANTIGRAVITY_RULE_REL]) {
    const absPath = path.join(projectRoot, rel);
    if (!fs.existsSync(absPath)) continue;
    try {
      const raw = fs.readFileSync(absPath, 'utf8');
      const blockId = extractProjectBlockId(raw);
      if (blockId && blockId !== identity.id) {
        const rem = removeProjectFilesInFolder(projectRoot);
        removed.push(...rem.removed);
        warnings.push(
          `Removed stale project space blocks from "${projectRoot}" (written for "${blockId}", current project is "${identity.id}").`,
        );
        break;
      }
    } catch {
      // Ignore unreadable file
    }
  }

  // SPC-131: if this project has enabled spaces, remember this folder and write its files
  const enabled = getProjectEnabledSpacesInSectionOrder(config, identity.id);
  if (enabled.length > 0) {
    const changed = rememberProjectFolder(config, identity.id, identity.isPathBased, projectRoot);
    if (changed) saveConfig(config, homeDir);
    const res = syncProjectIndexFilesForFolder(config, identity.id, projectRoot, options);
    warnings.push(...res.warnings);
    written.push(...res.written);
    removed.push(...res.removed);
  }

  return { warnings, written, removed };
}

/** 11 FR-16 (SPC-85): removes all tool-created project blocks and files across remembered projects. */
export function removeAllRememberedProjectFiles(config: UserConfig): { removed: string[] } {
  const removed: string[] = [];
  if (!config.projects) return { removed };
  for (const proj of Object.values(config.projects)) {
    for (const folder of proj.lastFolders) {
      if (!fs.existsSync(folder)) continue;
      const res = removeProjectFilesInFolder(folder);
      removed.push(...res.removed);
    }
  }
  return { removed };
}

/** 11 FR-08 (SPC-46): read-only doctor check for missing/stale/tracked project blocks. */
export function checkProjectBlocksForDoctor(
  config: UserConfig,
  projectId: string,
  projectRoot: string,
  userHome: string,
): { issues: string[]; hints: string[] } {
  const issues: string[] = [];
  const hints: string[] = [];
  const enabled = getProjectEnabledSpacesInSectionOrder(config, projectId);
  if (enabled.length === 0) return { issues, hints };

  const compiled = compileProjectIndex(config, projectId);
  if (!compiled.ok || !compiled.output) return { issues, hints };

  const expectedBlock = renderProjectBlock(projectId, compiled.output);
  const targets = getInstalledProjectTargets(userHome);

  for (const t of targets) {
    if (isFileTrackedByGit(projectRoot, t.relPath)) {
      issues.push(
        `${t.label}: ${t.relPath} is tracked by Git; enabled spaces will not load automatically for ${t.label} in this project.`,
      );
      continue;
    }
    const absPath = path.join(projectRoot, t.relPath);
    if (!fs.existsSync(absPath)) {
      issues.push(`${t.label}: project index block is missing (${t.relPath}).`);
      hints.push('Run "faber-memory compile" to write the project index.');
      continue;
    }
    const raw = fs.readFileSync(absPath, 'utf8');
    const start = raw.indexOf(PROJECT_BLOCK_START);
    const end = start !== -1 ? raw.indexOf(PROJECT_BLOCK_END, start + PROJECT_BLOCK_START.length) : -1;
    if (start === -1 || end === -1) {
      issues.push(`${t.label}: project index block is missing in ${t.relPath}.`);
      hints.push('Run "faber-memory compile" to write the project index.');
      continue;
    }
    const actualBlock = raw.slice(start, end + PROJECT_BLOCK_END.length);
    if (actualBlock !== expectedBlock) {
      issues.push(`${t.label}: project index block in ${t.relPath} is stale.`);
      hints.push('Run "faber-memory compile" to refresh the project index.');
    }
    if (t.sizeLimit) {
      const bytes = Buffer.byteLength(raw, 'utf8');
      if (bytes > t.sizeLimit * 0.85) {
        issues.push(
          `${t.label}: ${t.relPath} is ${bytes.toLocaleString('en-US')} bytes (nearing/over ${t.sizeLimit.toLocaleString('en-US')}-byte cap).`,
        );
      }
    }
  }

  return { issues, hints };
}
