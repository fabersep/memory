import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { compileGlobalL0 } from './compiler.js';
import { getHomeDir, getStateDir } from './config.js';
import {
  createThrowawayWorktree,
  findHeadEntryPath,
  getDefaultBranch,
  getHeadSha,
  getRemoteUrl,
  gitCommitFiles,
  gitPullFfOnly,
  gitPullFfOnlySync,
  gitSync,
  hasRemote,
  isBranchProtectionRejection,
  readHeadFile,
  removeThrowawayWorktree,
  tryBuildCompareUrl,
} from './git.js';
import { findSpaceByName, findSpaceByUuid, isDefaultSpace, stripRemoteCredentials } from './spaces.js';
import { hasPushHold, PUSH_HOLD_NOTE } from './personal-remote.js';
import { SpaceConfig, UserConfig } from './types.js';

export type MoveStatus =
  | 'pending_target'
  | 'pending_source_removal'
  | 'completed'
  | 'cancelled'
  | 'conflict';

export interface MoveRecord {
  id: string;
  entryId: string;
  fromSpace: string;
  fromUuid: string;
  toSpace: string;
  toUuid: string;
  contentHash: string;
  lastSourceCommit: string;
  status: MoveStatus;
  targetBranch?: string;
  sourceRemovalBranch?: string;
  createdAt: string;
  updatedAt: string;
  note?: string;
}

export interface MoveResult {
  ok: boolean;
  record?: MoveRecord;
  messages: string[];
  errors: string[];
}

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export function getMovesPath(homeDir = getHomeDir()): string {
  return path.join(getStateDir(homeDir), 'moves.json');
}

export function loadMoves(homeDir = getHomeDir()): MoveRecord[] {
  const fp = getMovesPath(homeDir);
  if (!fs.existsSync(fp)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return Array.isArray(parsed) ? (parsed as MoveRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveMoves(moves: MoveRecord[], homeDir = getHomeDir()): void {
  const dir = getStateDir(homeDir);
  fs.mkdirSync(dir, { recursive: true });
  const fp = getMovesPath(homeDir);
  const tmp = `${fp}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmp, JSON.stringify(moves, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, fp);
}

function upsertMove(record: MoveRecord, homeDir: string): void {
  const moves = loadMoves(homeDir);
  const idx = moves.findIndex((m) => m.id === record.id);
  if (idx >= 0) moves[idx] = record;
  else moves.push(record);
  saveMoves(moves, homeDir);
}

/** Commits one entry file to a space (local commit, or push/PR branch for a space with a remote). */
export function commitEntryToSpace(
  space: SpaceConfig,
  entryId: string,
  content: string,
  commitMsg: string,
  relPathOverride?: string,
  branchPrefix = 'memory/move',
): { live: boolean; branch?: string; messages: string[]; error?: string } {
  const relPath = relPathOverride || `${entryId}.md`;
  const spaceHasRemote = hasRemote(space.path);
  const defaultBranch = space.defaultBranch || getDefaultBranch(space.path);
  const remoteUrl = space.remote || getRemoteUrl(space.path);

  if (isDefaultSpace(space) || !spaceHasRemote) {
    fs.mkdirSync(path.dirname(path.join(space.path, relPath)), { recursive: true });
    fs.writeFileSync(path.join(space.path, relPath), content, 'utf8');
    gitCommitFiles(space.path, [relPath], commitMsg);
    if (isDefaultSpace(space) && spaceHasRemote) {
      if (hasPushHold(space.path)) {
        return { live: true, messages: [`Committed "${entryId}" to ${space.name}. Not pushed: ${PUSH_HOLD_NOTE}.`] };
      }
      const push = gitSync(['-C', space.path, 'push', '-u', 'origin', `HEAD:${defaultBranch}`]);
      if (!push.ok) {
        // The commit is live locally (the default space is read from its local HEAD), so the move
        // goes on; the commit is pushed later like any other unpushed default-space commit.
        return {
          live: true,
          messages: [
            `Committed "${entryId}" to ${space.name}; push failed (${push.stderr.trim() || 'unknown error'}), run "faber-memory push" later.`,
          ],
        };
      }
      return { live: true, messages: [`Committed and pushed "${entryId}" to ${space.name}.`] };
    }
    return { live: true, messages: [`Committed "${entryId}" to ${space.name}.`] };
  }

  const submitMode = space.submitMode || 'auto';
  const branchName = `${branchPrefix}-${entryId}-${crypto.randomBytes(2).toString('hex')}`;
  let wt: string | null = null;
  try {
    wt = createThrowawayWorktree(space.path, defaultBranch);
    fs.mkdirSync(path.dirname(path.join(wt, relPath)), { recursive: true });
    fs.writeFileSync(path.join(wt, relPath), content, 'utf8');
    gitCommitFiles(wt, [relPath], commitMsg);

    if (submitMode === 'auto') {
      const direct = gitSync(['-C', wt, 'push', 'origin', `HEAD:${defaultBranch}`]);
      if (direct.ok) {
        const pull = gitPullFfOnlySync(space.path, 5000);
        const msgs = [`Pushed "${entryId}" directly to ${space.name} (${defaultBranch}).`];
        if (!pull.ok) {
          msgs.push(
            `Warning: local clone of ${space.name} could not fast-forward (${pull.error || 'pull failed'}); run "faber-memory sync" to refresh it.`,
          );
        }
        return { live: true, messages: msgs };
      }
      if (!isBranchProtectionRejection(direct.stderr)) {
        return {
          live: false,
          messages: [],
          error: `Space "${space.name}" push failed: ${direct.stderr.trim() || 'unknown error'}`,
        };
      }
    }

    const prPush = gitSync(['-C', wt, 'push', 'origin', `HEAD:refs/heads/${branchName}`]);
    if (!prPush.ok) {
      return {
        live: false,
        messages: [],
        error: `Space "${space.name}" PR branch push failed: ${prPush.stderr.trim()}`,
      };
    }
    const url = tryBuildCompareUrl(remoteUrl, defaultBranch, branchName);
    const cleanRemote = remoteUrl ? stripRemoteCredentials(remoteUrl) : 'origin';
    const msgs = url
      ? [`Pushed branch ${branchName} to ${space.name}.`, `Create PR: ${url}`]
      : [`Pushed branch ${branchName} to ${cleanRemote}.`];
    return { live: false, branch: branchName, messages: msgs };
  } finally {
    if (wt) removeThrowawayWorktree(space.path, wt);
  }
}

/** Removes one entry file from a space (local commit, or push/PR branch for a space with a remote). */
export function removeEntryFromSpace(
  space: SpaceConfig,
  entryId: string,
  commitMsg: string,
  branchPrefix = 'memory/move-remove',
): { removed: boolean; branch?: string; messages: string[]; error?: string } {
  const relPath = findHeadEntryPath(space.path, entryId) || `${entryId}.md`;
  const spaceHasRemote = hasRemote(space.path);
  const defaultBranch = space.defaultBranch || getDefaultBranch(space.path);
  const remoteUrl = space.remote || getRemoteUrl(space.path);

  if (isDefaultSpace(space) || !spaceHasRemote) {
    const abs = path.join(space.path, relPath);
    if (fs.existsSync(abs)) fs.unlinkSync(abs);
    const rm = gitSync(['-C', space.path, 'rm', '-f', '--', relPath]);
    if (!rm.ok) {
      return { removed: false, messages: [], error: `git rm failed in ${space.name}: ${rm.stderr.trim()}` };
    }
    const commit = gitSync(['-C', space.path, 'commit', '-m', commitMsg]);
    if (!commit.ok) {
      return { removed: false, messages: [], error: `git commit failed in ${space.name}: ${commit.stderr.trim()}` };
    }
    if (isDefaultSpace(space) && spaceHasRemote) {
      if (hasPushHold(space.path)) {
        return { removed: true, messages: [`Removed "${entryId}" from ${space.name}. Not pushed: ${PUSH_HOLD_NOTE}.`] };
      }
      const push = gitSync(['-C', space.path, 'push', '-u', 'origin', `HEAD:${defaultBranch}`]);
      if (!push.ok) {
        return {
          removed: true,
          messages: [
            `Removed "${entryId}" from ${space.name}; push failed (${push.stderr.trim() || 'unknown error'}), run "faber-memory push" later.`,
          ],
        };
      }
    }
    return { removed: true, messages: [`Removed "${entryId}" from ${space.name}.`] };
  }

  const submitMode = space.submitMode || 'auto';
  const branchName = `${branchPrefix}-${entryId}-${crypto.randomBytes(2).toString('hex')}`;
  let wt: string | null = null;
  try {
    wt = createThrowawayWorktree(space.path, defaultBranch);
    const rm = gitSync(['-C', wt, 'rm', '-f', '--', relPath]);
    if (!rm.ok) {
      return { removed: false, messages: [], error: `git rm failed in ${space.name}: ${rm.stderr.trim()}` };
    }
    const commit = gitSync(['-C', wt, 'commit', '-m', commitMsg]);
    if (!commit.ok) {
      return { removed: false, messages: [], error: `git commit failed in ${space.name}: ${commit.stderr.trim()}` };
    }

    if (submitMode === 'auto') {
      const direct = gitSync(['-C', wt, 'push', 'origin', `HEAD:${defaultBranch}`]);
      if (direct.ok) {
        const pull = gitPullFfOnlySync(space.path, 5000);
        const msgs = [`Removed "${entryId}" from ${space.name} (${defaultBranch}).`];
        if (!pull.ok) {
          msgs.push(
            `Warning: local clone of ${space.name} could not fast-forward (${pull.error || 'pull failed'}); run "faber-memory sync" to refresh it.`,
          );
        }
        return { removed: true, messages: msgs };
      }
      if (!isBranchProtectionRejection(direct.stderr)) {
        return {
          removed: false,
          messages: [],
          error: `Space "${space.name}" removal push failed: ${direct.stderr.trim()}`,
        };
      }
    }

    const prPush = gitSync(['-C', wt, 'push', 'origin', `HEAD:refs/heads/${branchName}`]);
    if (!prPush.ok) {
      return {
        removed: false,
        messages: [],
        error: `Space "${space.name}" removal PR push failed: ${prPush.stderr.trim()}`,
      };
    }
    const url = tryBuildCompareUrl(remoteUrl, defaultBranch, branchName);
    const cleanRemote = remoteUrl ? stripRemoteCredentials(remoteUrl) : 'origin';
    const msgs = url
      ? [`Pushed removal branch ${branchName} to ${space.name}.`, `Create PR: ${url}`]
      : [`Pushed removal branch ${branchName} to ${cleanRemote} (branch: ${branchName}).`];
    return { removed: false, branch: branchName, messages: msgs };
  } finally {
    if (wt) removeThrowawayWorktree(space.path, wt);
  }
}

function finishSourceRemoval(
  config: UserConfig,
  record: MoveRecord,
  fromSpace: SpaceConfig,
  homeDir: string,
): { messages: string[]; errors: string[] } {
  const messages: string[] = [];
  const errors: string[] = [];
  const sourcePath = findHeadEntryPath(fromSpace.path, record.entryId);
  const currentSource = sourcePath ? readHeadFile(fromSpace.path, sourcePath) : null;

  if (currentSource === null) {
    record.status = 'completed';
    record.updatedAt = new Date().toISOString();
    upsertMove(record, homeDir);
    messages.push(`Move of "${record.entryId}" (${record.fromSpace} -> ${record.toSpace}) completed.`);
    return { messages, errors };
  }

  // SPC-134: source entry must be unchanged since the move started
  if (sha256(currentSource) !== record.contentHash) {
    record.status = 'conflict';
    record.note = `Source entry "${record.entryId}" in "${record.fromSpace}" was edited after the move started; both copies kept.`;
    record.updatedAt = new Date().toISOString();
    upsertMove(record, homeDir);
    errors.push(`Move conflict: ${record.note}`);
    return { messages, errors };
  }

  const rmRes = removeEntryFromSpace(
    fromSpace,
    record.entryId,
    `memory(move): remove ${record.entryId} (moved to ${record.toSpace})`,
  );
  messages.push(...rmRes.messages);
  if (rmRes.error) {
    record.status = 'pending_source_removal';
    record.note = rmRes.error;
    record.updatedAt = new Date().toISOString();
    upsertMove(record, homeDir);
    errors.push(rmRes.error);
    return { messages, errors };
  }

  if (rmRes.removed) {
    record.status = 'completed';
    record.updatedAt = new Date().toISOString();
    upsertMove(record, homeDir);
    compileGlobalL0(config, { homeDir, trigger: 'cli' });
  } else {
    record.status = 'pending_source_removal';
    record.sourceRemovalBranch = rmRes.branch;
    record.updatedAt = new Date().toISOString();
    upsertMove(record, homeDir);
  }
  return { messages, errors };
}

export function startMove(
  config: UserConfig,
  fromSpaceName: string,
  entryId: string,
  toSpaceName: string,
  homeDir = getHomeDir(),
): MoveResult {
  const fromSpace = findSpaceByName(config, fromSpaceName);
  const toSpace = findSpaceByName(config, toSpaceName);
  if (!fromSpace) return { ok: false, messages: [], errors: [`Source space "${fromSpaceName}" not found.`] };
  if (!toSpace) return { ok: false, messages: [], errors: [`Target space "${toSpaceName}" not found.`] };
  if (fromSpace.name === toSpace.name) {
    return { ok: false, messages: [], errors: ['Source and target space are the same.'] };
  }
  if (fromSpace.readOnly) {
    return { ok: false, messages: [], errors: [`Source space "${fromSpace.name}" is read-only; cannot move entries out of it.`] };
  }
  if (toSpace.readOnly) {
    return { ok: false, messages: [], errors: [`Target space "${toSpace.name}" is read-only; cannot move entries into it.`] };
  }

  const sourcePath = findHeadEntryPath(fromSpace.path, entryId);
  const sourceContent = sourcePath ? readHeadFile(fromSpace.path, sourcePath) : null;
  if (sourceContent === null) {
    return { ok: false, messages: [], errors: [`Entry "${entryId}" not found in space "${fromSpace.name}".`] };
  }
  if (findHeadEntryPath(toSpace.path, entryId) !== null) {
    return {
      ok: false,
      messages: [],
      errors: [`Entry "${entryId}" already exists in target space "${toSpace.name}".`],
    };
  }

  const now = new Date().toISOString();
  const record: MoveRecord = {
    id: `${fromSpace.name}:${entryId}->${toSpace.name}@${crypto.randomBytes(4).toString('hex')}`,
    entryId,
    fromSpace: fromSpace.name,
    fromUuid: fromSpace.uuid,
    toSpace: toSpace.name,
    toUuid: toSpace.uuid,
    contentHash: sha256(sourceContent),
    lastSourceCommit: getHeadSha(fromSpace.path) || '',
    status: 'pending_target',
    createdAt: now,
    updatedAt: now,
  };

  const addRes = commitEntryToSpace(
    toSpace,
    entryId,
    sourceContent,
    `memory(move): add ${entryId} from ${fromSpace.name}`,
  );
  if (addRes.error) {
    return { ok: false, messages: addRes.messages, errors: [addRes.error] };
  }

  const messages = [...addRes.messages];
  if (!addRes.live) {
    record.status = 'pending_target';
    record.targetBranch = addRes.branch;
    upsertMove(record, homeDir);
    messages.push(
      `Move "${fromSpace.name}:${entryId} -> ${toSpace.name}" is pending until merged. Run "faber-memory sync" after merge to remove from ${fromSpace.name}.`,
    );
    return { ok: true, record, messages, errors: [] };
  }

  // Target is live -> persist record before removing from source so interruptions recover (SPC-112)
  record.status = 'pending_source_removal';
  upsertMove(record, homeDir);

  const fin = finishSourceRemoval(config, record, fromSpace, homeDir);
  messages.push(...fin.messages);
  if (fin.errors.length > 0) {
    return { ok: false, record, messages, errors: fin.errors };
  }
  return { ok: true, record, messages, errors: [] };
}

/** 11 FR-13 (SPC-66, SPC-112, SPC-134): reconciles pending moves during `sync`. */
export async function reconcilePendingMoves(
  config: UserConfig,
  homeDir = getHomeDir(),
): Promise<{ messages: string[]; warnings: string[]; errors: string[] }> {
  const moves = loadMoves(homeDir);
  const messages: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  for (const record of moves) {
    if (record.status !== 'pending_target' && record.status !== 'pending_source_removal') continue;

    const fromSpace = findSpaceByUuid(config, record.fromUuid) || findSpaceByName(config, record.fromSpace);
    const toSpace = findSpaceByUuid(config, record.toUuid) || findSpaceByName(config, record.toSpace);
    if (!fromSpace || !toSpace) continue;

    if (record.status === 'pending_target') {
      if (hasRemote(toSpace.path)) {
        await gitPullFfOnly(toSpace.path, 5000);
      }
      const targetPath = findHeadEntryPath(toSpace.path, record.entryId);
      const targetContent = targetPath ? readHeadFile(toSpace.path, targetPath) : null;
      if (targetContent === null) continue; // Still waiting for merge
      if (sha256(targetContent) !== record.contentHash) {
        record.status = 'cancelled';
        record.note = `Merged entry "${record.entryId}" in "${record.toSpace}" differs from the moved copy; move cancelled and source kept.`;
        record.updatedAt = new Date().toISOString();
        upsertMove(record, homeDir);
        warnings.push(record.note);
        continue;
      }
      const fin = finishSourceRemoval(config, record, fromSpace, homeDir);
      messages.push(...fin.messages);
      errors.push(...fin.errors);
    } else if (record.status === 'pending_source_removal') {
      if (findHeadEntryPath(fromSpace.path, record.entryId) === null) {
        record.status = 'completed';
        record.updatedAt = new Date().toISOString();
        upsertMove(record, homeDir);
        messages.push(`Completed move of "${record.entryId}" (${record.fromSpace} -> ${record.toSpace}).`);
      } else if (!record.sourceRemovalBranch) {
        // SPC-112: interrupted move before source removal ran -> complete now
        const fin = finishSourceRemoval(config, record, fromSpace, homeDir);
        messages.push(...fin.messages);
        errors.push(...fin.errors);
      }
    }
  }

  return { messages, warnings, errors };
}

/** 11 FR-13 (SPC-111, SPC-140): cancels a pending move and keeps the record for lost-entry detection. */
export function cancelMove(
  fromSpaceName: string,
  entryId: string,
  homeDir = getHomeDir(),
): MoveResult {
  const moves = loadMoves(homeDir);
  const record = moves.find(
    (m) =>
      m.fromSpace === fromSpaceName &&
      m.entryId === entryId &&
      (m.status === 'pending_target' || m.status === 'pending_source_removal' || m.status === 'conflict'),
  );
  if (!record) {
    return {
      ok: false,
      messages: [],
      errors: [`No pending move found for "${fromSpaceName}:${entryId}".`],
    };
  }
  const wasWaitingForTarget = record.status === 'pending_target';
  record.status = 'cancelled';
  record.updatedAt = new Date().toISOString();
  saveMoves(moves, homeDir);

  const messages = [`Cancelled pending move of "${fromSpaceName}:${entryId}" -> "${record.toSpace}".`];
  if (record.targetBranch && wasWaitingForTarget) {
    messages.push(
      `A move branch "${record.targetBranch}" was already pushed to "${record.toSpace}". Close its pull request, or the entry will exist in both spaces.`,
    );
  }
  if (record.sourceRemovalBranch) {
    messages.push(
      `A removal branch "${record.sourceRemovalBranch}" was already pushed to "${record.fromSpace}". Close its pull request so the source entry is not deleted.`,
    );
  }
  return { ok: true, record, messages, errors: [] };
}

/** 11 FR-13 & FR-17 (SPC-87, SPC-141): doctor checks for pending/conflict moves and lost entries. */
export function checkMovesForDoctor(
  config: UserConfig,
  homeDir = getHomeDir(),
): { warnings: string[]; errors: string[] } {
  const moves = loadMoves(homeDir);
  const warnings: string[] = [];
  const errors: string[] = [];

  for (const m of moves) {
    if (m.status === 'pending_target' || m.status === 'pending_source_removal') {
      warnings.push(
        `Pending move (${m.status}): ${m.fromSpace}:${m.entryId} -> ${m.toSpace}. Run "faber-memory sync" or "faber-memory move --cancel ${m.fromSpace}:${m.entryId}".`,
      );
    } else if (m.status === 'conflict') {
      warnings.push(`Move conflict: ${m.fromSpace}:${m.entryId} -> ${m.toSpace} (${m.note || 'source edited'}).`);
    }

    // SPC-141: detect entry lost from both source and target (even after cancel)
    if (m.status === 'cancelled' || m.status === 'pending_source_removal') {
      const fromSpace = findSpaceByUuid(config, m.fromUuid) || findSpaceByName(config, m.fromSpace);
      const toSpace = findSpaceByUuid(config, m.toUuid) || findSpaceByName(config, m.toSpace);
      if (fromSpace && toSpace) {
        const inFrom = findHeadEntryPath(fromSpace.path, m.entryId) !== null;
        const inTo = findHeadEntryPath(toSpace.path, m.entryId) !== null;
        if (!inFrom && !inTo) {
          errors.push(
            `Lost moved entry "${m.entryId}" (${m.fromSpace} -> ${m.toSpace}): missing from both spaces. Last commit holding it in "${m.fromSpace}": ${m.lastSourceCommit || 'unknown'}.`,
          );
        }
      }
    }
  }

  return { warnings, errors };
}
