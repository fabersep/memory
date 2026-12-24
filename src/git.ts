import { execFile, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Node's default (1 MB) would make a large file list look like a failed command. */
const GIT_MAX_BUFFER = 64 * 1024 * 1024;

export interface GitExecResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut?: boolean;
}

export function gitSync(args: string[], cwd?: string, input?: string): GitExecResult {
  try {
    const stdout = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      ...(input === undefined ? {} : { input }),
      maxBuffer: GIT_MAX_BUFFER,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return { ok: true, stdout, stderr: '', code: 0 };
  } catch (err: unknown) {
    const e = err as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      status?: number | null;
      message?: string;
    };
    return {
      ok: false,
      stdout: e.stdout ? String(e.stdout) : '',
      stderr: e.stderr ? String(e.stderr) : e.message || '',
      code: typeof e.status === 'number' ? e.status : 1,
    };
  }
}

export async function gitAsync(
  args: string[],
  cwd?: string,
  timeoutMs = 5000,
): Promise<GitExecResult> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: GIT_MAX_BUFFER,
      killSignal: 'SIGKILL',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return { ok: true, stdout, stderr, code: 0 };
  } catch (err: unknown) {
    const e = err as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      code?: number | string | null;
      killed?: boolean;
      signal?: string;
      message?: string;
    };
    const timedOut = Boolean(e.killed || e.signal === 'SIGKILL' || e.code === 'ETIMEDOUT');
    return {
      ok: false,
      stdout: e.stdout ? String(e.stdout) : '',
      stderr: e.stderr ? String(e.stderr) : e.message || '',
      code: typeof e.code === 'number' ? e.code : 1,
      timedOut,
    };
  }
}

export function isGitRepo(dir: string): boolean {
  if (!fs.existsSync(dir)) return false;
  const res = gitSync(['-C', dir, 'rev-parse', '--is-inside-work-tree']);
  return res.ok && res.stdout.trim() === 'true';
}

export function findGitRoot(startDir: string): string | null {
  if (!fs.existsSync(startDir)) return null;
  const res = gitSync(['-C', startDir, 'rev-parse', '--show-toplevel']);
  return res.ok ? res.stdout.trim() : null;
}

export function ensureGitIdentity(repoDir: string): void {
  const name = gitSync(['-C', repoDir, 'config', 'user.name']);
  if (!name.ok || !name.stdout.trim()) {
    gitSync(['-C', repoDir, 'config', 'user.name', 'Faber Memory']);
  }
  const email = gitSync(['-C', repoDir, 'config', 'user.email']);
  if (!email.ok || !email.stdout.trim()) {
    gitSync(['-C', repoDir, 'config', 'user.email', 'faber-memory@local']);
  }
}

export function gitInitSoloRepo(dir: string, defaultBranch = 'main'): void {
  fs.mkdirSync(dir, { recursive: true });
  if (!isGitRepo(dir)) {
    const init = gitSync(['init', '-b', defaultBranch, dir]);
    if (!init.ok) {
      // Fallback for older git versions without -b
      const fallback = gitSync(['init', dir]);
      if (!fallback.ok) {
        throw new Error(`git init failed: ${fallback.stderr}`);
      }
      gitSync(['-C', dir, 'checkout', '-b', defaultBranch]);
    }
  }
  ensureGitIdentity(dir);
  if (!getHeadSha(dir)) {
    const commit = gitSync([
      '-C',
      dir,
      'commit',
      '--allow-empty',
      '-m',
      'chore: initialize faber-memory repository',
    ]);
    if (!commit.ok) {
      throw new Error(`initial git commit failed: ${commit.stderr}`);
    }
  }
}

export function gitCloneTeamRepo(url: string, destDir: string): string {
  fs.mkdirSync(path.dirname(destDir), { recursive: true });
  const res = gitSync(['clone', '--', url, destDir]);
  if (!res.ok) {
    throw new Error(`git clone failed: ${res.stderr.trim()}`);
  }
  ensureGitIdentity(destDir);
  return getDefaultBranch(destDir);
}

export function getHeadSha(repoDir: string): string | null {
  if (!fs.existsSync(repoDir)) return null;
  const res = gitSync(['-C', repoDir, 'rev-parse', 'HEAD']);
  return res.ok ? res.stdout.trim() : null;
}

export function getDefaultBranch(repoDir: string): string {
  const sym = gitSync(['-C', repoDir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  if (sym.ok && sym.stdout.trim()) {
    return sym.stdout.trim().replace(/^origin\//, '');
  }
  const head = gitSync(['-C', repoDir, 'rev-parse', '--abbrev-ref', 'HEAD']);
  if (head.ok && head.stdout.trim() && head.stdout.trim() !== 'HEAD') {
    return head.stdout.trim();
  }
  return 'main';
}

export function hasRemote(repoDir: string, remote = 'origin'): boolean {
  const res = gitSync(['-C', repoDir, 'remote', 'get-url', remote]);
  return res.ok && Boolean(res.stdout.trim());
}

/**
 * 11 FR-12: a clone of a remote that held no commit yet has a remote but no HEAD commit and no
 * remote-tracking ref. That is a known state, not a damaged repository.
 */
export function isEmptyRemoteClone(repoDir: string): boolean {
  if (!fs.existsSync(repoDir) || !hasRemote(repoDir) || getHeadSha(repoDir)) return false;
  const refs = gitSync(['-C', repoDir, 'for-each-ref', '--count=1', 'refs/remotes']);
  return refs.ok && !refs.stdout.trim();
}

function remoteHeadsEmpty(res: { ok: boolean; stdout: string }): boolean {
  return res.ok && !res.stdout.trim();
}

export function getRemoteUrl(repoDir: string, remote = 'origin'): string | null {
  const res = gitSync(['-C', repoDir, 'remote', 'get-url', remote]);
  return res.ok ? res.stdout.trim() : null;
}

export function listHeadMarkdownFiles(repoDir: string, subPath = ''): string[] {
  const args = ['-C', repoDir, 'ls-tree', '-r', '--name-only', 'HEAD'];
  if (subPath) args.push('--', subPath);
  const res = gitSync(args);
  if (!res.ok) return [];
  return res.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && line.endsWith('.md'));
}

/**
 * Finds the committed file of entry `entryId` (id = file basename without `.md`, anywhere in the
 * tree, README excluded), preferring `<id>.md` at the root. Returns null when HEAD has no such file.
 */
export function findHeadEntryPath(repoDir: string, entryId: string): string | null {
  const wanted = `${entryId}.md`.toLowerCase();
  const matches = listHeadMarkdownFiles(repoDir).filter(
    (f) => path.posix.basename(f).toLowerCase() === wanted && wanted !== 'readme.md',
  );
  if (matches.length === 0) return null;
  return matches.find((f) => !f.includes('/')) || matches.sort()[0];
}

export function readHeadFile(repoDir: string, relPath: string): string | null {
  const posixPath = relPath.split(path.sep).join('/');
  const res = gitSync(['-C', repoDir, 'show', `HEAD:${posixPath}`]);
  return res.ok ? res.stdout : null;
}

export function getUncommittedFiles(repoDir: string, subPath = ''): string[] {
  const args = ['--no-optional-locks', '-C', repoDir, 'status', '--porcelain'];
  if (subPath) args.push('--', subPath);
  const res = gitSync(args);
  if (!res.ok) return [];
  return res.stdout
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => line.slice(3).trim());
}

export function isDirty(repoDir: string, subPath = ''): boolean {
  return getUncommittedFiles(repoDir, subPath).length > 0;
}

export function gitCommitFiles(repoDir: string, relPaths: string[], message: string): void {
  ensureGitIdentity(repoDir);
  const add = gitSync(['-C', repoDir, 'add', '--', ...relPaths]);
  if (!add.ok) {
    throw new Error(`git add failed: ${add.stderr.trim()}`);
  }
  const commit = gitSync(['-C', repoDir, 'commit', '-m', message]);
  if (!commit.ok) {
    throw new Error(`git commit failed: ${commit.stderr.trim()}`);
  }
}

const PULL_LOCK_NAME = 'faber-memory-pull.lock';
const PULL_META_LOCK_NAME = 'faber-memory-pull.lock.meta';
const PULL_LAST_NAME = 'faber-memory-pull.last';
const PULL_LOCK_POLL_MS = 25;
const MIN_STALE_LOCK_MS = 30_000;
const META_STALE_LOCK_MS = 5_000;
const META_LOCK_TIMEOUT_MS = 1_000;

/** Tracks lock directories currently held by in-flight async pulls in this process to prevent sync self-deadlock. */
const activeInProcessAsyncPullLocks = new Set<string>();

export interface GitPullResult {
  ok: boolean;
  error?: string;
  timedOut?: boolean;
  dirty?: boolean;
  /** True when another concurrent pull for the same repository completed while waiting for the lock. */
  skipped?: boolean;
}

export function resolveGitDir(repoDir: string): string | null {
  const res = gitSync(['-C', repoDir, 'rev-parse', '--git-dir']);
  if (!res.ok || !res.stdout.trim()) return null;
  return path.resolve(repoDir, res.stdout.trim());
}

function readLastPullToken(lastPullPath: string): number {
  try {
    const raw = fs.readFileSync(lastPullPath, 'utf8').trim();
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function recordLastPullToken(lastPullPath: string): void {
  try {
    const prev = readLastPullToken(lastPullPath);
    const next = Math.max(Date.now(), prev + 1);
    fs.writeFileSync(lastPullPath, `${next}\n`, 'utf8');
  } catch {
    // Advisory marker for coalescing; never fail a completed pull on it.
  }
}

function readLockOwner(lockDir: string): string | null {
  try {
    return fs.readFileSync(path.join(lockDir, 'owner'), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

function withPullMetaLock<T>(gitDir: string, fn: () => T, fallback: T): T {
  const metaDir = path.join(gitDir, PULL_META_LOCK_NAME);
  const deadline = Date.now() + META_LOCK_TIMEOUT_MS;
  let acquired = false;
  while (!acquired) {
    try {
      fs.mkdirSync(metaDir);
      acquired = true;
      break;
    } catch (err: unknown) {
      const code =
        err instanceof Error && 'code' in err ? (err as NodeJS.ErrnoException).code : undefined;
      if (code !== 'EEXIST') return fallback;
      try {
        const mStat = fs.statSync(metaDir);
        if (Date.now() - mStat.mtimeMs > META_STALE_LOCK_MS) {
          fs.rmSync(metaDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() >= deadline) return fallback;
      sleepSyncMs(5);
    }
  }
  try {
    return fn();
  } finally {
    try {
      fs.rmSync(metaDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup.
    }
  }
}

function releasePullLock(gitDir: string, lockDir: string, ownerToken: string): void {
  withPullMetaLock(
    gitDir,
    () => {
      try {
        if (readLockOwner(lockDir) !== ownerToken) return;
        fs.rmSync(lockDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup of lock directory.
      }
    },
    undefined,
  );
}

/**
 * Reclaims a stale pull lock safely without deleting a fresh lock acquired by another process.
 * Shares `PULL_META_LOCK_NAME` with `releasePullLock` so neither the original owner nor another
 * waiter can remove and recreate `lockDir` between stale verification and removal.
 */
function tryReclaimStalePullLock(gitDir: string, lockDir: string, staleMs: number): boolean {
  let firstStat: fs.Stats;
  try {
    firstStat = fs.statSync(lockDir);
  } catch {
    return true;
  }
  if (Date.now() - firstStat.mtimeMs <= staleMs) return false;
  const observedOwner = readLockOwner(lockDir);

  return withPullMetaLock(
    gitDir,
    () => {
      try {
        const currentStat = fs.statSync(lockDir);
        if (Date.now() - currentStat.mtimeMs <= staleMs) return false;
        if (currentStat.ino !== firstStat.ino) return false;
        if (readLockOwner(lockDir) !== observedOwner) return false;
        fs.rmSync(lockDir, { recursive: true, force: true });
        return true;
      } catch {
        return true;
      }
    },
    false,
  );
}

function sleepAsync(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sleepSyncMs(ms: number): void {
  const buf = new SharedArrayBuffer(4);
  const arr = new Int32Array(buf);
  Atomics.wait(arr, 0, 0, Math.max(1, ms));
}

export async function gitPullFfOnly(
  repoDir: string,
  timeoutMs = 5000,
  options: { coalesce?: boolean } = {},
): Promise<GitPullResult> {
  if (!hasRemote(repoDir)) {
    if (isDirty(repoDir)) {
      return {
        ok: false,
        dirty: true,
        error: `Serving clone at ${repoDir} has uncommitted local edits; refusing git pull --ff-only.`,
      };
    }
    return { ok: true };
  }

  const gitDir = resolveGitDir(repoDir);
  if (!gitDir) {
    return { ok: false, error: `Not a git repository: ${repoDir}` };
  }

  // 11 FR-12: while the remote is still empty there is nothing to pull and nothing to warn about.
  if (isEmptyRemoteClone(repoDir)) {
    const heads = await gitAsync(['-C', repoDir, 'ls-remote', '--heads', 'origin'], undefined, timeoutMs);
    if (remoteHeadsEmpty(heads)) return { ok: true };
    // An unreachable remote already used the time limit; a pull would wait for it a second time.
    if (heads.timedOut) return { ok: false, timedOut: true, error: `git pull --ff-only timed out after ${timeoutMs}ms` };
  }

  const lockDir = path.join(gitDir, PULL_LOCK_NAME);
  const lastPullPath = path.join(gitDir, PULL_LAST_NAME);
  const coalesce = Boolean(options.coalesce);
  const initialToken = coalesce ? readLastPullToken(lastPullPath) : 0;
  const deadline = Date.now() + timeoutMs;
  const staleMs = Math.max(MIN_STALE_LOCK_MS, timeoutMs + 5000);
  const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;

  let acquired = false;
  let waitedForLock = false;

  while (!acquired) {
    if (coalesce && waitedForLock && readLastPullToken(lastPullPath) > initialToken) {
      return { ok: true, skipped: true };
    }
    try {
      fs.mkdirSync(lockDir);
      fs.writeFileSync(path.join(lockDir, 'owner'), `${ownerToken}\n`, 'utf8');
      activeInProcessAsyncPullLocks.add(lockDir);
      acquired = true;
      break;
    } catch (err: unknown) {
      const code =
        err instanceof Error && 'code' in err ? (err as NodeJS.ErrnoException).code : undefined;
      if (code !== 'EEXIST') {
        return {
          ok: false,
          error: `Could not acquire pull lock at ${lockDir}: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
      waitedForLock = true;
      if (tryReclaimStalePullLock(gitDir, lockDir, staleMs)) {
        continue;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        if (coalesce && readLastPullToken(lastPullPath) > initialToken) {
          return { ok: true, skipped: true };
        }
        return { ok: false, timedOut: true, error: `git pull --ff-only timed out after ${timeoutMs}ms` };
      }
      await sleepAsync(Math.min(PULL_LOCK_POLL_MS, remaining));
    }
  }

  try {
    if (coalesce && waitedForLock && readLastPullToken(lastPullPath) > initialToken) {
      return { ok: true, skipped: true };
    }
    if (isDirty(repoDir)) {
      return {
        ok: false,
        dirty: true,
        error: `Serving clone at ${repoDir} has uncommitted local edits; refusing git pull --ff-only.`,
      };
    }
    const remainingMs = Math.max(1, deadline - Date.now());
    const res = await gitAsync(['-C', repoDir, 'pull', '--ff-only'], undefined, remainingMs);
    if (res.ok) {
      recordLastPullToken(lastPullPath);
      return { ok: true };
    }
    if (res.timedOut) {
      return { ok: false, timedOut: true, error: `git pull --ff-only timed out after ${timeoutMs}ms` };
    }
    return { ok: false, error: res.stderr.trim() || 'git pull --ff-only failed' };
  } finally {
    activeInProcessAsyncPullLocks.delete(lockDir);
    releasePullLock(gitDir, lockDir, ownerToken);
  }
}

function withPullLockSync<T>(
  repoDir: string,
  timeoutMs: number,
  fn: (lastPullPath: string) => T,
  onLockFailure: (err: GitPullResult) => T,
): T {
  const gitDir = resolveGitDir(repoDir);
  if (!gitDir) {
    return onLockFailure({ ok: false, error: `Not a git repository: ${repoDir}` });
  }

  const lockDir = path.join(gitDir, PULL_LOCK_NAME);
  const lastPullPath = path.join(gitDir, PULL_LAST_NAME);
  const deadline = Date.now() + timeoutMs;
  const staleMs = Math.max(MIN_STALE_LOCK_MS, timeoutMs + 5000);
  const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;

  let acquired = false;
  while (!acquired) {
    if (activeInProcessAsyncPullLocks.has(lockDir)) {
      return onLockFailure({
        ok: false,
        error: 'pull lock is held by an in-progress async pull in this process',
      });
    }
    try {
      fs.mkdirSync(lockDir);
      fs.writeFileSync(path.join(lockDir, 'owner'), `${ownerToken}\n`, 'utf8');
      acquired = true;
      break;
    } catch (err: unknown) {
      const code =
        err instanceof Error && 'code' in err ? (err as NodeJS.ErrnoException).code : undefined;
      if (code !== 'EEXIST') {
        return onLockFailure({
          ok: false,
          error: `Could not acquire pull lock at ${lockDir}: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
      if (activeInProcessAsyncPullLocks.has(lockDir)) {
        return onLockFailure({
          ok: false,
          error: 'pull lock is held by an in-progress async pull in this process',
        });
      }
      if (tryReclaimStalePullLock(gitDir, lockDir, staleMs)) {
        continue;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return onLockFailure({
          ok: false,
          timedOut: true,
          error: `git pull --ff-only timed out after ${timeoutMs}ms`,
        });
      }
      sleepSyncMs(Math.min(PULL_LOCK_POLL_MS, remaining));
    }
  }

  try {
    return fn(lastPullPath);
  } finally {
    releasePullLock(gitDir, lockDir, ownerToken);
  }
}

/**
 * Synchronous companion to `gitPullFfOnly` sharing the same per-repository pull lock.
 * Used by synchronous write paths (e.g. `move.ts`) so they never race with concurrent sync pulls.
 */
export function gitPullFfOnlySync(repoDir: string, timeoutMs = 5000): GitPullResult {
  if (!hasRemote(repoDir)) {
    if (isDirty(repoDir)) {
      return {
        ok: false,
        dirty: true,
        error: `Serving clone at ${repoDir} has uncommitted local edits; refusing git pull --ff-only.`,
      };
    }
    return { ok: true };
  }

  if (isEmptyRemoteClone(repoDir)) {
    const heads = gitSync(['-C', repoDir, 'ls-remote', '--heads', 'origin']);
    if (remoteHeadsEmpty(heads)) return { ok: true };
  }

  return withPullLockSync<GitPullResult>(
    repoDir,
    timeoutMs,
    (lastPullPath) => {
      if (isDirty(repoDir)) {
        return {
          ok: false,
          dirty: true,
          error: `Serving clone at ${repoDir} has uncommitted local edits; refusing git pull --ff-only.`,
        };
      }
      const res = gitSync(['-C', repoDir, 'pull', '--ff-only']);
      if (res.ok) {
        recordLastPullToken(lastPullPath);
        return { ok: true };
      }
      return { ok: false, error: res.stderr.trim() || 'git pull --ff-only failed' };
    },
    (err) => err,
  );
}

export function createThrowawayWorktree(repoDir: string, defaultBranch: string): string {
  // Fetch latest remote refs if available (best effort), serialized with the pull lock so FETCH_HEAD never races.
  if (hasRemote(repoDir)) {
    withPullLockSync(
      repoDir,
      5000,
      () => {
        gitSync(['-C', repoDir, 'fetch', 'origin', defaultBranch]);
      },
      () => {
        // Best-effort fetch; if lock acquisition fails, fall back to existing local/remote refs.
      },
    );
  }
  const tmpDir = path.join(
    os.tmpdir(),
    `faber-mem-wt-${process.pid}-${crypto.randomBytes(4).toString('hex')}`,
  );
  const baseRef = gitSync(['-C', repoDir, 'rev-parse', '--verify', `origin/${defaultBranch}`]).ok
    ? `origin/${defaultBranch}`
    : defaultBranch;
  const add = gitSync(['-C', repoDir, 'worktree', 'add', '--detach', tmpDir, baseRef]);
  if (!add.ok) {
    throw new Error(`git worktree add failed: ${add.stderr.trim()}`);
  }
  ensureGitIdentity(tmpDir);
  return tmpDir;
}

export function removeThrowawayWorktree(repoDir: string, worktreeDir: string): void {
  gitSync(['-C', repoDir, 'worktree', 'remove', '--force', worktreeDir]);
  if (fs.existsSync(worktreeDir)) {
    fs.rmSync(worktreeDir, { recursive: true, force: true });
  }
  gitSync(['-C', repoDir, 'worktree', 'prune']);
}

export function isBranchProtectionRejection(stderr: string): boolean {
  const lower = stderr.toLowerCase();
  return (
    lower.includes('protected branch') ||
    lower.includes('branch protection') ||
    lower.includes('pre-receive hook declined') ||
    lower.includes('gh006') ||
    lower.includes('cannot push directly') ||
    lower.includes('direct push')
  );
}

export function tryBuildCompareUrl(
  remoteUrl: string | null,
  defaultBranch: string,
  branchName: string,
): string | null {
  if (!remoteUrl) return null;
  let webUrl = remoteUrl.trim();
  if (/^(file:\/\/|\/|\.\.?\/|git:\/\/)/i.test(webUrl)) return null;

  const sshMatch = webUrl.match(/^(?:ssh:\/\/)?(?:[^@\s/]+@)?([^:\s/]+)[:/](.+?)(?:\.git)?\/?$/);
  if (sshMatch && !webUrl.startsWith('http://') && !webUrl.startsWith('https://')) {
    const host = sshMatch[1].toLowerCase();
    const repo = sshMatch[2].replace(/^\/+/, '');
    if (
      host.includes('github') ||
      host.includes('gitlab') ||
      host.includes('bitbucket') ||
      host.includes('codeberg') ||
      host.includes('gitea') ||
      host.includes('dev.azure.com')
    ) {
      webUrl = `https://${host}/${repo}`;
    } else {
      return null;
    }
  } else if (webUrl.startsWith('http://') || webUrl.startsWith('https://')) {
    try {
      const parsed = new URL(webUrl);
      const host = parsed.hostname.toLowerCase();
      parsed.username = '';
      parsed.password = '';
      webUrl = parsed.toString().replace(/\.git\/?$/, '').replace(/\/$/, '');
      if (
        !host.includes('github') &&
        !host.includes('gitlab') &&
        !host.includes('bitbucket') &&
        !host.includes('codeberg') &&
        !host.includes('gitea') &&
        !host.includes('dev.azure.com')
      ) {
        return null;
      }
    } catch {
      return null;
    }
  } else {
    return null;
  }

  if (webUrl.includes('gitlab')) {
    return `${webUrl}/-/merge_requests/new?merge_request[source_branch]=${encodeURIComponent(branchName)}&merge_request[target_branch]=${encodeURIComponent(defaultBranch)}`;
  }
  if (webUrl.includes('bitbucket')) {
    return `${webUrl}/pull-requests/new?source=${encodeURIComponent(branchName)}&dest=${encodeURIComponent(defaultBranch)}`;
  }
  if (webUrl.includes('dev.azure.com')) {
    return `${webUrl}/pullrequestcreate?sourceRef=${encodeURIComponent(branchName)}&targetRef=${encodeURIComponent(defaultBranch)}`;
  }
  return `${webUrl}/compare/${encodeURIComponent(defaultBranch)}...${encodeURIComponent(branchName)}?expand=1`;
}

export function buildCompareUrl(
  remoteUrl: string | null,
  defaultBranch: string,
  branchName: string,
): string {
  const url = tryBuildCompareUrl(remoteUrl, defaultBranch, branchName);
  if (url) return url;
  if (!remoteUrl) {
    return `branch:${branchName} (open a pull request against ${defaultBranch})`;
  }
  return `${remoteUrl} (branch: ${branchName}, base: ${defaultBranch})`;
}
