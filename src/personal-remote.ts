import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getStateDir, getHomeDir } from './config.js';
import { parseMarkdownWithFrontmatter, validateFrontmatter } from './frontmatter.js';
import { getHeadSha, gitAsync, gitInitSoloRepo, gitSync, hasRemote, isDirty, isGitRepo, resolveGitDir } from './git.js';
import { TREE_FILENAME } from './tree.js';
import { PushMode, RootConfig, UserConfig } from './types.js';

// Feature 03: personal remote, push after approve, unpushed reminder, many hosts, read-only hosts.

export const READ_ONLY_MESSAGE = 'read-only host: propose changes on a writing machine';
export const DEFAULT_READ_ONLY_PATH = path.join(os.homedir(), 'faber-memory');
const PUSH_TIMEOUT_MS = 15000;
const PULL_TIMEOUT_MS = 5000;

export function getPushMode(root: RootConfig | undefined): PushMode {
  return root?.pushMode === 'auto' || root?.pushMode === 'never' ? root.pushMode : 'ask';
}

/** True when a commit to this root is pushed without asking: `auto`, and no push hold. */
export function isAutoPushOn(root: RootConfig): boolean {
  return getPushMode(root) === 'auto' && !hasPushHold(root.path);
}

export function isReadOnlyRoot(root: RootConfig | undefined): boolean {
  return Boolean(root?.readOnly);
}

// ---- push hold (FR-01, joining two memories) ----------------------------------------------

// The hold lives in the folder's Git directory, so it outlives `remote remove`, a new link and a
// config import, and is never committed. The file existing is the hold; its content is the joined branch.
const PUSH_HOLD_NAME = 'faber-memory-push-hold';

export const PUSH_HOLD_NOTE =
  "two memories were joined on this machine, so nothing is sent automatically; faber-memory push sends this folder's whole history, including deleted files";

function pushHoldPath(repoDir: string): string | null {
  const gitDir = resolveGitDir(repoDir);
  return gitDir && path.join(gitDir, PUSH_HOLD_NAME);
}

export function hasPushHold(repoDir: string): boolean {
  const file = pushHoldPath(repoDir);
  return file !== null && fs.existsSync(file);
}

function readPushHoldBranch(repoDir: string): string | null {
  const file = pushHoldPath(repoDir);
  return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : null;
}

function writePushHold(repoDir: string, branch: string): void {
  const file = pushHoldPath(repoDir);
  if (!file) throw new Error(`Not a git repository: ${repoDir}`);
  const tmp = `${file}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, `${branch}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

function removePushHold(repoDir: string): void {
  const file = pushHoldPath(repoDir);
  if (file) fs.rmSync(file, { force: true });
}

// After the user's own push of `pushed`. A joined branch that no longer exists was renamed or dropped.
function releasePushHold(repoDir: string, pushed: string): void {
  const joined = readPushHoldBranch(repoDir);
  if (joined === null) return;
  const stillThere = gitSync(['-C', repoDir, 'rev-parse', '--verify', '--quiet', `refs/heads/${joined}`]).ok;
  if (joined === pushed || !stillThere) removePushHold(repoDir);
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
  /** Earliest author time of the unpushed commits, in epoch seconds; a rebase keeps author times. */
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
  const dates = gitSync(['-C', repoDir, 'log', '--reverse', '--format=%cs %at', range]);
  if (!dates.ok) return { hasRemote: true, ahead };
  const lines = dates.stdout.trim().split('\n').map((line) => line.split(' '));
  const oldestAt = lines.reduce((min, [, at]) => Math.min(min, Number(at)), Infinity);
  return { hasRemote: true, ahead, oldest: lines[0][0] || undefined, oldestAt: Number.isFinite(oldestAt) ? oldestAt : undefined };
}

/** The one-line unpushed reminder (`FR-03`), or null when the personal root is in step. */
export function getUnpushedReminder(config: UserConfig, homeDir = getHomeDir()): string | null {
  const root = config.roots.personal;
  if (!root || isReadOnlyRoot(root)) return null;
  const info = getAheadInfo(root.path);
  if (!info.hasRemote) return null;
  if (info.ahead === 0) return null;
  const state = readPersonalRemoteState(homeDir);
  const held = hasPushHold(root.path);
  // A failure only describes commits that existed when it happened; when every unpushed commit is
  // newer (the old ones were pushed with a plain `git push`), it is stale and the plain count shows.
  const failedAt = state.pushFailed ? Date.parse(state.pushFailed.at) : NaN;
  const stale = info.oldestAt !== undefined && info.oldestAt * 1000 > failedAt;
  if (state.pushFailed && !stale) {
    return `personal memory: push failed (${state.pushFailed.reason}); ${info.ahead} commit(s) not pushed to origin; resolve it, then run faber-memory push${held ? ` (${PUSH_HOLD_NOTE})` : ''}`;
  }
  const count = `personal memory: ${info.ahead} commit(s) not pushed to origin (oldest ${info.oldest || 'unknown'})`;
  return held ? `${count}; ${PUSH_HOLD_NOTE}` : `${count}; run faber-memory push`;
}

// ---- pull before commit, push with one rebase retry (FR-04) ------------------------------

export async function pullRebaseBeforeCommit(root: RootConfig): Promise<string | null> {
  if (!hasRemote(root.path) || isDirty(root.path)) return null;
  if (!upstreamRef(root.path)) return null;
  // `merges` keeps the join of two memories; a plain rebase would replay one history onto the other.
  const res = await gitAsync(['-C', root.path, 'pull', '--rebase=merges', '--quiet'], undefined, PULL_TIMEOUT_MS);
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

/**
 * Pushes the root. Only a push the user asked for (`byUser`) goes through a push hold, and ends it
 * once the joined branch is sent; any other push is refused while the hold is on.
 */
export async function pushPersonalRoot(
  root: RootConfig,
  homeDir = getHomeDir(),
  options: { byUser?: boolean } = {},
): Promise<PushResult> {
  if (isReadOnlyRoot(root)) return { ok: false, pushed: 0, message: READ_ONLY_MESSAGE };
  if (!hasRemote(root.path)) {
    return { ok: false, pushed: 0, message: 'personal memory has no remote; run faber-memory remote add <url>' };
  }
  const held = (): PushResult | null =>
    !options.byUser && hasPushHold(root.path) ? { ok: false, pushed: 0, message: `Not pushed: ${PUSH_HOLD_NOTE}.` } : null;
  const heldAtStart = held();
  if (heldAtStart) return heldAtStart;
  const before = getAheadInfo(root.path).ahead;
  const branch = gitSync(['-C', root.path, 'rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() || 'main';
  const push = () => gitAsync(['-C', root.path, 'push', '-u', 'origin', `HEAD:${branch}`], undefined, PUSH_TIMEOUT_MS);

  let res = await push();
  if (!res.ok && /non-fast-forward|fetch first|rejected/i.test(res.stderr)) {
    const fetch = await gitAsync(['-C', root.path, 'fetch', 'origin'], undefined, PUSH_TIMEOUT_MS);
    if (fetch.ok) {
      const rebase = gitSync(['-C', root.path, 'rebase', '--rebase-merges', `origin/${branch}`]);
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
      const heldBeforeRetry = held();
      if (heldBeforeRetry) return heldBeforeRetry;
      res = await push();
    }
  }
  if (!res.ok) {
    const reason = res.timedOut ? 'push timed out' : firstLine(res.stderr) || 'push failed';
    recordPushFailure(reason, homeDir);
    return { ok: false, pushed: 0, message: `Push failed: ${reason}. Your commit is kept locally; run faber-memory push later.` };
  }
  clearPushFailure(homeDir);
  if (options.byUser) releasePushHold(root.path, branch);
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

interface MemoryTree {
  /** Path -> blob id of every file. */
  files: Map<string, string>;
  entryCount: number;
  /** Holds files, and none of them is a memory entry (a README, .gitignore or tree file is neutral). */
  notMemory: boolean;
}

function isNeutralFile(file: string): boolean {
  return ['readme.md', '.gitignore', TREE_FILENAME].includes(path.posix.basename(file).toLowerCase());
}

// One Git process for all of them, since a memory can hold a thousand entries.
function readBlobs(repoDir: string, blobs: string[]): string[] | null {
  if (blobs.length === 0) return [];
  const marker = crypto.randomBytes(16).toString('hex');
  const res = gitSync(['-C', repoDir, 'cat-file', `--batch=${marker} %(objecttype)`], undefined, `${blobs.join('\n')}\n`);
  if (!res.ok) return null;
  const texts = res.stdout.split(`${marker} blob\n`).slice(1);
  return texts.length === blobs.length ? texts : null;
}

// Null when the files cannot be listed or read: the caller must stop, not treat it as empty.
function readMemoryTree(repoDir: string, ref: string): MemoryTree | null {
  // `-z` keeps non-ASCII names unquoted.
  const listed = gitSync(['-C', repoDir, 'ls-tree', '-r', '-z', ref]);
  if (!listed.ok) return null;
  const files = new Map<string, string>();
  for (const line of listed.stdout.split('\0').filter(Boolean)) {
    const tab = line.indexOf('\t');
    files.set(line.slice(tab + 1), line.slice(0, tab).split(' ')[2]);
  }
  const content = [...files].filter(([file]) => !isNeutralFile(file));
  const texts = readBlobs(repoDir, content.filter(([file]) => file.toLowerCase().endsWith('.md')).map(([, blob]) => blob));
  if (!texts) return null;
  const entryCount = texts.filter((text) => {
    const parsed = parseMarkdownWithFrontmatter(text);
    return parsed.hasFrontmatter && Boolean(validateFrontmatter(parsed.rawFrontmatter, 'personal').frontmatter);
  }).length;
  return { files, entryCount, notMemory: content.length > 0 && entryCount === 0 };
}

// Files both sides hold with different content. Names that differ only in case collide on macOS and Windows.
function conflictingFiles(mine: MemoryTree, theirs: MemoryTree): string[] {
  const byLowerCase = new Map([...mine.files.keys()].map((file) => [file.toLowerCase(), file]));
  return [...theirs.files]
    .filter(([file, blob]) => {
      const own = byLowerCase.get(file.toLowerCase());
      return own !== undefined && (own !== file || mine.files.get(own) !== blob);
    })
    .map(([file]) => file);
}

// A new root never held a file. One that did, even if deleted since, is joined instead of replaced.
// Null when the history cannot be read.
function everHeldFiles(repoDir: string): boolean | null {
  // Explicit flags: user settings such as log.showRoot=false must not hide a commit's files.
  const res = gitSync([
    '-C', repoDir, 'log', '--root', '--diff-merges=separate', '--no-renames', '-z', '--format=', '--name-only', 'HEAD',
  ]);
  return res.ok ? /[^\0\n]/.test(res.stdout) : null;
}

// Printed commands are meant to be pasted into a shell. cmd.exe knows only double quotes, which a
// Windows path cannot contain.
function shellWord(value: string): string {
  if (process.platform === 'win32') return `"${value}"`;
  return /^[\p{L}\p{N}._\/:+-]+$/u.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

// True when `dir` (which may not exist yet) lies inside another repository instead of being its own.
function isInsideOtherRepo(dir: string): boolean {
  let existing = path.resolve(dir);
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
  const res = gitSync(['-C', existing, 'rev-parse', '--show-prefix']);
  if (!res.ok) return false;
  return existing !== path.resolve(dir) || res.stdout.trim() !== '';
}

/**
 * Why `dir` cannot be linked to a remote, or null. Needs no network and changes nothing, so callers
 * run it before they create a root there: creating one commits, which would take staged files along.
 */
export function getLinkBlocker(dir: string): string | null {
  // Linking a subfolder would push the whole surrounding repository to the memory remote.
  if (isInsideOtherRepo(dir)) {
    return `${dir} is inside another Git repository; use a folder of its own for personal memory (or run git init in it first).`;
  }
  if (!isGitRepo(dir)) {
    if (!fs.existsSync(dir) || fs.readdirSync(dir).length === 0) return null;
    return `${dir} has uncommitted edits: it holds files that are not in Git. Run faber-memory setup ${shellWord(dir)}, commit or import them, then link the remote.`;
  }
  if (hasRemote(dir)) {
    return `${dir} already has an origin. To link it again, first run: git -C ${shellWord(dir)} remote remove origin`;
  }
  const status = gitSync(['--no-optional-locks', '-C', dir, 'status', '--porcelain', '--untracked-files=all']);
  if (!status.ok) return `The state of ${dir} could not be read (${firstLine(status.stderr) || 'git status failed'}).`;
  if (status.stdout.trim()) return `The personal root has uncommitted edits in ${dir}; commit or remove them first.`;
  if (!getHeadSha(dir)) return null;
  const tree = readMemoryTree(dir, 'HEAD');
  if (!tree) return `The files in ${dir} could not be listed.`;
  if (tree.notMemory) return `${dir} is not a memory repository: it holds files but no memory entry.`;
  return null;
}

// Git overwrites ignored files on checkout, merge and rebase without asking. Null when this cannot be checked.
function ignoredInTheWay(repoDir: string, incoming: MemoryTree): string[] | null {
  const ignored = gitSync(['-C', repoDir, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard']);
  if (!ignored.ok) return null;
  const theirs = [...incoming.files.keys()].map((f) => f.toLowerCase());
  return ignored.stdout.split('\0').filter((mine) => {
    const m = mine.toLowerCase();
    return m !== '' && theirs.some((t) => t === m || t.startsWith(`${m}/`) || m.startsWith(`${t}/`));
  });
}

const TRACKING = 'refs/remotes/origin/';

function trackingBranches(repoDir: string): string[] | null {
  const res = gitSync(['-C', repoDir, 'for-each-ref', '--format=%(refname)', TRACKING]);
  if (!res.ok) return null;
  return res.stdout.split('\n').map((r) => r.trim().slice(TRACKING.length)).filter((r) => r && r !== 'HEAD');
}

const countEntries = (n: number) => `${n} memory entr${n === 1 ? 'y' : 'ies'}`;

/** How the root and the remote's branch come together (`FR-01`). */
type LinkPlan =
  | { kind: 'upload' } // the remote is empty
  | { kind: 'replace' } // a new root takes the remote's history
  | { kind: 'rebase' } // shared history
  | { kind: 'merge'; hold: boolean }; // unrelated histories; `hold` when both are memories

/**
 * Links the personal root to `url`. Everything is fetched and checked before the remote is recorded,
 * so a refusal has nothing to undo but the fetched refs.
 */
export async function addPersonalRemote(
  config: UserConfig,
  url: string,
  options: { allowPublic?: boolean; homeDir?: string } = {},
): Promise<RemoteAddResult> {
  const homeDir = options.homeDir || getHomeDir();
  const messages: string[] = [];
  const refuse = (error: string): RemoteAddResult => ({ ok: false, messages, errors: [error] });
  const root = config.roots.personal;
  if (!root) return refuse('Personal memory root is not configured; run faber-memory init first.');
  if (isReadOnlyRoot(root)) return refuse(READ_ONLY_MESSAGE);
  if (url.startsWith('-')) return refuse(`${url} is not a Git URL.`); // Git would read it as an option.
  const dir = root.path;
  const git = (...args: string[]) => gitSync(['-C', dir, ...args]);
  const blocker = getLinkBlocker(dir);
  if (blocker) return refuse(blocker);

  const visibility = await checkRepoVisibility(url);
  if (visibility === 'public' && !options.allowPublic) {
    return refuse('This repository is public: anyone can read your personal memory. Use a private repository, or pass --allow-public.');
  }
  if (visibility === 'unknown') messages.push('Repository visibility was not checked (unknown host or offline).');

  // A repository without a commit gets the same empty first commit as a root made by setup.
  if (!getHeadSha(dir)) gitInitSoloRepo(dir);
  const localBranch = git('symbolic-ref', '--quiet', '--short', 'HEAD').stdout.trim();
  if (!localBranch) return refuse(`${dir} is not on a branch; check out its branch first.`);

  const dropFetched = () => {
    for (const b of trackingBranches(dir) || []) git('update-ref', '-d', `${TRACKING}${b}`);
  };
  const stop = (error: string): RemoteAddResult => {
    dropFetched();
    return refuse(error);
  };

  // Fetch by URL: the remote is recorded only once the plan is known.
  dropFetched();
  const fetch = await gitAsync(
    ['-C', dir, 'fetch', '--no-tags', '--', url, `+refs/heads/*:${TRACKING}*`], undefined, PUSH_TIMEOUT_MS,
  );
  if (!fetch.ok) return stop(`git fetch failed: ${fetch.timedOut ? 'timed out' : firstLine(fetch.stderr)}`);
  const remoteBranches = trackingBranches(dir);
  if (!remoteBranches) return stop("Could not list the remote's branches.");

  let branch = localBranch;
  let plan: LinkPlan = { kind: 'upload' };
  let mine: MemoryTree | null = null;
  let theirs: MemoryTree | null = null;
  if (remoteBranches.length > 0) {
    const symref = await gitAsync(['-C', dir, 'ls-remote', '--symref', '--', url, 'HEAD'], undefined, PUSH_TIMEOUT_MS);
    if (!symref.ok) return stop(`git ls-remote failed: ${symref.timedOut ? 'timed out' : firstLine(symref.stderr)}`);
    const remoteDefault = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(symref.stdout)?.[1];
    const followed =
      [remoteDefault, localBranch].find((b) => b && remoteBranches.includes(b)) ??
      (remoteBranches.length === 1 ? remoteBranches[0] : undefined);
    if (!followed) {
      return stop(
        `The remote has several branches (${remoteBranches.join(', ')}) and no default branch. ` +
          'Set the default branch on the Git host, then link it again.',
      );
    }
    branch = followed;
    if (branch !== localBranch && git('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).ok) {
      return stop(`The remote uses branch ${branch}, but ${dir} is on ${localBranch} and already has another branch named ${branch}.`);
    }

    mine = readMemoryTree(dir, 'HEAD');
    theirs = readMemoryTree(dir, `${TRACKING}${branch}`);
    if (!mine || !theirs) return stop(`The files of ${mine ? 'the remote' : dir} could not be listed.`);
    if (theirs.notMemory) return stop('The remote is not a memory repository: it holds files but no memory entry.');
    const blocked = ignoredInTheWay(dir, theirs);
    if (!blocked) return stop('Could not check for ignored files.');
    if (blocked.length > 0) {
      return stop(`Ignored files in ${dir} would be overwritten: ${blocked.join(', ')}. Move them, then run again.`);
    }

    const base = git('merge-base', 'HEAD', `${TRACKING}${branch}`);
    if (!base.ok && base.code !== 1) return stop(`Could not compare the histories: ${firstLine(base.stderr)}`);
    const held = everHeldFiles(dir);
    if (held === null) return stop(`The history of ${dir} could not be read.`);
    if (base.ok) plan = { kind: 'rebase' };
    else if (theirs.entryCount > 0 && !held) plan = { kind: 'replace' };
    else plan = { kind: 'merge', hold: theirs.entryCount > 0 };

    if (plan.kind === 'merge') {
      const conflicts = conflictingFiles(mine, theirs);
      if (conflicts.length > 0) {
        return stop(
          `This folder and the remote hold different versions of the same file: ${conflicts.join(', ')}. ` +
            'Make them the same or rename one, then link again. Nothing was changed.',
        );
      }
    }
  }

  // From here on the root changes; the hold comes before the remote is recorded.
  const priorHold = readPushHoldBranch(dir);
  const joining = plan.kind === 'merge' && plan.hold;
  const undo = (error: string): RemoteAddResult => {
    if (git('symbolic-ref', '--quiet', '--short', 'HEAD').stdout.trim() !== localBranch) git('branch', '-m', localBranch);
    git('remote', 'remove', 'origin');
    if (priorHold !== null) writePushHold(dir, priorHold);
    else removePushHold(dir);
    return stop(error);
  };
  // An earlier hold keeps guarding its own branch, under the new name if this link renames it.
  if (joining || priorHold === localBranch) writePushHold(dir, branch);

  const add = git('remote', 'add', '--', 'origin', url);
  if (!add.ok) return undo(`git remote add failed: ${firstLine(add.stderr)}`);
  if (branch !== localBranch) {
    const rename = git('branch', '-m', branch);
    if (!rename.ok) return undo(`Could not switch to branch ${branch}: ${firstLine(rename.stderr)}`);
  }
  const remoteRef = `${TRACKING}${branch}`;
  if (plan.kind === 'replace') {
    // `checkout -B` moves the branch and, unlike `reset --hard`, refuses to overwrite an untracked file.
    const taken = git('checkout', '--quiet', '--no-track', '-B', branch, remoteRef);
    if (!taken.ok) return undo(`Could not take over the remote's history: ${firstLine(taken.stderr)}`);
  } else if (plan.kind === 'rebase' && !git('merge-base', '--is-ancestor', remoteRef, 'HEAD').ok) {
    const rebase = git('rebase', '--rebase-merges', remoteRef);
    if (!rebase.ok) {
      git('rebase', '--abort');
      return undo(`Your history and origin/${branch} conflict; merge them by hand, then link the remote again.`);
    }
  } else if (plan.kind === 'merge') {
    const merge = git(
      'merge', '--no-ff', '--allow-unrelated-histories', '--no-edit',
      '-m', `chore: join the personal root with origin/${branch}`, remoteRef,
    );
    if (!merge.ok) {
      git('merge', '--abort');
      return undo(`Could not join the remote's history: ${firstLine(merge.stderr || merge.stdout)}`);
    }
  }

  root.defaultBranch = branch;
  const space = config.spaces?.find((s) => s.isDefault || s.name === 'personal');
  if (space) space.defaultBranch = branch;
  git('config', `branch.${branch}.remote`, 'origin');
  git('config', `branch.${branch}.merge`, `refs/heads/${branch}`);

  if (plan.kind === 'replace') {
    clearPushFailure(homeDir);
    messages.push(`Linked the personal root to ${url} and took over its ${countEntries(theirs!.entryCount)} (branch ${branch}). Nothing was sent.`);
    return { ok: true, messages, errors: [] };
  }
  if (joining) {
    messages.push(
      `Joined two memories on this machine: ${countEntries(mine!.entryCount)} from ${dir} and ${countEntries(theirs!.entryCount)} from the remote.`,
    );
  }
  if (hasPushHold(dir)) {
    messages.push(
      `Linked the personal root to ${url}. Nothing was sent, and nothing is sent automatically. ` +
        "When you want to send it, run faber-memory push: it sends this folder's whole history, including deleted files.",
    );
    return { ok: true, messages, errors: [] };
  }
  if (plan.kind !== 'upload' && getAheadInfo(dir).ahead === 0) {
    clearPushFailure(homeDir);
    messages.push(`Linked the personal root to ${url}; it is in step with ${branch}.`);
    return { ok: true, messages, errors: [] };
  }

  const push = await gitAsync(['-C', dir, 'push', '-u', 'origin', `HEAD:refs/heads/${branch}`], undefined, PUSH_TIMEOUT_MS);
  if (!push.ok) {
    const reason = push.timedOut ? 'push timed out' : firstLine(push.stderr) || 'push failed';
    recordPushFailure(reason, homeDir);
    messages.push(`Linked origin, but the first push failed: ${reason}. Run faber-memory push later.`);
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
