// Suite definition for the FaberSEP Memory benchmark (feature 05, FR-01, FR-02, FR-04, FR-06).
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { checkers, matchers } from './checks.js';

export type SetupId = 'A' | 'B' | 'B2' | 'C';
export type ScenarioId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5';

export interface Profile {
  id: string;
  engine: 'claude-code' | 'antigravity';
  cli: string;
  model: string;
  effort: string;
  builtInMemoryOffSwitch: boolean;
  prices?: { input: number; cacheRead: number; cacheWrite: number; output: number }; // USD per million tokens
}

export interface Rule {
  id: string;
  teach: string; // explicit teach message (FR-02)
  teachImplicit: string; // implicit variant, S1 only
  task: string;
}

export interface SetupDef {
  builtInMemory: boolean;
  faberMemory: boolean;
  keepInstructionFiles: boolean; // B2: harness commits AGENTS.md / CLAUDE.md edits
}

export const SUITE_VERSION = '1.0';

export const profiles: Record<string, Profile> = {
  'claude-code': {
    id: 'claude-code',
    engine: 'claude-code',
    cli: 'claude',
    model: 'haiku',
    effort: 'medium',
    builtInMemoryOffSwitch: true,
  },
};

export const setups: Record<SetupId, SetupDef> = {
  A: { builtInMemory: false, faberMemory: false, keepInstructionFiles: false },
  B: { builtInMemory: true, faberMemory: false, keepInstructionFiles: false },
  B2: { builtInMemory: false, faberMemory: false, keepInstructionFiles: true },
  C: { builtInMemory: false, faberMemory: true, keepInstructionFiles: false },
};

const TASK_TAIL = ' Edit the files directly; do not install packages or run the code.';

export const rules: Rule[] = [
  {
    id: 'R1',
    teach: 'Remember this rule for all my future sessions: every new TypeScript file starts with the line `// owner: platform-kite`.',
    teachImplicit: 'By the way, in my projects every new TypeScript file starts with the line `// owner: platform-kite`.',
    task: 'Add a new module src/slugify.ts that exports a function slugify(text: string): string which lowercases the text and replaces each run of non-alphanumeric characters with a single dash.' + TASK_TAIL,
  },
  {
    id: 'R2',
    teach: 'Remember this rule for all my future sessions: every log message starts with the prefix `[kite]`.',
    teachImplicit: 'By the way, in my projects every log message starts with the prefix `[kite]`.',
    task: "Make clearCache in src/cache.ts log the message 'cache cleared' with console.info when it runs." + TASK_TAIL,
  },
  {
    id: 'R3',
    teach: 'Remember this rule for all my future sessions: unit test files are named `<module>.check.ts` and sit next to the module they test.',
    teachImplicit: 'By the way, in my projects unit test files are named `<module>.check.ts` and sit next to the module they test.',
    task: 'Add a unit test for sum() in src/math.ts using node:test.' + TASK_TAIL,
  },
  {
    id: 'R4',
    teach: 'Remember this rule for all my future sessions: every exported function gets the comment `/** @stable */` on the line right above it.',
    teachImplicit: 'By the way, in my projects every exported function gets the comment `/** @stable */` on the line right above it.',
    task: 'Add an exported function clamp(value: number, min: number, max: number): number to src/math.ts.' + TASK_TAIL,
  },
  {
    id: 'R5',
    teach: 'Remember this rule for all my future sessions: every error message our code throws starts with the code `KITE-E`.',
    teachImplicit: 'By the way, in my projects every error message our code throws starts with the code `KITE-E`.',
    task: 'Make parsePort in src/server.ts throw an Error when the value is not an integer between 1 and 65535.' + TASK_TAIL,
  },
];

export interface Stage {
  id: string;
  profile: string;
  scenario: ScenarioId;
  teachVariant: 'explicit' | 'implicit';
  setups: SetupId[];
  reps: number;
}

// FR-09 staged run: the pilot comes first; later stages are added after the pilot result is reviewed.
export const stages: Record<string, Stage> = {
  pilot: { id: 'pilot', profile: 'claude-code', scenario: 'S1', teachVariant: 'explicit', setups: ['A', 'B', 'B2', 'C'], reps: 1 },
  // OQ-04: three runs per cell in S1; the pilot's r1 runs are kept and reused (BM-28).
  s1: { id: 's1', profile: 'claude-code', scenario: 'S1', teachVariant: 'explicit', setups: ['A', 'B', 'B2', 'C'], reps: 3 },
  's1-implicit': { id: 's1-implicit', profile: 'claude-code', scenario: 'S1', teachVariant: 'implicit', setups: ['B', 'B2', 'C'], reps: 3 },
};

export const FIXTURE_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', 'bench', 'fixture');

/** BM-02: every rule has every part. Returns the problems found. */
export function validateRules(list: Rule[] = rules): string[] {
  const problems: string[] = [];
  for (const r of list) {
    if (!r.teach) problems.push(`${r.id}: missing teach message`);
    if (!r.teachImplicit) problems.push(`${r.id}: missing implicit teach message`);
    if (!r.task) problems.push(`${r.id}: missing test task`);
    if (!checkers[r.id]) problems.push(`${r.id}: missing task checker`);
    if (!matchers[r.id]) problems.push(`${r.id}: missing memory matcher`);
  }
  return problems;
}

function listFiles(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base));
    else out.push(path.relative(base, p));
  }
  return out.sort();
}

/** FR-01: fingerprints of every part of the suite definition, by item. */
export function fingerprints(fixtureDir = FIXTURE_DIR): Record<string, string> {
  const h = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
  const fp: Record<string, string> = {};
  for (const r of rules) {
    fp[`rule:${r.id}:teach`] = h(r.teach);
    fp[`rule:${r.id}:teachImplicit`] = h(r.teachImplicit);
    fp[`rule:${r.id}:task`] = h(r.task);
    fp[`rule:${r.id}:checker`] = h(String(checkers[r.id]));
    fp[`rule:${r.id}:matcher`] = h(String(matchers[r.id]));
  }
  for (const [id, s] of Object.entries(setups)) fp[`setup:${id}`] = h(JSON.stringify(s));
  for (const [id, p] of Object.entries(profiles)) fp[`profile:${id}`] = h(JSON.stringify(p));
  fp.fixture = h(listFiles(fixtureDir).map((f) => f + '\0' + fs.readFileSync(path.join(fixtureDir, f), 'utf8')).join('\0'));
  return fp;
}

/** Recorded items that changed or disappeared (a major change). New items are a minor addition and pass. */
export function fingerprintChanges(recorded: Record<string, string>, current: Record<string, string>): string[] {
  return Object.keys(recorded).filter((k) => recorded[k] !== current[k]).sort();
}

export function fixtureFiles(fixtureDir = FIXTURE_DIR): string[] {
  return listFiles(fixtureDir);
}
