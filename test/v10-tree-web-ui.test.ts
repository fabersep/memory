import test from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';
import {
  findTreeProposalForSpace,
  gitInitSoloRepo,
  loadConfig,
  saveConfig,
  serializeTreeFile,
  startWebServer,
  SUMMARY_TREE_FORMAT_VERSION,
  SummaryTree,
  TREE_FILENAME,
  UserConfig,
} from '../src/index.js';
import { commitMarkdownFile, makeTempDir } from './helpers.js';

test('CTI-146..CTI-150: Web UI tree page API (status, preview, create/move proposal, session auth)', async () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personalDir = path.join(tmp, 'personal');
  gitInitSoloRepo(personalDir);
  commitMarkdownFile(
    personalDir,
    'rule-1.md',
    '---\nsummary: First rule\ntype: rule\nl0: line\n---\n\nBody 1.\n',
  );
  commitMarkdownFile(
    personalDir,
    'rule-2.md',
    '---\nsummary: Second rule\ntype: rule\nl0: line\n---\n\nBody 2.\n',
  );
  const initialTree: SummaryTree = {
    formatVersion: SUMMARY_TREE_FORMAT_VERSION,
    categories: [
      { slug: 'cat-a', title: 'Cat A', description: 'Category A.', members: ['rule-1'], fingerprint: 'stale-fp', origin: 'manual' },
      { slug: 'cat-b', title: 'Cat B', description: 'Category B.', members: ['rule-2'], fingerprint: '', origin: 'manual' },
    ],
  };
  commitMarkdownFile(personalDir, TREE_FILENAME, serializeTreeFile(initialTree));

  const cfg: UserConfig = {
    version: 1,
    userTag: 'tester',
    tokenBudget: 1500,
    staleDays: 14,
    similarityThreshold: 0.45,
    roots: {},
    spaces: [{ uuid: 'uuid-p', name: 'personal', path: personalDir, everywhere: true, isDefault: true }],
    spacesMigrated: true,
  };
  saveConfig(cfg, homeDir);

  const server = await startWebServer({
    homeDir,
    cwd: tmp,
    port: 0,
  });

  try {
    const base = `http://127.0.0.1:${server.port}`;

    // CTI-150: request without session token is refused
    const unauth = await fetch(`${base}/api/tree/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ space: 'personal', tree: initialTree }),
    });
    assert.equal(unauth.status, 401);

    // Authenticate via /auth?token=...
    const authRes = await fetch(`${base}/auth?token=${encodeURIComponent(server.token)}`, {
      redirect: 'manual',
    });
    const cookie = authRes.headers.get('set-cookie')?.split(';')[0] || '';
    const headers = {
      Cookie: cookie,
      Origin: base,
      'X-Faber-Request': '1',
      'Content-Type': 'application/json',
    };

    // CTI-149: GET /api/tree shows stale categories & responsibility note
    const getRes = await fetch(`${base}/api/tree?space=personal`, { headers });
    assert.equal(getRes.status, 200);
    const getBody = (await getRes.json()) as {
      status: { staleSlugs: string[] };
      responsibilityNote: string;
    };
    assert.ok(getBody.status.staleSlugs.includes('cat-a'));
    assert.ok(getBody.responsibilityNote.toLowerCase().includes('responsibility'));

    // CTI-148: POST /api/tree/preview shows updated line and size before saving
    const editedTree: SummaryTree = {
      formatVersion: SUMMARY_TREE_FORMAT_VERSION,
      categories: [
        { slug: 'cat-a', title: 'Renamed A', description: 'Category A.', members: [], fingerprint: '', origin: 'manual' },
        { slug: 'cat-b', title: 'Cat B', description: 'Category B.', members: ['rule-1', 'rule-2'], fingerprint: '', origin: 'manual' },
        { slug: 'cat-c', title: 'New Cat C', description: 'Newly created category.', members: ['rule-1'], fingerprint: '', origin: 'manual' },
      ],
    };
    const prevRes = await fetch(`${base}/api/tree/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ space: 'personal', tree: editedTree }),
    });
    assert.equal(prevRes.status, 200);
    const prevBody = (await prevRes.json()) as { valid: boolean; text: string; estimatedTokens: number };
    assert.equal(prevBody.valid, true);
    assert.ok(prevBody.text.includes('New Cat C'));
    assert.ok(prevBody.estimatedTokens > 0);

    // CTI-146 & CTI-147: POST /api/tree/save creates a pending tree proposal with new category & moved entry
    const saveRes = await fetch(`${base}/api/tree/save`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ space: 'personal', tree: editedTree }),
    });
    assert.equal(saveRes.status, 200);
    const saveBody = (await saveRes.json()) as { ok: boolean; proposal: { id: string }; diff: string };
    assert.equal(saveBody.ok, true);
    assert.ok(saveBody.diff.includes('cat:personal:cat-c'));
    assert.ok(saveBody.diff.includes('rule-1'));
    assert.ok(findTreeProposalForSpace('uuid-p', homeDir));
  } finally {
    await server.close();
  }
});
