import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { auditEntries, AUDIT_PAIRWISE_LIMIT, formatAuditReport } from '../src/audit.js';
import { getCompiledL0Path } from '../src/config.js';
import {
  parseMarkdownWithFrontmatter,
  serializeEntryMarkdown,
  validateFrontmatter,
} from '../src/frontmatter.js';
import { computeSimilarity, BM25Index } from '../src/bm25.js';
import { applyProposalFilesToDir } from '../src/proposals.js';
import { MemoryEntry, Proposal } from '../src/types.js';
import { commitMarkdownFile, git, makeTempDir, runCli } from './helpers.js';

const NOW = Date.parse('2026-06-15T12:00:00Z');

function entry(id: string, over: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id,
    scope: 'personal',
    space: 'personal',
    filePath: `${id}.md`,
    summary: `Summary of ${id}`,
    type: 'rule',
    tags: [],
    status: 'active',
    l0: 'line',
    body: `Body of ${id}.`,
    links: [],
    ...over,
  };
}

const audit = (entries: MemoryEntry[], staleDays = 90) =>
  auditEntries(entries, { nowMs: NOW, staleDays });

function fm(extra: string, summary = 'A rule'): string {
  return `---\nsummary: ${summary}\ntype: rule\n${extra}---\n\nBody text.\n`;
}

function setup(): { tmp: string; homeDir: string; userHome: string; personalDir: string } {
  const tmp = makeTempDir('v17-');
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const personalDir = path.join(tmp, 'personal');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  return { tmp, homeDir, userHome, personalDir };
}

function snapshot(dir: string): string {
  const files = fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => path.join(d.parentPath, d.name))
    .sort();
  const h = crypto.createHash('sha256');
  for (const f of files) {
    h.update(f);
    h.update(fs.readFileSync(f));
  }
  return h.digest('hex');
}

test('MAU-01: audit is read-only and exits 0 with findings', () => {
  const { tmp, homeDir, userHome, personalDir } = setup();
  commitMarkdownFile(personalDir, 'a.md', fm('review_at: 2000-01-01\n', 'Old one'));
  commitMarkdownFile(personalDir, 'b.md', fm('superseded_by: gone\n', 'Other'));
  const head = git(['-C', personalDir, 'rev-parse', 'HEAD']);
  const before = snapshot(tmp);
  const res = runCli(['audit'], { homeDir, userHome, cwd: tmp });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /review-overdue/);
  assert.match(res.stdout, /broken-reference/);
  assert.equal(snapshot(tmp), before);
  assert.equal(git(['-C', personalDir, 'rev-parse', 'HEAD']), head);
  assert.equal(git(['-C', personalDir, 'status', '--porcelain']), '');
});

test('MAU-02: missing or corrupt config exits 1', () => {
  const tmp = makeTempDir('v17-');
  const homeDir = path.join(tmp, 'home');
  const missing = runCli(['audit'], { homeDir, cwd: tmp });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /setup/);
  fs.mkdirSync(homeDir, { recursive: true });
  fs.writeFileSync(path.join(homeDir, 'config.json'), '{ nope');
  assert.equal(runCli(['audit'], { homeDir, cwd: tmp }).status, 1);
});

test('MAU-20: invalid --stale-days and unknown options exit 1', () => {
  const { tmp, homeDir, userHome } = setup();
  for (const args of [['--stale-days', '0'], ['--stale-days', 'x'], ['--nope']]) {
    const res = runCli(['audit', ...args], { homeDir, userHome, cwd: tmp });
    assert.equal(res.status, 1, args.join(' '));
  }
});

test('MAU-03/MAU-21/MAU-16: strict exit codes and empty store', () => {
  const { tmp, homeDir, userHome, personalDir } = setup();
  const empty = runCli(['audit', '--strict'], { homeDir, userHome, cwd: tmp });
  assert.equal(empty.status, 0);
  assert.match(empty.stdout, /Nothing to audit/);
  assert.equal(JSON.parse(runCli(['audit', '--json'], { homeDir, userHome, cwd: tmp }).stdout).entriesChecked, 0);
  commitMarkdownFile(personalDir, 'a.md', fm('', 'Fine'));
  const clean = runCli(['audit', '--strict'], { homeDir, userHome, cwd: tmp });
  assert.equal(clean.status, 0);
  assert.match(clean.stdout, /No findings/);
  commitMarkdownFile(personalDir, 'b.md', fm('review_at: 2000-01-01\n', 'Due'));
  assert.equal(runCli(['audit', '--strict'], { homeDir, userHome, cwd: tmp }).status, 1);
});

test('MAU-04/MAU-05: duplicates across spaces and same id', () => {
  const { tmp, homeDir, userHome, personalDir } = setup();
  const teamDir = path.join(tmp, 'team');
  assert.equal(
    runCli(['space', 'add', 'acme', '--path', teamDir, '--everywhere', '--yes'], { homeDir, userHome }).status,
    0,
  );
  const text = 'Always run the full test suite before merging any pull request to main.';
  commitMarkdownFile(personalDir, 'run-tests.md', `---\nsummary: Run tests before merge\ntype: rule\n---\n\n${text}\n`);
  commitMarkdownFile(teamDir, 'test-first.md', `---\nsummary: Run tests before merge\ntype: rule\n---\n\n${text}\n`);
  commitMarkdownFile(personalDir, 'shared.md', fm('', 'Alpha topic about bananas'));
  commitMarkdownFile(teamDir, 'shared.md', fm('', 'Completely different zebra story'));
  const res = runCli(['audit', '--json'], { homeDir, userHome, cwd: tmp });
  assert.equal(res.status, 0, res.stderr);
  const report = JSON.parse(res.stdout);
  const dups = report.findings.filter((f: { kind: string }) => f.kind === 'duplicate');
  const similar = dups.find((f: { reason: string }) => f.reason === 'similar-text');
  assert.ok(similar.similarity >= 0.7);
  assert.deepEqual(similar.entries.map((e: { space: string }) => e.space).sort(), ['acme', 'personal']);
  assert.ok(dups.some((f: { reason: string }) => f.reason === 'same-id'));
});

test('MAU-06/MAU-07: possible contradictions and non-contradictions', () => {
  const r = audit([
    entry('tabs-yes', { summary: 'Always use tabs for indentation', body: 'Tabs.' }),
    entry('tabs-no', { summary: "Never use tabs for indentation", body: 'Spaces only, please.' }),
    entry('x1', { summary: 'Never push to main', body: 'Alpha.' }),
    entry('x2', { summary: 'Never delete branches', body: 'Beta.' }),
    entry('x3', { summary: 'Avoid zebra paintings', body: 'Gamma.' }),
    entry('x4', { summary: 'Prefer concise commit messages', body: 'Delta.' }),
  ]);
  const contra = r.findings.filter((f) => f.kind === 'contradiction');
  assert.equal(contra.length, 1);
  assert.deepEqual(contra[0].entries.map((e) => e.id), ['tabs-no', 'tabs-yes']);
  // duplicates with opposite polarity are duplicates, not contradictions
  const same = 'Use tabs for indentation in every file of the project repository always.';
  const d = audit([
    entry('d1', { summary: same, body: same }),
    entry('d2', { summary: `Never ${same}`, body: same }),
  ]);
  assert.equal(d.counts.contradiction, 0);
  assert.equal(d.counts.duplicate, 1);
  assert.equal(audit([entry('n1', { summary: "Don't", body: 'a' }), entry('n2', { summary: 'Never', body: 'b' })]).counts.contradiction, 0);
});

test('MAU-08/MAU-09/MAU-23: broken references', () => {
  const r = audit([
    entry('real'),
    entry('s1', { status: 'superseded', superseded_by: 'gone', links: [] }),
    entry('s2', { status: 'superseded' }),
    entry('s3', { superseded_by: 's3' }),
    entry('l1', { links: ['missing.md'] }),
    entry('l2', { links: ['https://x.example/a.md', '#top', 'docs/gone.md', 'real.md', './real.md#part', 'mailto:a@b.c'] }),
    entry('l3', { links: ['Real.md'] }),
  ]);
  const refs = r.findings.filter((f) => f.kind === 'broken-reference');
  assert.deepEqual(
    refs.map((f) => `${f.entries[0].id}:${f.reason}`).sort(),
    ['l1:missing-link', 'l3:missing-link', 's1:missing-superseded-by', 's2:empty-superseded-by', 's3:self-superseded-by'],
  );
});

test('MAU-10/MAU-11/MAU-22: stale entries and boundaries', () => {
  const entries = [
    entry('fresh', { last_verified: '2026-06-15' }),
    entry('edge', { last_verified: '2026-03-17' }), // exactly 90 days
    entry('old', { last_verified: '2026-03-16' }), // 91 days
    entry('ancient', { last_verified: '2000-01-01' }),
    entry('none'),
    entry('bad', { last_verified: 'soon' }),
    entry('impossible', { last_verified: '2026-02-30' }),
  ];
  const r = audit(entries);
  assert.deepEqual(r.findings.filter((f) => f.kind === 'stale').map((f) => f.entries[0].id), ['ancient', 'old']);
  assert.equal(r.findings.find((f) => f.entries[0].id === 'old')?.ageDays, 91);
  assert.equal(audit(entries, 100000).counts.stale, 0);
});

test('MAU-12/MAU-22: review_at overdue oldest first, today is due', () => {
  const r = audit([
    entry('a', { review_at: '2001-01-01' }),
    entry('b', { review_at: '2000-06-01' }),
    entry('today', { review_at: '2026-06-15' }),
    entry('future', { review_at: '2999-01-01' }),
  ]);
  assert.deepEqual(
    r.findings.filter((f) => f.kind === 'review-overdue').map((f) => f.entries[0].id),
    ['b', 'a', 'today'],
  );
});

test('MAU-13/MAU-24: review_at validation', () => {
  const ok = (v: unknown) => validateFrontmatter({ summary: 's', type: 'rule', review_at: v }, 'personal');
  assert.equal(ok('2026-12-31').frontmatter?.review_at, '2026-12-31');
  assert.equal(ok('').frontmatter?.review_at, undefined);
  assert.ok(ok('').frontmatter);
  for (const bad of ['2026-13-45', 'tomorrow', '2026-02-30', '2026-1-1']) {
    assert.match(ok(bad).errors[0], /review_at/, bad);
  }
  assert.ok(ok(undefined).frontmatter);
});

test('MAU-14/MAU-26: review_at kept by serialization, absent from L0 and search', () => {
  const md = serializeEntryMarkdown({ summary: 'Keep dates', type: 'rule', l0: 'line', review_at: '2031-04-05' }, 'Body.');
  assert.match(md, /^review_at: 2031-04-05$/m);
  const parsed = parseMarkdownWithFrontmatter(md);
  assert.equal(validateFrontmatter(parsed.rawFrontmatter, 'personal').frontmatter?.review_at, '2031-04-05');
  const { tmp, homeDir, userHome, personalDir } = setup();
  commitMarkdownFile(personalDir, 'dated.md', md);
  assert.equal(runCli(['compile'], { homeDir, userHome, cwd: tmp }).status, 0);
  const l0 = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
  assert.match(l0, /dated/);
  assert.ok(!l0.includes('2031-04-05'));
  const index = new BM25Index();
  index.rebuild([entry('e', { review_at: '2031-04-05' })]);
  assert.equal(index.search('2031-04-05').length, 0);
});

test('MAU-15: json shape and stable order', () => {
  const { tmp, homeDir, userHome, personalDir } = setup();
  commitMarkdownFile(personalDir, 'a.md', fm('review_at: 2000-01-01\nlast_verified: 2000-01-01\n', 'One'));
  commitMarkdownFile(personalDir, 'b.md', fm('superseded_by: gone\n', 'Two'));
  const a = runCli(['audit', '--json'], { homeDir, userHome, cwd: tmp }).stdout;
  const b = runCli(['audit', '--json'], { homeDir, userHome, cwd: tmp }).stdout;
  assert.equal(a, b);
  const j = JSON.parse(a);
  assert.equal(j.schemaVersion, 1);
  for (const k of ['today', 'staleDays', 'entriesChecked', 'pairwiseChecked', 'pairwiseLimit', 'truncated', 'counts', 'findings']) {
    assert.ok(k in j, k);
  }
  assert.equal(j.staleDays, 90);
  assert.deepEqual(
    j.findings.map((f: { kind: string }) => f.kind),
    ['broken-reference', 'review-overdue', 'stale'],
  );
});

test('MAU-19: only active entries are compared; uncommitted files are skipped', () => {
  const text = 'Identical text about running the migration scripts before each release.';
  const r = audit([
    entry('x', { summary: text, body: text }),
    entry('y', { summary: text, body: text, status: 'superseded', superseded_by: 'x' }),
  ]);
  assert.equal(r.counts.duplicate, 0);
  const { tmp, homeDir, userHome, personalDir } = setup();
  fs.writeFileSync(path.join(personalDir, 'wip.md'), fm('review_at: 2000-01-01\n', 'Uncommitted'));
  const j = JSON.parse(runCli(['audit', '--json'], { homeDir, userHome, cwd: tmp }).stdout);
  assert.equal(j.counts['review-overdue'], 0);
});

test('MAU-25: pair checks are limited and reported', () => {
  const many = Array.from({ length: AUDIT_PAIRWISE_LIMIT + 5 }, (_, i) =>
    entry(`e${String(i).padStart(5, '0')}`, { summary: `Unique${i} topic`, body: `Words${i}` }),
  );
  const r = audit(many);
  assert.equal(r.pairwiseChecked, AUDIT_PAIRWISE_LIMIT);
  assert.equal(r.pairwiseLimit, AUDIT_PAIRWISE_LIMIT);
  assert.equal(r.truncated, true);
  assert.match(formatAuditReport(r), /first 2000 active entries/);
});

test('MAU-17/MAU-18/MAU-27: doctor lists due entries as PASS', () => {
  const { tmp, homeDir, userHome, personalDir } = setup();
  commitMarkdownFile(personalDir, 'future.md', fm('review_at: 2999-01-01\n', 'Later'));
  const none = JSON.parse(runCli(['doctor', '--json'], { homeDir, userHome, cwd: tmp }).stdout);
  assert.ok(!none.checks.some((c: { id: string }) => c.id === 'review-due'));
  for (let i = 1; i <= 7; i++) {
    commitMarkdownFile(personalDir, `due${i}.md`, fm(`review_at: 2000-01-0${i}\n`, `Due ${i}`));
  }
  const base = runCli(['doctor', '--json'], { homeDir, userHome, cwd: tmp });
  const report = JSON.parse(base.stdout);
  const check = report.checks.find((c: { id: string }) => c.id === 'review-due');
  assert.equal(check.status, 'PASS');
  assert.match(check.details[0], /7 entries are due/);
  assert.match(check.details[0], /due1 \(review_at 2000-01-01\)/);
  assert.ok(!check.details[0].includes('due6'));
  assert.match(check.details[1], /2 more/);
  assert.match(check.hint, /faber-memory audit/);
  assert.equal(report.overall, none.overall);
  assert.equal(base.status, runCli(['doctor'], { homeDir, userHome, cwd: tmp }).status);
});

test('MAU-13 (end to end): an entry with an invalid review_at is not loaded and doctor names it', () => {
  const { tmp, homeDir, userHome, personalDir } = setup();
  commitMarkdownFile(personalDir, 'bad-date.md', fm('review_at: 2026-02-30\n', 'Bad date'));
  commitMarkdownFile(personalDir, 'good.md', fm('', 'Good'));
  const j = JSON.parse(runCli(['audit', '--json'], { homeDir, userHome, cwd: tmp }).stdout);
  assert.equal(j.entriesChecked, 1);
  const doctor = runCli(['doctor', '--json'], { homeDir, userHome, cwd: tmp }).stdout;
  assert.match(doctor, /review_at/);
});

test('audit rejects non-boolean flag values and its similarity matches the shared score', () => {
  const { tmp, homeDir, userHome } = setup();
  assert.equal(runCli(['audit', '--strict=false'], { homeDir, userHome, cwd: tmp }).status, 1);
  assert.equal(computeSimilarity('alpha beta gamma', 'alpha beta delta') > 0, true);
  const x = 'Run the migration scripts before every release of the service today.';
  const r = audit([entry('p', { summary: x, body: x }), entry('q', { summary: x, body: x + ' Extra.' })]);
  assert.equal(r.findings[0].similarity, Number(computeSimilarity(`${x} ${x}`, `${x} ${x} Extra.`).toFixed(3)));
});

test('MAU-26: an approved update keeps the entry review_at', () => {
  const dir = makeTempDir('v17-upd-');
  fs.writeFileSync(path.join(dir, 'keep.md'), serializeEntryMarkdown({ summary: 'Old', type: 'rule', review_at: '2030-01-02' }, 'Old body.'));
  applyProposalFilesToDir(dir, '', {
    id: 'p1', rootUuid: 'r', scope: 'personal', action: 'update', entryId: 'keep', targetId: 'keep',
    summary: 'New', type: 'rule', tags: [], body: 'New body.',
  } as unknown as Proposal);
  assert.match(fs.readFileSync(path.join(dir, 'keep.md'), 'utf8'), /^review_at: 2030-01-02$/m);
});
