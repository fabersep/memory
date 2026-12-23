import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getStateDir, getHomeDir } from './config.js';
import { getDefaultBranch, gitAsync, gitSync, hasRemote, isDirty } from './git.js';
import { PushMode, RootConfig, UserConfig } from './types.js';

// Feature 03: personal remote, push after approve, unpushed reminder, many hosts, read-only hosts.

export const READ_ONLY_MESSAGE = 'read-only host: propose changes on a writing machine';
export const DEFAULT_READ_ONLY_PATH = path.join(os.homedir(), 'faber-memory');
const PUSH_TIMEOUT_MS = 15000;
const PULL_TIMEOUT_MS = 5000;

export function getPushMode(root: RootConfig | undefined): PushMode {
  return root?.pushMode === 'auto' || root?.pushMode === 'never' ? root.pushMode : 'ask';
}

export function isReadOnlyRoot(root: RootConfig | undefined): boolean {
  return Boolean(root?.readOnly);
}

// ---- local state: push failure and last pull --------------------------------------------

interface PersonalRemoteState {
  pushFailed?: { reason: string; at: string };
  lastPullAt?: string;
}

function statePath(homeDir: string): string {
  return path.join(getStateDir(homeDir), 'personal-remote.json');
}

export function readPersonalRemoteState(homeDir = getHomeDir()): PersonalRemoteState {
  try {
    return JSON.parse(fs.readFileSync(statePath(homeDir), 'utf8')) as PersonalRemoteState;
  } catch {
    return {};
  }
}

function writePersonalRemoteState(state: PersonalRemoteState, homeDir: string): void {
  try {
    fs.mkdirSync(getStateDir(homeDir), { recursive: true });
    fs.writeFileSync(statePath(homeDir), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  } catch {
    // State is advisory; never fail a command for it.
  }
}

export function recordPushFailure(reason: string, homeDir = getHomeDir()): void {
  const state = readPersonalRemoteState(homeDir);
  state.pushFailed = { reason, at: new Date().toISOString() };
  writePersonalRemoteState(state, homeDir);
}

export function clearPushFailure(homeDir = getHomeDir()): void {
  const state = readPersonalRemoteState(homeDir);
  if (!state.pushFailed) return;
  delete state.pushFailed;
  writePersonalRemoteState(state, homeDir);
}

export function recordSuccessfulPull(homeDir = getHomeDir(), at = new Date()): void {
  const state = readPersonalRemoteState(homeDir);
  state.lastPullAt = at.toISOString();
  writePersonalRemoteState(state, homeDir);
}

// ---- ahead count (local only, no network) -----------------------------------------------

export interface AheadInfo {
  hasRemote: boolean;
  ahead: number;
  oldest?: string;
  /** Committer time of the oldest unpushed commit, in epoch seconds. */
  oldestAt?: number;
}

function upstreamRef(repoDir: string): string | null {
  const up = gitSync(['-C', repoDir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  if (up.ok && up.stdout.trim()) return up.stdout.trim();
  const branch = gitSync(['-C', repoDir, 'rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() || 'main';
  const remoteBranch = `origin/${branch}`;
  return gitSync(['-C', repoDir, 'rev-parse', '--verify', '--quiet', remoteBranch]).ok ? remoteBranch : null;
}

export function getAheadInfo(repoDir: string): AheadInfo {
  if (!fs.existsSync(repoDir) || !hasRemote(repoDir)) return { hasRemote: false, ahead: 0 };
  const upstream = upstreamRef(repoDir);
  const range = upstream ? `${upstream}..HEAD` : 'HEAD';
  const count = gitSync(['-C', repoDir, 'rev-list', '--count', range]);
  const ahead = count.ok ? Number(count.stdout.trim()) || 0 : 0;
  if (ahead === 0) return { hasRemote: true, ahead: 0 };
  const dates = gitSync(['-C', repoDir, 'log', '--reverse', '--format=%cs %ct', range]);
  const [oldest, oldestAt] = dates.ok ? (dates.stdout.split('\n')[0]?.trim() || '').split(' ') : [];
  return { hasRemote: true, ahead, oldest: oldest || undefined, oldestAt: Number(oldestAt) || undefined };
}

/** The one-line unpushed reminder (`FR-03`), or null when the personal root is in step. */
export function getUnpushedReminder(config: UserConfig, homeDir = getHomeDir()): string | null {
  const root = config.roots.personal;
  if (!root || isReadOnlyRoot(root)) return null;
  const info = getAheadInfo(root.path);
  if (!info.hasRemote) return null;
  const state = readPersonalRemoteState(homeDir);
  // A failure only describes commits that existed when it happened; when every unpushed commit is
  // newer (the old ones were pushed with a plain `git push`), it is stale and the plain count shows.
  const failedAt = state.pushFailed ? Date.parse(state.pushFailed.at) : NaN;
  const stale = info.oldestAt !== undefined && Number.isFinite(failedAt) && info.oldestAt * 1000 > failedAt;
  if (state.pushFailed && info.ahead > 0 && !stale) {
    return `personal memory: push failed (${state.pushFailed.reason}); ${info.ahead} commit(s) not pushed to origin; resolve it, then run faber-memory push`;
  }
  if (info.ahead === 0) return null;
  return `personal memory: ${info.ahead} commit(s) not pushed to origin (oldest ${info.oldest || 'unknown'}); run faber-memory push`;
}

// ---- pull before commit, push with one rebase retry (FR-04) ------------------------------

export async function pullRebaseBeforeCommit(root: RootConfig): Promise<string | null> {
  if (!hasRemote(root.path) || isDirty(root.path)) return null;
  if (!upstreamRef(root.path)) return null;
  const res = await gitAsync(['-C', root.path, 'pull', '--rebase', '--quiet'], undefined, PULL_TIMEOUT_MS);
  if (res.ok) return null;
  gitSync(['-C', root.path, 'rebase', '--abort']);
  return `could not pull before commit (${res.timedOut ? 'timed out' : firstLine(res.stderr) || 'pull failed'}); committing locally`;
}

function firstLine(text: string): string {
  return (
    text
      .split('\n')
      .map((l) => l.replace(/^(error|fatal|hint|remote):\s*/i, '').trim())
      .find((l) => l.length > 0) || ''
  );
}

function conflictFiles(repoDir: string): string[] {
  const res = gitSync(['-C', repoDir, 'diff', '--name-only', '--diff-filter=U']);
  return res.ok ? res.stdout.split('\n').map((s) => s.trim()).filter(Boolean) : [];
}

export interface PushResult {
  ok: boolean;
  pushed: number;
  message: string;
}

export async function pushPersonalRoot(root: RootConfig, homeDir = getHomeDir()): Promise<PushResult> {
  if (isReadOnlyRoot(root)) return { ok: false, pushed: 0, message: READ_ONLY_MESSAGE };
  if (!hasRemote(root.path)) {
    return { ok: false, pushed: 0, message: 'personal memory has no remote; run faber-memory remote add <url>' };
  }
  const before = getAheadInfo(root.path).ahead;
  const branch = gitSync(['-C', root.path, 'rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() || 'main';
  const push = () => gitAsync(['-C', root.path, 'push', '-u', 'origin', `HEAD:${branch}`], undefined, PUSH_TIMEOUT_MS);

  let res = await push();
  if (!res.ok && /non-fast-forward|fetch first|rejected/i.test(res.stderr)) {
    const fetch = await gitAsync(['-C', root.path, 'fetch', 'origin'], undefined, PUSH_TIMEOUT_MS);
    if (fetch.ok) {
      const rebase = gitSync(['-C', root.path, 'rebase', `origin/${branch}`]);
      if (!rebase.ok) {
        const files = conflictFiles(root.path);
        gitSync(['-C', root.path, 'rebase', '--abort']);
        const reason = files.length > 0 ? `conflict in ${files.join(', ')}` : firstLine(rebase.stderr) || 'rebase failed';
        recordPushFailure(reason, homeDir);
        return {
          ok: false,
          pushed: 0,
          message: `Push failed: ${reason}. Your commit is kept locally. Merge origin/${branch} by hand in ${root.path}, then run faber-memory push.`,
        };
      }
      res = await push();
    }
  }
  if (!res.ok) {
    const reason = res.timedOut ? 'push timed out' : firstLine(res.stderr) || 'push failed';
    recordPushFailure(reason, homeDir);
    return { ok: false, pushed: 0, message: `Push failed: ${reason}. Your commit is kept locally; run faber-memory push later.` };
  }
  clearPushFailure(homeDir);
  return { ok: true, pushed: before, message: `Pushed ${before} commit(s) to origin.` };
}

// ---- visibility check (FR-01) -------------------------------------------------------------

export type Visibility = 'public' | 'private' | 'unknown';

export function parseHostedRepo(url: string): { host: 'github.com' | 'gitlab.com'; repo: string } | null {
  const m =
    /^(?:https?:\/\/(?:[^@/]+@)?|git@|ssh:\/\/git@)(github\.com|gitlab\.com)[:/](.+?)(?:\.git)?\/?$/i.exec(url.trim());
  if (!m) return null;
  return { host: m[1].toLowerCase() as 'github.com' | 'gitlab.com', repo: m[2] };
}

export async function checkRepoVisibility(url: string, timeoutMs = 5000): Promise<Visibility> {
  const forced = process.env.FABER_MEMORY_VISIBILITY_OVERRIDE;
  if (forced === 'public' || forced === 'private' || forced === 'unknown') return forced;
  const hosted = parseHostedRepo(url);
  if (!hosted) return 'unknown';
  const api =
    hosted.host === 'github.com'
      ? `https://api.github.com/repos/${hosted.repo}`
      : `https://gitlab.com/api/v4/projects/${encodeURIComponent(hosted.repo)}`;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(api, { signal: ctrl.signal, headers: { 'User-Agent': 'faber-memory' } });
    clearTimeout(timer);
    if (res.status === 404) return 'private';
    if (!res.ok) return 'unknown';
    const body = (await res.json()) as { private?: boolean; visibility?: string };
    if (hosted.host === 'github.com') return body.private === false ? 'public' : 'private';
    return body.visibility === 'public' ? 'public' : 'private';
  } catch {
    return 'unknown';
  }
}

// ---- remote add / remove (FR-01) ----------------------------------------------------------

export interface RemoteAddResult {
  ok: boolean;
  messages: string[];
  errors: string[];
}

function remoteEntryFiles(repoDir: string, ref: string): string[] {
  const res = gitSync(['-C', repoDir, 'ls-tree', '-r', '--name-only', ref]);
  if (!res.ok) return [];
  return res.stdout
    .split('\n')
    .map((s) => s.trim())
    .filter((f) => f.toLowerCase().endsWith('.md') && path.basename(f).toLowerCase() !== 'readme.md');
}

export async function addPersonalRemote(
  config: UserConfig,
  url: string,
  options: { allowPublic?: boolean; homeDir?: string } = {},
): Promise<RemoteAddResult> {
  const homeDir = options.homeDir || getHomeDir();
  const messages: string[] = [];
  const root = config.roots.personal;
  if (!root) return { ok: false, messages, errors: ['Personal memory root is not configured; run faber-memory init first.'] };
  if (isReadOnlyRoot(root)) return { ok: false, messages, errors: [READ_ONLY_MESSAGE] };
  if (hasRemote(root.path)) {
    return { ok: false, messages, errors: ['The personal root already has an origin; run faber-memory remote remove first.'] };
  }
  if (isDirty(root.path)) {
    return { ok: false, messages, errors: [`The personal root has uncommitted edits in ${root.path}; commit or remove them first.`] };
  }

  const visibility = await checkRepoVisibility(url);
  if (visibility === 'public' && !options.allowPublic) {
    return {
      ok: false,
      messages,
      errors: ['This repository is public: anyone can read your personal memory. Use a private repository, or pass --allow-public.'],
    };
  }
  if (visibility === 'unknown') messages.push('Repository visibility was not checked (unknown host or offline).');

  const add = gitSync(['-C', root.path, 'remote', 'add', 'origin', url]);
  if (!add.ok) return { ok: false, messages, errors: [`git remote add failed: ${firstLine(add.stderr)}`] };
  const undo = (error: string): RemoteAddResult => {
    gitSync(['-C', root.path, 'remote', 'remove', 'origin']);
    return { ok: false, messages, errors: [error] };
  };

  const fetch = await gitAsync(['-C', root.path, 'fetch', 'origin'], undefined, PUSH_TIMEOUT_MS);
  if (!fetch.ok) return undo(`git fetch failed: ${fetch.timedOut ? 'timed out' : firstLine(fetch.stderr)}`);

  const branch = gitSync(['-C', root.path, 'rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() || 'main';
  const remoteRef = `origin/${branch}`;
  const remoteHasBranch = gitSync(['-C', root.path, 'rev-parse', '--verify', '--quiet', remoteRef]).ok;

  if (remoteHasBranch) {
    const base = gitSync(['-C', root.path, 'merge-base', 'HEAD', remoteRef]);
    if (base.ok && base.stdout.trim()) {
      const rebase = gitSync(['-C', root.path, 'rebase', remoteRef]);
      if (!rebase.ok) {
        gitSync(['-C', root.path, 'rebase', '--abort']);
        return undo(`Your history and ${remoteRef} conflict; merge them by hand, then run faber-memory remote add again.`);
      }
    } else {
      const entries = remoteEntryFiles(root.path, remoteRef);
      if (entries.length > 0) {
        return undo(
          `The remote already holds ${entries.length} memory entr${entries.length === 1 ? 'y' : 'ies'} with an unrelated history. ` +
            `To merge by hand: cd ${root.path} && git remote add origin ${url} && git fetch origin && ` +
            `git merge --allow-unrelated-histories ${remoteRef}, resolve any conflicts, then git push -u origin ${branch}.`,
        );
      }
      const merge = gitSync([
        '-C', root.path, 'merge', '--allow-unrelated-histories', '--no-edit',
        '-m', `chore: join the personal root with ${remoteRef}`, remoteRef,
      ]);
      if (!merge.ok) {
        gitSync(['-C', root.path, 'merge', '--abort']);
        return undo(`Could not join the remote's history: ${firstLine(merge.stderr)}`);
      }
      messages.push(`Joined ${remoteRef} (it held no memory entries).`);
    }
  }

  const push = await gitAsync(['-C', root.path, 'push', '-u', 'origin', `HEAD:${branch}`], undefined, PUSH_TIMEOUT_MS);
  if (!push.ok) {
    gitSync(['-C', root.path, 'config', `branch.${branch}.remote`, 'origin']);
    gitSync(['-C', root.path, 'config', `branch.${branch}.merge`, `refs/heads/${branch}`]);
    recordPushFailure(push.timedOut ? 'push timed out' : firstLine(push.stderr) || 'push failed', homeDir);
    messages.push(`Linked origin, but the first push failed: ${firstLine(push.stderr) || 'timed out'}. Run faber-memory push later.`);
    return { ok: true, messages, errors: [] };
  }
  clearPushFailure(homeDir);
  root.defaultBranch = getDefaultBranch(root.path);
  messages.push(`Linked the personal root to ${url} and pushed ${branch}.`);
  return { ok: true, messages, errors: [] };
}

export function removePersonalRemote(config: UserConfig, homeDir = getHomeDir()): RemoteAddResult {
  const root = config.roots.personal;
  if (!root) return { ok: false, messages: [], errors: ['Personal memory root is not configured.'] };
  if (isReadOnlyRoot(root)) return { ok: false, messages: [], errors: [READ_ONLY_MESSAGE] };
  if (!hasRemote(root.path)) return { ok: true, messages: ['The personal root has no origin.'], errors: [] };
  const res = gitSync(['-C', root.path, 'remote', 'remove', 'origin']);
  if (!res.ok) return { ok: false, messages: [], errors: [`git remote remove failed: ${firstLine(res.stderr)}`] };
  clearPushFailure(homeDir);
  return { ok: true, messages: ['Removed origin from the personal root (files and history kept).'], errors: [] };
}
