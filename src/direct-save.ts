import * as fs from 'node:fs';
import * as path from 'node:path';
import { getHomeDir, getStateDir } from './config.js';
import { compileGlobalL0 } from './compiler.js';
import { ensureGitIdentity, gitCommitFiles, gitSync, readHeadFile } from './git.js';
import { appendMetric } from './metrics.js';
import { isReadOnlyRoot, READ_ONLY_MESSAGE } from './personal-remote.js';
import { applyProposalFilesToDir } from './proposals.js';
import { Proposal, ProposalAction, StagedReason, UserConfig } from './types.js';

// Feature 06: user-dictated memory saved directly to the personal root.

/** 06 FR-06: direct saves allowed per MCP server process; later ones are staged. */
export const DIRECT_SAVE_SESSION_CAP = 5;
/** 06 FR-01: longest accepted `user_quote`. */
export const MAX_USER_QUOTE_CHARS = 1000;
export const DIRECT_SAVE_RECENT_DAYS = 7;

export interface DirectSaveRecord {
  type: 'save' | 'undo';
  ts: string;
  entryId: string;
  /** Full SHA of the direct-save commit (for `undo`, the commit that was reverted). */
  commit: string;
  action?: ProposalAction;
  summary?: string;
  quote?: string;
  /** `undo` only: the revert commit. */
  revertCommit?: string;
}

export function getDirectSaveLogPath(homeDir = getHomeDir()): string {
  return path.join(getStateDir(homeDir), 'direct-saves.jsonl');
}

export function isDirectUserSaveOn(config: UserConfig): boolean {
  return config.directUserSave !== false;
}

function appendRecord(record: DirectSaveRecord, homeDir: string): void {
  fs.mkdirSync(getStateDir(homeDir), { recursive: true });
  fs.appendFileSync(getDirectSaveLogPath(homeDir), `${JSON.stringify(record)}\n`, 'utf8');
}

export function readDirectSaveRecords(homeDir = getHomeDir()): DirectSaveRecord[] {
  let raw = '';
  try {
    raw = fs.readFileSync(getDirectSaveLogPath(homeDir), 'utf8');
  } catch {
    return [];
  }
  const out: DirectSaveRecord[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line) as DirectSaveRecord;
      if ((rec.type === 'save' || rec.type === 'undo') && rec.entryId && rec.commit) out.push(rec);
    } catch {
      // Skip a malformed line.
    }
  }
  return out;
}

/** Latest direct save per entry id that has not been undone. */
export function getActiveDirectSaves(homeDir = getHomeDir()): Map<string, DirectSaveRecord> {
  const active = new Map<string, DirectSaveRecord>();
  for (const rec of readDirectSaveRecords(homeDir)) {
    if (rec.type === 'save') active.set(rec.entryId, rec);
    else if (active.get(rec.entryId)?.commit === rec.commit) active.delete(rec.entryId);
  }
  return active;
}

export function countRecentDirectSaves(
  homeDir = getHomeDir(),
  days = DIRECT_SAVE_RECENT_DAYS,
  now = Date.now(),
): number {
  const since = now - days * 24 * 60 * 60 * 1000;
  return readDirectSaveRecords(homeDir).filter((r) => r.type === 'save' && Date.parse(r.ts) >= since).length;
}

export type DirectSaveResult =
  | {
      ok: true;
      commit: string;
      estimatedTokens: number;
      budget: number;
      inStartupIndex: boolean;
      treeMode: boolean;
      compileWarnings: string[];
    }
  | { ok: false; stagedReason: StagedReason; errors: string[] };

function headSha(repoDir: string): string {
  return gitSync(['-C', repoDir, 'rev-parse', 'HEAD']).stdout.trim();
}

/** Undo the last commit and restore the touched files, leaving other working-tree edits alone. */
function rollbackLastCommit(repoDir: string, touched: string[], priorHead: string): void {
  if (priorHead) {
    gitSync(['-C', repoDir, 'reset', '--mixed', '--quiet', priorHead]);
  } else {
    gitSync(['-C', repoDir, 'update-ref', '-d', 'HEAD']);
    gitSync(['-C', repoDir, 'rm', '-r', '--cached', '--quiet', '--', ...touched]);
  }
  for (const rel of touched) {
    if (priorHead && readHeadFile(repoDir, rel) !== null) {
      gitSync(['-C', repoDir, 'checkout', 'HEAD', '--', rel]);
    } else {
      fs.rmSync(path.join(repoDir, rel), { force: true });
    }
  }
}

/**
 * 06 FR-02: write the entry, make one commit, recompile L0 once. On a failed recompile the
 * commit is undone and the caller stages the proposal instead. Pull and push are the caller's.
 */
export function directSavePersonal(
  config: UserConfig,
  proposal: Proposal,
  homeDir = getHomeDir(),
): DirectSaveResult {
  const root = config.roots.personal;
  if (!root) return { ok: false, stagedReason: 'compile_error', errors: ['Personal memory root is not configured.'] };
  const priorHead = headSha(root.path);
  const touched = applyProposalFilesToDir(root.path, '', proposal);
  const subject = `memory(${proposal.action}): ${proposal.entryId} [user]`;
  const quote = (proposal.userQuote || '').replace(/\s+/g, ' ').trim();
  try {
    gitCommitFiles(root.path, touched, `${subject}\n\nUser asked: "${quote}"`);
  } catch (err: unknown) {
    // Nothing was committed: put the touched files back as they were.
    if (headSha(root.path) === priorHead) {
      for (const rel of touched) {
        gitSync(['-C', root.path, 'reset', '--quiet', '--', rel]);
        if (priorHead && readHeadFile(root.path, rel) !== null) {
          gitSync(['-C', root.path, 'checkout', 'HEAD', '--', rel]);
        } else {
          fs.rmSync(path.join(root.path, rel), { force: true });
        }
      }
    }
    throw err;
  }
  const commit = headSha(root.path);

  const comp = compileGlobalL0(config, { homeDir, trigger: 'approve' });
  if (!comp.ok) {
    rollbackLastCommit(root.path, touched, priorHead);
    const budget = comp.errors.some((e) => e.includes('exceeds token budget'));
    return { ok: false, stagedReason: budget ? 'l0_budget' : 'compile_error', errors: comp.errors };
  }

  const inStartupIndex =
    comp.shownEntryIdsBySpace?.get('personal')?.has(proposal.entryId) ?? true;
  const treeMode = comp.treeSpaces?.includes('personal') ?? false;

  appendRecord(
    {
      type: 'save',
      ts: new Date().toISOString(),
      entryId: proposal.entryId,
      commit,
      action: proposal.action,
      summary: proposal.summary,
      quote,
    },
    homeDir,
  );
  return {
    ok: true,
    commit,
    estimatedTokens: comp.estimatedTokens,
    budget: comp.budget,
    inStartupIndex,
    treeMode,
    compileWarnings: comp.warnings,
  };
}

/**
 * After a push that rebased the direct-save commit onto origin (03 FR-04), point the log at
 * the rebased commit and recompile L0 (remote entries may have come in underneath).
 * Returns the new full SHA, or null when the commit did not move.
 */
export function followRebasedDirectSave(
  config: UserConfig,
  commit: string,
  homeDir = getHomeDir(),
): string | null {
  const root = config.roots.personal;
  if (!root) return null;
  const head = headSha(root.path);
  if (!head || head === commit) return null;
  const message = gitSync(['-C', root.path, 'log', '-1', '--format=%B', commit]);
  if (!message.ok) return null;
  const candidates = gitSync(['-C', root.path, 'log', '-n', '50', '--format=%H', 'HEAD']);
  if (!candidates.ok) return null;
  let moved: string | null = null;
  for (const sha of candidates.stdout.split('\n').map((l) => l.trim()).filter(Boolean)) {
    if (sha === commit) return null; // still in history: it was not rewritten
    const body = gitSync(['-C', root.path, 'log', '-1', '--format=%B', sha]);
    if (body.ok && body.stdout === message.stdout) {
      moved = sha;
      break;
    }
  }
  if (!moved) return null;
  const logPath = getDirectSaveLogPath(homeDir);
  try {
    const raw = fs.readFileSync(logPath, 'utf8');
    fs.writeFileSync(logPath, raw.split(`"commit":"${commit}"`).join(`"commit":"${moved}"`), 'utf8');
  } catch {
    // The log is advisory; undo then explains that it cannot find the commit.
  }
  compileGlobalL0(config, { homeDir, trigger: 'approve' });
  return moved;
}

export interface UndoResult {
  ok: boolean;
  messages: string[];
  errors: string[];
  revertCommit?: string;
}

/** 06 FR-06: revert the latest direct-save commit of an entry in one commit and recompile L0. */
export function undoDirectSave(config: UserConfig, entryId: string, homeDir = getHomeDir()): UndoResult {
  const root = config.roots.personal;
  if (!root) return { ok: false, messages: [], errors: ['Personal memory root is not configured.'] };
  if (isReadOnlyRoot(root)) return { ok: false, messages: [], errors: [READ_ONLY_MESSAGE] };
  const rec = getActiveDirectSaves(homeDir).get(entryId);
  if (!rec) {
    return {
      ok: false,
      messages: [],
      errors: [`No direct save of "${entryId}" to undo. To remove another entry, use the web UI (faber-memory web).`],
    };
  }

  const files = gitSync(['-C', root.path, 'show', '--name-only', '--format=', rec.commit]);
  if (!files.ok) {
    return { ok: false, messages: [], errors: [`Commit ${rec.commit.slice(0, 7)} is not in the personal root.`] };
  }
  for (const rel of files.stdout.split('\n').map((s) => s.trim()).filter(Boolean)) {
    const last = gitSync(['-C', root.path, 'log', '-1', '--format=%H', '--', rel]).stdout.trim();
    if (last && last !== rec.commit) {
      return {
        ok: false,
        messages: [],
        errors: [`${rel} changed in a later commit (${last.slice(0, 7)}); undo it by hand or edit the entry instead.`],
      };
    }
  }

  ensureGitIdentity(root.path);
  const priorHead = headSha(root.path);
  const revert = gitSync(['-C', root.path, 'revert', '--no-edit', rec.commit]);
  if (!revert.ok) {
    gitSync(['-C', root.path, 'revert', '--abort']);
    return { ok: false, messages: [], errors: [`git revert failed: ${revert.stderr.trim()}`] };
  }
  const revertCommit = headSha(root.path);
  const comp = compileGlobalL0(config, { homeDir, trigger: 'approve' });
  if (!comp.ok) {
    // Keep HEAD and the compiled L0 in step: drop the revert commit again.
    const reverted = gitSync(['-C', root.path, 'show', '--name-only', '--format=', revertCommit]);
    rollbackLastCommit(
      root.path,
      reverted.stdout.split('\n').map((l) => l.trim()).filter(Boolean),
      priorHead,
    );
    return {
      ok: false,
      messages: [],
      errors: [`Undo stopped: the startup index would not compile without this save. Nothing was changed.`, ...comp.errors],
    };
  }
  appendRecord({ type: 'undo', ts: new Date().toISOString(), entryId, commit: rec.commit, revertCommit }, homeDir);
  appendMetric({ type: 'review_outcome', ts: new Date().toISOString(), scope: 'personal', outcome: 'undone' }, homeDir);

  const messages = [`Undid the direct save of ${entryId} (revert commit ${revertCommit.slice(0, 7)}).`];
  messages.push(`Recompiled L0 (${comp.estimatedTokens}/${comp.budget} tokens); it applies to new sessions.`);
  return { ok: true, messages, errors: [], revertCommit };
}
