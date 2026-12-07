import {
  CategorySearchResult,
  EntryType,
  MemoryEntry,
  Proposal,
  Scope,
  SearchResultItem,
} from './types.js';
import type { SummaryTree } from './summary-tree/types.js';
import { getCategoryPath } from './summary-tree/validate.js';

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

/** 09 FR-03: a small fixed list of filler words that never count as search words. */
export const FILLER_WORDS: ReadonlySet<string> = new Set([
  'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'into', 'is', 'it', 'its',
  'of', 'on', 'or', 'that', 'the', 'this', 'to', 'was', 'were', 'with',
]);

const DOUBLE_KEEP = new Set(['l', 's', 'z']);

/**
 * 09 FR-03: reduce common English word forms (plural -s/-es, verb -ed/-ing) to one form.
 * Deterministic and dependency-free; "retries", "retried" and "retry" give the same stem.
 */
export function stem(word: string): string {
  let w = word;
  if (/^[0-9]+$/.test(w)) return w;
  if (w.length <= 3) return w.length === 3 && w.endsWith('e') && !w.endsWith('ee') ? w.slice(0, -1) : w;
  // Plurals
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (/(?:[sxz]|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) w = w.slice(0, -1);
  // Verb forms
  let verb = false;
  if (w.endsWith('ied') && w.length > 4) {
    w = `${w.slice(0, -3)}y`;
    verb = true;
  } else if (w.endsWith('ed') && !w.endsWith('eed') && w.length >= 4) {
    w = w.slice(0, -2);
    verb = true;
  } else if (w.endsWith('ing') && w.length >= 5) {
    w = w.slice(0, -3);
    verb = true;
  }
  if (verb) {
    const last = w[w.length - 1];
    if (w.length >= 3 && last === w[w.length - 2] && /[b-df-hj-np-tv-z]/.test(last) && !DOUBLE_KEEP.has(last)) {
      w = w.slice(0, -1);
    }
  } else if (w.length >= 3 && w.endsWith('e')) {
    // A final silent "e" ("rule", "use", "take") so they match "ruled", "used", "taking".
    w = w.slice(0, -1);
  }
  return w;
}

/** 09 FR-03: words used for search and indexing: tokenized, filler removed, stemmed. */
export function searchTerms(text: string): string[] {
  return tokenize(text)
    .filter((t) => !FILLER_WORDS.has(t))
    .map(stem);
}

/** 09 FR-02: field weights; identifier, summary, tags and aliases weigh more than the body. */
export const FIELD_WEIGHTS = { id: 3, summary: 3, tags: 3, aliases: 3, body: 1 } as const;
type Field = keyof typeof FIELD_WEIGHTS;
const FIELDS: readonly Field[] = ['id', 'summary', 'tags', 'aliases', 'body'];

/** 09 FR-04: default result counts. */
export const DEFAULT_QUERY_LIMIT = 8;
export const DEFAULT_LIST_LIMIT = 50;
export const MAX_SEARCH_LIMIT = 50;
/** 12 FR-01: multi-query bounds and per-query page size. */
export const MAX_SEARCH_QUERIES = 20;
export const MAX_QUERY_LENGTH = 200;
/** 14 FR-03: default page per query in multi-query mode. */
export const DEFAULT_MULTI_QUERY_LIMIT = 5;
/** 09 FR-05: inline a body up to this many estimated tokens; a second result within this share of the top score. */
export const INLINE_BODY_MAX_TOKENS = 250;
export const INLINE_SECOND_RATIO = 0.9;
/** 12 FR-04: term weight of a category title/description match (a summary match weighs 3, a body match 1). */
export const CATEGORY_CONTEXT_WEIGHT = 0.5;
/** 12 FR-04: the category boost stays below this share of one direct summary match of any query word. */
export const CATEGORY_BOOST_CAP_RATIO = 0.9;

interface IndexedDoc {
  key: string;
  id: string;
  scope: Scope;
  space?: string;
  type: EntryType;
  summary: string;
  tags: string[];
  body: string;
  pending: boolean;
  proposalId?: string;
  shadowed?: boolean;
  shadowWarning?: string;
  fieldFreqs: Record<Field, Map<string, number>>;
  bodyLength: number;
}

const SCOPE_ORDER: Record<Scope, number> = {
  team: 0,
  personal: 1,
  project: 2,
};

export interface SearchOutcome {
  results: SearchResultItem[];
  totalMatches: number;
}

function estimateBodyTokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, 'utf8') / 4);
}

function compareIds(a: IndexedDoc, b: IndexedDoc): number {
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  if (a.scope !== b.scope) return SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope];
  if (a.pending !== b.pending) return a.pending ? 1 : -1;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

export class BM25Index {
  private docs: IndexedDoc[] = [];
  private docFreq = new Map<string, number>();
  private avgBodyLen = 1;
  private readonly k1 = 1.5;
  private readonly b = 0.75;
  /** 12 FR-04: search words of each category on a tree-listed entry's paths, by `<space>:<id>`. */
  private categoryTerms = new Map<string, Set<string>[]>();

  public rebuild(entries: MemoryEntry[], pendingProposals: Proposal[] = []): void {
    this.docs = [];
    this.docFreq.clear();
    this.categoryTerms = new Map();

    for (const e of entries) {
      if (e.status !== 'active') continue;
      const space = e.space ?? (e.scope === 'project' ? undefined : e.scope);
      this.addDoc(
        {
          key: `${space || e.scope}:${e.id}`,
          id: e.id,
          scope: e.scope,
          ...(space ? { space } : {}),
          type: e.type,
          summary: e.summary,
          tags: e.tags,
          body: e.body,
          pending: false,
          shadowed: e.shadowed,
          shadowWarning: e.shadowWarning,
        },
        e.aliases || [],
      );
    }

    for (const p of pendingProposals) {
      const space = p.space ?? (p.scope === 'project' ? undefined : p.scope);
      this.addDoc(
        {
          key: `pending:${p.id}`,
          id: p.id,
          scope: p.scope,
          ...(space ? { space } : {}),
          type: p.type,
          summary: p.summary,
          tags: p.tags || [],
          body: p.body,
          pending: true,
          proposalId: p.id,
        },
        p.aliases || [],
        p.entryId,
      );
    }

    const totalLen = this.docs.reduce((acc, d) => acc + d.bodyLength, 0);
    this.avgBodyLen = this.docs.length > 0 ? Math.max(totalLen / this.docs.length, 1) : 1;
  }

  private addDoc(
    input: Omit<IndexedDoc, 'fieldFreqs' | 'bodyLength'>,
    aliases: string[],
    idText = input.id,
  ): void {
    const texts: Record<Field, string> = {
      id: idText,
      summary: input.summary,
      tags: input.tags.join(' '),
      aliases: aliases.join(' '),
      body: input.body,
    };
    const fieldFreqs = {} as Record<Field, Map<string, number>>;
    const seen = new Set<string>();
    let bodyLength = 0;
    for (const f of FIELDS) {
      const freqs = new Map<string, number>();
      const terms = searchTerms(texts[f]);
      if (f === 'body') bodyLength = terms.length;
      for (const t of terms) {
        freqs.set(t, (freqs.get(t) || 0) + 1);
        seen.add(t);
      }
      fieldFreqs[f] = freqs;
    }
    for (const term of seen) {
      this.docFreq.set(term, (this.docFreq.get(term) || 0) + 1);
    }
    this.docs.push({ ...input, fieldFreqs, bodyLength });
  }

  /**
   * 12 FR-04: set the category context of tree-listed entries. `texts` maps `<space>:<id>` to the
   * titles and descriptions of every category on the entry's paths in a valid committed tree.
   * Replaces any earlier context; an entry without context gets no boost.
   */
  public setCategoryContext(texts: Map<string, string[]>): void {
    this.categoryTerms = new Map();
    for (const [key, parts] of texts) {
      const perCategory = parts.map((p) => new Set(searchTerms(p))).filter((terms) => terms.size > 0);
      if (perCategory.length > 0) this.categoryTerms.set(key, perCategory);
    }
  }

  private idf(term: string): number {
    const N = Math.max(this.docs.length, 1);
    const df = this.docFreq.get(term) || 0;
    return Math.log(1 + (N - df + 0.5) / (df + 0.5));
  }

  /**
   * 12 FR-04: a small score for query words found in the entry's categories. Only the strongest single
   * category counts (never a sum across categories), and the boost is capped below the score of one
   * direct summary match of any query word, so an entry lifted only by its category never outranks an
   * entry whose summary matches the query.
   */
  private categoryBoost(doc: IndexedDoc, queryTerms: string[]): number {
    if (doc.pending) return 0;
    const categories = this.categoryTerms.get(doc.key);
    if (!categories) return 0;
    const saturate = (w: number) => (w * (this.k1 + 1)) / (w + this.k1);
    let best = 0;
    for (const terms of categories) {
      let boost = 0;
      for (const term of queryTerms) {
        if (terms.has(term)) boost += this.idf(term) * saturate(CATEGORY_CONTEXT_WEIGHT);
      }
      best = Math.max(best, boost);
    }
    if (best === 0) return 0;
    const weakestSummaryHit = Math.min(...queryTerms.map((t) => this.idf(t) * saturate(FIELD_WEIGHTS.summary)));
    return Math.min(best, weakestSummaryHit * CATEGORY_BOOST_CAP_RATIO);
  }

  /** Back-compatible: ranked results only. */
  public search(
    query: string,
    options: {
      scope?: Scope;
      space?: string;
      type?: EntryType;
      includePending?: boolean;
      limit?: number;
      offset?: number;
      inlineBodies?: boolean;
    } = {},
  ): SearchResultItem[] {
    return this.searchWithTotal(query, options).results;
  }

  /**
   * 09 FR-02..FR-05: field-weighted BM25 over stemmed terms. A query with no search
   * words left lists entries (up to 50 by default, no bodies); otherwise up to 8.
   */
  public searchWithTotal(
    query: string,
    options: {
      scope?: Scope;
      space?: string;
      type?: EntryType;
      includePending?: boolean;
      limit?: number;
      /** 12 FR-01: skip this many ranked matches (paging). */
      offset?: number;
      inlineBodies?: boolean;
    } = {},
  ): SearchOutcome {
    const includePending = Boolean(options.includePending);

    const candidates = this.docs.filter((d) => {
      if (!includePending && d.pending) return false;
      if (options.space && d.space !== options.space) return false;
      if (options.scope && d.scope !== options.scope) return false;
      if (options.type && d.type !== options.type) return false;
      return true;
    });

    const offset = options.offset ?? 0;
    const queryTerms = [...new Set(searchTerms(query || ''))];
    if (queryTerms.length === 0) {
      const limit = options.limit || DEFAULT_LIST_LIMIT;
      const listed = [...candidates].sort((a, b) => {
        if (a.pending !== b.pending) return a.pending ? 1 : -1;
        if (SCOPE_ORDER[a.scope] !== SCOPE_ORDER[b.scope]) {
          return SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope];
        }
        return compareIds(a, b);
      });
      return {
        results: listed.slice(offset, offset + limit).map((d) => toSearchResult(d)),
        totalMatches: listed.length,
      };
    }

    const limit = options.limit || DEFAULT_QUERY_LIMIT;
    const N = Math.max(this.docs.length, 1);
    const exactId = (query || '').trim().toLowerCase();
    const scored: { doc: IndexedDoc; score: number }[] = [];

    for (const doc of candidates) {
      let score = 0;
      const bodyNorm = 1 - this.b + this.b * (doc.bodyLength / this.avgBodyLen);
      for (const term of queryTerms) {
        let tfw = 0;
        for (const f of FIELDS) {
          const tf = doc.fieldFreqs[f].get(term) || 0;
          if (tf === 0) continue;
          // Only the body is normalised by length, so aliases never lower a score (FR-02).
          tfw += f === 'body' ? tf / bodyNorm : FIELD_WEIGHTS[f] * tf;
        }
        if (tfw === 0) continue;
        const df = this.docFreq.get(term) || 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        score += idf * ((tfw * (this.k1 + 1)) / (tfw + this.k1));
      }
      score += this.categoryBoost(doc, queryTerms);
      if (score > 0 && doc.id === exactId) score *= 2;
      if (score > 0) {
        // Round so the order does not depend on floating-point noise across machines.
        scored.push({ doc, score: Math.round(score * 1e9) / 1e9 });
      }
    }

    scored.sort((a, b) => b.score - a.score || compareIds(a.doc, b.doc));
    const kept = scored.slice(offset, offset + limit);

    // 09 FR-05: inline the short bodies of the first active result and of a near-tie second
    // (only on the first page, where the top match is).
    const inline = new Set<IndexedDoc>();
    if (options.inlineBodies !== false && offset === 0) {
      const active = kept.filter((s) => !s.doc.pending);
      const fits = (d: IndexedDoc) => estimateBodyTokens(d.body) <= INLINE_BODY_MAX_TOKENS;
      if (active[0] && fits(active[0].doc)) inline.add(active[0].doc);
      if (active[1] && active[1].score >= INLINE_SECOND_RATIO * active[0].score && fits(active[1].doc)) {
        inline.add(active[1].doc);
      }
    }

    return {
      results: kept.map((s) => toSearchResult(s.doc, inline.has(s.doc))),
      totalMatches: scored.length,
    };
  }
}

function toSearchResult(doc: IndexedDoc, withBody = false): SearchResultItem {
  const item: SearchResultItem = {
    id: doc.id,
    scope: doc.scope,
    ...(doc.space ? { space: doc.space } : {}),
    type: doc.type,
    summary: doc.summary,
    tags: doc.tags,
  };
  if (doc.pending) {
    item.pending = true;
    item.proposal_id = doc.proposalId;
  }
  if (doc.shadowed) {
    item.shadowed = true;
    item.shadow_warning = doc.shadowWarning;
  }
  if (withBody) item.body = doc.body;
  return item;
}

export interface NearDuplicateMatch {
  id: string;
  scope: Scope;
  space?: string;
  summary: string;
  pending: boolean;
  similarity: number;
}

export function computeSimilarity(textA: string, textB: string): number {
  const tokensA = new Set(tokenize(textA));
  const tokensB = new Set(tokenize(textB));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;
  const overlap = intersection / Math.min(tokensA.size, tokensB.size);
  return 0.6 * jaccard + 0.4 * overlap;
}

export function findNearDuplicates(
  candidateSummary: string,
  candidateBody: string,
  activeEntries: MemoryEntry[],
  pendingProposals: Proposal[],
  threshold: number,
): NearDuplicateMatch[] {
  const candidateText = `${candidateSummary} ${candidateBody}`;
  const matches: NearDuplicateMatch[] = [];

  for (const e of activeEntries) {
    if (e.status !== 'active') continue;
    const sim = computeSimilarity(candidateText, `${e.summary} ${e.body}`);
    if (sim >= threshold) {
      matches.push({
        id: e.id,
        scope: e.scope,
        ...(e.space ? { space: e.space } : {}),
        summary: e.summary,
        pending: false,
        similarity: Number(sim.toFixed(3)),
      });
    }
  }

  for (const p of pendingProposals) {
    const sim = computeSimilarity(candidateText, `${p.summary} ${p.body}`);
    if (sim >= threshold) {
      matches.push({
        id: p.id,
        scope: p.scope,
        ...(p.space ? { space: p.space } : {}),
        summary: p.summary,
        pending: true,
        similarity: Number(sim.toFixed(3)),
      });
    }
  }

  matches.sort((a, b) => b.similarity - a.similarity);
  return matches;
}

/** Entries scoring in [floor, threshold): related but not blocking (01 FR-04 amendment). */
export function findRelatedEntries(
  candidateSummary: string,
  candidateBody: string,
  activeEntries: MemoryEntry[],
  pendingProposals: Proposal[],
  floor: number,
  threshold: number,
  limit = 3,
): NearDuplicateMatch[] {
  return findNearDuplicates(candidateSummary, candidateBody, activeEntries, pendingProposals, floor)
    .filter((m) => m.similarity < threshold)
    .slice(0, limit);
}

/**
 * 10 FR-06: searches category titles and descriptions across active valid trees.
 * Returns up to `limit` (default 3) matches for non-empty queries; empty when query is empty,
 * scope is "project", or a type filter is specified.
 */
export function searchCategories(
  query: string,
  spaceTrees: Map<string, SummaryTree>,
  options: {
    space?: string;
    scope?: Scope;
    type?: EntryType;
    limit?: number;
  } = {},
): CategorySearchResult[] {
  if (options.scope === 'project' || options.type) return [];
  const queryTerms = [...new Set(searchTerms(query || ''))];
  if (queryTerms.length === 0) return [];

  const limit = options.limit ?? 3;
  const scored: { item: CategorySearchResult; score: number }[] = [];

  for (const [spaceName, tree] of spaceTrees.entries()) {
    if (options.space && options.space !== spaceName) continue;
    const bySlug = new Map(tree.categories.map((c) => [c.slug, c]));

    for (const cat of tree.categories) {
      const titleTerms = searchTerms(`${cat.slug} ${cat.title}`);
      const descTerms = searchTerms(cat.description);
      const titleFreq = new Map<string, number>();
      const descFreq = new Map<string, number>();
      for (const t of titleTerms) titleFreq.set(t, (titleFreq.get(t) || 0) + 1);
      for (const t of descTerms) descFreq.set(t, (descFreq.get(t) || 0) + 1);

      let score = 0;
      for (const qt of queryTerms) {
        const tfTitle = titleFreq.get(qt) || 0;
        const tfDesc = descFreq.get(qt) || 0;
        if (tfTitle > 0) score += 3 * (1 + Math.log(tfTitle));
        if (tfDesc > 0) score += 1 * (1 + Math.log(tfDesc));
      }
      if (score > 0) {
        scored.push({
          item: {
            id: `cat:${spaceName}:${cat.slug}`,
            space: spaceName,
            slug: cat.slug,
            title: cat.title,
            description: cat.description,
            path: getCategoryPath(cat.slug, bySlug),
          },
          score: Math.round(score * 1e9) / 1e9,
        });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score || (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0));
  return scored.slice(0, limit).map((s) => s.item);
}
