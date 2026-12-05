import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { gitInitSoloRepo, loadConfig } from '../src/index.js';
import { CLI_BIN, commitMarkdownFile, git, makeTempDir, runCli } from './helpers.js';

type Msg = Record<string, any>;

function fixture(t: TestContext) {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', path.join(tmp, 'personal')], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;
  commitMarkdownFile(acmePath, 'acme-rule.md', `---\nsummary: Acme project rule\ntype: rule\n---\n\nAcme.\n`);
  const repoA = path.join(tmp, 'repo-a');
  const repoB = path.join(tmp, 'repo-b');
  for (const [repo, name] of [[repoA, 'app'], [repoB, 'other']]) {
    gitInitSoloRepo(repo);
    git(['-C', repo, 'remote', 'add', 'origin', `https://git.example.com/org/${name}.git`]);
  }
  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: repoA }).status, 0);
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(outside);
  return { homeDir, userHome, repoA, repoB, outside };
}

/** Starts the real stdio server and gives a line-based client for it. */
function startServer(t: TestContext, f: ReturnType<typeof fixture>, cwd: string) {
  const proc = spawn(process.execPath, [CLI_BIN, 'serve'], {
    cwd,
    env: { ...process.env, FABER_MEMORY_HOME: f.homeDir, FABER_USER_HOME: f.userHome },
  });
  t.after(() => proc.kill());
  const inbox: Msg[] = [];
  const waiters: (() => void)[] = [];
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    inbox.push(JSON.parse(line));
    waiters.splice(0).forEach((w) => w());
  });
  const send = (msg: Msg) => proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  const next = async (match: (m: Msg) => boolean): Promise<Msg> => {
    const deadline = Date.now() + 8000;
    for (;;) {
      const i = inbox.findIndex(match);
      if (i >= 0) return inbox.splice(i, 1)[0];
      if (Date.now() > deadline) assert.fail('Timed out waiting for a server message');
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, 200);
      });
    }
  };
  const projectIndex = async (id: number) => {
    send({ id, method: 'tools/call', params: { name: 'memory_get', arguments: { ids: ['index:project'] } } });
    const res = await next((m) => m.id === id);
    return JSON.parse(res.result.content[0].text).entries[0];
  };
  return { send, next, projectIndex, inbox };
}

const uri = (p: string) => pathToFileURL(p).href;

test('SPC-127 (transport): roots from two repositories over stdio give no project', async (t) => {
  const f = fixture(t);
  const c = startServer(t, f, f.repoA);
  c.send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: { roots: { listChanged: true } } } });
  await c.next((m) => m.id === 1);
  c.send({ method: 'notifications/initialized' });
  const req = await c.next((m) => m.method === 'roots/list');
  c.send({ id: req.id, result: { roots: [{ uri: uri(f.repoA) }, { uri: uri(f.repoB) }] } });
  const entry = await c.projectIndex(2);
  assert.equal(entry.body, '');
  assert.match(entry.note, /no project detected/i);
});

test('FR-05 (transport): one reported root names the project, and a root change is followed', async (t) => {
  const f = fixture(t);
  const c = startServer(t, f, f.outside);
  c.send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: { roots: { listChanged: true } } } });
  await c.next((m) => m.id === 1);
  c.send({ method: 'notifications/initialized' });
  // Antigravity answers the first request with no roots; the working directory fallback applies.
  const first = await c.next((m) => m.method === 'roots/list');
  c.send({ id: first.id, result: { roots: [] } });
  assert.match((await c.projectIndex(2)).note, /no project detected/i);

  c.send({ method: 'notifications/roots/list_changed' });
  const second = await c.next((m) => m.method === 'roots/list');
  assert.notEqual(second.id, first.id);
  c.send({ id: second.id, result: { roots: [{ uri: uri(f.repoA) }] } });
  const entry = await c.projectIndex(3);
  assert.ok(entry.body.includes('acme-rule'), entry.body);
});

test('FR-05 (transport): a client without roots gets no roots request and the working directory is used', async (t) => {
  const f = fixture(t);
  const c = startServer(t, f, f.repoA);
  c.send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } });
  await c.next((m) => m.id === 1);
  c.send({ method: 'notifications/initialized' });
  const entry = await c.projectIndex(2);
  assert.ok(entry.body.includes('acme-rule'), entry.body);
  assert.equal(c.inbox.filter((m) => m.method === 'roots/list').length, 0);
});

test('FR-05 (transport): an error answer to roots/list keeps the working-directory fallback and gets no reply', async (t) => {
  const f = fixture(t);
  const c = startServer(t, f, f.repoA);
  c.send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: { roots: {} } } });
  await c.next((m) => m.id === 1);
  c.send({ method: 'notifications/initialized' });
  const req = await c.next((m) => m.method === 'roots/list');
  c.send({ id: req.id, error: { code: -32601, message: 'no roots' } });
  const entry = await c.projectIndex(2);
  assert.ok(entry.body.includes('acme-rule'), entry.body);
  assert.equal(c.inbox.filter((m) => m.id === req.id).length, 0);
});
