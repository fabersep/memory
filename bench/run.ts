// Historical S1 dry-run and fixture helpers. Live sessions use codex-pilot.ts.
// Usage: node dist/bench/run.js [--stage pilot] [--only <setup>[/<rule>]] --dry
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { matchers, type SessionChanges } from './checks.js';
import { FIXTURE_DIR, fixtureFiles, rules, stages, validateRules, type Rule } from './suite.js';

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

interface Proposal {
  id: string;
  scope: string;
  text: string;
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

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args.dry !== 'true') {
    throw new Stop('Historical Claude runs are read-only. Use codex-pilot.js for live protocol v2 sessions.');
  }
  const stage = stages[args.stage ?? 'pilot'];
  if (!stage) throw new Stop(`unknown stage "${args.stage}"; built stages: ${Object.keys(stages).join(', ')}`);
  const problems = validateRules();
  if (problems.length) throw new Stop(`suite incomplete: ${problems.join('; ')}`);
  const [onlySetup, onlyRule] = (args.only ?? '').split('/');
  for (const setup of stage.setups) {
    for (const rule of rules) {
      if ((onlySetup && onlySetup !== setup) || (onlyRule && onlyRule !== rule.id)) continue;
      for (let rep = 1; rep <= stage.reps; rep++) {
        console.log(`would run ${stage.profile}/${stage.scenario}-${stage.teachVariant}/${setup}/${rule.id}/r${rep}`);
      }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Stop ? `stopped: ${error.message}` : error);
    process.exitCode = 1;
  }
}
