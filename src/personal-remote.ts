import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getStateDir, getHomeDir } from './config.js';
import { gitAsync, gitSync, hasRemote, isDirty } from './git.js';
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
  const dates = gitSync(['-C', repoDir, 'log', '--reverse', '--format=%cs', range]);
  const oldest = dates.ok ? dates.stdout.split('\n')[0]?.trim() : undefined;
  return { hasRemote: true, ahead, oldest: oldest || undefined };
}

/** The one-line unpushed reminder (`FR-03`), or null when the personal root is in step. */
export function getUnpushedReminder(config: UserConfig, homeDir = getHomeDir()): string | null {
  const root = config.roots.personal;
  if (!root || isReadOnlyRoot(root)) return null;
  const info = getAheadInfo(root.path);
  if (!info.hasRemote) return null;
  const state = readPersonalRemoteState(homeDir);
  if (state.pushFailed && info.ahead > 0) {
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

const isReadme = (file: string) => path.posix.basename(file).toLowerCase() === 'readme.md';

// `-z` keeps non-ASCII names unquoted. Null when the tree cannot be read.
function entryFiles(repoDir: string, ref: string): string[] | null {
  const res = gitSync(['-C', repoDir, 'ls-tree', '-r', '-z', '--name-only', ref]);
  if (!res.ok) return null;
  return res.stdout.split('\0').filter((f) => f.toLowerCase().endsWith('.md') && !isReadme(f));
}

// A new root never held a file (a README aside). One that did, even if deleted since, is not
// taken over, so its history is never pushed by the takeover. Unreadable history counts as content.
function hasOwnContent(repoDir: string): boolean {
  // Explicit flags: user settings such as log.showRoot=false must not hide a commit's files.
  const res = gitSync([
    '-C', repoDir, 'log', '--root', '--diff-merges=separate', '--no-renames', '-z', '--format=', '--name-only', 'HEAD',
  ]);
  if (!res.ok) return true;
  return res.stdout.split(/[\0\n]+/).some((f) => f !== '' && !isReadme(f));
}

// The remote chooses the branch name, and the manual steps are meant to be pasted into a shell.
function shellWord(value: string): string {
  return /^[\p{L}\p{N}._\/:+-]+$/u.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

// True when `dir` (which may not exist yet) lies inside another repository instead of being its own.
export function isInsideOtherRepo(dir: string): boolean {
  let existing = path.resolve(dir);
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
  const res = gitSync(['-C', existing, 'rev-parse', '--show-prefix']);
  if (!res.ok) return false;
  return existing !== path.resolve(dir) || res.stdout.trim() !== '';
}

export const nestedRootError = (dir: string) =>
  `${dir} is inside another Git repository; use a folder of its own for personal memory (or run git init in it first).`;

// Git overwrites ignored files on merge and rebase without asking. Null when this cannot be checked.
function ignoredInTheWay(repoDir: string, ref: string): string[] | null {
  const ignored = gitSync(['-C', repoDir, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard']);
  const incoming = gitSync(['-C', repoDir, 'ls-tree', '-r', '-z', '--name-only', ref]);
  if (!ignored.ok || !incoming.ok) return null;
  const theirs = incoming.stdout.toLowerCase().split('\0').filter(Boolean);
  return ignored.stdout.split('\0').filter((mine) => {
    const m = mine.toLowerCase();
    return m !== '' && theirs.some((t) => t === m || t.startsWith(`${m}/`) || m.startsWith(`${t}/`));
  });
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
  // Inside another repository, linking would push that whole repository to the memory remote.
  if (isInsideOtherRepo(root.path)) return { ok: false, messages, errors: [nestedRootError(root.path)] };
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
  let renamedFrom: string | undefined;
  const undo = (error: string): RemoteAddResult => {
    if (renamedFrom) gitSync(['-C', root.path, 'branch', '-m', renamedFrom]);
    gitSync(['-C', root.path, 'remote', 'remove', 'origin']);
    return { ok: false, messages, errors: [error] };
  };

  const fetch = await gitAsync(['-C', root.path, 'fetch', 'origin'], undefined, PUSH_TIMEOUT_MS);
  if (!fetch.ok) return undo(`git fetch failed: ${fetch.timedOut ? 'timed out' : firstLine(fetch.stderr)}`);

  const localBranch = gitSync(['-C', root.path, 'rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() || 'main';
  const ownContent = hasOwnContent(root.path);
  const manualSteps = (theirs: string, count: number) =>
    `The remote already holds ${count} memory entr${count === 1 ? 'y' : 'ies'} with an unrelated history. ` +
    `To merge by hand: cd ${root.path} && git remote add origin ${url} && git fetch origin && ` +
    `git merge --allow-unrelated-histories ${shellWord(`origin/${theirs}`)}, resolve any conflicts, then git push -u origin ${shellWord(`HEAD:${theirs}`)}.`;

  // The remote's memory may live on another branch than the local one (for example `master`).
  let branch = localBranch;
  const listed = gitSync(['-C', root.path, 'for-each-ref', '--format=%(refname)', 'refs/remotes/origin/']);
  if (!listed.ok) return undo(`Could not list the remote's branches: ${firstLine(listed.stderr)}`);
  const remoteBranches = listed.stdout
    .split('\n')
    .map((r) => r.trim().replace('refs/remotes/origin/', ''))
    .filter((r) => r && r !== 'HEAD');
  if (remoteBranches.length > 0) {
    const symref = await gitAsync(['-C', root.path, 'ls-remote', '--symref', 'origin', 'HEAD'], undefined, PUSH_TIMEOUT_MS);
    if (!symref.ok) return undo(`git ls-remote failed: ${symref.timedOut ? 'timed out' : firstLine(symref.stderr)}`);
    const head = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(symref.stdout)?.[1];
    const theirs =
      head && remoteBranches.includes(head)
        ? head
        : remoteBranches.includes(localBranch)
          ? localBranch
          : remoteBranches.length === 1
            ? remoteBranches[0]
            : undefined;
    if (!theirs) {
      return undo(
        `The remote has several branches (${remoteBranches.join(', ')}) and no default branch. ` +
          'Set the default branch on the Git host, then run faber-memory remote add again.',
      );
    }
    if (theirs !== localBranch) {
      if (!ownContent) {
        const rename = gitSync(['-C', root.path, 'branch', '-m', theirs]);
        if (!rename.ok) return undo(`Could not switch to branch ${theirs}: ${firstLine(rename.stderr)}`);
        renamedFrom = localBranch;
        branch = theirs;
      } else if (!remoteBranches.includes(localBranch)) {
        const held = entryFiles(root.path, `origin/${theirs}`);
        if (!held) return undo(`Could not read origin/${theirs}.`);
        if (held.length > 0) return undo(manualSteps(theirs, held.length));
      }
    }
  }
  const remoteRef = `origin/${branch}`;
  const remoteHasBranch = gitSync(['-C', root.path, 'rev-parse', '--verify', '--quiet', remoteRef]).ok;

  if (remoteHasBranch) {
    const blocked = ignoredInTheWay(root.path, remoteRef);
    if (!blocked) return undo('Could not check for ignored files.');
    if (blocked.length > 0) {
      return undo(`Ignored files in ${root.path} would be overwritten: ${blocked.join(', ')}. Move them, then run again.`);
    }
    const base = gitSync(['-C', root.path, 'merge-base', 'HEAD', remoteRef]);
    if (base.ok && base.stdout.trim()) {
      const rebase = gitSync(['-C', root.path, 'rebase', remoteRef]);
      if (!rebase.ok) {
        gitSync(['-C', root.path, 'rebase', '--abort']);
        return undo(`Your history and ${remoteRef} conflict; merge them by hand, then run faber-memory remote add again.`);
      }
    } else {
      const entries = entryFiles(root.path, remoteRef);
      if (!entries) return undo(`Could not read ${remoteRef}.`);
      // A new root (a second machine) takes over the remote's history.
      if (entries.length > 0 && ownContent) return undo(manualSteps(branch, entries.length));
      const merge = gitSync([
        '-C', root.path, 'merge', '--no-ff', '--allow-unrelated-histories', '--no-edit',
        '-m', `chore: join the personal root with ${remoteRef}`, remoteRef,
      ]);
      if (!merge.ok) {
        gitSync(['-C', root.path, 'merge', '--abort']);
        return undo(`Could not join the remote's history: ${firstLine(merge.stderr)}`);
      }
      messages.push(
        entries.length > 0
          ? `Joined ${remoteRef}: took over its ${entries.length} memory entr${entries.length === 1 ? 'y' : 'ies'}.`
          : `Joined ${remoteRef} (it held no memory entries).`,
      );
    }
  }

  root.defaultBranch = branch;
  const space = config.spaces?.find((s) => s.isDefault || s.name === 'personal');
  if (space) space.defaultBranch = branch;

  const push = await gitAsync(['-C', root.path, 'push', '-u', 'origin', `HEAD:${branch}`], undefined, PUSH_TIMEOUT_MS);
  if (!push.ok) {
    gitSync(['-C', root.path, 'config', `branch.${branch}.remote`, 'origin']);
    gitSync(['-C', root.path, 'config', `branch.${branch}.merge`, `refs/heads/${branch}`]);
    recordPushFailure(push.timedOut ? 'push timed out' : firstLine(push.stderr) || 'push failed', homeDir);
    messages.push(`Linked origin, but the first push failed: ${firstLine(push.stderr) || 'timed out'}. Run faber-memory push later.`);
    return { ok: true, messages, errors: [] };
  }
  clearPushFailure(homeDir);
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
