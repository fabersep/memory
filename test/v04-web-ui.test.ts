import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import test from 'node:test';
import { compileGlobalL0, getStartupState } from '../src/compiler.js';
import { getCompiledL0Path, loadConfig, saveConfig } from '../src/config.js';
import { createProposal, listAllProposals } from '../src/proposals.js';
import { startWebServer } from '../src/web.js';
import { getWebClientJs } from '../src/web-assets.js';
import * as vm from 'node:vm';
import { CLI_BIN, commitMarkdownFile, createBareRemoteWithMain, disableL0Expand, git, makeTempDir, runCli } from './helpers.js';
import { openPage } from './page.js';

function rawHttpRequest(options: {
  port: number;
  method?: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: options.port,
        method: options.method || 'GET',
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

async function authenticate(port: number, token: string): Promise<string> {
  const res = await rawHttpRequest({
    port,
    path: `/auth?token=${token}`,
    headers: { Host: `127.0.0.1:${port}` },
  });
  assert.equal(res.status, 302);
  const setCookie = res.headers['set-cookie'];
  assert.ok(Array.isArray(setCookie) && setCookie.length > 0);
  const first = setCookie[0];
  return first.split(';')[0];
}

function setupPersonalEnv(): { tmp: string; homeDir: string; personalDir: string } {
  const tmp = makeTempDir('faber-wui-');
  const homeDir = path.join(tmp, 'home');
  const personalDir = path.join(tmp, 'personal');
  const res = runCli(['setup', personalDir], { homeDir });
  assert.equal(res.status, 0, res.stderr);
  disableL0Expand(homeDir);
  return { tmp, homeDir, personalDir };
}

test('WUI-01: review --web and web bind to 127.0.0.1 on an ephemeral port and print the auth URL', async () => {
  const { homeDir } = setupPersonalEnv();
  const child = spawn(process.execPath, [CLI_BIN, 'review', '--web', '--no-open'], {
    env: {
      ...process.env,
      FABER_MEMORY_HOME: homeDir,
      FABER_USER_HOME: path.join(homeDir, 'user-home'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for URL. stdout=${stdout}`)), 5000);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      const m = stdout.match(/URL:\s+(http:\/\/127\.0\.0\.1:(\d+)\/auth\?token=([a-f0-9]{64}))/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Process exited early with code ${code}. stdout=${stdout}`));
    });
  });

  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/auth\?token=[a-f0-9]{64}$/);
  child.kill('SIGINT');
  const exitCode = await new Promise<number | null>((resolve) => child.on('exit', resolve));
  assert.equal(exitCode, 0);
});

test('WUI-02: invalid --port or --idle-timeout exits with status 1 before binding', () => {
  const { homeDir } = setupPersonalEnv();
  const badPort = runCli(['web', '--port', '99999', '--no-open'], { homeDir });
  assert.equal(badPort.status, 1);
  assert.match(badPort.stderr, /--port/);

  const badTimeout = runCli(['web', '--idle-timeout', '-5', '--no-open'], { homeDir });
  assert.equal(badTimeout.status, 1);
  assert.match(badTimeout.stderr, /--idle-timeout/);
});

test('WUI-03: server shuts down cleanly after idle timeout expires', async () => {
  const { homeDir } = setupPersonalEnv();
  const srv = await startWebServer({
    homeDir,
    idleTimeoutMsOverride: 80,
  });
  const reason = await srv.waitForClose;
  assert.equal(reason, 'idle');
});

test('WUI-04: authenticated Stop server action shuts down the server cleanly', async () => {
  const { homeDir } = setupPersonalEnv();
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/server/stop',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    assert.equal(res.status, 200);
    const reason = await srv.waitForClose;
    assert.equal(reason, 'stop');
  } finally {
    await srv.close();
  }
});

test('WUI-05: valid /auth?token=... sets HttpOnly SameSite=Strict cookie and redirects to /', async () => {
  const { homeDir } = setupPersonalEnv();
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const res = await rawHttpRequest({
      port: srv.port,
      path: `/auth?token=${srv.token}`,
      headers: { Host: `127.0.0.1:${srv.port}` },
    });
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/');
    const cookieHeader = (res.headers['set-cookie'] || [])[0] || '';
    assert.match(cookieHeader, /^faber_session=[a-f0-9]{64};/);
    assert.match(cookieHeader, /HttpOnly/);
    assert.match(cookieHeader, /SameSite=Strict/);
    assert.match(cookieHeader, /Path=\//);
  } finally {
    await srv.close();
  }
});

test('WUI-06: missing or invalid token/cookie returns 401 Unauthorized', async () => {
  const { homeDir } = setupPersonalEnv();
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    for (const p of ['/', '/api/proposals', '/auth?token=wrong']) {
      const res = await rawHttpRequest({
        port: srv.port,
        path: p,
        headers: { Host: `127.0.0.1:${srv.port}` },
      });
      assert.equal(res.status, 401, `Expected 401 for ${p}`);
      assert.equal(res.headers['set-cookie'], undefined);
    }
  } finally {
    await srv.close();
  }
});

test('WUI-07: non-loopback Host header is rejected with 403 Forbidden (DNS rebinding guard)', async () => {
  const { homeDir } = setupPersonalEnv();
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      path: '/api/proposals',
      headers: {
        Host: 'attacker.example:8080',
        Cookie: cookie,
      },
    });
    assert.equal(res.status, 403);
  } finally {
    await srv.close();
  }
});

test('WUI-08: mutating POST without matching Origin and X-Faber-Request returns 403 Forbidden', async () => {
  const { homeDir } = setupPersonalEnv();
  const config = loadConfig(homeDir);
  createProposal(
    config,
    {
      scope: 'personal',
      action: 'create',
      summary: 'Keep builds deterministic',
      type: 'rule',
      body: 'Always pin toolchain versions.',
    },
    homeDir,
  );
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);

    // Missing Origin
    const noOrigin = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/review/commit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decisions: {} }),
    });
    assert.equal(noOrigin.status, 403);

    // Foreign Origin
    const badOrigin = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/review/commit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: 'https://evil.example',
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decisions: {} }),
    });
    assert.equal(badOrigin.status, 403);

    // Missing X-Faber-Request
    const noCsrf = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/review/commit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decisions: {} }),
    });
    assert.equal(noCsrf.status, 403);

    assert.equal(listAllProposals(homeDir).length, 1);
  } finally {
    await srv.close();
  }
});

test('WUI-09: HTML responses include strict CSP and contain zero external CDN URLs', async () => {
  const { homeDir } = setupPersonalEnv();
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const htmlRes = await rawHttpRequest({
      port: srv.port,
      path: '/',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(htmlRes.status, 200);
    const csp = String(htmlRes.headers['content-security-policy'] || '');
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /style-src 'self'/);
    assert.equal(htmlRes.headers['x-content-type-options'], 'nosniff');

    const cssRes = await rawHttpRequest({
      port: srv.port,
      path: '/assets/app.css',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    const jsRes = await rawHttpRequest({
      port: srv.port,
      path: '/assets/app.js',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(cssRes.status, 200);
    assert.equal(jsRes.status, 200);

    for (const content of [htmlRes.body, cssRes.body, jsRes.body]) {
      assert.doesNotMatch(content, /https?:\/\//i, 'Assets must not reference external HTTP(S) URLs');
    }
  } finally {
    await srv.close();
  }
});

test('WUI-10: review endpoint lists pending proposals and includes current entry context for updates', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  commitMarkdownFile(
    personalDir,
    'api-timeout.md',
    `---\nsummary: Default API timeout is 5s\ntype: rule\ntags: [api]\n---\n\nAlways set a 5 second timeout.\n`,
  );
  const config = loadConfig(homeDir);
  createProposal(
    config,
    {
      scope: 'personal',
      action: 'create',
      summary: 'Prefer explicit error types',
      type: 'preference',
      body: 'Return structured error objects.',
    },
    homeDir,
  );
  createProposal(
    config,
    {
      scope: 'personal',
      action: 'update',
      targetId: 'api-timeout',
      summary: 'Default API timeout is 10s',
      type: 'rule',
      body: 'Use a 10 second timeout for slow upstreams.',
    },
    homeDir,
  );

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      path: '/api/proposals',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.proposals.length, 2);
    const upd = data.proposals.find((p: { action: string }) => p.action === 'update');
    assert.ok(upd.currentEntry);
    assert.equal(upd.currentEntry.id, 'api-timeout');
    assert.equal(upd.currentEntry.summary, 'Default API timeout is 5s');
  } finally {
    await srv.close();
  }
});

test('WUI-11: editing a clean proposal saves updated fields to pre-memory', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  const headBefore = git(['-C', personalDir, 'rev-parse', 'HEAD']);
  const config = loadConfig(homeDir);
  const p = createProposal(
    config,
    {
      scope: 'personal',
      action: 'create',
      summary: 'Initial summary',
      type: 'lesson',
      body: 'Initial body text.',
    },
    homeDir,
  );

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: `/api/proposals/${encodeURIComponent(p.id)}/edit`,
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: 'Refined summary',
        type: 'rule',
        l0: 'body',
        tags: ['testing', 'ci'],
        body: 'Refined body text.',
      }),
    });
    assert.equal(res.status, 200);
    const stored = listAllProposals(homeDir).find((x) => x.id === p.id);
    assert.ok(stored);
    assert.equal(stored.summary, 'Refined summary');
    assert.equal(stored.type, 'rule');
    assert.equal(stored.l0, 'body');
    assert.deepEqual(stored.tags, ['testing', 'ci']);
    assert.equal(stored.body, 'Refined body text.');
    assert.equal(git(['-C', personalDir, 'rev-parse', 'HEAD']), headBefore);
  } finally {
    await srv.close();
  }
});

test('WUI-12: editing a proposal with a secret or machine path is blocked by hygiene', async () => {
  const { homeDir } = setupPersonalEnv();
  const config = loadConfig(homeDir);
  const p = createProposal(
    config,
    {
      scope: 'personal',
      action: 'create',
      summary: 'Clean summary',
      type: 'rule',
      body: 'Clean body.',
    },
    homeDir,
  );

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: `/api/proposals/${encodeURIComponent(p.id)}/edit`,
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: 'Clean summary',
        type: 'rule',
        l0: 'line',
        tags: [],
        body: 'Config lives at /Users/example/secret.env',
      }),
    });
    assert.equal(res.status, 400);
    const data = JSON.parse(res.body);
    assert.ok(Array.isArray(data.findings) && data.findings.length > 0);
    const stored = listAllProposals(homeDir).find((x) => x.id === p.id);
    assert.equal(stored?.body, 'Clean body.');
  } finally {
    await srv.close();
  }
});

test('WUI-13: batch commit approves selected proposals in one commit, deletes rejected, keeps skipped, recompiles L0', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  const commitsBefore = Number(git(['-C', personalDir, 'rev-list', '--count', 'HEAD']));
  const config = loadConfig(homeDir);
  const p1 = createProposal(
    config,
    { scope: 'personal', action: 'create', entryId: 'rule-one', summary: 'First rule', type: 'rule', body: 'Body one.' },
    homeDir,
  );
  const p2 = createProposal(
    config,
    { scope: 'personal', action: 'create', entryId: 'rule-two', summary: 'Second rule', type: 'rule', body: 'Body two.' },
    homeDir,
  );
  const p3 = createProposal(
    config,
    { scope: 'personal', action: 'create', entryId: 'rule-three', summary: 'Third rule', type: 'rule', body: 'Body three.' },
    homeDir,
  );

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/review/commit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        decisions: {
          [p1.id]: 'approve',
          [p2.id]: 'reject',
          [p3.id]: 'skip',
        },
      }),
    });
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.ok, true);
    assert.equal(data.approvedCount, 1);
    assert.equal(data.rejectedCount, 1);
    assert.equal(data.skippedCount, 1);
    assert.ok(data.cacheGuidance);

    const commitsAfter = Number(git(['-C', personalDir, 'rev-list', '--count', 'HEAD']));
    assert.equal(commitsAfter, commitsBefore + 1);

    const remaining = listAllProposals(homeDir);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, p3.id);

    const l0 = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
    assert.match(l0, /`rule-one`/);
    assert.doesNotMatch(l0, /`rule-two`/);
    assert.doesNotMatch(l0, /`rule-three`/);
  } finally {
    await srv.close();
  }
});

test('WUI-14: batch commit on a remote-backed personal root respects pushMode (auto vs ask)', async () => {
  const { tmp, homeDir } = setupPersonalEnv();
  const bareDir = path.join(tmp, 'personal-remote.git');
  fs.mkdirSync(bareDir, { recursive: true });
  git(['init', '--bare', '-b', 'main', bareDir]);
  assert.equal(runCli(['remote', 'add', bareDir], { homeDir }).status, 0);

  // Part 1: pushMode = auto
  assert.equal(runCli(['config', 'set-push-mode', 'auto'], { homeDir }).status, 0);
  const pAuto = createProposal(
    loadConfig(homeDir),
    { scope: 'personal', action: 'create', entryId: 'auto-entry', summary: 'Auto pushed', type: 'rule', body: 'Auto push body.' },
    homeDir,
  );

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const autoRes = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/review/commit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decisions: { [pAuto.id]: 'approve' } }),
    });
    assert.equal(autoRes.status, 200);
    const autoData = JSON.parse(autoRes.body);
    assert.equal(autoData.pushResult?.ok, true);
    assert.equal(autoData.aheadInfo.ahead, 0);

    // Part 2: pushMode = ask
    assert.equal(runCli(['config', 'set-push-mode', 'ask'], { homeDir }).status, 0);
    const pAsk = createProposal(
      loadConfig(homeDir),
      { scope: 'personal', action: 'create', entryId: 'ask-entry', summary: 'Ask pushed', type: 'rule', body: 'Ask push body.' },
      homeDir,
    );
    const askRes = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/review/commit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decisions: { [pAsk.id]: 'approve' } }),
    });
    assert.equal(askRes.status, 200);
    const askData = JSON.parse(askRes.body);
    assert.equal(askData.pushResult, null);
    assert.equal(askData.aheadInfo.ahead, 1);

    // Now push explicitly via POST /api/remote/push
    const pushRes = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/remote/push',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    assert.equal(pushRes.status, 200);
    const pushData = JSON.parse(pushRes.body);
    assert.equal(pushData.ok, true);
    assert.equal(pushData.aheadInfo.ahead, 0);
  } finally {
    await srv.close();
  }
});

test('WUI-15: browse endpoint returns active entries from committed HEAD with filters', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  commitMarkdownFile(
    personalDir,
    'alpha-rule.md',
    `---\nsummary: Alpha rule summary\ntype: rule\nl0: line\n---\n\nAlpha rule body.\n`,
  );
  commitMarkdownFile(
    personalDir,
    'beta-lesson.md',
    `---\nsummary: Beta lesson summary\ntype: lesson\nl0: none\n---\n\nBeta lesson body.\n`,
  );
  // Uncommitted file must be excluded
  fs.writeFileSync(
    path.join(personalDir, 'uncommitted-rule.md'),
    `---\nsummary: Should not appear\ntype: rule\n---\n\nUncommitted.\n`,
    'utf8',
  );

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      path: '/api/memories?scope=personal&type=rule',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.entries.length, 1);
    assert.equal(data.entries[0].id, 'alpha-rule');
  } finally {
    await srv.close();
  }
});

test('WUI-16: search endpoint queries BM25 index and entry detail returns full L2 Markdown', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  commitMarkdownFile(
    personalDir,
    'postgres-indexing.md',
    `---\nsummary: Use partial indexes for soft-deleted rows\ntype: decision\ntags: [database, postgres]\n---\n\nCreate partial indexes where deleted_at IS NULL.\n\nSee [alpha-rule](./alpha-rule.md).\n`,
  );

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const searchRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/memories/search?q=partial%20indexes',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(searchRes.status, 200);
    const searchData = JSON.parse(searchRes.body);
    assert.equal(searchData.entries.length, 1);
    assert.equal(searchData.entries[0].id, 'postgres-indexing');

    const detailRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/memories/personal/postgres-indexing',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(detailRes.status, 200);
    const detailData = JSON.parse(detailRes.body);
    assert.match(detailData.entry.body, /deleted_at IS NULL/);
    assert.deepEqual(detailData.entry.links, ['./alpha-rule.md']);
  } finally {
    await srv.close();
  }
});

test('WUI-17: health endpoint returns compact status, L0 budget, read-only doctor checks, and stats summary', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  commitMarkdownFile(
    personalDir,
    'health-rule.md',
    `---\nsummary: Health check rule\ntype: rule\n---\n\nVerify health.\n`,
  );
  assert.equal(runCli(['compile'], { homeDir }).status, 0);

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.readOnly, false);
    assert.equal(data.status.counts.personal, 1);
    assert.ok(data.status.l0Tokens > 0);
    assert.ok(Array.isArray(data.doctor.checks) && data.doctor.checks.length > 0);
    assert.equal(data.stats.configured, true);
  } finally {
    await srv.close();
  }
});

test('WUI-18: --read-only mode blocks all mutating endpoints with 403 Forbidden and leaves disk unchanged', async () => {
  const { homeDir } = setupPersonalEnv();
  const p = createProposal(
    loadConfig(homeDir),
    { scope: 'personal', action: 'create', summary: 'Pending item', type: 'rule', body: 'Pending body.' },
    homeDir,
  );
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0, readOnly: true });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const headers = {
      Host: `127.0.0.1:${srv.port}`,
      Origin: `http://127.0.0.1:${srv.port}`,
      Cookie: cookie,
      'X-Faber-Request': '1',
      'Content-Type': 'application/json',
    };

    for (const [pPath, body] of [
      [`/api/proposals/${encodeURIComponent(p.id)}/edit`, JSON.stringify({ summary: 'X', body: 'Y' })],
      ['/api/review/commit', JSON.stringify({ decisions: { [p.id]: 'approve' } })],
      ['/api/remote/push', '{}'],
    ]) {
      const res = await rawHttpRequest({ port: srv.port, method: 'POST', path: pPath, headers, body });
      assert.equal(res.status, 403, `Expected 403 for ${pPath}`);
    }

    assert.equal(listAllProposals(homeDir).length, 1);

    const memRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/memories',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(memRes.status, 200);
    const healthRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(JSON.parse(healthRes.body).readOnly, true);
  } finally {
    await srv.close();
  }
});

test('WUI-19: configured read-only personal root automatically enforces read-only mode', async () => {
  const tmp = makeTempDir('faber-wui-ro-');
  const homeDir = path.join(tmp, 'home');
  const { bareDir } = createBareRemoteWithMain(tmp);
  const clonePath = path.join(tmp, 'ro-personal');
  assert.equal(runCli(['setup', '--read-only', bareDir, clonePath], { homeDir }).status, 0);

  // Launch WITHOUT readOnly: true — server must detect root.readOnly === true
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const healthRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(JSON.parse(healthRes.body).readOnly, true);

    const commitRes = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/review/commit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decisions: {} }),
    });
    assert.equal(commitRes.status, 403);
  } finally {
    await srv.close();
  }
});

test('WUI-20: launching review --web with zero pending proposals starts cleanly', async () => {
  const { homeDir } = setupPersonalEnv();
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0, initialView: 'review' });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const propRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/proposals',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(propRes.status, 200);
    const propData = JSON.parse(propRes.body);
    assert.deepEqual(propData.proposals, []);

    const healthRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(JSON.parse(healthRes.body).initialView, 'review');
  } finally {
    await srv.close();
  }
});

test('WUI-21: editing an active personal memory from Browse commits the update and recompiles startup index', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  commitMarkdownFile(
    personalDir,
    'alpha-rule.md',
    `---\nsummary: Original rule summary\ntype: rule\nl0: line\n---\n\nOriginal body.\n`,
  );
  assert.equal(runCli(['compile'], { homeDir }).status, 0);
  const commitsBefore = Number(git(['-C', personalDir, 'rev-list', '--count', 'HEAD']));

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/memories/personal/alpha-rule/edit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: 'Updated rule summary',
        type: 'decision',
        status: 'active',
        l0: 'line',
        tags: ['core'],
        body: 'Updated body text.',
      }),
    });
    assert.equal(res.status, 200);
    const commitsAfter = Number(git(['-C', personalDir, 'rev-list', '--count', 'HEAD']));
    assert.equal(commitsAfter, commitsBefore + 1);

    const l0 = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
    assert.match(l0, /Updated rule summary/);

    const detailRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/memories/personal/alpha-rule',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(detailRes.status, 200);
    const detail = JSON.parse(detailRes.body).entry;
    assert.equal(detail.summary, 'Updated rule summary');
    assert.equal(detail.type, 'decision');
    assert.match(detail.body, /Updated body text/);
  } finally {
    await srv.close();
  }
});

test('WUI-22: editing an active memory with a secret or machine path is blocked by hygiene', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  commitMarkdownFile(
    personalDir,
    'alpha-rule.md',
    `---\nsummary: Original rule summary\ntype: rule\n---\n\nOriginal body.\n`,
  );
  const headBefore = git(['-C', personalDir, 'rev-parse', 'HEAD']);

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/memories/personal/alpha-rule/edit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: 'Bad update',
        type: 'rule',
        l0: 'line',
        tags: [],
        body: 'Leaked path /Users/example/private.key',
      }),
    });
    assert.equal(res.status, 400);
    const data = JSON.parse(res.body);
    assert.ok(Array.isArray(data.findings) && data.findings.length > 0);
    assert.equal(git(['-C', personalDir, 'rev-parse', 'HEAD']), headBefore);
  } finally {
    await srv.close();
  }
});

test('WUI-23: deleting an active personal memory from Browse removes file, commits, and updates startup index', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  commitMarkdownFile(
    personalDir,
    'alpha-rule.md',
    `---\nsummary: Removable rule\ntype: rule\nl0: line\n---\n\nTo be deleted.\n`,
  );
  assert.equal(runCli(['compile'], { homeDir }).status, 0);
  assert.match(fs.readFileSync(getCompiledL0Path(homeDir), 'utf8'), /`alpha-rule`/);

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/memories/personal/alpha-rule/delete',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    assert.equal(res.status, 200);
    assert.equal(fs.existsSync(path.join(personalDir, 'alpha-rule.md')), false);
    assert.doesNotMatch(fs.readFileSync(getCompiledL0Path(homeDir), 'utf8'), /`alpha-rule`/);

    const listRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/memories',
      headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
    });
    assert.equal(listRes.status, 200);
    assert.deepEqual(JSON.parse(listRes.body).entries, []);
  } finally {
    await srv.close();
  }
});

test('WUI-24: read-only mode blocks Browse memory edit and delete endpoints with 403 Forbidden', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  commitMarkdownFile(
    personalDir,
    'alpha-rule.md',
    `---\nsummary: Protected rule\ntype: rule\n---\n\nProtected body.\n`,
  );
  const headBefore = git(['-C', personalDir, 'rev-parse', 'HEAD']);

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0, readOnly: true });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const headers = {
      Host: `127.0.0.1:${srv.port}`,
      Origin: `http://127.0.0.1:${srv.port}`,
      Cookie: cookie,
      'X-Faber-Request': '1',
      'Content-Type': 'application/json',
    };

    const editRes = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/memories/personal/alpha-rule/edit',
      headers,
      body: JSON.stringify({ summary: 'X', body: 'Y' }),
    });
    assert.equal(editRes.status, 403);

    const delRes = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/memories/personal/alpha-rule/delete',
      headers,
      body: '{}',
    });
    assert.equal(delRes.status, 403);
    assert.equal(git(['-C', personalDir, 'rev-parse', 'HEAD']), headBefore);
  } finally {
    await srv.close();
  }
});

test('WUI-09 regression: the served client script parses, so the page can load its data', () => {
  // A single `\n` inside the client template literal becomes a raw newline in a quoted string and stops the whole page.
  assert.doesNotThrow(() => new vm.Script(getWebClientJs(), { filename: 'app.js' }));
});

test('17/MAU-26: saving an entry in the web UI keeps its review_at', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  commitMarkdownFile(personalDir, 'dated.md', '---\nsummary: Dated rule\ntype: rule\nreview_at: 2027-01-31\n---\n\nOld body.\n');
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await rawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/api/memories/personal/dated/edit',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
        Cookie: cookie,
        'X-Faber-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: 'New body.' }),
    });
    assert.equal(res.status, 200);
    const saved = git(['-C', personalDir, 'show', 'HEAD:dated.md']);
    assert.match(saved, /New body\./);
    assert.match(saved, /^review_at: 2027-01-31$/m);
  } finally {
    await srv.close();
  }
});

test('WUI-28: every entry says how it reaches a new session, and the health figures count the rules only', async () => {
  const { homeDir, personalDir } = setupPersonalEnv();
  const add = (id: string, l0: string, status = 'active') =>
    commitMarkdownFile(personalDir, `${id}.md`, `---\nsummary: Summary of ${id}\ntype: rule\nl0: ${l0}\nstatus: ${status}\n---\n\n${'Long text. '.repeat(40)}\n`);
  add('a-line', 'line');
  add('b-line', 'line');
  add('c-search', 'none');
  add('d-old', 'line', 'deprecated');
  add('z-always', 'always');
  const loads = () => {
    const state = getStartupState(loadConfig(homeDir));
    return { ...state, line: state.entryTokens };
  };
  const all = loads();
  assert.deepEqual([all.loaded, all.leftOut], [3, 0]);

  // Room for two lines only: the always entry stays, the last listed one is left out.
  disableL0Expand(homeDir);
  const config = loadConfig(homeDir);
  config.tokenBudget = loads().entryTokens - 1;
  saveConfig(config, homeDir);
  assert.equal(compileGlobalL0(config, { homeDir }).ok, true);
  assert.equal(getStartupState(config).output, fs.readFileSync(getCompiledL0Path(homeDir), 'utf8'));

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const headers = { Host: `127.0.0.1:${srv.port}`, Cookie: await authenticate(srv.port, srv.token) };
    const get = async (url: string) => JSON.parse((await rawHttpRequest({ port: srv.port, path: url, headers })).body);
    const states = (entries: any[]) => Object.fromEntries(entries.map((e) => [e.id, e.startup]));
    const expected = { 'a-line': 'line', 'b-line': 'left-out', 'c-search': 'search', 'z-always': 'line' };
    assert.deepEqual(states((await get('/api/memories')).entries), expected);
    assert.deepEqual(states((await get('/api/memories?status=all')).entries), { ...expected, 'd-old': null });
    assert.deepEqual(states((await get('/api/memories/search?q=summary')).entries), expected);
    const { startup, l0Tokens, tokenBudget } = (await get('/api/health')).status;
    assert.deepEqual([startup.loaded, startup.leftOut], [2, 1]);
    assert.ok(startup.entryTokens <= tokenBudget && startup.entryTokens < l0Tokens);

    // With room for more than the lines, whole texts fill the budget.
    config.tokenBudget = 1500;
    config.l0Expand = true;
    saveConfig(config, homeDir);
    assert.equal(states((await get('/api/memories')).entries)['a-line'], 'full');
  } finally {
    await srv.close();
  }
});

test('WUI-29: Browse filters by how entries load, with counts, and Health leads to the ones that do not fit', async () => {
  const entries = [['one', 'line'], ['two', 'left-out'], ['three', 'left-out'], ['four', 'search']].map(([id, startup]) => ({
    id, startup, scope: 'personal', space: 'personal', type: 'rule', status: 'active', summary: `Summary ${id}`, tags: [],
  }));
  const page = await openPage((_method, url) => {
    if (url === '/api/health') return { status: { tokenBudget: 1500, l0Tokens: 1637, startup: { entryTokens: 1470, loaded: 1, leftOut: 2 } } };
    if (url.startsWith('/api/memories')) return { entries };
    return {};
  });
  const tabs = () => [...String(page.$('loading-tabs').innerHTML).matchAll(/data-load="([\w-]*)"[^>]*>([^<]+) <strong>(\d+)</g)].map((m) => [m[1], m[2], Number(m[3])]);
  const cards = () => [...String(page.$('memory-list').innerHTML).matchAll(/data-id="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs(), [['', 'All', 4], ['line', 'One line at startup', 1], ['left-out', 'Does not fit', 2], ['search', 'Search only', 1]]);
  page.$('loading-tabs').handlers.click({ target: { closest: () => ({ dataset: { load: 'line' } }) } });
  assert.deepEqual(cards(), ['one']);
  assert.match(page.$('memory-list').innerHTML, /load-line" title="[^"]+">One line at startup/);

  assert.equal(page.$('startup-mini-pill').textContent, 'Startup: 98% full, 2 left out');
  assert.match(page.$('health-kpis').innerHTML, /2 more are meant for startup but do not fit/);
  page.$('health-kpis').handlers.click({ target: { closest: () => ({}) } });
  assert.deepEqual(cards(), ['two', 'three']);
});
