import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { compileGlobalL0 } from './compiler.js';
import {
  canonicalProjectId,
  generateUuid,
  getDefaultPersonalPath,
  getDefaultSpacePath,
  getHomeDir,
  saveConfig,
} from './config.js';
import { getDefaultBranch, getRemoteUrl, gitInitSoloRepo, gitSync, isGitRepo } from './git.js';
import { refreshAllRememberedProjectIndexes } from './project-index.js';
import {
  addSpace,
  getDefaultSpace,
  getSpaces,
  isDefaultSpace,
  isLocalRemoteUrl,
  isMemoryRepoOrEmpty,
  normalizeRemoteForIdentity,
  stripRemoteCredentials,
} from './spaces.js';
import { PushMode, SpaceConfig, TeamSubmitMode, TreePreferences, UserConfig } from './types.js';

export interface PortableSpaceConfig {
  name: string;
  isDefault?: boolean;
  remote?: string;
  submitMode?: TeamSubmitMode;
  pushMode?: PushMode;
  readOnly?: boolean;
  everywhere: boolean;
  treeAutoUpdate?: boolean;
}

export interface PortableSettingsExport {
  version: 1;
  tokenBudget: number;
  staleDays: number;
  similarityThreshold: number;
  directUserSave?: boolean;
  tree?: TreePreferences;
  spaces: PortableSpaceConfig[];
  projects: Record<string, { enabledSpaces: string[] }>;
}

export function getDefaultExportPath(): string {
  const userHome = process.env.FABER_USER_HOME || os.homedir();
  return path.join(userHome, 'faber-memory-settings.json');
}

export interface ExportResult {
  filePath: string;
  settings: PortableSettingsExport;
  notes: string[];
}

/**
 * 11 FR-14 (SPC-69, SPC-70, SPC-115..118, SPC-136): writes portable settings JSON.
 * Never writes local folders, credentials, tokens, metrics, locks, history, engines, or proposals.
 */
export function exportPortableSettings(
  config: UserConfig,
  outFile?: string,
): ExportResult {
  const filePath = outFile ? path.resolve(outFile) : getDefaultExportPath();
  const notes: string[] = [];

  const spaces: PortableSpaceConfig[] = [];
  for (const s of getSpaces(config)) {
    const rawRemote = s.remote || (isGitRepo(s.path) ? getRemoteUrl(s.path) || undefined : undefined);
    let cleanRemote: string | undefined;
    if (rawRemote) {
      if (isLocalRemoteUrl(rawRemote)) {
        notes.push(
          `Space "${s.name}": omitted local-path remote (${rawRemote}); exported without a remote.`,
        );
      } else {
        cleanRemote = stripRemoteCredentials(rawRemote);
      }
    }
    spaces.push({
      name: s.name,
      ...(isDefaultSpace(s) ? { isDefault: true } : {}),
      ...(cleanRemote ? { remote: cleanRemote } : {}),
      ...(!isDefaultSpace(s) ? { submitMode: s.submitMode || 'auto' } : {}),
      ...(isDefaultSpace(s) && s.pushMode ? { pushMode: s.pushMode } : {}),
      ...(s.readOnly ? { readOnly: true } : {}),
      everywhere: Boolean(s.everywhere),
      ...(typeof s.treeAutoUpdate === 'boolean' ? { treeAutoUpdate: s.treeAutoUpdate } : {}),
    });
  }

  const projects: Record<string, { enabledSpaces: string[] }> = {};
  for (const [projId, proj] of Object.entries(config.projects || {})) {
    // SPC-116 & SPC-136: omit path-identified projects (including those with local-path origin)
    const looksLikeLocalPath =
      projId.startsWith('/') ||
      projId.startsWith('./') ||
      projId.startsWith('../') ||
      projId.startsWith('~') ||
      /^file:\/\//i.test(projId) ||
      /^[a-zA-Z]:[\\/]/.test(projId);
    if (proj.isPathBased || looksLikeLocalPath) continue;
    if (proj.enabledSpaces.length === 0) continue;
    projects[projId] = { enabledSpaces: [...proj.enabledSpaces] };
  }

  const settings: PortableSettingsExport = {
    version: 1,
    tokenBudget: config.tokenBudget,
    staleDays: config.staleDays,
    similarityThreshold: config.similarityThreshold,
    ...(typeof config.directUserSave === 'boolean' ? { directUserSave: config.directUserSave } : {}),
    ...(config.tree ? { tree: { ...config.tree } } : {}),
    spaces,
    projects,
  };

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(settings, null, 2) + '\n', 'utf8');
  notes.push('Note: the export file may name company or private repository URLs; store it safely.');
  return { filePath, settings, notes };
}

export function isCommandOnPath(cmd: string): boolean {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return true;
  } catch {
    return false;
  }
}

export interface ImportPlan {
  toAdd: PortableSpaceConfig[];
  toUpdate: PortableSpaceConfig[];
  conflicts: { name: string; localRemote?: string; importRemote?: string }[];
  projectEnablesCount: number;
  warnings: string[];
}

function sameRemote(a?: string, b?: string): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const na = normalizeRemoteForIdentity(a);
  const nb = normalizeRemoteForIdentity(b);
  if (na && nb) return na === nb;
  return stripRemoteCredentials(a) === stripRemoteCredentials(b);
}

/** Git output lines, or an empty list when the command fails. */
function gitLines(folder: string, args: string[]): string[] {
  const res = gitSync(['-C', folder, ...args]);
  return res.ok ? res.stdout.split('\n').map((l) => l.trim()).filter(Boolean) : [];
}

/**
 * 11 FR-14: decides, without changing anything, whether import may use `folder` for a space.
 * Refuses a folder inside another repository (unless it is about to be cloned there), and an
 * existing repository that holds other content, follows another remote, or cannot sync with
 * the export's remote. `link` is the branch whose upstream still has to be set.
 */
function checkImportFolder(folder: string, remote?: string): { error?: string; link?: string } {
  let existing = folder;
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
  if (!isGitRepo(existing)) return {};

  const probe = remote ? gitSync(['ls-remote', '--heads', remote]) : null;
  if (probe && !probe.ok) return { error: `remote "${stripRemoteCredentials(remote!)}" could not be reached.` };
  const remoteHasCommits = Boolean(probe?.stdout.trim());

  const prefix = gitSync(['-C', existing, 'rev-parse', '--show-prefix']);
  if (existing !== folder || !prefix.ok || prefix.stdout.trim()) {
    // A new folder that is cloned gets its own repository, wherever it lies.
    if (!fs.existsSync(folder) && remoteHasCommits) return {};
    return { error: 'it lies inside another Git repository; choose another folder.' };
  }

  const check = isMemoryRepoOrEmpty(folder);
  if (!check.ok) return { error: check.reason || 'it holds another repository.' };
  if (!remote) return {};

  const remotes = gitLines(folder, ['remote']);
  if (remotes.includes('origin')) {
    const urls = [
      ...gitLines(folder, ['remote', 'get-url', '--all', 'origin']),
      ...gitLines(folder, ['remote', 'get-url', '--push', '--all', 'origin']),
    ];
    const foreign = urls.find((url) => !sameRemote(url, remote));
    if (foreign) {
      return {
        error: `its origin ${stripRemoteCredentials(foreign)} differs from the export remote ${stripRemoteCredentials(remote)}.`,
      };
    }
  } else if (remotes.length > 0) {
    return { error: `it follows another remote (${remotes.join(', ')}) and has no origin.` };
  }
  if (!remoteHasCommits) return {};

  const branch = gitLines(folder, ['symbolic-ref', '--short', '-q', 'HEAD'])[0];
  if (!branch) return { error: 'it has no checked-out branch.' };
  const upstream = gitLines(folder, ['config', `branch.${branch}.remote`])[0];
  if (upstream === 'origin') return {};
  if (upstream) return { error: `its branch ${branch} follows the remote "${upstream}".` };

  const connected =
    gitSync(['-C', folder, 'fetch', remote, branch]).ok &&
    (gitSync(['-C', folder, 'merge-base', '--is-ancestor', 'HEAD', 'FETCH_HEAD']).ok ||
      gitSync(['-C', folder, 'merge-base', '--is-ancestor', 'FETCH_HEAD', 'HEAD']).ok);
  if (!connected) {
    return { error: `its history does not connect to branch ${branch} of the remote; move the folder aside and import again.` };
  }
  return { link: branch };
}

/** Adds the missing `origin` and upstream that `checkImportFolder` allowed, so `sync` works. */
function linkImportFolder(folder: string, remote: string, branch?: string): string | null {
  const steps: string[][] = [];
  if (!gitLines(folder, ['remote']).includes('origin')) steps.push(['remote', 'add', 'origin', remote]);
  if (branch) steps.push(['fetch', 'origin'], ['branch', `--set-upstream-to=origin/${branch}`, branch]);
  for (const args of steps) {
    const res = gitSync(['-C', folder, ...args]);
    if (!res.ok) return res.stderr.trim() || `git ${args[0]} failed`;
  }
  return null;
}

export function planImportSettings(
  config: UserConfig,
  incoming: PortableSettingsExport,
): ImportPlan {
  const existing = getSpaces(config);
  const toAdd: PortableSpaceConfig[] = [];
  const toUpdate: PortableSpaceConfig[] = [];
  const conflicts: { name: string; localRemote?: string; importRemote?: string }[] = [];
  const warnings: string[] = [];

  for (const sp of incoming.spaces || []) {
    const local = existing.find((s) => s.name === sp.name);
    if (!local) {
      toAdd.push(sp);
      continue;
    }
    const localRemote = local.remote || (isGitRepo(local.path) ? getRemoteUrl(local.path) || undefined : undefined);
    if (sameRemote(localRemote, sp.remote)) {
      toUpdate.push(sp);
    } else {
      conflicts.push({
        name: sp.name,
        localRemote: localRemote ? stripRemoteCredentials(localRemote) : undefined,
        importRemote: sp.remote ? stripRemoteCredentials(sp.remote) : undefined,
      });
    }
  }

  const skippedNames = new Set(conflicts.map((c) => c.name));
  let projectEnablesCount = 0;
  for (const proj of Object.values(incoming.projects || {})) {
    projectEnablesCount += proj.enabledSpaces.filter((s) => !skippedNames.has(s)).length;
  }

  if (incoming.tree?.client && !isCommandOnPath(incoming.tree.client)) {
    warnings.push(
      `Tree client "${incoming.tree.client}" is not installed on this machine; keeping it as a preference.`,
    );
  }

  return { toAdd, toUpdate, conflicts, projectEnablesCount, warnings };
}

export interface ApplyImportResult {
  ok: boolean;
  messages: string[];
  warnings: string[];
  errors: string[];
}

export function applyImportSettings(
  config: UserConfig,
  incoming: PortableSettingsExport,
  options: {
    homeDir?: string;
    folderOverrides?: Record<string, string>;
    userHome?: string;
  } = {},
): ApplyImportResult {
  const homeDir = options.homeDir || getHomeDir();
  const plan = planImportSettings(config, incoming);
  const messages: string[] = [];
  const warnings: string[] = [...plan.warnings];
  const errors: string[] = [];
  const skippedNames = new Set<string>(plan.conflicts.map((c) => c.name));

  for (const conflict of plan.conflicts) {
    warnings.push(
      `Skipped space "${conflict.name}": local remote (${conflict.localRemote || 'none'}) differs from export remote (${conflict.importRemote || 'none'}). Its project enables will not be applied.`,
    );
  }

  // 1. Add missing spaces
  for (const sp of plan.toAdd) {
    let submitMode = sp.submitMode || 'auto';
    if (!sp.isDefault && submitMode === 'pr' && !sp.remote) {
      submitMode = 'auto';
      warnings.push(`Space "${sp.name}": pr mode without a remote imported as auto.`);
    }

    const folder = options.folderOverrides?.[sp.name]
      ? path.resolve(options.folderOverrides[sp.name])
      : sp.isDefault
        ? getDefaultPersonalPath()
        : getDefaultSpacePath(sp.name);

    const use = checkImportFolder(folder, sp.remote);
    if (use.error) {
      errors.push(`Space "${sp.name}" was not imported: folder ${folder}: ${use.error}`);
      skippedNames.add(sp.name);
      continue;
    }

    if (sp.isDefault || sp.name === 'personal') {
      let branch = 'main';
      if (sp.remote) {
        const probe = gitSync(['ls-remote', sp.remote]);
        if (!probe.ok) {
          errors.push(`Default space remote "${sp.remote}" could not be reached.`);
          skippedNames.add(sp.name);
          continue;
        }
        if (isGitRepo(folder)) {
          // 11 FR-14: an existing repository that passed the check is kept as it is.
          const failed = linkImportFolder(folder, sp.remote, use.link);
          if (failed) {
            errors.push(`Could not link ${folder} to ${stripRemoteCredentials(sp.remote)}: ${failed}`);
            skippedNames.add(sp.name);
            continue;
          }
          branch = getDefaultBranch(folder);
        } else if (probe.stdout.trim().length > 0) {
          fs.mkdirSync(path.dirname(folder), { recursive: true });
          const cloned = gitSync(['clone', sp.remote, folder]);
          if (!cloned.ok) {
            errors.push(`Failed to clone default space from "${sp.remote}": ${cloned.stderr.trim()}`);
            skippedNames.add(sp.name);
            continue;
          }
          branch = getDefaultBranch(folder);
        } else {
          gitInitSoloRepo(folder, 'main');
          gitSync(['-C', folder, 'remote', 'add', 'origin', sp.remote]);
          branch = getDefaultBranch(folder);
        }
      } else if (!isGitRepo(folder)) {
        gitInitSoloRepo(folder, 'main');
      }

      const defSpace: SpaceConfig = {
        uuid: getDefaultSpace(config)?.uuid || generateUuid(),
        name: 'personal',
        path: folder,
        ...(sp.remote ? { remote: sp.remote } : {}),
        defaultBranch: branch,
        ...(sp.pushMode ? { pushMode: sp.pushMode } : {}),
        ...(sp.readOnly ? { readOnly: true } : {}),
        everywhere: true,
        isDefault: true,
        ...(typeof sp.treeAutoUpdate === 'boolean' ? { treeAutoUpdate: sp.treeAutoUpdate } : {}),
      };
      const spaces = getSpaces(config).filter((s) => !isDefaultSpace(s));
      config.spaces = [defSpace, ...spaces];
      saveConfig(config, homeDir);
      messages.push(`Imported default space at ${folder}.`);
    } else {
      const added = addSpace(
        config,
        {
          name: sp.name,
          folder,
          remote: sp.remote,
          submitMode,
          everywhere: sp.everywhere,
          readOnly: sp.readOnly,
        },
        homeDir,
      );
      if (!added.ok) {
        errors.push(...added.errors);
        skippedNames.add(sp.name);
        continue;
      }
      if (added.space && typeof sp.treeAutoUpdate === 'boolean') {
        added.space.treeAutoUpdate = sp.treeAutoUpdate;
      }
      messages.push(...added.messages);
      if (sp.remote && use.link) {
        const failed = linkImportFolder(folder, sp.remote, use.link);
        if (failed) warnings.push(`Space "${sp.name}": sync is not set up for ${folder}: ${failed}`);
      }
    }
  }

  // 2. Update existing matching spaces' portable flags
  for (const sp of plan.toUpdate) {
    const spaces = getSpaces(config);
    const local = spaces.find((s) => s.name === sp.name);
    if (!local) continue;
    if (!isDefaultSpace(local)) {
      local.everywhere = sp.everywhere;
      if (sp.submitMode === 'pr' && !local.remote && !sp.remote) {
        warnings.push(`Space "${sp.name}": pr mode without a remote kept as auto.`);
        local.submitMode = 'auto';
      } else if (sp.submitMode) {
        local.submitMode = sp.submitMode;
      }
    } else if (sp.pushMode) {
      local.pushMode = sp.pushMode;
    }
    if (typeof sp.treeAutoUpdate === 'boolean') {
      local.treeAutoUpdate = sp.treeAutoUpdate;
    }
    config.spaces = spaces;
  }

  // 3. Apply budgets & tree preferences
  if (typeof incoming.tokenBudget === 'number') config.tokenBudget = incoming.tokenBudget;
  if (typeof incoming.staleDays === 'number') config.staleDays = incoming.staleDays;
  if (typeof incoming.similarityThreshold === 'number') {
    config.similarityThreshold = incoming.similarityThreshold;
  }
  if (typeof incoming.directUserSave === 'boolean') {
    config.directUserSave = incoming.directUserSave;
  }
  if (incoming.tree) {
    config.tree = { ...incoming.tree };
  }

  // 4. Apply project enables (excluding skipped spaces — SPC-135)
  if (!config.projects) config.projects = {};
  for (const [rawProjId, proj] of Object.entries(incoming.projects || {})) {
    const projId = canonicalProjectId(rawProjId);
    const validSpaces = proj.enabledSpaces.filter((s) => !skippedNames.has(s));
    if (validSpaces.length === 0) continue;
    const existingProj = config.projects[projId];
    if (existingProj) {
      const merged = new Set([...existingProj.enabledSpaces, ...validSpaces]);
      existingProj.enabledSpaces = [...merged].sort();
    } else {
      config.projects[projId] = {
        id: projId,
        enabledSpaces: [...validSpaces].sort(),
        lastFolders: [],
      };
    }
  }

  saveConfig(config, homeDir);

  // 5. Compile global index & refresh remembered project folders
  const comp = compileGlobalL0(config, { homeDir, userHome: options.userHome, trigger: 'cli' });
  if (!comp.ok) {
    warnings.push(...comp.errors);
  }
  const projRef = refreshAllRememberedProjectIndexes(config, { homeDir, userHome: options.userHome });
  warnings.push(...projRef.warnings);

  return { ok: errors.length === 0, messages, warnings, errors };
}
