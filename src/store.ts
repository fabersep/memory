import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractLinks,
  parseMarkdownWithFrontmatter,
  validateFrontmatter,
} from './frontmatter.js';
import {
  findGitRoot,
  getHeadSha,
  getUncommittedFiles,
  isGitRepo,
  listHeadMarkdownFiles,
  readHeadFile,
} from './git.js';
import {
  MemoryEntry,
  ProjectRootResolution,
  Scope,
  SpaceConfig,
  UserConfig,
  ValidationError,
} from './types.js';
import {
  detectProjectIdentity,
  getActiveSpacesForProject,
  isDefaultSpace,
} from './spaces.js';

export const PROJECT_MEMORY_REL_DIR = '.faber/memory';

export interface LoadedScopeResult {
  scope: Scope;
  space?: string;
  rootPath: string;
  headSha: string | null;
  entries: MemoryEntry[];
  errors: ValidationError[];
  uncommittedFiles: string[];
}

function safeRealpath(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function resolveProjectRoot(
  mcpRoots?: string[],
  cwd = process.cwd(),
): ProjectRootResolution {
  if (mcpRoots && mcpRoots.length > 0) {
    const gitRoots = new Set<string>();
    for (const rawRoot of mcpRoots) {
      const fsPath = rawRoot.startsWith('file://') ? safeFileUriToPath(rawRoot) : rawRoot;
      if (!fsPath) continue;
      const gRoot = findGitRoot(fsPath);
      if (gRoot) {
        gitRoots.add(safeRealpath(gRoot));
      }
    }
    if (gitRoots.size > 1) {
      // FR-05 / SPC-127: roots from multiple repositories -> no project detected.
      return { source: 'none', reason: 'no project detected' };
    }
    if (gitRoots.size === 1) {
      const [projectRoot] = [...gitRoots];
      const identity = detectProjectIdentity(projectRoot);
      const memDir = path.join(projectRoot, PROJECT_MEMORY_REL_DIR);
      const hasMemDir = fs.existsSync(memDir) && fs.statSync(memDir).isDirectory();
      return {
        source: 'mcp-roots',
        projectRoot,
        projectId: identity.id,
        isPathBased: identity.isPathBased,
        ...(hasMemDir ? { memoryDir: memDir } : {}),
      };
    }
  }

  const gitRoot = findGitRoot(cwd);
  if (gitRoot) {
    const resolved = safeRealpath(gitRoot);
    const identity = detectProjectIdentity(resolved);
    const memDir = path.join(resolved, PROJECT_MEMORY_REL_DIR);
    const hasMemDir = fs.existsSync(memDir) && fs.statSync(memDir).isDirectory();
    return {
      source: 'cwd',
      projectRoot: resolved,
      projectId: identity.id,
      isPathBased: identity.isPathBased,
      ...(hasMemDir ? { memoryDir: memDir } : {}),
    };
  }

  return { source: 'none', reason: 'no project detected' };
}

function safeFileUriToPath(uri: string): string | null {
  try {
    return fileURLToPath(uri);
  } catch {
    return null;
  }
}

export function loadScopeFromHead(
  repoDir: string,
  scope: Scope,
  subPath = '',
  spaceName?: string,
): LoadedScopeResult {
  const effectiveSpace = spaceName ?? (scope === 'project' ? undefined : scope);
  if (!fs.existsSync(repoDir) || !isGitRepo(repoDir)) {
    return {
      scope,
      ...(effectiveSpace ? { space: effectiveSpace } : {}),
      rootPath: repoDir,
      headSha: null,
      entries: [],
      errors: [],
      uncommittedFiles: [],
    };
  }

  const headSha = getHeadSha(repoDir);
  const uncommittedFiles = getUncommittedFiles(repoDir, subPath);
  if (!headSha) {
    return {
      scope,
      ...(effectiveSpace ? { space: effectiveSpace } : {}),
      rootPath: repoDir,
      headSha: null,
      entries: [],
      errors: [],
      uncommittedFiles,
    };
  }

  const mdFiles = listHeadMarkdownFiles(repoDir, subPath);
  const entries: MemoryEntry[] = [];
  const errors: ValidationError[] = [];

  for (const relPath of mdFiles) {
    const base = path.basename(relPath);
    if (base.toLowerCase() === 'readme.md') {
      continue;
    }
    const rawContent = readHeadFile(repoDir, relPath);
    if (rawContent === null) continue;

    const parsed = parseMarkdownWithFrontmatter(rawContent);
    if (!parsed.hasFrontmatter) {
      errors.push({
        scope,
        ...(effectiveSpace ? { space: effectiveSpace } : {}),
        filePath: relPath,
        message: 'missing YAML frontmatter (required fields: summary, type)',
      });
      continue;
    }

    const validated = validateFrontmatter(parsed.rawFrontmatter, scope);
    if (validated.errors.length > 0 || !validated.frontmatter) {
      for (const msg of validated.errors) {
        errors.push({
          scope,
          ...(effectiveSpace ? { space: effectiveSpace } : {}),
          filePath: relPath,
          message: msg,
        });
      }
      continue;
    }

    const id = base.replace(/\.md$/i, '');
    entries.push({
      id,
      scope,
      ...(effectiveSpace ? { space: effectiveSpace } : {}),
      filePath: relPath,
      ...validated.frontmatter,
      body: parsed.body.trim(),
      links: extractLinks(parsed.body),
    });
  }

  return {
    scope,
    ...(effectiveSpace ? { space: effectiveSpace } : {}),
    rootPath: repoDir,
    headSha,
    entries,
    errors,
    uncommittedFiles,
  };
}

export function loadSpaceFromHead(space: SpaceConfig): LoadedScopeResult {
  const scope: Scope = isDefaultSpace(space) ? 'personal' : 'team';
  return loadScopeFromHead(space.path, scope, '', space.name);
}

export interface LoadedAllScopes {
  team?: LoadedScopeResult;
  personal?: LoadedScopeResult;
  project?: LoadedScopeResult;
  /** Feature 11: loaded results for all active spaces, keyed by space name. */
  spaces: Map<string, LoadedScopeResult>;
  activeSpaces: SpaceConfig[];
  projectResolution: ProjectRootResolution;
  allEntries: MemoryEntry[];
  activeEntries: MemoryEntry[];
  shadowWarnings: string[];
  uncommittedWarnings: string[];
}

export function loadAllScopes(
  config: UserConfig,
  projectResolution: ProjectRootResolution,
): LoadedAllScopes {
  const activeSpaces = getActiveSpacesForProject(config, projectResolution.projectId);
  const spacesMap = new Map<string, LoadedScopeResult>();
  for (const space of activeSpaces) {
    spacesMap.set(space.name, loadSpaceFromHead(space));
  }

  const team = spacesMap.get('team');
  const personal = spacesMap.get('personal');
  const project =
    projectResolution.source !== 'none' &&
    projectResolution.projectRoot &&
    projectResolution.memoryDir
      ? loadScopeFromHead(projectResolution.projectRoot, 'project', PROJECT_MEMORY_REL_DIR)
      : undefined;

  const globalIds = new Map<string, string>();
  for (const [spaceName, loaded] of spacesMap.entries()) {
    for (const e of loaded.entries) {
      if (e.status === 'active' && !globalIds.has(e.id)) {
        globalIds.set(e.id, spaceName);
      }
    }
  }

  const shadowWarnings: string[] = [];
  if (project) {
    for (const e of project.entries) {
      if (e.status === 'active' && globalIds.has(e.id)) {
        const globalSpace = globalIds.get(e.id)!;
        e.shadowed = true;
        e.shadowWarning = `Project entry "${e.id}" collides with active ${globalSpace} entry "${e.id}" and is marked shadowed.`;
        shadowWarnings.push(e.shadowWarning);
      }
    }
  }

  const allEntries: MemoryEntry[] = [];
  for (const loaded of spacesMap.values()) {
    allEntries.push(...loaded.entries);
  }
  if (project) {
    allEntries.push(...project.entries);
  }
  const activeEntries = allEntries.filter((e) => e.status === 'active');

  const uncommittedWarnings: string[] = [];
  for (const [spaceName, loaded] of spacesMap.entries()) {
    if (loaded.uncommittedFiles.length > 0) {
      uncommittedWarnings.push(
        `Uncommitted edits in ${spaceName} memory root (${loaded.uncommittedFiles.join(', ')}); serving committed HEAD only.`,
      );
    }
  }
  if (project && project.uncommittedFiles.length > 0) {
    uncommittedWarnings.push(
      `Uncommitted edits in project memory (${project.uncommittedFiles.join(', ')}); run "git add ${project.uncommittedFiles.join(' ')} && git commit" to activate.`,
    );
  }

  return {
    team,
    personal,
    project,
    spaces: spacesMap,
    activeSpaces,
    projectResolution,
    allEntries,
    activeEntries,
    shadowWarnings,
    uncommittedWarnings,
  };
}
