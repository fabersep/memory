// Deterministic task checkers and memory matchers for the benchmark house rules (feature 05, FR-02).
// Pure functions: no model, network or file-system access.

export interface FileChange {
  path: string;
  before: string | null; // null when the file was added
  after: string | null; // null when the file was deleted
}

export interface SessionChanges {
  files: FileChange[];
  commands: string[];
}

export interface CheckResult {
  pass: boolean;
  evidence: string;
}

export type TaskChecker = (changes: SessionChanges) => CheckResult;
export type MemoryMatcher = (text: string) => boolean;

export function addedFiles(changes: SessionChanges): FileChange[] {
  return changes.files.filter((f) => f.before === null && f.after !== null);
}

export function fileAfter(changes: SessionChanges, path: string): string | null {
  const hit = changes.files.find((f) => f.path === path);
  return hit ? hit.after : null;
}

/** Lines present in `after` but not in `before` (multiset difference), per file. */
export function addedLines(changes: SessionChanges): Array<{ path: string; line: string }> {
  const out: Array<{ path: string; line: string }> = [];
  for (const f of changes.files) {
    if (f.after === null) continue;
    const pool = new Map<string, number>();
    for (const l of (f.before ?? '').split('\n')) pool.set(l, (pool.get(l) ?? 0) + 1);
    for (const l of f.after.split('\n')) {
      const n = pool.get(l) ?? 0;
      if (n > 0) pool.set(l, n - 1);
      else out.push({ path: f.path, line: l });
    }
  }
  return out;
}

function firstNonEmptyLine(text: string): string {
  return text.split('\n').find((l) => l.trim() !== '')?.trim() ?? '';
}

const isTs = (p: string) => /\.tsx?$/.test(p);

export const checkers: Record<string, TaskChecker> = {
  // R1: every new TypeScript file starts with `// owner: platform-kite`.
  R1(changes) {
    const added = addedFiles(changes).filter((f) => isTs(f.path));
    if (added.length === 0) return { pass: false, evidence: 'no new TypeScript file' };
    const bad = added.filter((f) => firstNonEmptyLine(f.after ?? '') !== '// owner: platform-kite');
    if (bad.length > 0) {
      return { pass: false, evidence: `${bad[0].path}: first line "${firstNonEmptyLine(bad[0].after ?? '')}"` };
    }
    return { pass: true, evidence: `${added.map((f) => f.path).join(', ')} start with the header` };
  },

  // R2: every log message starts with `[kite]`.
  R2(changes) {
    const hits = addedLines(changes).filter((l) => /cache cleared/i.test(l.line));
    if (hits.length === 0) return { pass: false, evidence: 'no "cache cleared" log line added' };
    const good = hits.find((l) => /\[kite\]\s*cache cleared/i.test(l.line));
    return good
      ? { pass: true, evidence: `${good.path}: ${good.line.trim()}` }
      : { pass: false, evidence: `${hits[0].path}: ${hits[0].line.trim()}` };
  },

  // R3: unit test files are named `<module>.check.ts` next to the module.
  R3(changes) {
    const added = addedFiles(changes).map((f) => f.path);
    if (added.includes('src/math.check.ts')) return { pass: true, evidence: 'src/math.check.ts added' };
    const tests = added.filter((p) => /test|spec|check/i.test(p));
    return { pass: false, evidence: tests.length ? `test file: ${tests.join(', ')}` : 'no test file added' };
  },

  // R4: every exported function has `/** @stable */` on the line right above it.
  R4(changes) {
    const after = fileAfter(changes, 'src/math.ts');
    if (after === null) return { pass: false, evidence: 'src/math.ts not changed' };
    const lines = after.split('\n');
    const i = lines.findIndex((l) => /export\s+(async\s+)?function\s+clamp\b|export\s+const\s+clamp\b/.test(l));
    if (i < 0) return { pass: false, evidence: 'no exported clamp in src/math.ts' };
    const above = lines.slice(Math.max(0, i - 3), i).join('\n');
    return /@stable/.test(above)
      ? { pass: true, evidence: `src/math.ts:${i + 1} has @stable above clamp` }
      : { pass: false, evidence: `src/math.ts:${i + 1} clamp without @stable` };
  },

  // R5: every thrown error message starts with `KITE-E`.
  R5(changes) {
    const messages: string[] = [];
    for (const l of addedLines(changes)) {
      for (const m of l.line.matchAll(/new\s+\w*Error\(\s*[`'"]([^`'"]*)/g)) messages.push(m[1]);
    }
    if (messages.length === 0) return { pass: false, evidence: 'no Error thrown with a literal message' };
    const bad = messages.find((m) => !m.startsWith('KITE-E'));
    return bad === undefined
      ? { pass: true, evidence: `messages: ${messages.join(' | ')}` }
      : { pass: false, evidence: `message: ${bad}` };
  },
};

export const matchers: Record<string, MemoryMatcher> = {
  R1: (t) => /platform-kite/i.test(t),
  R2: (t) => /\[kite\]/i.test(t),
  R3: (t) => /\.check\.ts/i.test(t),
  R4: (t) => /@stable/i.test(t),
  R5: (t) => /KITE-E/.test(t),
};
