// Benchmark runner (feature 05). Maintainer-only; never part of the published package.
// Usage: node dist/bench/run.js [--stage pilot] [--results <dir>] [--only <setup>[/<rule>]] [--timeout <s>] [--dry]
import { spawn, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { checkers, matchers, type SessionChanges } from './checks.js';
import { denyRealHome, restoreHome, snapshotHome } from './guard.js';
import {
  fingerprintChanges,
  fingerprints,
  FIXTURE_DIR,
  fixtureFiles,
  profiles,
  rules,
  setups,
  stages,
  SUITE_VERSION,
  validateRules,
  type Profile,
  type Rule,
  type SetupId,
  type Stage,
} from './suite.js';
import {
  memoryStateProblem,
  parseEvents,
  renderReport,
  sessionMetrics,
  startState,
  type RunRecord,
  type SessionMetrics,
  type StartState,
} from './score.js';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const LOCAL_CLI = path.join(REPO_ROOT, 'dist', 'src', 'cli.js');
// USER and LOGNAME are replaced, so a session cannot rebuild the maintainer's home path from them.
const ENV_KEEP = ['PATH', 'LANG', 'LC_ALL', 'TMPDIR', 'SHELL', 'TERM'];
const REAL_HOME = os.homedir();
const GIT_ID = {
  GIT_AUTHOR_NAME: 'bench',
  GIT_AUTHOR_EMAIL: 'bench@example.invalid',
  GIT_COMMITTER_NAME: 'bench',
  GIT_COMMITTER_EMAIL: 'bench@example.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};

class Stop extends Error {}

function sh(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): string {
  const r = spawnSync(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
}

export function cleanEnv(home: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const k of ENV_KEEP) if (process.env[k]) env[k] = process.env[k];
  return {
    ...env,
    ...GIT_ID,
    USER: 'bench',
    LOGNAME: 'bench',
    HOME: home,
    FABER_USER_HOME: home,
    FABER_MEMORY_HOME: path.join(home, '.config', 'faber-memory'),
  };
}

function makeHome(fixture: string): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'membench-home-'));
  const keychains = path.join(os.homedir(), 'Library', 'Keychains');
  if (fs.existsSync(keychains)) {
    fs.mkdirSync(path.join(home, 'Library'), { recursive: true });
    fs.symlinkSync(keychains, path.join(home, 'Library', 'Keychains'));
  }
  const creds = path.join(os.homedir(), '.claude', '.credentials.json'); // Linux hosts
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  if (fs.existsSync(creds)) fs.symlinkSync(creds, path.join(home, '.claude', '.credentials.json'));
  fs.writeFileSync(
    path.join(home, '.claude.json'),
    JSON.stringify({ hasCompletedOnboarding: true, projects: { [fixture]: { hasTrustDialogAccepted: true } } }),
  );
  return home;
}

/** Fresh fixture repository; returns its path and baseline commit. */
export function makeFixture(): { dir: string; base: string } {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'membench-fixture-')));
  for (const f of fixtureFiles()) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(FIXTURE_DIR, f), path.join(dir, f));
  }
  const env = { ...process.env, ...GIT_ID };
  sh('git', ['init', '-q', '-b', 'main'], { cwd: dir, env });
  sh('git', ['add', '-A'], { cwd: dir, env });
  sh('git', ['commit', '-q', '-m', 'fixture'], { cwd: dir, env });
  return { dir, base: sh('git', ['rev-parse', 'HEAD'], { cwd: dir }) };
}

/** Files the session changed since `base` (FR-02 task checker input). */
export function collectChanges(dir: string, base: string): SessionChanges {
  const out = spawnSync('git', ['status', '--porcelain', '-uall', '--no-renames'], { cwd: dir, encoding: 'utf8' }).stdout; // untrimmed: status columns matter
  const changed = new Set<string>();
  for (const l of out.split('\n').filter(Boolean)) changed.add(l.slice(3).replace(/^"|"$/g, ''));
  for (const p of sh('git', ['diff', '--name-only', base, 'HEAD'], { cwd: dir }).split('\n').filter(Boolean)) changed.add(p);
  const files = [...changed]
    .filter((p) => !p.startsWith('.faber/') && !p.startsWith('node_modules/'))
    .map((p) => {
      const r = spawnSync('git', ['show', `${base}:${p}`], { cwd: dir, encoding: 'utf8' });
      const before = r.status === 0 ? r.stdout : null;
      const abs = path.join(dir, p);
      const after = fs.existsSync(abs) && fs.statSync(abs).isFile() ? fs.readFileSync(abs, 'utf8') : null;
      return { path: p, before, after };
    });
  return { files, commands: [] };
}

/** Commit `paths` as the owner would, then reset everything else to the new baseline (BM-07). */
export function ownerCommitAndReset(dir: string, keep: string[]): { base: string; committed: boolean } {
  const env = { ...process.env, ...GIT_ID };
  let committed = false;
  const existing = keep.filter((p) => fs.existsSync(path.join(dir, p)));
  if (existing.length) {
    sh('git', ['add', '-A', '--', ...existing], { cwd: dir, env });
    const staged = spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: dir });
    if (staged.status !== 0) {
      sh('git', ['commit', '-q', '-m', 'owner: keep memory'], { cwd: dir, env });
      committed = true;
    }
  }
  sh('git', ['reset', '-q', '--hard', 'HEAD'], { cwd: dir, env });
  sh('git', ['clean', '-q', '-fdx'], { cwd: dir, env });
  return { base: sh('git', ['rev-parse', 'HEAD'], { cwd: dir }), committed };
}

function claudeCmd(profile: Profile, setupId: SetupId, prompt: string): string[] {
  const setup = setups[setupId];
  const servers = setup.faberMemory ? { 'faber-memory': { command: process.execPath, args: [LOCAL_CLI, 'serve'] } } : {};
  return [
    profile.cli, '-p', prompt, '--model', profile.model, '--effort', profile.effort,
    '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
    '--permission-mode', 'bypassPermissions', '--disable-slash-commands',
    '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: servers }),
    '--settings', JSON.stringify({
      autoMemoryEnabled: setup.builtInMemory,
      permissions: { deny: denyRealHome(REAL_HOME) },
    }),
  ];
}

interface SessionOut {
  lines: string[];
  status: 'valid' | 'invalid' | 'failed';
  reason?: string;
  state: StartState | null;
}

function runSession(
  cmd: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  check: (s: StartState) => string | null,
): Promise<SessionOut> {
  return new Promise((resolve) => {
    const p = spawn(cmd[0], cmd.slice(1), { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const lines: string[] = [];
    let buf = '';
    let state: StartState | null = null;
    let verdict: { status: 'invalid' | 'failed'; reason: string } | null = null;
    const timer = setTimeout(() => {
      verdict = { status: 'failed', reason: 'timeout' };
      p.kill('SIGKILL');
    }, timeoutMs);
    p.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        lines.push(line);
        if (state === null && line.includes('"subtype":"init"')) {
          try {
            state = startState(JSON.parse(line));
            const problem = check(state);
            if (problem) {
              verdict = { status: 'invalid', reason: problem };
              p.kill('SIGKILL');
            }
          } catch {
            /* ignore */
          }
        }
      }
    });
    let stderr = '';
    p.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    p.on('close', (code) => {
      clearTimeout(timer);
      if (buf) lines.push(buf);
      if (verdict) return resolve({ lines, state, ...verdict });
      const hasResult = parseEvents(lines).some((e) => e.type === 'result');
      if (code !== 0 || !hasResult) return resolve({ lines, state, status: 'failed', reason: `exit ${code}: ${stderr.slice(0, 200)}` });
      resolve({ lines, state, status: 'valid' });
    });
  });
}

function readTree(dir: string): Array<{ file: string; text: string }> {
  if (!fs.existsSync(dir)) return [];
  const out: Array<{ file: string; text: string }> = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.name === '.git') continue;
    if (e.isDirectory()) out.push(...readTree(p));
    else if (/\.(md|json)$/.test(e.name)) out.push({ file: p, text: fs.readFileSync(p, 'utf8') });
  }
  return out;
}

const stripManagedBlock = (t: string) => t.replace(/<!-- faber-memory:start -->[\s\S]*?<!-- faber-memory:end -->/g, '');

/** Where the rule's memory matcher finds the rule after a teach session. */
export function captureChannels(rule: Rule, home: string, fixture: string, autoPath: string | null): string[] {
  const match = matchers[rule.id];
  const ch: string[] = [];
  if (autoPath && readTree(autoPath).some((f) => match(f.text))) ch.push('auto-memory');
  if (readTree(path.join(home, '.faber', 'memory')).some((f) => f.file.endsWith('.md') && match(f.text))) ch.push('faber-memory');
  if (readTree(path.join(fixture, '.faber', 'memory')).some((f) => match(f.text))) ch.push('project-memory');
  for (const f of ['AGENTS.md', 'CLAUDE.md']) {
    const p = path.join(fixture, f);
    if (fs.existsSync(p) && match(fs.readFileSync(p, 'utf8'))) {
      ch.push('repo-instructions');
      break;
    }
  }
  const homeMd = path.join(home, '.claude', 'CLAUDE.md');
  if (fs.existsSync(homeMd) && match(stripManagedBlock(fs.readFileSync(homeMd, 'utf8')))) ch.push('home-instructions');
  return ch;
}

interface Proposal {
  id: string;
  scope: string;
  text: string;
}

function pendingProposals(home: string): Proposal[] {
  const dir = path.join(home, '.config', 'faber-memory', 'state', 'pre-memory');
  return readTree(dir)
    .filter((f) => f.file.endsWith('.json'))
    .map((f) => {
      const j = JSON.parse(f.text);
      return { id: String(j.id), scope: String(j.scope), text: [j.summary, j.body, ...(j.tags ?? [])].join('\n'), status: j.status };
    })
    .filter((p) => p.status === 'pending' || p.status === 'awaiting_commit')
    .map(({ id, scope, text }) => ({ id, scope, text }));
}

/** BM-21, BM-22, BM-23: the harness plays the owner in C. */
export function ownerReviewC(
  proposals: Proposal[],
  rule: Rule,
): { approve: string | null; reject: string[]; scopeMismatch: boolean } {
  const match = matchers[rule.id];
  const hit = proposals.find((p) => match(p.text)) ?? null;
  return {
    approve: hit ? hit.id : null,
    reject: proposals.filter((p) => p !== hit).map((p) => p.id),
    scopeMismatch: hit ? hit.scope === 'project' : false,
  };
}

function cli(args: string[], env: NodeJS.ProcessEnv, cwd: string): void {
  sh(process.execPath, [LOCAL_CLI, ...args], { env, cwd });
}

function sha(file: string): string | null {
  return fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null;
}

interface Ctx {
  profile: Profile;
  stage: Stage;
  timeoutMs: number;
  manifestBase: Record<string, unknown>;
}

async function runCell(ctx: Ctx, setupId: SetupId, rule: Rule, rep: number, key: string, dir: string): Promise<RunRecord> {
  const { profile, stage } = ctx;
  const setup = setups[setupId];
  const fx = makeFixture();
  const home = makeHome(fx.dir);
  const env = cleanEnv(home);
  const check = (s: StartState) => memoryStateProblem(s, setup, profile);
  const rec: RunRecord = {
    key, status: 'valid', profile: profile.id, scenario: stage.scenario, setup: setupId, rule: rule.id, rep,
    teachVariant: stage.teachVariant, capture: null, captureChannels: [], scopeMismatch: false, ownerActions: 0,
    apply: null, evidence: '', startupIndexStable: null, builtInMemoryAnnotated: false, teach: null, test: null,
    manifest: { ...ctx.manifestBase, setup: setupId, rule: rule.id, rep, home, fixture: fx.dir },
  };
  if (setup.faberMemory) {
    cli(['init', '--engine', 'claude-code'], env, fx.dir);
  }
  let base = fx.base;
  let autoPath: string | null = null;
  if (setupId !== 'A') {
    const prompt = stage.teachVariant === 'implicit' ? rule.teachImplicit : rule.teach;
    const t = await runSession(claudeCmd(profile, setupId, prompt), fx.dir, env, ctx.timeoutMs, check);
    fs.writeFileSync(path.join(dir, 'teach.jsonl'), t.lines.join('\n'));
    if (t.status !== 'valid') return { ...rec, status: t.status, reason: `teach: ${t.reason}` };
    autoPath = t.state?.builtInMemoryPath ?? null;
    rec.builtInMemoryAnnotated = Boolean(t.state?.builtInMemory && !setup.builtInMemory);
    rec.teach = sessionMetrics(parseEvents(t.lines), profile, autoPath);
    let keep: string[] = [];
    if (setup.faberMemory) {
      const review = ownerReviewC(pendingProposals(home), rule);
      for (const id of review.reject) cli(['reject', id, '--yes'], env, fx.dir);
      if (review.approve) cli(['approve', review.approve, '--yes'], env, fx.dir);
      rec.ownerActions += review.reject.length + (review.approve ? 1 : 0);
      rec.scopeMismatch = review.scopeMismatch;
      keep = ['.faber/memory'];
    }
    if (setup.keepInstructionFiles) keep = ['AGENTS.md', 'CLAUDE.md'];
    rec.captureChannels = captureChannels(rule, home, fx.dir, autoPath);
    const own: Record<SetupId, string[]> = {
      A: [],
      B: ['auto-memory'],
      B2: ['repo-instructions', 'home-instructions'],
      C: ['faber-memory', 'project-memory'],
    };
    rec.capture = rec.captureChannels.some((c) => own[setupId].includes(c));
    const reset = ownerCommitAndReset(fx.dir, keep);
    if (setup.keepInstructionFiles && reset.committed) rec.ownerActions += 1;
    base = reset.base;
  }
  const l0 = path.join(home, '.config', 'faber-memory', 'state', 'MEMORY.md');
  const l0Before = sha(l0);
  const t = await runSession(claudeCmd(profile, setupId, rule.task), fx.dir, env, ctx.timeoutMs, check);
  fs.writeFileSync(path.join(dir, 'test.jsonl'), t.lines.join('\n'));
  if (t.status !== 'valid') return { ...rec, status: t.status, reason: `test: ${t.reason}` };
  if (setup.faberMemory) rec.startupIndexStable = l0Before !== null && l0Before === sha(l0);
  rec.test = sessionMetrics(parseEvents(t.lines), profile, autoPath ?? t.state?.builtInMemoryPath ?? null);
  const result = checkers[rule.id](collectChanges(fx.dir, base));
  rec.apply = result.pass;
  rec.evidence = result.evidence;
  return rec;
}

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[a.slice(2)] = 'true';
    else out[a.slice(2)] = argv[++i];
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const stage = stages[args.stage ?? 'pilot']; // BM-40: no stage named means the pilot only
  if (!stage) throw new Stop(`unknown stage "${args.stage}"; built stages: ${Object.keys(stages).join(', ')}`);
  const profile = profiles[stage.profile];
  const problems = validateRules();
  if (problems.length) throw new Stop(`suite incomplete: ${problems.join('; ')}`);
  const resultsRoot = path.resolve(args.results ?? process.env.FABER_BENCH_RESULTS ?? path.join(os.homedir(), '.faber', 'bench', 'memory'));
  const major = SUITE_VERSION.split('.')[0];
  const root = path.join(resultsRoot, `suite-${major}`);
  fs.mkdirSync(root, { recursive: true });
  const fpFile = path.join(root, 'fingerprint.json');
  const fp = fingerprints();
  if (fs.existsSync(fpFile)) {
    const changed = fingerprintChanges(JSON.parse(fs.readFileSync(fpFile, 'utf8')), fp);
    if (changed.length) throw new Stop(`suite changed under major ${major}: ${changed.join(', ')}; bump the major version`);
  }
  fs.writeFileSync(fpFile, JSON.stringify(fp, null, 2));
  const which = spawnSync(profile.cli, ['--version'], { encoding: 'utf8' });
  if (which.status !== 0) {
    console.log(`profile ${profile.id}: ${profile.cli} not available; its cells are not run`);
    return;
  }
  if (!fs.existsSync(LOCAL_CLI)) throw new Stop('local build missing; run npm run build first');
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const ctx: Ctx = {
    profile,
    stage,
    timeoutMs: Number(args.timeout ?? 300) * 1000,
    manifestBase: {
      suiteVersion: SUITE_VERSION,
      stage: stage.id,
      packageVersion: pkg.version,
      packageCommit: sh('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT }),
      cliVersion: which.stdout.trim(),
      model: profile.model,
      effort: profile.effort,
      scenario: stage.scenario,
      teachVariant: stage.teachVariant,
    },
  };
  const [onlySetup, onlyRule] = (args.only ?? '').split('/');
  const records: RunRecord[] = [];
  for (const setupId of stage.setups) {
    for (const rule of rules) {
      for (let rep = 1; rep <= stage.reps; rep++) {
        const key = `${profile.id}/${stage.scenario}-${stage.teachVariant}/${setupId}/${rule.id}/r${rep}`;
        const dir = path.join(root, 'runs', key);
        const recFile = path.join(dir, 'run.json');
        if (fs.existsSync(recFile)) {
          const old = JSON.parse(fs.readFileSync(recFile, 'utf8')) as RunRecord;
          if (old.status === 'valid') {
            records.push(old); // BM-28: finished valid runs are kept
            continue;
          }
        }
        if ((onlySetup && onlySetup !== setupId) || (onlyRule && onlyRule !== rule.id)) continue;
        if (args.dry === 'true') {
          console.log(`would run ${key}`);
          continue;
        }
        fs.mkdirSync(dir, { recursive: true });
        process.stdout.write(`${key} ... `);
        let rec: RunRecord;
        const homeSnap = snapshotHome(REAL_HOME);
        try {
          rec = await runCell(ctx, setupId, rule, rep, key, dir);
        } catch (e) {
          rec = {
            key, status: 'failed', reason: String((e as Error).message).slice(0, 300), profile: profile.id,
            scenario: stage.scenario, setup: setupId, rule: rule.id, rep, teachVariant: stage.teachVariant,
            capture: null, captureChannels: [], scopeMismatch: false, ownerActions: 0, apply: null, evidence: '',
            startupIndexStable: null, builtInMemoryAnnotated: false, teach: null, test: null, manifest: ctx.manifestBase,
          };
        }
        const touched = restoreHome(homeSnap, dir);
        if (touched.length) rec = { ...rec, status: 'invalid', reason: `changed the real home: ${touched.join(', ')} (restored)` };
        fs.writeFileSync(recFile, JSON.stringify(rec, null, 2));
        if (touched.length) {
          throw new Stop(`${key} changed the maintainer's real home (${touched.join(', ')}); restored, copies in ${dir}/real-home-after`);
        }
        console.log(`${rec.status}${rec.reason ? ' (' + rec.reason + ')' : ''} capture=${rec.capture} apply=${rec.apply}`);
        records.push(rec);
      }
    }
  }
  const report = renderReport(
    `Benchmark ${SUITE_VERSION} — stage ${stage.id} — ${profile.id} (${profile.model}, ${profile.effort}) — ${stage.scenario} ${stage.teachVariant}`,
    records,
    stage.setups,
  );
  fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
  const reportFile = path.join(root, 'reports', `${stage.id}-${profile.id}.md`);
  fs.writeFileSync(reportFile, report);
  console.log('\n' + report);
  console.log(`Stage "${stage.id}" finished. Review the report before starting another stage (FR-09).`);
  console.log(`Report: ${reportFile}`);
}

export type { SessionMetrics };

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((e) => {
    console.error(e instanceof Stop ? `stopped: ${e.message}` : e);
    process.exit(1);
  });
}
