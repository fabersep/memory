import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { CLAUDE_LOCAL_REL, gitInitSoloRepo, loadConfig, readHeadFile, startWebServer } from '../src/index.js';
import { getWebClientJs, getWebIndexHtml } from '../src/web-assets.js';
import { commitMarkdownFile, git, makeTempDir, runCli } from './helpers.js';

function httpRequest(
  port: number,
  method: string,
  reqPath: string,
  options: { headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers: options.headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () =>
        resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
      );
    });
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

function setupHome(tmp: string): { homeDir: string; userHome: string; personalDir: string } {
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const personalDir = path.join(tmp, 'personal');
  fs.mkdirSync(path.join(userHome, '.claude'), { recursive: true });
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  return { homeDir, userHome, personalDir };
}

test('WUI-25..WUI-27: web search finds part of a word, ignores case and accents, BM25 first', async () => {
  const tmp = makeTempDir();
  const { homeDir, userHome, personalDir } = setupHome(tmp);
  commitMarkdownFile(personalDir, 'lang.md', `---\nsummary: Answer the owner in Turkish\ntype: preference\n---\n\nShort answers.\n`);
  commitMarkdownFile(personalDir, 'docs-lang.md', `---\nsummary: Docs language\ntype: rule\n---\n\nUser docs are written in Türkçe.\n`);
  commitMarkdownFile(personalDir, 'deploy-word.md', `---\nsummary: Deploy only from main\ntype: rule\n---\n\nUse the deploy script.\n`);
  commitMarkdownFile(personalDir, 'deployment-only.md', `---\nsummary: Deployments need a ticket\ntype: rule\n---\n\nEvery deployment has a ticket.\n`);

  const prevHome = process.env.FABER_USER_HOME;
  process.env.FABER_USER_HOME = userHome;
  const srv = await startWebServer({ homeDir, cwd: tmp, port: 0, idleTimeoutMinutes: 0 });
  try {
    const cookie = await loginCookie(srv.port, srv.token);
    const search = async (q: string): Promise<string[]> => {
      const res = await httpRequest(srv.port, 'GET', `/api/memories/search?q=${encodeURIComponent(q)}`, {
        headers: { Cookie: cookie },
      });
      assert.equal(res.status, 200, res.body);
      return (JSON.parse(res.body) as { entries: { id: string }[] }).entries.map((e) => e.id);
    };

    // WUI-25
    assert.ok((await search('turk')).includes('lang'));
    // WUI-26
    const upper = await search('TURK');
    assert.ok(upper.includes('lang'));
    assert.ok(upper.includes('docs-lang'));
    // WUI-27
    const dep = await search('deploy');
    assert.ok(dep.includes('deploy-word') && dep.includes('deployment-only'), dep.join(','));
    assert.ok(dep.indexOf('deploy-word') < dep.indexOf('deployment-only'));
  } finally {
    await srv.close();
    if (prevHome === undefined) delete process.env.FABER_USER_HOME;
    else process.env.FABER_USER_HOME = prevHome;
  }
});

test('SPC-142, SPC-144: space add asks the name and expands ~/ in the folder', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = setupHome(tmp);

  const res = runCli(['space', 'add'], {
    homeDir,
    userHome,
    input: 'Bad_Name\nacme\n~/spaces/acme\n\n\n',
    env: { FABER_MEMORY_ASSUME_TTY: '1' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Name/);
  assert.ok(res.stderr.length > 0, 'invalid name is refused with a message');
  const acme = loadConfig(homeDir).spaces?.find((s) => s.name === 'acme');
  assert.ok(acme);
  assert.equal(acme.path, path.join(userHome, 'spaces', 'acme'));
  assert.match(res.stdout, /space enable acme/);

  // Without a terminal and without a name: usage, nothing registered.
  const noTty = runCli(['space', 'add'], { homeDir, userHome });
  assert.equal(noTty.status, 1);
  assert.match(noTty.stderr, /Usage/);
});

test('SPC-143: space add inside a project turns the space on there', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = setupHome(tmp);
  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  git(['-C', projDir, 'remote', 'add', 'origin', 'https://git.example.com/org/add-here.git']);

  const res = runCli(['space', 'add', 'acme'], {
    homeDir,
    userHome,
    cwd: projDir,
    input: '\n\nn\n\n',
    env: { FABER_MEMORY_ASSUME_TTY: '1' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /this project now/);
  const proj = loadConfig(homeDir).projects?.['git.example.com/org/add-here'];
  assert.ok(proj, JSON.stringify(loadConfig(homeDir).projects));
  assert.deepEqual(proj.enabledSpaces, ['acme']);
  assert.ok(fs.existsSync(path.join(projDir, CLAUDE_LOCAL_REL)));
});

test('SPC-145, SPC-146: web UI edits and deletes an entry of a named space; page has the Spaces tab', async () => {
  const html = getWebIndexHtml();
  for (const id of ['view-spaces', 'space-add-form', 'projects-list', 'filter-space', 'edit-space']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  const js = getWebClientJs();
  assert.ok(js.includes('/api/spaces') && js.includes('/api/projects/toggle') && js.includes('/retarget'));

  const tmp = makeTempDir();
  const { homeDir, userHome, personalDir } = setupHome(tmp);
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;
  commitMarkdownFile(acmePath, 'acme-rule.md', `---\nsummary: Acme rule\ntype: rule\n---\n\nAcme body.\n`);
  const personalHeadBefore = git(['-C', personalDir, 'rev-parse', 'HEAD']).trim();

  const prevHome = process.env.FABER_USER_HOME;
  process.env.FABER_USER_HOME = userHome;
  const srv = await startWebServer({ homeDir, cwd: tmp, port: 0, idleTimeoutMinutes: 0 });
  try {
    const cookie = await loginCookie(srv.port, srv.token);
    const headers = {
      Cookie: cookie,
      Origin: `http://127.0.0.1:${srv.port}`,
      'X-Faber-Request': '1',
      'Content-Type': 'application/json',
    };

    // acme is off here, so only the space parameter finds the entry.
    const missing = await httpRequest(srv.port, 'GET', '/api/memories/team/acme-rule', { headers: { Cookie: cookie } });
    assert.equal(missing.status, 404);
    const detail = await httpRequest(srv.port, 'GET', '/api/memories/team/acme-rule?space=acme', {
      headers: { Cookie: cookie },
    });
    assert.equal(detail.status, 200, detail.body);

    const list = await httpRequest(srv.port, 'GET', '/api/memories?space=acme', { headers: { Cookie: cookie } });
    const listed = (JSON.parse(list.body) as { entries: { id: string; space?: string }[] }).entries;
    assert.deepEqual(listed.map((e) => [e.id, e.space]), [['acme-rule', 'acme']]);

    const edit = await httpRequest(srv.port, 'POST', '/api/memories/team/acme-rule/edit?space=acme', {
      headers,
      body: JSON.stringify({ summary: 'Acme rule edited', body: 'Edited body.' }),
    });
    assert.equal(edit.status, 200, edit.body);
    assert.match(readHeadFile(acmePath, 'acme-rule.md') || '', /Acme rule edited/);

    const del = await httpRequest(srv.port, 'POST', '/api/memories/team/acme-rule/delete?space=acme', {
      headers,
      body: '{}',
    });
    assert.equal(del.status, 200, del.body);
    assert.equal(readHeadFile(acmePath, 'acme-rule.md'), null);
    assert.equal(git(['-C', personalDir, 'rev-parse', 'HEAD']).trim(), personalHeadBefore);
  } finally {
    await srv.close();
    if (prevHome === undefined) delete process.env.FABER_USER_HOME;
    else process.env.FABER_USER_HOME = prevHome;
  }
});
