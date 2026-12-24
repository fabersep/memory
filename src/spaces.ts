import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  canonicalProjectId,
  generateUuid,
  getConfigPath,
  getDefaultSpacePath,
  getHomeDir,
  saveConfig,
} from './config.js';
import { parseMarkdownWithFrontmatter, validateFrontmatter } from './frontmatter.js';
import {
  getDefaultBranch,
  getHeadSha,
  getRemoteUrl,
  gitInitSoloRepo,
  gitSync,
  hasRemote,
  isGitRepo,
} from './git.js';
import {
  DEFAULT_SPACE_LABEL,
  DEFAULT_SPACE_NAME,
  ProjectConfig,
  RESERVED_SPACE_NAMES,
  SpaceConfig,
  TeamSubmitMode,
  UserConfig,
} from './types.js';

const SPACE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/;

export const MIGRATION_NOTE =
  'Migrated your personal/team setup to spaces. Run "faber-memory space list" to see them (details: docs/guide.md).';

export function validateSpaceName(name: string): string | null {
  if (RESERVED_SPACE_NAMES.has(name)) {
    return `Space name "${name}" is reserved.`;
  }
  if (!SPACE_NAME_RE.test(name)) {
    return `Invalid space name "${name}": use lower-case letters, digits and hyphens, 2 to 32 characters (starting and ending with a letter or digit).`;
  }
  return null;
}

export function isDefaultSpace(space: SpaceConfig | string): boolean {
  if (typeof space === 'string') return space === DEFAULT_SPACE_NAME;
  return Boolean(space.isDefault) || space.name === DEFAULT_SPACE_NAME;
}

export function getSpaceDisplayName(space: SpaceConfig | string): string {
  if (isDefaultSpace(space)) return DEFAULT_SPACE_LABEL;
  return typeof space === 'string' ? space : space.name;
}

/**
 * Returns configured spaces (default space first). If `config.spaces` is not yet
 * populated, synthesizes them from legacy `config.roots` without mutating `config`.
 */
export function getSpaces(config: UserConfig): SpaceConfig[] {
  if (Array.isArray(config.spaces) && config.spaces.length > 0) {
    return sortSpacesDefaultFirst(config.spaces);
  }
  const list: SpaceConfig[] = [];
  if (config.roots.personal) {
    const r = config.roots.personal;
    list.push({
      uuid: r.uuid,
      name: DEFAULT_SPACE_NAME,
      path: r.path,
      ...(r.remote ? { remote: r.remote } : {}),
      ...(r.defaultBranch ? { defaultBranch: r.defaultBranch } : {}),
      ...(r.pushMode ? { pushMode: r.pushMode } : {}),
      ...(r.readOnly ? { readOnly: r.readOnly } : {}),
      everywhere: true,
      isDefault: true,
    });
  }
  if (config.roots.team) {
    const r = config.roots.team;
    list.push({
      uuid: r.uuid,
      name: 'team',
      path: r.path,
      ...(r.remote ? { remote: r.remote } : {}),
      ...(r.defaultBranch ? { defaultBranch: r.defaultBranch } : {}),
      submitMode: r.submitMode || 'auto',
      ...(r.readOnly ? { readOnly: r.readOnly } : {}),
      everywhere: true,
      isDefault: false,
    });
  }
  return sortSpacesDefaultFirst(list);
}

function sortSpacesDefaultFirst(spaces: SpaceConfig[]): SpaceConfig[] {
  return [...spaces].sort((a, b) => {
    const ad = isDefaultSpace(a);
    const bd = isDefaultSpace(b);
    if (ad !== bd) return ad ? -1 : 1;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
}

export function getDefaultSpace(config: UserConfig): SpaceConfig | undefined {
  return getSpaces(config).find((s) => isDefaultSpace(s));
}

export function findSpaceByName(config: UserConfig, name: string): SpaceConfig | undefined {
  return getSpaces(config).find((s) => s.name === name);
}

export function findSpaceByUuid(config: UserConfig, uuid: string): SpaceConfig | undefined {
  return getSpaces(config).find((s) => s.uuid === uuid);
}

/**
 * Global startup index section order (FR-07 / SPC-33):
 * everywhere non-default spaces alphabetically by name, then the default space last.
 */
export function getGlobalSpacesInSectionOrder(config: UserConfig): SpaceConfig[] {
  const spaces = getSpaces(config);
  const everywhereNamed = spaces
    .filter((s) => !isDefaultSpace(s) && s.everywhere)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const def = spaces.find((s) => isDefaultSpace(s));
  return def ? [...everywhereNamed, def] : everywhereNamed;
}

/**
 * Project index section order (FR-07 / SPC-32):
 * non-default spaces enabled for this project (excluding everywhere spaces already in global),
 * sorted alphabetically by name.
 */
export function getProjectEnabledSpacesInSectionOrder(
  config: UserConfig,
  projectId?: string,
): SpaceConfig[] {
  if (!projectId) return [];
  const proj = config.projects?.[projectId];
  if (!proj || proj.enabledSpaces.length === 0) return [];
  const enabledSet = new Set(proj.enabledSpaces);
  return getSpaces(config)
    .filter((s) => !isDefaultSpace(s) && !s.everywhere && enabledSet.has(s.name))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * 14 FR-01: remembered project folders that still exist, still belong to the same project
 * (their Git identity did not change) and whose project has at least one enabled space,
 * sorted and without duplicates.
 */
export function projectFoldersWithEnabledSpaces(config: UserConfig): string[] {
  const folders = new Set<string>();
  for (const [projectId, proj] of Object.entries(config.projects ?? {})) {
    if (getProjectEnabledSpacesInSectionOrder(config, projectId).length === 0) continue;
    for (const folder of proj.lastFolders) {
      if (!fs.existsSync(folder) || !isGitRepo(folder)) continue;
      if (detectProjectIdentity(folder).id === projectId) folders.add(folder);
    }
  }
  return [...folders].sort();
}

/** All spaces active in a given project: default + everywhere + project-enabled. */
export function getActiveSpacesForProject(
  config: UserConfig,
  projectId?: string,
): SpaceConfig[] {
  const global = getGlobalSpacesInSectionOrder(config);
  const proj = getProjectEnabledSpacesInSectionOrder(config, projectId);
  const seen = new Set<string>();
  const out: SpaceConfig[] = [];
  for (const s of [...proj, ...global]) {
    if (seen.has(s.name)) continue;
    seen.add(s.name);
    out.push(s);
  }
  return out;
}

// ---- Migration (FR-16) --------------------------------------------------------------------

export interface MigrationCheckResult {
  migrated: boolean;
  needsCompile: boolean;
}

/**
 * FR-16: migrates legacy `roots.personal` / `roots.team` to `config.spaces`.
 * Backs up `config.json` before writing in one step. Does NOT set `spacesMigrated = true`;
 * that happens in `completeSpacesMigration` only after the first compile succeeds (SPC-125).
 */
export function ensureSpacesMigrated(
  config: UserConfig,
  homeDir = getHomeDir(),
): MigrationCheckResult {
  if (config.spacesMigrated) {
    return { migrated: false, needsCompile: false };
  }
  const hasLegacyRoots = Boolean(config.roots.personal || config.roots.team);
  if (!hasLegacyRoots) {
    return { migrated: false, needsCompile: false };
  }

  const cfgPath = getConfigPath(homeDir);
  const bakPath = `${cfgPath}.pre-spaces.bak`;
  if (fs.existsSync(cfgPath) && !fs.existsSync(bakPath)) {
    fs.copyFileSync(cfgPath, bakPath);
  }

  const spaces = getSpaces(config).map((s) => {
    const detectedRemote = s.remote || (isGitRepo(s.path) ? getRemoteUrl(s.path) || undefined : undefined);
    return {
      ...s,
      ...(detectedRemote ? { remote: detectedRemote } : {}),
    };
  });

  config.spaces = spaces;
  if (!config.projects) config.projects = {};
  saveConfig(config, homeDir);
  return { migrated: true, needsCompile: true };
}

/** Records migration as completed after the first compile succeeds (SPC-84, SPC-125). */
export function completeSpacesMigration(
  config: UserConfig,
  homeDir = getHomeDir(),
): string | null {
  if (config.spacesMigrated) return null;
  if (!config.spaces || config.spaces.length === 0) return null;
  config.spacesMigrated = true;
  saveConfig(config, homeDir);
  return MIGRATION_NOTE;
}

// ---- Remote URL sanitization & Project Identity (FR-05, FR-14) ----------------------------

export function isLocalRemoteUrl(rawUrl: string): boolean {
  const url = rawUrl.trim();
  if (!url) return true;
  if (/^file:\/\//i.test(url)) return true;
  if (url.startsWith('/') || url.startsWith('./') || url.startsWith('../') || url.startsWith('~')) {
    return true;
  }
  if (/^[a-zA-Z]:[\\/]/.test(url)) return true;
  // Standard protocol URL or SCP-style user@host:path
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(url)) return false;
  if (/^[^/\s]+@[^/\s:]+:.+/.test(url)) return false;
  // Plain host:path without slashes before colon? Avoid matching local relative paths without colon.
  if (/^[^/\s:]+:[^/\s].*/.test(url) && !url.includes(' ')) return false;
  return true;
}

export function stripRemoteCredentials(rawUrl: string): string {
  const url = rawUrl.trim();
  if (/^(https?|ssh|git):\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      if (parsed.username || parsed.password) {
        parsed.username = '';
        parsed.password = '';
        return parsed.toString().replace(/\/$/, url.endsWith('/') ? '/' : '');
      }
      return url;
    } catch {
      return url.replace(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^/@]+@/, '$1');
    }
  }
  return url;
}

/**
 * FR-05: normalizes HTTPS and SSH remote URLs so both forms (with/without `.git`,
 * with/without credentials) produce the same project identity. Returns null for local-path
 * or `file:` remotes.
 */
export function normalizeRemoteForIdentity(rawUrl: string): string | null {
  const url = rawUrl.trim();
  if (!url || isLocalRemoteUrl(url)) return null;

  // SCP-style SSH: [user@]host:path/to/repo[.git]
  const scp = /^(?:[^@\s/]+@)?([^:\s/]+):(.+)$/.exec(url);
  if (scp && !url.includes('://')) {
    const host = scp[1].toLowerCase();
    const repoPath = scp[2].replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/i, '');
    return canonicalProjectId(`${host}/${repoPath}`);
  }

  try {
    const parsed = new URL(url);
    const host = parsed.host.toLowerCase(); // includes port if non-default
    const repoPath = parsed.pathname.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/i, '');
    if (!host || !repoPath) return null;
    return canonicalProjectId(`${host}/${repoPath}`);
  } catch {
    return null;
  }
}

export function getFirstProjectRemoteUrl(repoRoot: string): string | null {
  const origin = getRemoteUrl(repoRoot, 'origin');
  if (origin) return origin;
  const remotes = gitSync(['-C', repoRoot, 'remote']);
  if (!remotes.ok) return null;
  const first = remotes.stdout
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean);
  if (!first) return null;
  return getRemoteUrl(repoRoot, first);
}

export function detectProjectIdentity(repoRoot: string): {
  id: string;
  isPathBased: boolean;
  remoteUrl?: string;
} {
  const resolvedRoot = safeRealpath(repoRoot);
  const rawRemote = getFirstProjectRemoteUrl(resolvedRoot);
  if (rawRemote) {
    const normalized = normalizeRemoteForIdentity(rawRemote);
    if (normalized) {
      return {
        id: normalized,
        isPathBased: false,
        remoteUrl: stripRemoteCredentials(rawRemote),
      };
    }
  }
  return {
    id: resolvedRoot,
    isPathBased: true,
  };
}

function safeRealpath(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function rememberProjectFolder(
  config: UserConfig,
  projectId: string,
  isPathBased: boolean,
  folder: string,
): boolean {
  if (!config.projects) config.projects = {};
  const resolved = safeRealpath(folder);
  const existing = config.projects[projectId];
  if (!existing) {
    config.projects[projectId] = {
      id: projectId,
      ...(isPathBased ? { isPathBased: true } : {}),
      enabledSpaces: [],
      lastFolders: [resolved],
    };
    return true;
  }
  let changed = false;
  if (Boolean(existing.isPathBased) !== isPathBased) {
    if (isPathBased) existing.isPathBased = true;
    else delete existing.isPathBased;
    changed = true;
  }
  if (!existing.lastFolders.includes(resolved)) {
    existing.lastFolders.push(resolved);
    changed = true;
  }
  return changed;
}

// ---- Repository validation & Space CRUD (FR-03, FR-04, FR-06) -----------------------------

/**
 * SPC-17: checks whether an existing Git repository holds memory entries (or is empty).
 * Refuses a Git repository that contains source code / non-memory files and no memory entries.
 */
export function isMemoryRepoOrEmpty(dir: string): { ok: boolean; reason?: string } {
  if (!isGitRepo(dir)) return { ok: true };
  const head = getHeadSha(dir);
  if (!head) return { ok: true };

  const ls = gitSync(['-C', dir, 'ls-tree', '-r', '--name-only', 'HEAD']);
  if (!ls.ok) return { ok: true };
  const files = ls.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (files.length === 0) return { ok: true };

  const nonMeta = files.filter((f) => {
    const base = path.basename(f).toLowerCase();
    return base !== 'readme.md' && base !== '.gitignore' && base !== 'memory-tree.json';
  });
  if (nonMeta.length === 0) return { ok: true };

  let validEntries = 0;
  for (const rel of nonMeta) {
    if (!rel.toLowerCase().endsWith('.md')) continue;
    const raw = gitSync(['-C', dir, 'show', `HEAD:${rel}`]);
    if (!raw.ok) continue;
    const parsed = parseMarkdownWithFrontmatter(raw.stdout);
    if (!parsed.hasFrontmatter) continue;
    const val = validateFrontmatter(parsed.rawFrontmatter, 'team');
    if (val.errors.length === 0 && val.frontmatter) {
      validEntries++;
    }
  }

  if (validEntries === 0) {
    return {
      ok: false,
      reason: `Folder "${dir}" is a Git repository holding files other than memory entries; refusing to register it as a space.`,
    };
  }
  return { ok: true };
}

export interface AddSpaceOptions {
  name: string;
  folder?: string;
  remote?: string;
  submitMode?: TeamSubmitMode;
  everywhere?: boolean;
  readOnly?: boolean;
}

export interface SpaceOperationResult {
  ok: boolean;
  space?: SpaceConfig;
  messages: string[];
  errors: string[];
}

/** A folder typed as "~" or "~/..." (in a prompt or the web UI, where no shell expands it) means the user's home. */
export function expandHomeDir(folder: string): string {
  const home = process.env.FABER_USER_HOME || os.homedir();
  if (folder === '~') return home;
  if (folder.startsWith('~/')) return path.join(home, folder.slice(2));
  return folder;
}

export function addSpace(
  config: UserConfig,
  options: AddSpaceOptions,
  homeDir = getHomeDir(),
): SpaceOperationResult {
  const messages: string[] = [];
  const nameErr = validateSpaceName(options.name);
  if (nameErr) return { ok: false, messages, errors: [nameErr] };

  const existingSpaces = getSpaces(config);
  if (existingSpaces.some((s) => s.name === options.name)) {
    return { ok: false, messages, errors: [`Space "${options.name}" already exists.`] };
  }

  const remote = options.remote?.trim() || undefined;
  const submitMode: TeamSubmitMode = options.submitMode || 'auto';
  if (submitMode === 'pr' && !remote) {
    return {
      ok: false,
      messages,
      errors: ['Submit mode "pr" requires a Git remote. Pass --remote <url> or use --submit-mode auto.'],
    };
  }

  const folder = path.resolve(expandHomeDir(options.folder?.trim() || getDefaultSpacePath(options.name)));
  const everywhere = Boolean(options.everywhere);
  const readOnly = Boolean(options.readOnly);

  // Validate existing folder before touching anything
  if (fs.existsSync(folder) && isGitRepo(folder)) {
    const check = isMemoryRepoOrEmpty(folder);
    if (!check.ok) {
      return { ok: false, messages, errors: [check.reason || 'Folder holds another repository.'] };
    }
  }

  let defaultBranch = 'main';
  if (remote) {
    // Check remote reachability first (SPC-16)
    const probe = gitSync(['ls-remote', '--', remote]);
    if (!probe.ok) {
      return {
        ok: false,
        messages,
        errors: [`Remote "${remote}" could not be reached: ${probe.stderr.trim() || 'git ls-remote failed'}`],
      };
    }
    const remoteHasCommits = probe.stdout.trim().length > 0;

    if (fs.existsSync(folder) && isGitRepo(folder)) {
      defaultBranch = getDefaultBranch(folder);
      if (!hasRemote(folder)) {
        gitSync(['-C', folder, 'remote', 'add', 'origin', remote]);
      }
      messages.push(`Reused existing Git repository at ${folder}.`);
    } else if (remoteHasCommits) {
      fs.mkdirSync(path.dirname(folder), { recursive: true });
      const cloned = gitSync(['clone', '--', remote, folder]);
      if (!cloned.ok) {
        return {
          ok: false,
          messages,
          errors: [`Failed to clone remote "${remote}": ${cloned.stderr.trim()}`],
        };
      }
      const check = isMemoryRepoOrEmpty(folder);
      if (!check.ok) {
        fs.rmSync(folder, { recursive: true, force: true });
        return { ok: false, messages, errors: [check.reason || 'Remote holds another repository.'] };
      }
      defaultBranch = getDefaultBranch(folder);
      messages.push(`Cloned space "${options.name}" from ${remote} into ${folder}.`);
    } else {
      // Empty remote: create empty space repo, link and push (SPC-13)
      gitInitSoloRepo(folder, 'main');
      gitSync(['-C', folder, 'remote', 'add', 'origin', remote]);
      const push = gitSync(['-C', folder, 'push', '-u', 'origin', 'main']);
      if (!push.ok) {
        return {
          ok: false,
          messages,
          errors: [`Failed to push initial commit to "${remote}": ${push.stderr.trim()}`],
        };
      }
      defaultBranch = 'main';
      messages.push(`Created empty space "${options.name}" at ${folder}, linked to ${remote}, and pushed.`);
    }
  } else {
    if (fs.existsSync(folder) && isGitRepo(folder)) {
      defaultBranch = getDefaultBranch(folder);
      messages.push(`Reused existing Git repository at ${folder}.`);
    } else {
      gitInitSoloRepo(folder, 'main');
      defaultBranch = 'main';
      messages.push(`Created local space "${options.name}" at ${folder}.`);
    }
  }

  const space: SpaceConfig = {
    uuid: generateUuid(),
    name: options.name,
    path: folder,
    ...(remote ? { remote } : {}),
    defaultBranch,
    submitMode,
    ...(readOnly ? { readOnly: true } : {}),
    everywhere,
    isDefault: false,
    ...(submitMode === 'pr' ? { treeAutoUpdate: false } : {}),
  };

  config.spaces = [...existingSpaces, space];
  saveConfig(config, homeDir);
  return { ok: true, space, messages, errors: [] };
}

export function setSpaceEverywhere(
  config: UserConfig,
  name: string,
  everywhere: boolean,
  homeDir = getHomeDir(),
): SpaceOperationResult {
  const spaces = getSpaces(config);
  const space = spaces.find((s) => s.name === name);
  if (!space) {
    return { ok: false, messages: [], errors: [`Space "${name}" not found.`] };
  }
  if (isDefaultSpace(space) && !everywhere) {
    return {
      ok: false,
      messages: [],
      errors: ['The default space is always on everywhere and cannot be turned off.'],
    };
  }
  space.everywhere = everywhere;
  config.spaces = spaces;
  saveConfig(config, homeDir);
  return {
    ok: true,
    space,
    messages: [`Space "${name}" everywhere is now ${everywhere ? 'on' : 'off'}.`],
    errors: [],
  };
}

export function setSpaceSubmitMode(
  config: UserConfig,
  name: string,
  mode: TeamSubmitMode,
  homeDir = getHomeDir(),
): SpaceOperationResult {
  const spaces = getSpaces(config);
  const space = spaces.find((s) => s.name === name);
  if (!space) {
    return { ok: false, messages: [], errors: [`Space "${name}" not found.`] };
  }
  if (isDefaultSpace(space)) {
    return {
      ok: false,
      messages: [],
      errors: ['The default space uses personal push mode, not auto/pr submit mode.'],
    };
  }
  const effectiveRemote = space.remote || (isGitRepo(space.path) ? getRemoteUrl(space.path) || undefined : undefined);
  if (mode === 'pr' && !effectiveRemote) {
    return {
      ok: false,
      messages: [],
      errors: [`Space "${name}" has no remote; submit mode "pr" requires a remote.`],
    };
  }
  space.submitMode = mode;
  if (mode === 'pr') space.treeAutoUpdate = false;
  config.spaces = spaces;
  saveConfig(config, homeDir);
  return {
    ok: true,
    space,
    messages: [`Space "${name}" submit-mode is now ${mode}.`],
    errors: [],
  };
}

export function removeSpace(
  config: UserConfig,
  name: string,
  homeDir = getHomeDir(),
): SpaceOperationResult & { affectedProjects: ProjectConfig[] } {
  const spaces = getSpaces(config);
  const space = spaces.find((s) => s.name === name);
  if (!space) {
    return { ok: false, messages: [], errors: [`Space "${name}" not found.`], affectedProjects: [] };
  }
  if (isDefaultSpace(space)) {
    return {
      ok: false,
      messages: [],
      errors: ['The default space cannot be removed.'],
      affectedProjects: [],
    };
  }

  config.spaces = spaces.filter((s) => s.name !== name);
  const affectedProjects: ProjectConfig[] = [];
  if (config.projects) {
    for (const proj of Object.values(config.projects)) {
      if (proj.enabledSpaces.includes(name)) {
        proj.enabledSpaces = proj.enabledSpaces.filter((s) => s !== name);
        affectedProjects.push(proj);
      }
    }
  }
  saveConfig(config, homeDir);
  return {
    ok: true,
    space,
    messages: [
      `Removed space "${name}" from configuration (folder and Git history kept at ${space.path}).`,
    ],
    errors: [],
    affectedProjects,
  };
}

export function enableSpaceInProject(
  config: UserConfig,
  spaceName: string,
  projectRoot: string,
  homeDir = getHomeDir(),
): SpaceOperationResult & { project?: ProjectConfig } {
  const space = findSpaceByName(config, spaceName);
  if (!space) {
    return { ok: false, messages: [], errors: [`Space "${spaceName}" not found.`] };
  }
  if (isDefaultSpace(space)) {
    return {
      ok: true,
      space,
      messages: ['The default space is already always on in every project.'],
      errors: [],
    };
  }
  if (space.everywhere) {
    return {
      ok: true,
      space,
      messages: [`Space "${spaceName}" is already on everywhere.`],
      errors: [],
    };
  }
  const identity = detectProjectIdentity(projectRoot);
  if (!config.projects) config.projects = {};
  rememberProjectFolder(config, identity.id, identity.isPathBased, projectRoot);
  const proj = config.projects[identity.id];
  if (!proj.enabledSpaces.includes(spaceName)) {
    proj.enabledSpaces.push(spaceName);
    proj.enabledSpaces.sort();
  }
  if (!config.spaces) config.spaces = getSpaces(config);
  saveConfig(config, homeDir);
  return {
    ok: true,
    space,
    project: proj,
    messages: [`Enabled space "${spaceName}" for project ${identity.id}.`],
    errors: [],
  };
}

export function disableSpaceInProject(
  config: UserConfig,
  spaceName: string,
  projectRoot: string,
  homeDir = getHomeDir(),
): SpaceOperationResult & { project?: ProjectConfig } {
  const space = findSpaceByName(config, spaceName);
  if (!space) {
    return { ok: false, messages: [], errors: [`Space "${spaceName}" not found.`] };
  }
  if (isDefaultSpace(space)) {
    return {
      ok: false,
      messages: [],
      errors: ['The default space is always on and cannot be disabled in a project.'],
    };
  }
  if (space.everywhere) {
    return {
      ok: false,
      messages: [],
      errors: [
        `Space "${spaceName}" is on everywhere. Turn off everywhere first: faber-memory space set ${spaceName} everywhere off`,
      ],
    };
  }
  const identity = detectProjectIdentity(projectRoot);
  if (!config.projects) config.projects = {};
  rememberProjectFolder(config, identity.id, identity.isPathBased, projectRoot);
  const proj = config.projects[identity.id];
  proj.enabledSpaces = proj.enabledSpaces.filter((s) => s !== spaceName);
  if (!config.spaces) config.spaces = getSpaces(config);
  saveConfig(config, homeDir);
  return {
    ok: true,
    space,
    project: proj,
    messages: [`Disabled space "${spaceName}" for project ${identity.id}.`],
    errors: [],
  };
}

export function formatSpaceList(config: UserConfig): string {
  const spaces = getSpaces(config);
  if (spaces.length === 0) {
    return 'No spaces configured. Run "faber-memory init" to create the default space.';
  }
  const lines: string[] = [];
  for (const s of spaces) {
    const label = getSpaceDisplayName(s);
    const remote = s.remote || (isGitRepo(s.path) ? getRemoteUrl(s.path) : null) || 'none';
    const mode = isDefaultSpace(s) ? `push:${s.pushMode || 'ask'}` : s.submitMode || 'auto';
    const activation = isDefaultSpace(s)
      ? 'always on'
      : s.everywhere
        ? 'everywhere'
        : 'enabled projects';
    const enabledProjects = Object.values(config.projects || {})
      .filter((p) => p.enabledSpaces.includes(s.name))
      .map((p) => p.id);
    lines.push(`${label}`);
    lines.push(`  folder: ${s.path}`);
    lines.push(`  remote: ${remote}`);
    lines.push(`  submit-mode: ${mode}`);
    lines.push(`  read-only: ${s.readOnly ? 'yes' : 'no'}`);
    lines.push(`  activation: ${activation}`);
    if (!isDefaultSpace(s) && !s.everywhere) {
      lines.push(`  enabled projects: ${enabledProjects.length > 0 ? enabledProjects.join(', ') : '(none)'}`);
    }
  }
  return lines.join('\n');
}
