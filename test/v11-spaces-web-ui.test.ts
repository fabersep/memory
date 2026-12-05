import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import {
  CLAUDE_LOCAL_REL,
  gitInitSoloRepo,
  loadConfig,
  readHeadFile,
  startWebServer,
} from '../src/index.js';
import { commitMarkdownFile, git, makeTempDir, runCli } from './helpers.js';

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function httpRequest(
  port: number,
  method: string,
  reqPath: string,
  options: { headers?: Record<string, string>; body?: string } = {},
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers: options.headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function loginCookie(port: number, token: string): Promise<string> {
  const res = await httpRequest(port, 'GET', `/auth?token=${token}`);
  assert.equal(res.status, 302);
  const setCookie = res.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie || '';
  return raw.split(';')[0];
}

test('SPC-75..SPC-80, SPC-119..SPC-123: Web UI spaces, projects toggle, move with hygiene, security guards, read-only', async () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const personalDir = path.join(tmp, 'personal');
  fs.mkdirSync(path.join(userHome, '.claude'), { recursive: true });
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  commitMarkdownFile(personalDir, 'p-rule.md', `---\nsummary: Personal web rule\ntype: rule\n---\n\nPersonal body.\n`);

  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  git(['-C', projDir, 'remote', 'add', 'origin', 'https://git.example.com/org/web-proj.git']);

  const prevHome = process.env.FABER_USER_HOME;
  process.env.FABER_USER_HOME = userHome;

  const srv = await startWebServer({ homeDir, cwd: projDir, port: 0, idleTimeoutMinutes: 0 });
  try {
    const cookie = await loginCookie(srv.port, srv.token);
    const origin = `http://127.0.0.1:${srv.port}`;
    const mutHeaders = {
      Cookie: cookie,
      Origin: origin,
      'X-Faber-Request': '1',
      'Content-Type': 'application/json',
    };

    // SPC-79: add space acme from web UI
    const addRes = await httpRequest(srv.port, 'POST', '/api/spaces', {
      headers: mutHeaders,
      body: JSON.stringify({ name: 'acme', submitMode: 'auto', everywhere: false }),
    });
    assert.equal(addRes.status, 200, addRes.body);
    const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;
    commitMarkdownFile(acmePath, 'acme-web.md', `---\nsummary: Acme web rule\ntype: rule\n---\n\nAcme body.\n`);

    // Remember project so it appears on Projects page
    assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: projDir }).status, 0);
    assert.equal(runCli(['space', 'disable', 'acme'], { homeDir, userHome, cwd: projDir }).status, 0);

    // SPC-75: sidebar spaces list with default first, entry counts, activation, remote, syncState
    const spRes = await httpRequest(srv.port, 'GET', '/api/spaces', { headers: { Cookie: cookie } });
    assert.equal(spRes.status, 200);
    const spJson = JSON.parse(spRes.body) as { spaces: { name: string; label: string; activeEntries: number; syncState: string }[] };
    assert.equal(spJson.spaces[0].name, 'personal');
    assert.equal(spJson.spaces[0].label, 'Personal (default)');
    assert.equal(spJson.spaces[0].activeEntries, 1);
    assert.ok(spJson.spaces.some((s) => s.name === 'acme' && s.activeEntries === 1));

    // SPC-76: selecting a space shows only its entries
    const acmeMem = await httpRequest(srv.port, 'GET', '/api/memories?space=acme', {
      headers: { Cookie: cookie },
    });
    assert.equal(acmeMem.status, 200);
    const acmeEntries = (JSON.parse(acmeMem.body) as { entries: { id: string }[] }).entries;
    assert.deepEqual(acmeEntries.map((e) => e.id), ['acme-web']);

    // SPC-80: space toggle without session cookie -> 401
    const noCookie = await httpRequest(srv.port, 'POST', '/api/projects/toggle', {
      headers: { Origin: origin, 'X-Faber-Request': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'git.example.com/org/web-proj', space: 'acme', enabled: true }),
    });
    assert.equal(noCookie.status, 401);

    // SPC-119: foreign Host -> 403
    const badHost = await httpRequest(srv.port, 'POST', '/api/projects/toggle', {
      headers: { ...mutHeaders, Host: 'evil.example.com' },
      body: JSON.stringify({ projectId: 'git.example.com/org/web-proj', space: 'acme', enabled: true }),
    });
    assert.equal(badHost.status, 403);

    // SPC-120: foreign Origin -> 403
    const badOrigin = await httpRequest(srv.port, 'POST', '/api/projects/toggle', {
      headers: { ...mutHeaders, Origin: 'https://evil.example.com' },
      body: JSON.stringify({ projectId: 'git.example.com/org/web-proj', space: 'acme', enabled: true }),
    });
    assert.equal(badOrigin.status, 403);

    // SPC-121: missing X-Faber-Request header -> 403
    const noHeader = await httpRequest(srv.port, 'POST', '/api/projects/toggle', {
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'git.example.com/org/web-proj', space: 'acme', enabled: true }),
    });
    assert.equal(noHeader.status, 403);

    // SPC-77: valid toggle enables acme and writes project index file
    const toggleOk = await httpRequest(srv.port, 'POST', '/api/projects/toggle', {
      headers: mutHeaders,
      body: JSON.stringify({ projectId: 'git.example.com/org/web-proj', space: 'acme', enabled: true }),
    });
    assert.equal(toggleOk.status, 200, toggleOk.body);
    assert.ok(fs.existsSync(path.join(projDir, CLAUDE_LOCAL_REL)));

    // SPC-123: edit with machine path + targetSpace -> blocked by hygiene, no move starts
    const badMove = await httpRequest(srv.port, 'POST', '/api/memories/personal/p-rule/edit', {
      headers: mutHeaders,
      body: JSON.stringify({
        summary: 'Personal web rule',
        body: 'Path is /Users/alice/secret/repo',
        targetSpace: 'acme',
      }),
    });
    assert.equal(badMove.status, 400);
    assert.match(badMove.body, /hygiene/i);
    assert.equal(readHeadFile(acmePath, 'p-rule.md'), null);

    // SPC-78: valid edit with targetSpace moves entry to acme
    const okMove = await httpRequest(srv.port, 'POST', '/api/memories/personal/p-rule/edit', {
      headers: mutHeaders,
      body: JSON.stringify({
        summary: 'Personal web rule moved',
        body: 'Clean updated body.',
        targetSpace: 'acme',
      }),
    });
    assert.equal(okMove.status, 200, okMove.body);
    assert.ok(readHeadFile(acmePath, 'p-rule.md') !== null);
    assert.equal(readHeadFile(personalDir, 'p-rule.md'), null);
  } finally {
    await srv.close();
  }

  // SPC-122: read-only mode refuses add space, toggle space, and move with 403
  const roSrv = await startWebServer({ homeDir, cwd: projDir, port: 0, idleTimeoutMinutes: 0, readOnly: true });
  try {
    const cookie = await loginCookie(roSrv.port, roSrv.token);
    const roHeaders = {
      Cookie: cookie,
      Origin: `http://127.0.0.1:${roSrv.port}`,
      'X-Faber-Request': '1',
      'Content-Type': 'application/json',
    };
    const r1 = await httpRequest(roSrv.port, 'POST', '/api/spaces', {
      headers: roHeaders,
      body: JSON.stringify({ name: 'ro-new' }),
    });
    const r2 = await httpRequest(roSrv.port, 'POST', '/api/projects/toggle', {
      headers: roHeaders,
      body: JSON.stringify({ projectId: 'git.example.com/org/web-proj', space: 'acme', enabled: false }),
    });
    const r3 = await httpRequest(roSrv.port, 'POST', '/api/memories/personal/p-rule/edit', {
      headers: roHeaders,
      body: JSON.stringify({ targetSpace: 'acme' }),
    });
    assert.equal(r1.status, 403);
    assert.equal(r2.status, 403);
    assert.equal(r3.status, 403);
  } finally {
    await roSrv.close();
    if (prevHome === undefined) delete process.env.FABER_USER_HOME;
    else process.env.FABER_USER_HOME = prevHome;
  }
});

test('SPC-89 & SPC-90: docs/guide.md explains spaces and docs/how-it-works.md walks through session rules', () => {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
  const guide = fs.readFileSync(path.join(repoRoot, 'docs', 'guide.md'), 'utf8');
  assert.match(guide, /Personal \(default\)/);
  assert.match(guide, /Everywhere versus enabled projects/i);
  assert.match(guide, /Precedence/i);
  assert.match(guide, /faber-memory move/);
  assert.match(guide, /faber-memory config export/);
  assert.match(guide, /Migration/i);

  const howItWorks = fs.readFileSync(path.join(repoRoot, 'docs', 'how-it-works.md'), 'utf8');
  assert.match(howItWorks, /Global startup index/i);
  assert.match(howItWorks, /Project index per engine/i);
  assert.match(howItWorks, /CLAUDE\.local\.md/);
  assert.match(howItWorks, /\.agents\/rules\/faber-memory-spaces\.md/);
  assert.match(howItWorks, /index:project/);
  assert.match(howItWorks, /memory_search/);
  assert.match(howItWorks, /memory_get/);
});
