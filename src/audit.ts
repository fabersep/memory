import * as fs from 'node:fs';
import { searchTerms, tokenize } from './bm25.js';
import { getConfigPath, getHomeDir, loadConfig } from './config.js';
import { isCalendarDate } from './frontmatter.js';
import { STALE_VERIFIED_DAYS } from './stats.js';
import { loadAllScopes, resolveProjectRoot } from './store.js';
import { MemoryEntry } from './types.js';

/** Feature 17: read-only audit of the active memory. */

export const AUDIT_DUPLICATE_THRESHOLD = 0.7;
export const AUDIT_CONTRADICTION_OVERLAP = 0.4;
export const AUDIT_PAIRWISE_LIMIT = 2000;

export type AuditKind =
  | 'broken-reference'
  | 'duplicate'
  | 'contradiction'
  | 'review-overdue'
  | 'stale';

export const AUDIT_KINDS: readonly AuditKind[] = [
  'broken-reference',
  'duplicate',
  'contradiction',
  'review-overdue',
  'stale',
];

export interface AuditEntryRef {
  id: string;
  scope: string;
  space?: string;
}

export interface AuditFinding {
  kind: AuditKind;
  entries: AuditEntryRef[];
  message: string;
  reason?: string;
  similarity?: number;
  ageDays?: number;
  reviewAt?: string;
}

export interface AuditReport {
  schemaVersion: 1;
  today: string;
  staleDays: number;
  entriesChecked: number;
  pairwiseChecked: number;
  pairwiseLimit: number;
  truncated: boolean;
  counts: Record<AuditKind, number>;
  findings: AuditFinding[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NEGATION_RE = /\b(?:never|not|avoid|without|stop|no\s+longer)\b|\b[a-z]+n't\b/g;

function ref(e: MemoryEntry): AuditEntryRef {
  return { id: e.id, scope: e.scope, ...(e.space ? { space: e.space } : {}) };
}

function label(e: MemoryEntry): string {
  return `${e.space ?? e.scope}:${e.id}`;
}

function hasNegation(summary: string): boolean {
  return new RegExp(NEGATION_RE.source).test(summary.toLowerCase());
}

function topicTerms(summary: string): Set<string> {
  return new Set(searchTerms(summary.toLowerCase().replace(NEGATION_RE, ' ')));
}

/** Same score as bm25 computeSimilarity, on token sets built once per entry. */
function similarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const t of a) if (b.has(t)) intersection++;
  const union = a.size + b.size - intersection;
  return 0.6 * (intersection / union) + 0.4 * (intersection / Math.min(a.size, b.size));
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Bare `<id>.md` or `./<id>.md` link targets, `#anchor` ignored (17 FR-04). */
function entryLinkTarget(link: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('#')) return undefined;
  const target = link.split('#')[0].replace(/^\.\//, '');
  if (!target.endsWith('.md') || target.includes('/')) return undefined;
  return target.slice(0, -3) || undefined;
}

export function auditEntries(
  entries: MemoryEntry[],
  options: { nowMs: number; staleDays: number },
): AuditReport {
  const today = new Date(options.nowMs).toISOString().slice(0, 10);
  const todayNum = dayNumber(today);
  // Entries arrive in space order (project last); the stable index is that order.
  const order = new Map<MemoryEntry, number>(entries.map((e, i) => [e, i]));
  const byOrder = (a: MemoryEntry, b: MemoryEntry): number =>
    (order.get(a) ?? 0) - (order.get(b) ?? 0) || 0;
  const spaceRank = new Map<string, number>();
  for (const e of entries) {
    const key = e.space ?? e.scope;
    if (!spaceRank.has(key)) spaceRank.set(key, spaceRank.size);
  }
  const rank = (e: MemoryEntry): number => spaceRank.get(e.space ?? e.scope) ?? 0;
  const sortEntries = (a: MemoryEntry, b: MemoryEntry): number =>
    rank(a) - rank(b) || cmp(a.id, b.id) || byOrder(a, b);

  const findings: AuditFinding[] = [];
  const allIds = new Set(entries.map((e) => e.id));
  const active = entries.filter((e) => e.status === 'active').sort(sortEntries);

  // Broken references: any status as source, any status as target.
  const refFindings: { source: MemoryEntry; f: AuditFinding }[] = [];
  for (const e of entries) {
    const add = (reason: string, message: string): void => {
      refFindings.push({
        source: e,
        f: { kind: 'broken-reference', entries: [ref(e)], reason, message: `${label(e)}: ${message}` },
      });
    };
    if (e.superseded_by) {
      if (e.superseded_by === e.id) add('self-superseded-by', 'superseded_by names the entry itself');
      else if (!allIds.has(e.superseded_by))
        add('missing-superseded-by', `superseded_by "${e.superseded_by}" matches no entry`);
    } else if (e.status === 'superseded') {
      add('empty-superseded-by', 'status is superseded but superseded_by is empty');
    }
    for (const link of e.links) {
      const target = entryLinkTarget(link);
      if (target !== undefined && !allIds.has(target)) {
        add('missing-link', `link "${link}" matches no entry`);
      }
    }
  }
  refFindings.sort((a, b) => sortEntries(a.source, b.source) || cmp(a.f.reason!, b.f.reason!) || cmp(a.f.message, b.f.message));
  findings.push(...refFindings.map((x) => x.f));

  // Pair checks, bounded.
  const compared = active.slice(0, AUDIT_PAIRWISE_LIMIT);
  const truncated = active.length > compared.length;
  const tokenSets = compared.map((e) => new Set(tokenize(`${e.summary} ${e.body}`)));
  const negated = compared.map((e) => hasNegation(e.summary));
  const topics = compared.map((e) => topicTerms(e.summary));
  const dups: { a: MemoryEntry; b: MemoryEntry; f: AuditFinding }[] = [];
  const contras: { a: MemoryEntry; b: MemoryEntry; f: AuditFinding }[] = [];
  for (let i = 0; i < compared.length; i++) {
    for (let j = i + 1; j < compared.length; j++) {
      const a = compared[i];
      const b = compared[j];
      const sameId = a.id === b.id;
      const sim = similarity(tokenSets[i], tokenSets[j]);
      if (sameId || sim >= AUDIT_DUPLICATE_THRESHOLD) {
        const score = Number(sim.toFixed(3));
        dups.push({
          a,
          b,
          f: {
            kind: 'duplicate',
            entries: [ref(a), ref(b)],
            reason: sameId ? 'same-id' : 'similar-text',
            similarity: score,
            message: sameId
              ? `${label(a)} and ${label(b)} share the same id`
              : `${label(a)} and ${label(b)} have near-identical text (similarity ${score})`,
          },
        });
        continue;
      }
      if (negated[i] !== negated[j]) {
        const ta = topics[i];
        const tb = topics[j];
        if (ta.size > 0 && tb.size > 0) {
          let shared = 0;
          for (const t of ta) if (tb.has(t)) shared++;
          if (shared / Math.min(ta.size, tb.size) >= AUDIT_CONTRADICTION_OVERLAP) {
            contras.push({
              a,
              b,
              f: {
                kind: 'contradiction',
                entries: [ref(a), ref(b)],
                message: `${label(a)} and ${label(b)} possibly contradict each other (same topic, opposite wording)`,
              },
            });
          }
        }
      }
    }
  }
  dups.sort(
    (x, y) =>
      (y.f.similarity ?? 0) - (x.f.similarity ?? 0) ||
      sortEntries(x.a, y.a) ||
      sortEntries(x.b, y.b),
  );
  contras.sort((x, y) => sortEntries(x.a, y.a) || sortEntries(x.b, y.b));
  findings.push(...dups.map((x) => x.f), ...contras.map((x) => x.f));

  // Review due.
  const due = active
    .filter((e) => e.review_at && e.review_at <= today)
    .sort((a, b) => cmp(a.review_at!, b.review_at!) || sortEntries(a, b));
  for (const e of due) {
    findings.push({
      kind: 'review-overdue',
      entries: [ref(e)],
      reviewAt: e.review_at,
      message: `${label(e)} was due for review on ${e.review_at}`,
    });
  }

  // Stale.
  const stale: { e: MemoryEntry; age: number }[] = [];
  for (const e of active) {
    if (!e.last_verified || !isCalendarDate(e.last_verified)) continue;
    const age = Math.floor(todayNum - dayNumber(e.last_verified));
    if (age > options.staleDays) stale.push({ e, age });
  }
  stale.sort((a, b) => b.age - a.age || sortEntries(a.e, b.e));
  for (const { e, age } of stale) {
    findings.push({
      kind: 'stale',
      entries: [ref(e)],
      ageDays: age,
      message: `${label(e)} was last verified ${age} days ago`,
    });
  }

  const counts = Object.fromEntries(AUDIT_KINDS.map((k) => [k, 0])) as Record<AuditKind, number>;
  for (const f of findings) counts[f.kind]++;
  return {
    schemaVersion: 1,
    today,
    staleDays: options.staleDays,
    entriesChecked: entries.length,
    pairwiseChecked: compared.length,
    pairwiseLimit: AUDIT_PAIRWISE_LIMIT,
    truncated,
    counts,
    findings,
  };
}

/** Entries due for review today or earlier, oldest first (used by doctor). */
export function dueForReview(entries: MemoryEntry[], nowMs: number): MemoryEntry[] {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  return entries
    .filter((e) => e.status === 'active' && e.review_at && e.review_at <= today)
    .sort((a, b) => cmp(a.review_at!, b.review_at!) || cmp(a.id, b.id));
}

export function runAudit(options: {
  homeDir?: string;
  cwd?: string;
  nowMs?: number;
  staleDays?: number;
} = {}): AuditReport {
  const homeDir = options.homeDir ?? getHomeDir();
  if (!fs.existsSync(getConfigPath(homeDir))) {
    throw new Error('No memory configuration found. Run "faber-memory setup" first.');
  }
  const config = loadConfig(homeDir);
  const loaded = loadAllScopes(config, resolveProjectRoot(undefined, options.cwd ?? process.cwd()));
  return auditEntries(loaded.allEntries, {
    nowMs: options.nowMs ?? Date.now(),
    staleDays: options.staleDays ?? STALE_VERIFIED_DAYS,
  });
}

export function formatAuditReport(report: AuditReport): string {
  const lines: string[] = ['FaberSEP Memory Audit (read-only)'];
  if (report.entriesChecked === 0) {
    lines.push('Nothing to audit: no entries found.');
    return lines.join('\n');
  }
  lines.push(
    `Checked ${report.entriesChecked} entries on ${report.today}: ` +
      AUDIT_KINDS.map((k) => `${report.counts[k]} ${k}`).join(', '),
  );
  if (report.truncated) {
    lines.push(
      `Pair checks cover only the first ${report.pairwiseLimit} active entries; duplicates and contradictions beyond that were not checked.`,
    );
  }
  if (report.findings.length === 0) {
    lines.push('No findings.');
    return lines.join('\n');
  }
  for (const kind of AUDIT_KINDS) {
    const group = report.findings.filter((f) => f.kind === kind);
    if (group.length === 0) continue;
    lines.push('', `${kind} (${group.length})`);
    for (const f of group) lines.push(`  - ${f.message}`);
  }
  return lines.join('\n');
}
