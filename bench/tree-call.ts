/**
 * 12 FR-07: model client command for product-path tree builds. The product's `tree build` runs this
 * script once per model call (prompt on stdin, answer on stdout). Each call is one official Codex session (or,
 * 14 FR-06, one Antigravity session): it reserves a ledger slot, keeps its evidence, and appends its usage to a
 * call log.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { antigravitySession } from './antigravity-session.js';
import { officialSession } from './codex-session.js';
import { createLedger } from './pilot-plan.js';

export const TREE_CALL_ENV = {
  callsDir: 'BENCH_TREE_CALLS_DIR',
  ledgerDir: 'BENCH_LEDGER_DIR',
  sessionLimit: 'BENCH_SESSION_LIMIT',
  executable: 'BENCH_CODEX_EXECUTABLE',
  workspace: 'BENCH_WORKSPACE',
  cell: 'BENCH_TREE_CELL',
  /** 14 FR-06: `antigravity` answers the call with an agy session; anything else uses Codex. */
  engine: 'BENCH_TREE_ENGINE',
} as const;

export const TREE_CALL_LOG = 'calls.jsonl';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function main(): number {
  const callsDir = required(TREE_CALL_ENV.callsDir);
  const limit = Number(required(TREE_CALL_ENV.sessionLimit));
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`${TREE_CALL_ENV.sessionLimit} must be a positive whole number`);
  const ledger = createLedger(required(TREE_CALL_ENV.ledgerDir), limit);
  const cell = required(TREE_CALL_ENV.cell);
  const prompt = fs.readFileSync(0, 'utf8');
  const log = path.join(callsDir, TREE_CALL_LOG);
  const index = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length + 1 : 1;
  const id = `${cell}-call-${String(index).padStart(2, '0')}`;
  const evidence = path.join(callsDir, id);
  fs.mkdirSync(evidence, { recursive: true, mode: 0o700 });
  ledger.reserve(id);
  const engine = process.env[TREE_CALL_ENV.engine] === 'antigravity' ? 'antigravity' : 'codex';
  // The engine session gets the workspace environment without this harness's own variables.
  const env = { ...process.env };
  for (const name of Object.values(TREE_CALL_ENV)) delete env[name];
  const prepared = { executable: required(TREE_CALL_ENV.executable), env, workspace: required(TREE_CALL_ENV.workspace) };
  const session = engine === 'antigravity'
    ? antigravitySession({ engine, ...prepared } as Parameters<typeof antigravitySession>[0], prompt, evidence)
    : officialSession(prepared as Parameters<typeof officialSession>[0], prompt, evidence);
  const { answer, ...metrics } = session;
  fs.appendFileSync(log, `${JSON.stringify({ id, ...metrics })}\n`, { mode: 0o600 });
  if (session.state !== 'valid' || answer === null) {
    process.stderr.write(`Tree build call ${id} ended as ${session.state}.\n`);
    return 1;
  }
  process.stdout.write(answer);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
