import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { refreshInlineIndexBlocksForProjects } from './engine-blocks.js';
import { BM25Index } from './bm25.js';
import { compileGlobalL0, estimateTokens, getStartupState } from './compiler.js';
import { getCompiledL0Path, getHomeDir, loadConfig } from './config.js';
import { getActiveDirectSaves, undoDirectSave } from './direct-save.js';
import { runDoctor } from './doctor.js';
import { serializeEntryMarkdown } from './frontmatter.js';
import { getRemoteUrl, gitCommitFiles, gitSync } from './git.js';
import { scanHygiene } from './hygiene.js';
import {
  getAheadInfo,
  isAutoPushOn,
  getUnpushedReminder,
  isReadOnlyRoot,
  pullRebaseBeforeCommit,
  pushPersonalRoot,
  READ_ONLY_MESSAGE,
} from './personal-remote.js';
import {
  approveProposalsBatch,
  approveTreeProposal,
  CACHE_GUIDANCE_NOTE,
  findProposalById,
  listAllProposals,
  reconcileAwaitingCommitProposals,
  rejectProposal,
  resolveProposalSpace,
  rejectTreeProposal,
  retargetProposal,
  saveProposal,
} from './proposals.js';
import { applyModelSettings, getModelSettings, listClientModels, parseJobModelInput, testModel } from './model-settings.js';
import {
  AnalysisJob,
  checkProposals,
  loadAnalysis,
  loadReviewContext,
  planAnalysis,
  currentItem,
} from './proposal-analysis.js';
import {
  CATEGORY_ID_PREFIX,
  entriesToTreeItems,
  estimateTreeTokens,
  findTreeProposalById,
  findTreeProposalForSpace,
  formatTreeDiff,
  getActiveListedEntries,
  getSpaceTreeStatus,
  getTreeLimitsFromConfig,
  loadSpaceTreeFromHead,
  makeMemoryHygieneChecker,
  makeMemoryItemLineRenderer,
  resolveTreeClient,
  runTreeBuild,
  runTreeUpdate,
  saveTreeProposal,
} from './tree.js';
import {
  refreshFingerprints,
  renderTreeSection,
  SUMMARY_TREE_FORMAT_VERSION,
  SummaryTree,
  validateTree,
} from './summary-tree/index.js';
import { commitEntryToSpace, removeEntryFromSpace, startMove } from './move.js';
import {
  refreshAllRememberedProjectIndexes,
  syncProjectIndexFilesForFolder,
} from './project-index.js';
import {
  addSpace,
  findSpaceByName,
  getSpaceDisplayName,
  getSpaces,
  isDefaultSpace,
  removeSpace,
  setSpaceEverywhere,
  setSpaceSubmitMode,
  stripRemoteCredentials,
} from './spaces.js';
import { computeStats } from './stats.js';
import { LoadedAllScopes, loadAllScopes, loadSpaceFromHead, resolveProjectRoot } from './store.js';
import { saveConfig } from './config.js';
import {
  EntryStatus,
  EntryType,
  L0Mode,
  MemoryEntry,
  Proposal,
  Scope,
  SearchResultItem,
  UserConfig,
  VALID_L0_MODES,
  VALID_STATUSES,
  VALID_TYPES,
} from './types.js';
import { getPackageVersion } from './version.js';
import { getWebClientJs, getWebCss, getWebFaviconSvg, getWebIndexHtml } from './web-assets.js';

export const DEFAULT_IDLE_TIMEOUT_MINUTES = 15;
export const SESSION_COOKIE_NAME = 'faber_session';
export const WEB_CSP_HEADER =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;
const READ_ONLY_WEB_MESSAGE = 'Read-only mode: mutations are disabled.';

export type InitialWebView = 'auto' | 'review' | 'browse' | 'health';

export interface WebServerOptions {
  homeDir?: string;
  cwd?: string;
  port?: number;
  idleTimeoutMinutes?: number;
  /** Test-only millisecond override for fast idle-timeout verification. */
  idleTimeoutMsOverride?: number;
  readOnly?: boolean;
  initialView?: InitialWebView;
}

export interface RunningWebServer {
  port: number;
  host: '127.0.0.1';
  token: string;
  baseUrl: string;
  authUrl: string;
  readOnly: boolean;
  idleTimeoutMs: number;
  close: () => Promise<void>;
  waitForClose: Promise<'stop' | 'idle' | 'signal' | 'close'>;
}

export function validatePortArg(
  raw: unknown,
): { ok: true; port: number } | { ok: false; error: string } {
  if (raw === undefined || raw === false) {
    return { ok: true, port: 0 };
  }
  if (raw === true || typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
    return { ok: false, error: `--port must be an integer between 0 and 65535 (got "${String(raw)}").` };
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    return { ok: false, error: `--port must be an integer between 0 and 65535 (got ${parsed}).` };
  }
  return { ok: true, port: parsed };
}

export function validateIdleTimeoutArg(
  raw: unknown,
): { ok: true; minutes: number } | { ok: false; error: string } {
  if (raw === undefined || raw === false) {
    return { ok: true, minutes: DEFAULT_IDLE_TIMEOUT_MINUTES };
  }
  if (raw === true || typeof raw !== 'string' || !/^\d+(\.\d+)?$/.test(raw.trim())) {
    return {
      ok: false,
      error: `--idle-timeout must be a non-negative number of minutes (got "${String(raw)}").`,
    };
  }
  const parsed = Number.parseFloat(raw.trim());
  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      ok: false,
      error: `--idle-timeout must be a non-negative number of minutes (got ${parsed}).`,
    };
  }
  return { ok: true, minutes: parsed };
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders,
  });
  res.end(body);
}

function sendHtml(
  res: http.ServerResponse,
  statusCode: number,
  html: string,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': WEB_CSP_HEADER,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders,
  });
  res.end(html);
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        reject(new Error('Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('JSON request body must be an object.'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON request body.'));
      }
    });
    req.on('error', reject);
  });
}

function isValidScope(s: string): s is Scope {
  return s === 'team' || s === 'personal' || s === 'project';
}

function isValidType(s: string): s is EntryType {
  return (VALID_TYPES as readonly string[]).includes(s);
}

function isValidStatus(s: string): s is EntryStatus {
  return (VALID_STATUSES as readonly string[]).includes(s);
}

/**
 * 11 FR-15: finds the entry a web request names. With a space name the entry is read from that
 * space even when it is not active in the server's folder; without one, from the active scopes.
 */
function findRequestedEntry(
  config: UserConfig,
  cwd: string | undefined,
  scope: Scope,
  id: string,
  spaceName: string,
): { entry: MemoryEntry | undefined; loaded: LoadedAllScopes } {
  const loaded = loadAllScopes(config, resolveProjectRoot(undefined, cwd));
  if (spaceName && scope !== 'project') {
    const sp = findSpaceByName(config, spaceName);
    const entry = sp ? loadSpaceFromHead(sp).entries.find((e) => e.id === id) : undefined;
    return { entry, loaded };
  }
  return { entry: loaded.allEntries.find((e) => e.scope === scope && e.id === id), loaded };
}

/** 04 FR-08: lower-cases and drops accents so "turk" finds "Türkçe" and "Turkish". */
export function foldForPartialSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0131/g, 'i');
}

/**
 * 04 FR-08: entries in which every query word (two letters or more) appears inside the id,
 * summary, tags, aliases or body, also as part of a longer word. Used after BM25 in the web UI.
 */
export function partialMatchEntries(entries: MemoryEntry[], query: string): MemoryEntry[] {
  const words = foldForPartialSearch(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2);
  if (words.length === 0) return [];
  const hits: { e: MemoryEntry; inHead: boolean }[] = [];
  for (const e of entries) {
    const head = foldForPartialSearch([e.id, e.summary, (e.tags || []).join(' '), (e.aliases || []).join(' ')].join(' '));
    const all = head + ' ' + foldForPartialSearch(e.body || '');
    if (words.every((w) => all.includes(w))) {
      hits.push({ e, inHead: words.every((w) => head.includes(w)) });
    }
  }
  hits.sort((a, b) => (a.inHead !== b.inHead ? (a.inHead ? -1 : 1) : a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0));
  return hits.map((h) => h.e);
}

function isValidL0Mode(s: string): s is L0Mode {
  return (VALID_L0_MODES as readonly string[]).includes(s);
}

export function openBrowserBestEffort(url: string): boolean {
  try {
    let cmd: string;
    let args: string[];
    if (process.platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else if (process.platform === 'win32') {
      cmd = 'cmd';
      args = ['/c', 'start', '', url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {
      // Non-fatal: URL is still printed to stdout
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export async function startWebServer(options: WebServerOptions = {}): Promise<RunningWebServer> {
  const homeDir = options.homeDir || getHomeDir();
  const cwd = options.cwd || process.cwd();
  const requestedPort = options.port ?? 0;
  const initialView: InitialWebView = options.initialView ?? 'auto';
  const idleTimeoutMs =
    options.idleTimeoutMsOverride !== undefined
      ? options.idleTimeoutMsOverride
      : Math.round((options.idleTimeoutMinutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES) * 60 * 1000);

  const token = crypto.randomBytes(32).toString('hex');
  const initialConfig = loadConfig(homeDir);
  const effectiveReadOnly = (): { readOnly: boolean; reason: string } => {
    if (options.readOnly) {
      return { readOnly: true, reason: READ_ONLY_WEB_MESSAGE };
    }
    const cfg = loadConfig(homeDir);
    if (isReadOnlyRoot(cfg.roots.personal)) {
      return { readOnly: true, reason: READ_ONLY_MESSAGE };
    }
    return { readOnly: false, reason: '' };
  };

  let boundPort = requestedPort;
  let idleTimer: NodeJS.Timeout | undefined;
  let closed = false;
  let resolveClose!: (reason: 'stop' | 'idle' | 'signal' | 'close') => void;
  const waitForClose = new Promise<'stop' | 'idle' | 'signal' | 'close'>((resolve) => {
    resolveClose = resolve;
  });

  const analysisJob = new AnalysisJob();
  const stopModelCalls = new AbortController();

  const clearIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = undefined;
    }
  };

  const closeWithReason = (reason: 'stop' | 'idle' | 'signal' | 'close'): Promise<void> => {
    if (closed) return Promise.resolve();
    closed = true;
    clearIdleTimer();
    analysisJob.stop();
    stopModelCalls.abort();
    return new Promise<void>((resolve) => {
      server.close(() => {
        resolveClose(reason);
        resolve();
      });
      // Destroy idle keep-alive sockets so server.close() finishes promptly
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });
  };

  const resetIdleTimer = () => {
    clearIdleTimer();
    if (idleTimeoutMs > 0 && !closed) {
      idleTimer = setTimeout(() => {
        void closeWithReason('idle');
      }, idleTimeoutMs);
      idleTimer.unref();
    }
  };

  const server = http.createServer(async (req, res) => {
    resetIdleTimer();

    const expectedHost = `127.0.0.1:${boundPort}`;
    const hostHeader = req.headers.host;
    if (hostHeader !== expectedHost) {
      sendJson(res, 403, { error: 'Forbidden: invalid Host header.' });
      return;
    }

    const method = (req.method || 'GET').toUpperCase();
    let url: URL;
    try {
      url = new URL(req.url || '/', `http://${expectedHost}`);
    } catch {
      sendJson(res, 400, { error: 'Invalid request URL.' });
      return;
    }
    const pathname = url.pathname;

    // 1. One-time token exchange -> HttpOnly SameSite=Strict cookie + 302 redirect to /
    if (pathname === '/auth' && method === 'GET') {
      const provided = url.searchParams.get('token') || '';
      if (!provided || !constantTimeEqual(provided, token)) {
        sendHtml(res, 401, '<!DOCTYPE html><title>Unauthorized</title><p>401 Unauthorized</p>');
        return;
      }
      res.writeHead(302, {
        Location: '/',
        'Set-Cookie': `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      });
      res.end();
      return;
    }

    // 2. Require valid session cookie for all other routes
    const cookies = parseCookies(req.headers.cookie);
    const sessionCookie = cookies[SESSION_COOKIE_NAME] || '';
    if (!sessionCookie || !constantTimeEqual(sessionCookie, token)) {
      if (pathname.startsWith('/api/')) {
        sendJson(res, 401, { error: 'Unauthorized: missing or invalid session.' });
      } else {
        sendHtml(res, 401, '<!DOCTYPE html><title>Unauthorized</title><p>401 Unauthorized</p>');
      }
      return;
    }

    // 3. CSRF guard on all POST requests
    if (method === 'POST') {
      const expectedOrigin = `http://${expectedHost}`;
      const origin = req.headers.origin;
      const customHeader = req.headers['x-faber-request'];
      if (origin !== expectedOrigin || customHeader !== '1') {
        sendJson(res, 403, { error: 'Forbidden: CSRF check failed.' });
        return;
      }
    }

    try {
      // Static local UI assets
      if (method === 'GET' && pathname === '/') {
        sendHtml(res, 200, getWebIndexHtml());
        return;
      }
      if (method === 'GET' && pathname === '/assets/favicon.svg') {
        res.writeHead(200, {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(getWebFaviconSvg());
        return;
      }
      if (method === 'GET' && pathname === '/assets/app.css') {
        res.writeHead(200, {
          'Content-Type': 'text/css; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(getWebCss());
        return;
      }
      if (method === 'GET' && pathname === '/assets/app.js') {
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(getWebClientJs());
        return;
      }

      // Stop server (allowed in read-only mode too)
      if (method === 'POST' && pathname === '/api/server/stop') {
        sendJson(res, 200, { ok: true, message: 'Server shutting down.' });
        setImmediate(() => {
          void closeWithReason('stop');
        });
        return;
      }

      // GET /api/proposals
      if (method === 'GET' && pathname === '/api/proposals') {
        const config = loadConfig(homeDir);
        const all = reconcileAwaitingCommitProposals(homeDir);
        const reviewable = all.filter((p) => p.status !== 'awaiting_commit');
        const awaitingCommit = all.filter((p) => p.status === 'awaiting_commit');
        const loaded = loadAllScopes(config, resolveProjectRoot(undefined, cwd));
        const entryMap = new Map<string, MemoryEntry>();
        for (const e of loaded.allEntries) {
          entryMap.set(`${e.scope}:${e.id}`, e);
        }
        const checks = checkProposals(config, reviewable, loadReviewContext(config, reviewable));
        const analysis = loadAnalysis(homeDir);
        const labels = new Map(analysis?.items.map((i) => [i.id, i]));
        const enriched = reviewable.map((p) => {
          const item = labels.get(p.id);
          const freshItem = item ? currentItem(item, p) : null;
          const marks = checks.get(p.id) || [];
          const targetId = p.targetId || (p.action !== 'create' ? p.entryId : undefined);
          const current = targetId ? entryMap.get(`${p.scope}:${targetId}`) : undefined;
          return {
            ...p,
            // Where approving saves it; older proposals do not name their space.
            space: resolveProposalSpace(config, p)?.name,
            checks: marks,
            analysis: freshItem,
            projectName: p.projectRootPath ? path.basename(p.projectRootPath) : undefined,
            currentEntry: current
              ? {
                  id: current.id,
                  scope: current.scope,
                  type: current.type,
                  summary: current.summary,
                  tags: current.tags,
                  l0: current.l0,
                  body: current.body,
                }
              : null,
          };
        });
        sendJson(res, 200, { proposals: enriched, awaitingCommit });
        return;
      }

      // GET /api/analysis (18 FR-02): job state, what a run would send, and the last result's facts
      if (method === 'GET' && pathname === '/api/analysis') {
        const job = analysisJob.getState();
        const last = loadAnalysis(homeDir);
        const reviewable = listAllProposals(homeDir).filter((p) => p.status !== 'awaiting_commit');
        sendJson(res, 200, {
          job,
          // While one runs the page only polls the state; the plan is not needed then.
          plan: job.status === 'running' ? null : planAnalysis(loadConfig(homeDir), reviewable),
          last: last
            ? { finishedAt: last.finishedAt, client: last.client, model: last.model || null, warnings: last.warnings }
            : null,
        });
        return;
      }

      // POST /api/analysis/start and /api/analysis/stop (18 FR-02)
      if (method === 'POST' && (pathname === '/api/analysis/start' || pathname === '/api/analysis/stop')) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        if (pathname === '/api/analysis/stop') {
          analysisJob.stop();
          sendJson(res, 200, { ok: true });
          return;
        }
        const config = loadConfig(homeDir);
        const reviewable = listAllProposals(homeDir).filter((p) => p.status !== 'awaiting_commit');
        const plan = planAnalysis(config, reviewable);
        if (!plan.ready) {
          sendJson(res, 400, { error: plan.problem });
          return;
        }
        if (!analysisJob.start(config, reviewable, homeDir)) {
          sendJson(res, 409, { error: 'An analysis is already running.' });
          return;
        }
        sendJson(res, 202, { ok: true, job: analysisJob.getState() });
        return;
      }

      // GET /api/settings (18 FR-05)
      if (method === 'GET' && pathname === '/api/settings') {
        sendJson(res, 200, getModelSettings(loadConfig(homeDir)));
        return;
      }

      // GET /api/settings/models?client=<name> (18 FR-05)
      if (method === 'GET' && pathname === '/api/settings/models') {
        const name = url.searchParams.get('client') || '';
        sendJson(res, 200, await listClientModels(loadConfig(homeDir), name, { signal: stopModelCalls.signal }));
        return;
      }

      // POST /api/settings and /api/settings/test (18 FR-05)
      if (method === 'POST' && (pathname === '/api/settings' || pathname === '/api/settings/test')) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const body = await readJsonBody(req);
        const config = loadConfig(homeDir);
        if (pathname === '/api/settings/test') {
          sendJson(res, 200, await testModel(config, parseJobModelInput(body), { signal: stopModelCalls.signal }));
          return;
        }
        const errors = applyModelSettings(config, body);
        if (errors.length > 0) {
          sendJson(res, 400, { error: errors.join(' ') });
          return;
        }
        saveConfig(config, homeDir);
        sendJson(res, 200, { ok: true, settings: getModelSettings(config) });
        return;
      }

      // POST /api/proposals/:id/edit
      const editMatch = pathname.match(/^\/api\/proposals\/([^/]+)\/edit$/);
      if (method === 'POST' && editMatch) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const id = decodeURIComponent(editMatch[1]);
        const proposal = findProposalById(id, homeDir);
        if (!proposal) {
          sendJson(res, 404, { error: `Proposal "${id}" not found.` });
          return;
        }
        const body = await readJsonBody(req);
        const nextSummary =
          typeof body.summary === 'string' ? body.summary.trim() : proposal.summary;
        const nextType =
          typeof body.type === 'string' && isValidType(body.type) ? body.type : proposal.type;
        const nextL0 =
          typeof body.l0 === 'string' && isValidL0Mode(body.l0) ? body.l0 : proposal.l0 || 'line';
        const nextBody = typeof body.body === 'string' ? body.body : proposal.body;
        const nextTags = Array.isArray(body.tags)
          ? body.tags.map((t) => String(t).trim()).filter(Boolean)
          : proposal.tags;

        if (!nextSummary) {
          sendJson(res, 400, { error: 'Summary must not be empty.' });
          return;
        }
        if (!nextBody.trim()) {
          sendJson(res, 400, { error: 'Body must not be empty.' });
          return;
        }

        const hygieneFindings = [
          ...scanHygiene(nextSummary),
          ...scanHygiene(nextBody),
        ];
        if (hygieneFindings.length > 0) {
          sendJson(res, 400, {
            error: 'Hygiene scan blocked saving this proposal.',
            findings: hygieneFindings,
          });
          return;
        }

        const updated: Proposal = {
          ...proposal,
          summary: nextSummary,
          type: nextType,
          l0: nextL0,
          tags: nextTags,
          body: nextBody,
        };
        saveProposal(updated, homeDir);
        sendJson(res, 200, { ok: true, proposal: updated });
        return;
      }

      // POST /api/proposals/:id/delete
      const deleteProposalMatch = pathname.match(/^\/api\/proposals\/([^/]+)\/delete$/);
      if (method === 'POST' && deleteProposalMatch) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const id = decodeURIComponent(deleteProposalMatch[1]);
        const pending = reconcileAwaitingCommitProposals(homeDir).find((p) => p.id === id);
        // An approved project proposal that waits for its commit is no longer in the queue.
        if (!pending || pending.status === 'awaiting_commit') {
          sendJson(res, 404, { error: `Proposal "${id}" not found.` });
          return;
        }
        rejectProposal(id, homeDir);
        sendJson(res, 200, { ok: true });
        return;
      }

      // POST /api/review/commit
      if (method === 'POST' && pathname === '/api/review/commit') {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const body = await readJsonBody(req);
        const decisions =
          body.decisions && typeof body.decisions === 'object' && !Array.isArray(body.decisions)
            ? (body.decisions as Record<string, string>)
            : {};

        const config = loadConfig(homeDir);
        const currentProposals = reconcileAwaitingCommitProposals(homeDir).filter(
          (p) => p.status !== 'awaiting_commit',
        );
        const toApprove: Proposal[] = [];
        const toReject: Proposal[] = [];
        let skippedCount = 0;

        for (const p of currentProposals) {
          const decision = decisions[p.id] || 'skip';
          if (decision === 'approve') toApprove.push(p);
          else if (decision === 'reject') toReject.push(p);
          else skippedCount++;
        }

        const messages: string[] = [];
        const errors: string[] = [];
        let ok = true;
        let personalCommitted = false;

        if (toApprove.length > 0) {
          const outcome = await approveProposalsBatch(config, toApprove, { homeDir });
          messages.push(...outcome.messages);
          errors.push(...outcome.errors);
          ok = outcome.ok;
          personalCommitted = Boolean(outcome.personalCommitted);
        }

        for (const p of toReject) {
          try {
            rejectProposal(p.id, homeDir);
            messages.push(`Rejected and removed proposal ${p.id}.`);
          } catch (err: unknown) {
            ok = false;
            errors.push(err instanceof Error ? err.message : String(err));
          }
        }

        let pushResult: { ok: boolean; message: string } | null = null;
        if (personalCommitted && config.roots.personal && !isReadOnlyRoot(config.roots.personal)) {
          const aheadBefore = getAheadInfo(config.roots.personal.path);
          if (aheadBefore.hasRemote && aheadBefore.ahead > 0 && isAutoPushOn(config.roots.personal)) {
            pushResult = await pushPersonalRoot(config.roots.personal, homeDir);
          }
        }

        const aheadInfo = config.roots.personal
          ? getAheadInfo(config.roots.personal.path)
          : { hasRemote: false, ahead: 0 };
        const unpushedReminder = getUnpushedReminder(config, homeDir);

        sendJson(res, 200, {
          ok,
          approvedCount: toApprove.length,
          rejectedCount: toReject.length,
          skippedCount,
          messages,
          errors,
          cacheGuidance: toApprove.length > 0 ? CACHE_GUIDANCE_NOTE : null,
          pushResult,
          aheadInfo,
          unpushedReminder,
        });
        return;
      }

      // POST /api/remote/push
      if (method === 'POST' && pathname === '/api/remote/push') {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const config = loadConfig(homeDir);
        if (!config.roots.personal) {
          sendJson(res, 400, { error: 'Personal memory root is not configured.' });
          return;
        }
        const pushRes = await pushPersonalRoot(config.roots.personal, homeDir, { byUser: true });
        const aheadInfo = getAheadInfo(config.roots.personal.path);
        const unpushedReminder = getUnpushedReminder(config, homeDir);
        sendJson(res, pushRes.ok ? 200 : 409, {
          ok: pushRes.ok,
          message: pushRes.message,
          aheadInfo,
          unpushedReminder,
        });
        return;
      }

      // GET /api/memories
      if (method === 'GET' && pathname === '/api/memories') {
        const config = loadConfig(homeDir);
        const spaceFilter = url.searchParams.get('space') || '';
        const loaded = loadAllScopes(config, resolveProjectRoot(undefined, cwd));
        const scopeFilter = url.searchParams.get('scope') || '';
        const typeFilter = url.searchParams.get('type') || '';
        const statusFilter = url.searchParams.get('status') || 'active';
        const l0Filter = url.searchParams.get('l0') || '';

        const pool = spaceFilter
          ? (() => {
              const targetSp = findSpaceByName(config, spaceFilter);
              return targetSp ? loadSpaceFromHead(targetSp).entries : [];
            })()
          : loaded.allEntries;

        const entries = pool.filter((e) => {
          if (!spaceFilter && scopeFilter && isValidScope(scopeFilter) && e.scope !== scopeFilter) return false;
          if (typeFilter && isValidType(typeFilter) && e.type !== typeFilter) return false;
          if (statusFilter !== 'all' && isValidStatus(statusFilter) && e.status !== statusFilter) {
            return false;
          }
          if (l0Filter === 'in' && e.l0 === 'none') return false;
          if (l0Filter === 'none' && e.l0 !== 'none') return false;
          return true;
        });

        const direct = getActiveDirectSaves(homeDir);
        const startup = getStartupState(config);
        sendJson(res, 200, {
          entries: entries.map((e) => ({
            startup: startup.loadOf(e),
            addedDirectly: e.scope === 'personal' && direct.has(e.id),
            id: e.id,
            scope: e.scope,
            space: e.space,
            type: e.type,
            status: e.status,
            l0: e.l0,
            summary: e.summary,
            tags: e.tags,
            shadowed: Boolean(e.shadowed),
            shadowWarning: e.shadowWarning,
          })),
        });
        return;
      }

      // GET /api/spaces (11 FR-15 / SPC-75)
      if (method === 'GET' && pathname === '/api/spaces') {
        const config = loadConfig(homeDir);
        const spaces = getSpaces(config).map((s) => {
          const loaded = loadSpaceFromHead(s);
          const activeCount = loaded.entries.filter((e) => e.status === 'active').length;
          const ahead = getAheadInfo(s.path);
          const rawRemote = s.remote || getRemoteUrl(s.path) || undefined;
          const enabledProjects = Object.values(config.projects || {})
            .filter((p) => p.enabledSpaces.includes(s.name))
            .map((p) => p.id);
          return {
            name: s.name,
            label: getSpaceDisplayName(s),
            isDefault: isDefaultSpace(s),
            path: s.path,
            remote: rawRemote ? stripRemoteCredentials(rawRemote) : null,
            submitMode: isDefaultSpace(s) ? `push:${s.pushMode || 'ask'}` : s.submitMode || 'auto',
            readOnly: Boolean(s.readOnly),
            everywhere: Boolean(s.everywhere),
            enabledProjects,
            activeEntries: activeCount,
            ahead: ahead.ahead,
            syncState: !ahead.hasRemote ? 'local' : ahead.ahead > 0 ? 'unpushed' : 'up to date',
          };
        });
        sendJson(res, 200, { spaces });
        return;
      }

      // POST /api/spaces (11 FR-15 / SPC-79, SPC-122)
      if (method === 'POST' && pathname === '/api/spaces') {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const body = await readJsonBody(req);
        const config = loadConfig(homeDir);
        const added = addSpace(
          config,
          {
            name: String(body.name || '').trim(),
            folder: typeof body.folder === 'string' ? body.folder : undefined,
            remote: typeof body.remote === 'string' ? body.remote : undefined,
            submitMode: body.submitMode === 'pr' ? 'pr' : 'auto',
            everywhere: Boolean(body.everywhere),
            readOnly: Boolean(body.readOnly),
          },
          homeDir,
        );
        if (!added.ok) {
          sendJson(res, 400, { error: added.errors.join('\n') });
          return;
        }
        if (added.space?.everywhere) {
          compileGlobalL0(config, { homeDir, trigger: 'cli' });
        }
        sendJson(res, 200, { ok: true, space: added.space, messages: added.messages });
        return;
      }

      // POST /api/spaces/:name/set (11 FR-15)
      const spaceSetMatch = pathname.match(/^\/api\/spaces\/([^/]+)\/set$/);
      if (method === 'POST' && spaceSetMatch) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const spaceName = decodeURIComponent(spaceSetMatch[1]);
        const body = await readJsonBody(req);
        const config = loadConfig(homeDir);
        if (typeof body.everywhere === 'boolean') {
          const r = setSpaceEverywhere(config, spaceName, body.everywhere, homeDir);
          if (!r.ok) {
            sendJson(res, 400, { error: r.errors.join('\n') });
            return;
          }
          compileGlobalL0(config, { homeDir, trigger: 'cli' });
        }
        if (body.submitMode === 'auto' || body.submitMode === 'pr') {
          const r = setSpaceSubmitMode(config, spaceName, body.submitMode, homeDir);
          if (!r.ok) {
            sendJson(res, 400, { error: r.errors.join('\n') });
            return;
          }
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      // POST /api/spaces/:name/remove (11 FR-15)
      const spaceRemoveMatch = pathname.match(/^\/api\/spaces\/([^/]+)\/remove$/);
      if (method === 'POST' && spaceRemoveMatch) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const spaceName = decodeURIComponent(spaceRemoveMatch[1]);
        const config = loadConfig(homeDir);
        const r = removeSpace(config, spaceName, homeDir);
        if (!r.ok) {
          sendJson(res, 400, { error: r.errors.join('\n') });
          return;
        }
        compileGlobalL0(config, { homeDir, trigger: 'cli' });
        refreshAllRememberedProjectIndexes(config, { homeDir });
        sendJson(res, 200, { ok: true, messages: r.messages });
        return;
      }

      // GET /api/projects (11 FR-15 / SPC-77)
      if (method === 'GET' && pathname === '/api/projects') {
        const config = loadConfig(homeDir);
        const projects = Object.values(config.projects || {}).sort((a, b) =>
          a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
        );
        sendJson(res, 200, { projects });
        return;
      }

      // POST /api/projects/toggle (11 FR-15 / SPC-77, SPC-80, SPC-119..122)
      if (method === 'POST' && pathname === '/api/projects/toggle') {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const body = await readJsonBody(req);
        const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
        const spaceName = typeof body.space === 'string' ? body.space.trim() : '';
        const enabled = Boolean(body.enabled);
        const config = loadConfig(homeDir);
        const space = findSpaceByName(config, spaceName);
        if (!space) {
          sendJson(res, 404, { error: `Space "${spaceName}" not found.` });
          return;
        }
        if (isDefaultSpace(space) || space.everywhere) {
          sendJson(res, 400, { error: `Space "${spaceName}" is always active and cannot be toggled per project.` });
          return;
        }
        const proj = config.projects?.[projectId];
        if (!proj) {
          sendJson(res, 404, { error: `Project "${projectId}" not found.` });
          return;
        }
        if (enabled) {
          if (!proj.enabledSpaces.includes(spaceName)) {
            proj.enabledSpaces.push(spaceName);
            proj.enabledSpaces.sort();
          }
        } else {
          proj.enabledSpaces = proj.enabledSpaces.filter((s) => s !== spaceName);
        }
        saveConfig(config, homeDir);
        const warnings: string[] = [];
        for (const folder of proj.lastFolders) {
          const synced = syncProjectIndexFilesForFolder(config, projectId, folder, { homeDir });
          warnings.push(...synced.warnings);
        }
        // 14 FR-01: the Codex block lists the folders that have enabled spaces.
        warnings.push(...refreshInlineIndexBlocksForProjects(config, { homeDir }).warnings);
        sendJson(res, 200, { ok: true, project: proj, warnings });
        return;
      }

      // POST /api/proposals/:id/retarget (11 FR-09 / FR-15)
      const retargetMatch = pathname.match(/^\/api\/proposals\/([^/]+)\/retarget$/);
      if (method === 'POST' && retargetMatch) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const propId = decodeURIComponent(retargetMatch[1]);
        const proposal = findProposalById(propId, homeDir);
        if (!proposal) {
          sendJson(res, 404, { error: `Proposal "${propId}" not found.` });
          return;
        }
        const body = await readJsonBody(req);
        const targetSpace = typeof body.space === 'string' ? body.space.trim() : '';
        const config = loadConfig(homeDir);
        const r = retargetProposal(config, proposal, targetSpace, { homeDir });
        if (!r.ok) {
          sendJson(res, 400, { error: r.error || 'Could not retarget proposal.' });
          return;
        }
        sendJson(res, 200, { ok: true, proposal: r.proposal });
        return;
      }

      // GET /api/memories/search?q=...&space=...
      if (method === 'GET' && pathname === '/api/memories/search') {
        const config = loadConfig(homeDir);
        const spaceFilter = url.searchParams.get('space') || '';
        const loaded = loadAllScopes(config, resolveProjectRoot(undefined, cwd));
        const q = url.searchParams.get('q') || '';
        const scopeFilter = url.searchParams.get('scope') || '';
        const typeFilter = url.searchParams.get('type') || '';
        const l0Filter = url.searchParams.get('l0') || '';

        // SPC-76: selecting a space shows ONLY that space's entries (even if not active in cwd)
        let pool = loaded.activeEntries;
        if (spaceFilter) {
          const targetSp = findSpaceByName(config, spaceFilter);
          pool = targetSp ? loadSpaceFromHead(targetSp).entries.filter((e) => e.status === 'active') : [];
        }

        const index = new BM25Index();
        index.rebuild(pool, []);
        const results: SearchResultItem[] = index.search(q, {
          scope: !spaceFilter && scopeFilter && isValidScope(scopeFilter) ? scopeFilter : undefined,
          space: spaceFilter || undefined,
          type: typeFilter && isValidType(typeFilter) ? typeFilter : undefined,
          limit: 100,
        });
        // 04 FR-08: then entries that contain the typed text inside a longer word ("turk" -> "Turkish").
        const seenKeys = new Set(results.map((r) => `${r.space || r.scope}:${r.id}`));
        const partialPool = pool.filter((e) => {
          if (e.status !== 'active') return false;
          if (!spaceFilter && scopeFilter && isValidScope(scopeFilter) && e.scope !== scopeFilter) return false;
          if (typeFilter && isValidType(typeFilter) && e.type !== typeFilter) return false;
          return true;
        });
        for (const e of partialMatchEntries(partialPool, q)) {
          if (results.length >= 100) break;
          const key = `${e.space || e.scope}:${e.id}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          results.push({ id: e.id, scope: e.scope, space: e.space, type: e.type, summary: e.summary, tags: e.tags });
        }
        const direct = getActiveDirectSaves(homeDir);
        const startup = getStartupState(config);
        const entryByKey = new Map<string, MemoryEntry>();
        for (const e of pool) {
          entryByKey.set(`${e.space || e.scope}:${e.id}`, e);
        }
        const filtered = results
          .map((r) => {
            const full = entryByKey.get(`${r.space || r.scope}:${r.id}`);
            return {
              ...r,
              addedDirectly: r.scope === 'personal' && direct.has(r.id),
              status: full?.status || 'active',
              l0: full?.l0 || 'line',
              startup: full ? startup.loadOf(full) : null,
            };
          })
          .filter((r) => {
            if (l0Filter === 'in' && r.l0 === 'none') return false;
            if (l0Filter === 'none' && r.l0 !== 'none') return false;
            return true;
          });

        sendJson(res, 200, { entries: filtered });
        return;
      }

      // POST /api/memories/:scope/:id/edit
      const memEditMatch = pathname.match(/^\/api\/memories\/([^/]+)\/([^/]+)\/edit$/);
      if (method === 'POST' && memEditMatch) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const scope = decodeURIComponent(memEditMatch[1]);
        const id = decodeURIComponent(memEditMatch[2]);
        if (!isValidScope(scope)) {
          sendJson(res, 400, { error: `Invalid scope "${scope}".` });
          return;
        }
        const config = loadConfig(homeDir);
        const { entry: existing, loaded } = findRequestedEntry(
          config,
          cwd,
          scope,
          id,
          url.searchParams.get('space') || '',
        );
        if (!existing) {
          sendJson(res, 404, { error: `Memory entry "${scope}/${id}" not found.` });
          return;
        }

        const body = await readJsonBody(req);
        const nextSummary =
          typeof body.summary === 'string' ? body.summary.trim() : existing.summary;
        const nextType =
          typeof body.type === 'string' && isValidType(body.type) ? body.type : existing.type;
        const nextStatus =
          typeof body.status === 'string' && isValidStatus(body.status)
            ? body.status
            : existing.status;
        const nextL0 =
          typeof body.l0 === 'string' && isValidL0Mode(body.l0) ? body.l0 : existing.l0;
        const nextBody = typeof body.body === 'string' ? body.body : existing.body;
        const nextTags = Array.isArray(body.tags)
          ? body.tags.map((t) => String(t).trim()).filter(Boolean)
          : existing.tags;

        if (!nextSummary) {
          sendJson(res, 400, { error: 'Summary must not be empty.' });
          return;
        }
        if (!nextBody.trim()) {
          sendJson(res, 400, { error: 'Body must not be empty.' });
          return;
        }

        const hygieneFindings = [...scanHygiene(nextSummary), ...scanHygiene(nextBody)];
        if (hygieneFindings.length > 0) {
          sendJson(res, 400, {
            error: 'Hygiene scan blocked saving this memory.',
            findings: hygieneFindings,
          });
          return;
        }

        const content = serializeEntryMarkdown(
          {
            summary: nextSummary,
            type: nextType,
            tags: nextTags,
            aliases: existing.aliases,
            status: nextStatus,
            superseded_by: existing.superseded_by,
            l0: nextL0,
            last_verified: existing.last_verified,
            review_at: existing.review_at,
          },
          nextBody,
        );

        let message = '';
        let pushResult: { ok: boolean; message: string } | null = null;

        if (scope === 'personal') {
          const root = config.roots.personal;
          if (!root) {
            sendJson(res, 400, { error: 'Personal memory root is not configured.' });
            return;
          }
          await pullRebaseBeforeCommit(root);
          const absFile = path.join(root.path, existing.filePath);
          fs.mkdirSync(path.dirname(absFile), { recursive: true });
          fs.writeFileSync(absFile, content, 'utf8');
          gitCommitFiles(root.path, [existing.filePath], `memory: update ${existing.id}`);
          compileGlobalL0(config, { homeDir });
          message = `Updated and committed ${existing.id} to personal memory.`;
          if (isAutoPushOn(root)) {
            const aheadNow = getAheadInfo(root.path);
            if (aheadNow.hasRemote && aheadNow.ahead > 0) {
              pushResult = await pushPersonalRoot(root, homeDir);
            }
          }
        } else if (scope === 'project') {
          const projectRoot = loaded.projectResolution.projectRoot;
          if (!projectRoot) {
            sendJson(res, 400, { error: 'Active project root not found.' });
            return;
          }
          const absFile = path.join(projectRoot, existing.filePath);
          fs.mkdirSync(path.dirname(absFile), { recursive: true });
          fs.writeFileSync(absFile, content, 'utf8');
          message = `Updated ${existing.filePath} in project working tree. Run "git add ${existing.filePath} && git commit" to activate.`;
        } else {
          // 11 FR-15: an entry of a named space is written through that space's own folder and submit mode.
          const sp = findSpaceByName(config, existing.space || 'team');
          if (!sp) {
            sendJson(res, 400, { error: `Space "${existing.space || 'team'}" is not configured on this machine.` });
            return;
          }
          if (sp.readOnly) {
            sendJson(res, 403, { error: `Space "${sp.name}" is read-only on this machine.` });
            return;
          }
          const r = commitEntryToSpace(
            sp,
            existing.id,
            content,
            `memory: update ${existing.id}`,
            existing.filePath,
            'memory/edit',
          );
          if (r.error) throw new Error(r.error);
          if (r.live) {
            compileGlobalL0(config, { homeDir });
            refreshAllRememberedProjectIndexes(config, { homeDir });
          }
          message = r.live
            ? `Updated ${existing.id} in ${getSpaceDisplayName(sp)}. ${r.messages.join(' ')}`.trim()
            : r.messages.join(' ');
        }

        const aheadInfo = config.roots.personal
          ? getAheadInfo(config.roots.personal.path)
          : { hasRemote: false, ahead: 0 };

        // 11 FR-15 (SPC-78, SPC-123): optional move to another space (after hygiene check passed!)
        const targetSpace =
          typeof body.targetSpace === 'string' && body.targetSpace.trim()
            ? body.targetSpace.trim()
            : undefined;
        let moveResult: { ok: boolean; messages: string[]; errors: string[]; status?: string } | null = null;
        if (targetSpace && scope !== 'project') {
          const fromSpaceName = existing.space || scope;
          if (targetSpace !== fromSpaceName) {
            const mv = startMove(config, fromSpaceName, existing.id, targetSpace, homeDir);
            moveResult = {
              ok: mv.ok,
              messages: mv.messages,
              errors: mv.errors,
              status: mv.record?.status,
            };
            if (!mv.ok) {
              sendJson(res, 400, { error: mv.errors.join('\n'), moveResult });
              return;
            }
            message = `${message} ${mv.messages.join(' ')}`.trim();
          }
        }

        sendJson(res, 200, {
          ok: true,
          message,
          pushResult,
          moveResult,
          aheadInfo,
          unpushedReminder: getUnpushedReminder(config, homeDir),
        });
        return;
      }

      // POST /api/memories/:scope/:id/delete
      const memDeleteMatch = pathname.match(/^\/api\/memories\/([^/]+)\/([^/]+)\/delete$/);
      if (method === 'POST' && memDeleteMatch) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const scope = decodeURIComponent(memDeleteMatch[1]);
        const id = decodeURIComponent(memDeleteMatch[2]);
        if (!isValidScope(scope)) {
          sendJson(res, 400, { error: `Invalid scope "${scope}".` });
          return;
        }
        const config = loadConfig(homeDir);
        const { entry: existing, loaded } = findRequestedEntry(
          config,
          cwd,
          scope,
          id,
          url.searchParams.get('space') || '',
        );
        if (!existing) {
          sendJson(res, 404, { error: `Memory entry "${scope}/${id}" not found.` });
          return;
        }

        let message = '';
        let pushResult: { ok: boolean; message: string } | null = null;

        if (scope === 'personal') {
          const root = config.roots.personal;
          if (!root) {
            sendJson(res, 400, { error: 'Personal memory root is not configured.' });
            return;
          }
          await pullRebaseBeforeCommit(root);
          const rmRes = gitSync(['-C', root.path, 'rm', '--', existing.filePath]);
          if (!rmRes.ok) {
            throw new Error(`git rm failed: ${rmRes.stderr.trim()}`);
          }
          const commitRes = gitSync(['-C', root.path, 'commit', '-m', `memory: delete ${existing.id}`]);
          if (!commitRes.ok) {
            throw new Error(`git commit failed: ${commitRes.stderr.trim()}`);
          }
          compileGlobalL0(config, { homeDir });
          message = `Deleted ${existing.id} from personal memory.`;
          if (isAutoPushOn(root)) {
            const aheadNow = getAheadInfo(root.path);
            if (aheadNow.hasRemote && aheadNow.ahead > 0) {
              pushResult = await pushPersonalRoot(root, homeDir);
            }
          }
        } else if (scope === 'project') {
          const projectRoot = loaded.projectResolution.projectRoot;
          if (!projectRoot) {
            sendJson(res, 400, { error: 'Active project root not found.' });
            return;
          }
          const absFile = path.join(projectRoot, existing.filePath);
          if (fs.existsSync(absFile)) {
            fs.unlinkSync(absFile);
          }
          message = `Removed ${existing.filePath} from project working tree. Run "git rm ${existing.filePath} && git commit" to finalize.`;
        } else {
          // 11 FR-15: an entry of a named space is removed through that space's own folder and submit mode.
          const sp = findSpaceByName(config, existing.space || 'team');
          if (!sp) {
            sendJson(res, 400, { error: `Space "${existing.space || 'team'}" is not configured on this machine.` });
            return;
          }
          if (sp.readOnly) {
            sendJson(res, 403, { error: `Space "${sp.name}" is read-only on this machine.` });
            return;
          }
          const r = removeEntryFromSpace(sp, existing.id, `memory: delete ${existing.id}`, 'memory/delete');
          if (r.error) throw new Error(r.error);
          if (r.removed) {
            compileGlobalL0(config, { homeDir });
            refreshAllRememberedProjectIndexes(config, { homeDir });
          }
          message = r.removed
            ? `Deleted ${existing.id} from ${getSpaceDisplayName(sp)}.`
            : r.messages.join(' ');
        }

        const aheadInfo = config.roots.personal
          ? getAheadInfo(config.roots.personal.path)
          : { hasRemote: false, ahead: 0 };
        sendJson(res, 200, {
          ok: true,
          message,
          pushResult,
          aheadInfo,
          unpushedReminder: getUnpushedReminder(config, homeDir),
        });
        return;
      }

      // GET /api/memories/:scope/:id
      // POST /api/memories/personal/:id/undo (06 FR-06)
      const undoMatch = pathname.match(/^\/api\/memories\/personal\/([^/]+)\/undo$/);
      if (method === 'POST' && undoMatch) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason });
          return;
        }
        const config = loadConfig(homeDir);
        const result = undoDirectSave(config, decodeURIComponent(undoMatch[1]), homeDir);
        if (!result.ok) {
          sendJson(res, 400, { error: result.errors.join('\n'), messages: result.messages });
          return;
        }
        let pushResult: { ok: boolean; message: string } | null = null;
        const root = config.roots.personal;
        if (root && isAutoPushOn(root)) {
          const aheadNow = getAheadInfo(root.path);
          if (aheadNow.hasRemote && aheadNow.ahead > 0) pushResult = await pushPersonalRoot(root, homeDir);
        }
        sendJson(res, 200, {
          ok: true,
          message: result.messages.join(' '),
          pushResult,
          unpushedReminder: getUnpushedReminder(config, homeDir),
        });
        return;
      }

      const detailMatch = pathname.match(/^\/api\/memories\/([^/]+)\/([^/]+)$/);
      if (method === 'GET' && detailMatch) {
        const scope = decodeURIComponent(detailMatch[1]);
        const id = decodeURIComponent(detailMatch[2]);
        if (!isValidScope(scope)) {
          sendJson(res, 400, { error: `Invalid scope "${scope}".` });
          return;
        }
        const config = loadConfig(homeDir);
        const { entry } = findRequestedEntry(config, cwd, scope, id, url.searchParams.get('space') || '');
        if (!entry) {
          sendJson(res, 404, { error: `Memory entry "${scope}/${id}" not found.` });
          return;
        }
        const rec = scope === 'personal' ? getActiveDirectSaves(homeDir).get(id) : undefined;
        sendJson(res, 200, {
          entry,
          directSave: rec ? { quote: rec.quote || '', ts: rec.ts, commit: rec.commit.slice(0, 7) } : null,
        });
        return;
      }

      // GET /api/tree?space=<name> (10 FR-11 / CTI-146..CTI-150)
      if (method === 'GET' && pathname === '/api/tree') {
        const config = loadConfig(homeDir);
        const allSpaces = getSpaces(config);
        const requested = url.searchParams.get('space') || 'personal';
        const space = findSpaceByName(config, requested) || allSpaces[0];
        if (!space) {
          sendJson(res, 404, { error: `Space "${requested}" is not configured.` });
          return;
        }
        const loadedSp = loadSpaceFromHead(space);
        const listed = getActiveListedEntries(loadedSp.entries);
        const items = entriesToTreeItems(loadedSp.entries);
        const renderItemLine = makeMemoryItemLineRenderer(loadedSp.entries);
        const limits = getTreeLimitsFromConfig(config);
        const loadedTree = loadSpaceTreeFromHead(space, loadedSp.entries, config);
        const activeTree: SummaryTree = loadedTree.tree || {
          formatVersion: SUMMARY_TREE_FORMAT_VERSION,
          categories: [],
        };
        const rendered = renderTreeSection(activeTree, items, {
          idPrefix: `${CATEGORY_ID_PREFIX}${space.name}:`,
          budget: limits.treeBudget,
          renderItemLine,
          estimateTokens: estimateTreeTokens,
          limits,
        });
        const status = getSpaceTreeStatus(config, space, homeDir);
        const pendingProposal = findTreeProposalForSpace(space.uuid, homeDir);
        const pendingDiff = pendingProposal
          ? formatTreeDiff(loadedTree.tree, pendingProposal.tree, loadedSp.entries, space.name, config)
          : null;
        const resolvedClient = resolveTreeClient(config);

        sendJson(res, 200, {
          spaces: allSpaces.map((s) => s.name),
          space: space.name,
          status,
          tree: activeTree,
          entries: listed.map((e) => ({ id: e.id, type: e.type, summary: e.summary })),
          rendered: {
            text: rendered.text,
            estimatedTokens: rendered.estimatedTokens,
            treeBudget: limits.treeBudget,
            anyDropped: rendered.anyDropped,
          },
          pendingProposal: pendingProposal ? { ...pendingProposal, diff: pendingDiff } : null,
          responsibilityNote:
            'A hand-kept tree is your responsibility; stale categories are marked below.',
          client: {
            disabled: resolvedClient.disabled,
            name: resolvedClient.activeDef?.name || null,
            label: resolvedClient.activeDef?.label || null,
            model: resolvedClient.activeModel || null,
            installed: resolvedClient.installed,
          },
        });
        return;
      }

      // POST /api/tree/preview (10 FR-11 / CTI-148)
      if (method === 'POST' && pathname === '/api/tree/preview') {
        const config = loadConfig(homeDir);
        const body = (await readJsonBody(req)) as { space?: string; tree?: SummaryTree };
        const spaceName = body.space || 'personal';
        const space = findSpaceByName(config, spaceName);
        if (!space) {
          sendJson(res, 404, { error: `Space "${spaceName}" is not configured.` });
          return;
        }
        const loadedSp = loadSpaceFromHead(space);
        const items = entriesToTreeItems(loadedSp.entries);
        const renderItemLine = makeMemoryItemLineRenderer(loadedSp.entries);
        const limits = getTreeLimitsFromConfig(config);
        const draft = body.tree;
        const validation = validateTree(draft, items, {
          limits,
          renderItemLine,
          estimateTokens: estimateTreeTokens,
          checkHygiene: makeMemoryHygieneChecker(),
          idPrefix: `${CATEGORY_ID_PREFIX}${space.name}:`,
        });
        const rendered =
          validation.valid && draft
            ? renderTreeSection(draft, items, {
                idPrefix: `${CATEGORY_ID_PREFIX}${space.name}:`,
                budget: limits.treeBudget,
                renderItemLine,
                estimateTokens: estimateTreeTokens,
                limits,
              })
            : null;
        sendJson(res, 200, {
          valid: validation.valid,
          errors: validation.errors.map((e) => e.message),
          warnings: validation.warnings.map((w) => w.message),
          text: rendered?.text || '',
          estimatedTokens: rendered?.estimatedTokens || 0,
          treeBudget: limits.treeBudget,
          anyDropped: rendered?.anyDropped || false,
        });
        return;
      }

      // POST /api/tree/save (10 FR-11 / CTI-146, CTI-147, CTI-150)
      if (method === 'POST' && pathname === '/api/tree/save') {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason || READ_ONLY_MESSAGE });
          return;
        }
        const config = loadConfig(homeDir);
        const body = (await readJsonBody(req)) as { space?: string; tree?: SummaryTree };
        const spaceName = body.space || 'personal';
        const space = findSpaceByName(config, spaceName);
        if (!space) {
          sendJson(res, 404, { error: `Space "${spaceName}" is not configured.` });
          return;
        }
        const loadedSp = loadSpaceFromHead(space);
        const items = entriesToTreeItems(loadedSp.entries);
        const renderItemLine = makeMemoryItemLineRenderer(loadedSp.entries);
        const limits = getTreeLimitsFromConfig(config);
        const validation = validateTree(body.tree, items, {
          limits,
          renderItemLine,
          estimateTokens: estimateTreeTokens,
          checkHygiene: makeMemoryHygieneChecker(),
          idPrefix: `${CATEGORY_ID_PREFIX}${space.name}:`,
        });
        if (!validation.valid || !body.tree) {
          sendJson(res, 400, {
            error: validation.errors.map((e) => e.message).join('; ') || 'Invalid tree.',
          });
          return;
        }
        const refreshed = refreshFingerprints(body.tree, items, renderItemLine);
        const proposal = saveTreeProposal(config, space, refreshed, 'manual', {
          homeDir,
          warnings: validation.warnings.map((w) => w.message),
        });
        const currentTree = loadSpaceTreeFromHead(space, loadedSp.entries, config).tree;
        const diff = formatTreeDiff(currentTree, refreshed, loadedSp.entries, space.name, config);
        sendJson(res, 200, { ok: true, proposal, diff });
        return;
      }

      // POST /api/tree/build or /api/tree/update
      if (method === 'POST' && (pathname === '/api/tree/build' || pathname === '/api/tree/update')) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason || READ_ONLY_MESSAGE });
          return;
        }
        const config = loadConfig(homeDir);
        const body = (await readJsonBody(req)) as {
          space?: string;
          force?: boolean;
          allowLarge?: boolean;
        };
        const spaceName = body.space || 'personal';
        const resOutcome =
          pathname === '/api/tree/build'
            ? await runTreeBuild(config, spaceName, {
                homeDir,
                force: Boolean(body.force),
                allowLarge: Boolean(body.allowLarge),
              })
            : await runTreeUpdate(config, spaceName, {
                homeDir,
                allowLarge: Boolean(body.allowLarge),
              });
        if (!resOutcome.ok) {
          sendJson(res, 400, {
            error: resOutcome.errors.join('; '),
            warnings: resOutcome.warnings,
            exceedsCap: resOutcome.exceedsCap,
          });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          notNeeded: resOutcome.notNeeded,
          proposal: resOutcome.proposal,
          summary: resOutcome.summary,
          warnings: resOutcome.warnings,
        });
        return;
      }

      // POST /api/tree/proposals/:id/approve or /reject
      const treePropMatch = /^\/api\/tree\/proposals\/([^/]+)\/(approve|reject)$/.exec(pathname);
      if (method === 'POST' && treePropMatch) {
        const ro = effectiveReadOnly();
        if (ro.readOnly) {
          sendJson(res, 403, { error: ro.reason || READ_ONLY_MESSAGE });
          return;
        }
        const config = loadConfig(homeDir);
        const id = decodeURIComponent(treePropMatch[1]);
        const action = treePropMatch[2];
        const tp = findTreeProposalById(id, homeDir);
        if (!tp) {
          sendJson(res, 404, { error: `Tree proposal "${id}" not found.` });
          return;
        }
        if (action === 'reject') {
          rejectTreeProposal(id, homeDir);
          sendJson(res, 200, { ok: true, id });
          return;
        }
        const outcome = await approveTreeProposal(config, tp, { homeDir });
        if (!outcome.ok) {
          sendJson(res, 400, { error: outcome.errors.join('; '), messages: outcome.messages });
          return;
        }
        sendJson(res, 200, { ok: true, messages: outcome.messages, compareUrl: outcome.compareUrl });
        return;
      }

      // GET /api/health
      if (method === 'GET' && pathname === '/api/health') {
        const config = loadConfig(homeDir);
        const ro = effectiveReadOnly();
        const loaded = loadAllScopes(config, resolveProjectRoot(undefined, cwd));
        const allProposals = reconcileAwaitingCommitProposals(homeDir);
        const pendingProposals = allProposals.filter((p) => p.status !== 'awaiting_commit').length;
        const awaitingCommit = allProposals.filter((p) => p.status === 'awaiting_commit').length;

        const l0Path = getCompiledL0Path(homeDir);
        const l0Tokens = fs.existsSync(l0Path)
          ? estimateTokens(fs.readFileSync(l0Path, 'utf8'))
          : 0;
        const aheadInfo = config.roots.personal
          ? getAheadInfo(config.roots.personal.path)
          : { hasRemote: false, ahead: 0 };
        const unpushedReminder = getUnpushedReminder(config, homeDir);

        const startup = getStartupState(config);
        const doctor = runDoctor({ homeDir, cwd, strict: false });
        const stats = computeStats({ homeDir, cwd, days: 30 });

        const teamCount = loaded.activeEntries.filter((e) => e.scope === 'team').length;
        const personalCount = loaded.activeEntries.filter((e) => e.scope === 'personal').length;
        const projectCount = loaded.activeEntries.filter((e) => e.scope === 'project').length;

        sendJson(res, 200, {
          version: getPackageVersion(),
          readOnly: ro.readOnly,
          readOnlyReason: ro.reason,
          initialView,
          status: {
            roots: {
              team: Boolean(config.roots.team),
              personal: Boolean(config.roots.personal),
              project: loaded.projectResolution.source !== 'none',
            },
            counts: {
              team: teamCount,
              personal: personalCount,
              project: projectCount,
              total: loaded.activeEntries.length,
            },
            pendingProposals,
            awaitingCommit,
            l0Tokens,
            startup: { entryTokens: startup.entryTokens, loaded: startup.loaded, leftOut: startup.leftOut },
            tokenBudget: config.tokenBudget,
            aheadInfo,
            unpushedReminder,
          },
          doctor,
          stats,
        });
        return;
      }

      sendJson(res, 404, { error: `Not found: ${method} ${pathname}` });
    } catch (err: unknown) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        boundPort = addr.port;
      }
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(requestedPort, '127.0.0.1');
  });

  resetIdleTimer();

  const baseUrl = `http://127.0.0.1:${boundPort}`;
  const authUrl = `${baseUrl}/auth?token=${token}`;
  const roInitial = Boolean(options.readOnly) || isReadOnlyRoot(initialConfig.roots.personal);

  return {
    port: boundPort,
    host: '127.0.0.1',
    token,
    baseUrl,
    authUrl,
    readOnly: roInitial,
    idleTimeoutMs,
    close: () => closeWithReason('close'),
    waitForClose,
  };
}
