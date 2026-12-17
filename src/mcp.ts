import { startupHistory } from './instruction-history.js';
import * as fs from 'node:fs';
import * as readline from 'node:readline';
import { validateAliases } from './aliases.js';
import {
  BM25Index,
  findNearDuplicates,
  findRelatedEntries,
  DEFAULT_MULTI_QUERY_LIMIT,
  MAX_QUERY_LENGTH,
  MAX_SEARCH_LIMIT,
  MAX_SEARCH_QUERIES,
  searchCategories,
} from './bm25.js';
import { getCompiledL0Path, getHomeDir, loadConfig } from './config.js';
import { compileGlobalL0, compileProjectIndex } from './compiler.js';
import { MCP_LAYER_INSTRUCTIONS } from './engines.js';
import { getHeadSha } from './git.js';
import { formatHygieneErrors, scanHygiene } from './hygiene.js';
import {
  getAheadInfo,
  getPushMode,
  getUnpushedReminder,
  pullRebaseBeforeCommit,
  pushPersonalRoot,
  READ_ONLY_MESSAGE,
} from './personal-remote.js';
import { appendMetric, MAX_GET_FOUND_IDS, ProposeOutcome } from './metrics.js';
import {
  buildProposal,
  CACHE_GUIDANCE_NOTE,
  createProposal,
  reconcileAwaitingCommitProposals,
} from './proposals.js';
import {
  DIRECT_SAVE_SESSION_CAP,
  directSavePersonal,
  followRebasedDirectSave,
  isDirectUserSaveOn,
  MAX_USER_QUOTE_CHARS,
} from './direct-save.js';
import { getActiveSpacesForProject, getDefaultSpace, isDefaultSpace } from './spaces.js';
import { refreshInlineIndexBlocksForProjects } from './engine-blocks.js';
import { syncProjectOnMcpStart } from './project-index.js';
import { loadAllScopes, LoadedAllScopes, resolveProjectRoot } from './store.js';
import {
  CategoryNode,
  getCategoryPath,
  normalizeMemberships,
  renderCategoryView,
  SummaryTree,
} from './summary-tree/index.js';
import {
  CATEGORY_ID_PREFIX,
  entriesToTreeItems,
  isCategoryId,
  loadSpaceTreeFromHead,
  makeMemoryItemLineRenderer,
  parseCategoryId,
} from './tree.js';
import { syncAllRoots } from './sync.js';
import { getPackageVersion } from './version.js';
import {
  DEFAULT_SIMILARITY_HINT_FLOOR,
  DEFAULT_SPACE_NAME,
  EntryType,
  L0Mode,
  ProposalAction,
  ProposalSource,
  Scope,
  SearchResultItem,
  SpaceConfig,
  StagedReason,
  UserConfig,
  VALID_TYPES,
} from './types.js';

/** 09 FR-06: identifier the Codex block asks for once per session inside a Git repository. */
export const PROJECT_INDEX_ID = 'index:project';
/** 14 FR-04: unlisted (search-only) rules belong to no category, so a missing rule needs a search. */
export const CATEGORY_SEARCH_NOTE =
  'Rules not listed in the startup index are in no category. If the rule you need is not in these lists, run memory_search with its exact system and operation.';

type ToolResponse = { content: { type: 'text'; text: string }[]; isError?: boolean };

interface ProposeHandled {
  response: ToolResponse;
  payload?: Record<string, unknown>;
  directSaved?: boolean;
  /** Full SHA of the direct-save commit. */
  commit?: string;
  /** Check-only pass: every validation passed. */
  checksPassed?: boolean;
  /** Check-only pass: the call would be saved directly. */
  directEligible?: boolean;
}

const STAGED_REASON_TEXT: Record<StagedReason, string> = {
  scope: 'only personal memories are saved directly; this one waits for review',
  disabled: 'direct save is off (faber-memory config set-direct-save on); this one waits for review',
  session_cap: 'the direct-save limit for this session is reached; this one waits for review',
  l0_budget: 'pinned entries fill the startup index; trim pinned entries, then approve this one',
  compile_error: 'the startup index did not compile with this entry; it waits for review',
};

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
  /** Present when the client answers a request the server sent (for example `roots/list`). */
  result?: unknown;
  error?: unknown;
}

/**
 * 12 FR-01: validate and merge `query` + `queries` for multi-query mode. A non-empty `query` comes
 * first; duplicates (case-insensitive) collapse in first-seen order; each query is at most
 * MAX_QUERY_LENGTH characters and at most MAX_SEARCH_QUERIES unique queries are allowed.
 */
export function parseSearchQueries(
  query: string,
  rawQueries: unknown,
): { ok: true; queries: string[] } | { ok: false; error: string } {
  const rules = `"queries" must hold 1 to ${MAX_SEARCH_QUERIES} non-empty strings of at most ${MAX_QUERY_LENGTH} characters each (a "query" given next to it counts too).`;
  if (!Array.isArray(rawQueries) || rawQueries.length === 0) return { ok: false, error: rules };
  const candidates: string[] = [];
  if (query.trim()) candidates.push(query.trim());
  for (const item of rawQueries) {
    if (typeof item !== 'string' || !item.trim()) return { ok: false, error: rules };
    candidates.push(item.trim());
  }
  const tooLong = candidates.find((q) => q.length > MAX_QUERY_LENGTH);
  if (tooLong !== undefined) {
    return { ok: false, error: `${rules} One query has ${tooLong.length} characters.` };
  }
  const seen = new Set<string>();
  const queries: string[] = [];
  for (const q of candidates) {
    const key = q.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    queries.push(q);
  }
  if (queries.length > MAX_SEARCH_QUERIES) {
    return { ok: false, error: `${rules} Got ${queries.length} unique queries.` };
  }
  return { ok: true, queries };
}

/** 12 FR-03: merge `memory_get`'s single `id` and `ids` array, dropping blanks and duplicates. */
export function mergeGetIds(id: unknown, ids: unknown): string[] {
  const listed = Array.isArray(ids) ? ids.filter((v): v is string => typeof v === 'string') : [];
  const raw = [...(typeof id === 'string' ? [id] : []), ...listed];
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    const v = value.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    merged.push(v);
  }
  return merged;
}

/** 12 FR-04: slug, title and description of every category on the given leaves' paths. */
function categoryPathTexts(leafSlugs: string[], bySlug: Map<string, CategoryNode>): string[] {
  const texts: string[] = [];
  const visited = new Set<string>();
  for (const slug of leafSlugs) {
    let current = bySlug.get(slug);
    while (current && !visited.has(current.slug)) {
      visited.add(current.slug);
      texts.push(`${current.slug} ${current.title} ${current.description}`);
      current = current.parent ? bySlug.get(current.parent) : undefined;
    }
  }
  return texts;
}

/** 12 FR-02: a result's reference in multi-query answers; `<space>:<id>` works with memory_get. */
function searchResultRef(r: SearchResultItem): string {
  if (r.pending) return `pending:${r.proposal_id ?? r.id}`;
  return `${r.space ?? r.scope}:${r.id}`;
}

export const MCP_TOOLS = [
  {
    name: 'memory_search',
    description:
      'Search or list memory entries across active spaces and the current project by keywords. Use concise system and concept keywords (for example "billing timeout") rather than long sentences. Returns up to 8 matches (total_matches says how many matched); the best match carries its body when it is short, otherwise fetch it with memory_get. Matching categories (up to 3) appear separately; open a category with memory_get using its cat: identifier only when the returned entries do not already answer your question. Empty query lists active entries. ' +
      `For several topics at once, pass up to 20 short queries in "queries", one per rule you need: you get each matching entry once in "entries", and one group per query listing its matches by "ref" in rank order (up to ${DEFAULT_MULTI_QUERY_LIMIT} per query by default). The top matches of each query already carry their body when it is short; fetch with memory_get only the bodies that are missing. When a group says has_more, more matches exist: call again with queries: [that query] and offset: next_offset. ` +
      'If the top results do not fit, search again in other words: the system or area name plus a likely rule word.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword query; empty lists all.' },
        queries: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          // 12 FR-01: no maxItems; the cap counts unique queries, which only the server can check.
          description: `Several keyword queries (1-${MAX_SEARCH_QUERIES} unique, each at most ${MAX_QUERY_LENGTH} characters) answered in one call; the top matches carry short bodies.`,
        },
        space: { type: 'string', description: 'Limit results to one active space by name (e.g. "personal", "acme").' },
        project_only: {
          type: 'boolean',
          default: false,
          description:
            'Leave false (default) to search the project and every active space (personal and enabled spaces). Set true only to exclude all spaces and return project-local .faber/memory entries alone.',
        },
        type: { type: 'string', enum: ['rule', 'decision', 'lesson', 'preference', 'reference'] },
        include_pending: { type: 'boolean', default: false },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_SEARCH_LIMIT,
          description: `Maximum results (1-50; default 8 for a query, 50 for an empty query, ${DEFAULT_MULTI_QUERY_LIMIT} per query with "queries").`,
        },
        offset: {
          type: 'integer',
          minimum: 0,
          description: 'Skip this many ranked matches (per query with "queries"); use next_offset to read the next page.',
        },
      },
    },
  },
  {
    name: 'memory_get',
    description:
      'Fetch full L2 Markdown body, frontmatter metadata, and links for one or more IDs (bare id, "<space>:<id>", "index:project"), or open a category with its "cat:<space>:<slug>" identifier. Pass several in "ids", or one in "id".',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, minItems: 1 },
        id: { type: 'string', description: 'A single identifier; merged with "ids" when both are given.' },
      },
    },
  },
  {
    name: 'memory_propose',
    description:
      'Propose a durable rule, decision, lesson or preference you learned (or a fix to an existing entry). Goes to pre-memory for human approval; never edits active memory. ' +
      'Targets the default space ("personal") unless you pass "space" (an active space) or scope "project". Target a non-default space only when the user asked or agreed; ask when unsure. ' +
      'Only when the user explicitly asks you to remember or add something, pass source "user" and their exact words in user_quote: a default-space memory is then saved at once and listed in the startup index from the next session; tell the user what was saved. Things you decide to save yourself use the default source.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'update', 'supersede'] },
        space: { type: 'string', description: 'Target active space name (defaults to "personal").' },
        scope: { type: 'string', enum: ['project'], description: 'Use "project" for project-scope entries; use "space" to target a space.' },
        summary: { type: 'string' },
        type: { type: 'string', enum: ['rule', 'decision', 'lesson', 'preference', 'reference'] },
        body: { type: 'string' },
        target_id: { type: 'string' },
        entry_id: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        aliases: {
          type: 'array',
          items: { type: 'string', maxLength: 60 },
          maxItems: 5,
          description: 'Add 2 to 5 short phrases a user would use for the same thing in other words (each at most 60 characters), so search finds it when it is asked differently.',
        },
        l0: {
          type: 'string',
          enum: ['none', 'line', 'body', 'always'],
          description: '"line": listed in the startup index or reached through its category (default). "always": pinned line in every session, for the few rules that must always hold.',
        },
        force_new: { type: 'boolean' },
        reason: { type: 'string' },
        source: { type: 'string', enum: ['agent', 'user'], default: 'agent' },
        user_quote: { type: 'string', description: 'The user\'s exact words asking for this memory (required when source is "user").' },
      },
      required: ['action', 'summary', 'type', 'body'],
    },
  },
] as const;

export class FaberMemoryMcpServer {
  private readonly homeDir: string;
  private readonly cwd: string;
  private readonly startupPullTimeoutMs: number;
  private mcpRoots: string[] | undefined;
  private index = new BM25Index();
  private lastHeadSignature = '';
  private lastLoaded: LoadedAllScopes | null = null;
  private lastSpaceTrees = new Map<string, SummaryTree>();
  private lastEntryLeafPaths = new Map<string, string[]>();
  private lastCollidingIds = new Set<string>();
  private startupWarnings: string[] = [];
  private unpushedReminderShown = false;
  private startupPullPromise: Promise<void> | null = null;
  private historyInstructions?: string;
  private historyWarningSent = false;
  private directSaveCount = 0;
  /** Keeps stdio responses in request order while a direct save awaits pull/push. */
  private queue: Promise<void> = Promise.resolve();
  /** 11 FR-05 (DEP-05): the client advertised `roots` in `initialize`. */
  private clientSupportsRoots = false;
  private rootsRequestSeq = 0;
  private readonly pendingRootsRequests = new Set<string>();
  /** Project folder whose index files were already synced in this server process. */
  private syncedProjectRoot: string | undefined;
  /** Writes one JSON-RPC message to the client; replaced in tests. */
  public send: (message: Record<string, unknown>) => void = (message) => {
    process.stdout.write(JSON.stringify(message) + '\n');
  };

  constructor(options: {
    homeDir?: string;
    cwd?: string;
    mcpRoots?: string[];
    startupPullTimeoutMs?: number;
  } = {}) {
    this.homeDir = options.homeDir || getHomeDir();
    this.cwd = options.cwd || process.cwd();
    this.mcpRoots = options.mcpRoots;
    this.startupPullTimeoutMs = options.startupPullTimeoutMs ?? 5000;
  }

  public startNonBlockingSync(): void {
    const config = loadConfig(this.homeDir);
    this.historyInstructions = startupHistory(this.homeDir, config);
    // 11 FR-08 (SPC-131, SPC-138): clean reassigned folder or write project files for untouched clone
    const projRes = resolveProjectRoot(this.mcpRoots, this.cwd);
    if (projRes.source !== 'none' && projRes.projectRoot) {
      this.syncProjectFiles(config, projRes.projectRoot);
    }
    // Ensure compiled L0 exists on startup if missing
    if (!fs.existsSync(getCompiledL0Path(this.homeDir))) {
      compileGlobalL0(config, { homeDir: this.homeDir, trigger: 'mcp-startup' });
    }
    this.startupPullPromise = syncAllRoots(config, {
      homeDir: this.homeDir,
      timeoutMs: this.startupPullTimeoutMs,
      recompile: true,
      trigger: 'mcp-startup',
    })
      .then((res) => {
        if (res.warnings.length > 0) {
          this.startupWarnings.push(...res.warnings);
        }
      })
      .catch((err: unknown) => {
        this.startupWarnings.push(
          `Startup sync failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  public async waitForStartupSyncForTest(): Promise<void> {
    if (this.startupPullPromise) {
      await this.startupPullPromise;
    }
  }

  public setMcpRoots(roots: string[]): void {
    this.mcpRoots = roots;
    this.lastHeadSignature = '';
  }

  private syncProjectFiles(config: UserConfig, projectRoot: string): void {
    this.syncedProjectRoot = projectRoot;
    const projSync = syncProjectOnMcpStart(config, projectRoot, { homeDir: this.homeDir });
    if (projSync.warnings.length > 0) {
      this.startupWarnings.push(...projSync.warnings);
    }
    // 14 FR-01: a fresh clone with enabled spaces is listed in the Codex block from the next session on.
    const codexBlock = refreshInlineIndexBlocksForProjects(config, { homeDir: this.homeDir });
    this.startupWarnings.push(...codexBlock.warnings);
  }

  /** 11 FR-05 (DEP-05): ask the client for its workspace roots. */
  private requestRoots(): void {
    if (!this.clientSupportsRoots) return;
    const id = `faber-memory-roots-${++this.rootsRequestSeq}`;
    this.pendingRootsRequests.add(id);
    this.send({ jsonrpc: '2.0', id, method: 'roots/list', params: {} });
  }

  /**
   * Handles the client's answer to `roots/list`. Returns false when the message is not such an answer.
   * An error or a malformed answer keeps the working-directory fallback.
   */
  public handleClientResponse(msg: JsonRpcRequest): boolean {
    if (msg.method !== undefined || typeof msg.id !== 'string' || !this.pendingRootsRequests.has(msg.id)) {
      return false;
    }
    this.pendingRootsRequests.delete(msg.id);
    const roots = (msg.result as { roots?: unknown } | undefined)?.roots;
    if (msg.error !== undefined || !Array.isArray(roots)) return true;
    const uris = roots
      .map((r) => (r && typeof r === 'object' ? (r as { uri?: unknown }).uri : undefined))
      .filter((u): u is string => typeof u === 'string' && u.length > 0);
    this.setMcpRoots(uris);
    try {
      const res = resolveProjectRoot(this.mcpRoots, this.cwd);
      if (res.source !== 'none' && res.projectRoot && res.projectRoot !== this.syncedProjectRoot) {
        this.syncProjectFiles(loadConfig(this.homeDir), res.projectRoot);
      }
    } catch (err: unknown) {
      this.startupWarnings.push(`Project sync failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    return true;
  }

  private refreshIndexIfNeeded(): { config: UserConfig; loaded: LoadedAllScopes } {
    const config = loadConfig(this.homeDir);
    const projectRes = resolveProjectRoot(this.mcpRoots, this.cwd);
    const pending = reconcileAwaitingCommitProposals(this.homeDir);

    const activeSpaces = getActiveSpacesForProject(config, projectRes.projectId);
    const spaceSigs = activeSpaces
      .map((s) => `${s.name}:${getHeadSha(s.path) || ''}`)
      .join('|');
    const projectSha =
      projectRes.source !== 'none' && projectRes.projectRoot
        ? getHeadSha(projectRes.projectRoot)
        : '';
    const activeUuids = new Set(activeSpaces.map((s) => s.uuid));
    const activePending = pending.filter(
      (p) =>
        (p.scope === 'project' && p.projectRootPath === projectRes.projectRoot) ||
        activeUuids.has(p.rootUuid),
    );
    const pendingSig = activePending.map((p) => `${p.id}:${p.status}`).join(',');
    const sig = `${spaceSigs}|${projectSha}|${projectRes.source}|${projectRes.projectId || ''}|${pendingSig}`;

    if (sig !== this.lastHeadSignature || !this.lastLoaded) {
      this.lastLoaded = loadAllScopes(config, projectRes);
      this.index.rebuild(this.lastLoaded.activeEntries, activePending);

      // Feature 10: load valid committed trees per active space & build leaf paths
      this.lastSpaceTrees = new Map();
      this.lastEntryLeafPaths = new Map();
      const categoryContext = new Map<string, string[]>();
      const idSpaceCounts = new Map<string, number>();
      for (const space of this.lastLoaded.activeSpaces) {
        const loadedSpace = this.lastLoaded.spaces.get(space.name);
        if (!loadedSpace) continue;
        const seenInSpace = new Set<string>();
        for (const e of loadedSpace.entries) {
          if (e.status === 'active' && !seenInSpace.has(e.id)) {
            seenInSpace.add(e.id);
            idSpaceCounts.set(e.id, (idSpaceCounts.get(e.id) || 0) + 1);
          }
        }
        const loadedTree = loadSpaceTreeFromHead(space, loadedSpace.entries, config);
        if (loadedTree.valid && loadedTree.tree) {
          this.lastSpaceTrees.set(space.name, loadedTree.tree);
          const bySlug = new Map(loadedTree.tree.categories.map((c) => [c.slug, c]));
          const { itemLeaves } = normalizeMemberships(loadedTree.tree);
          const listedIds = new Set(
            loadedSpace.entries.filter((e) => e.status === 'active' && e.l0 === 'line').map((e) => e.id),
          );
          for (const [entryId, leafSlugs] of itemLeaves.entries()) {
            const paths = leafSlugs.map((slug) => getCategoryPath(slug, bySlug).join(' > '));
            this.lastEntryLeafPaths.set(`${space.name}:${entryId}`, paths);
            // 12 FR-04: category context only for tree-listed (l0: line) entries.
            if (listedIds.has(entryId)) {
              categoryContext.set(`${space.name}:${entryId}`, categoryPathTexts(leafSlugs, bySlug));
            }
          }
        }
      }
      this.index.setCategoryContext(categoryContext);
      this.lastCollidingIds = new Set(
        [...idSpaceCounts.entries()].filter(([, count]) => count > 1).map(([id]) => id),
      );

      this.lastHeadSignature = sig;
    }

    return { config, loaded: this.lastLoaded };
  }

  private drainWarnings(loaded: LoadedAllScopes, withReminder = true): string[] {
    const warnings = [...this.startupWarnings, ...loaded.uncommittedWarnings, ...loaded.shadowWarnings];
    this.startupWarnings = [];
    if (withReminder && !this.unpushedReminderShown) {
      // Feature 03 FR-03: once per server process, never in L0 or the tool list.
      this.unpushedReminderShown = true;
      const reminder = getUnpushedReminder(loadConfig(this.homeDir), this.homeDir);
      if (reminder) warnings.push(reminder);
    }
    return warnings;
  }

  /**
   * 11 FR-11 (SPC-148) / 15 FR-01 (RSG-03, RSG-04, RSG-06): when project-only filtering found
   * nothing for some queries but the same queries match entries of the active spaces, a warning
   * tells the agent to search again without that filter. The results themselves stay empty.
   */
  private projectScopeHint(
    zeroQueries: string[],
    filters: { scope?: Scope; space?: string; type?: EntryType; includePending: boolean },
    viaLegacyScope: boolean,
  ): string | undefined {
    if (filters.scope !== 'project' || zeroQueries.length === 0) return undefined;
    const spaces = new Set<string>();
    let matches = 0;
    for (const q of zeroQueries) {
      const { results, totalMatches } = this.index.searchWithTotal(q, {
        ...filters,
        scope: undefined,
        limit: MAX_SEARCH_LIMIT,
        inlineBodies: false,
      });
      matches += totalMatches;
      for (const r of results) if (r.space) spaces.add(r.space);
    }
    if (matches === 0) return undefined;
    const where = spaces.size > 0 ? ` (${[...spaces].sort().join(', ')})` : '';
    const filterLabel = viaLegacyScope ? 'scope "project"' : 'project_only: true';
    const retryHint = viaLegacyScope ? 'without scope' : 'without project_only';
    return (
      `${filterLabel} found no matches for ${zeroQueries.map((q) => JSON.stringify(q)).join(', ')}, but ${matches} ${matches === 1 ? 'entry matches' : 'entries match'} ` +
      `in the active spaces${where}. Search again ${retryHint} to include them; ${filterLabel} excludes every space.`
    );
  }

  public listTools() {
    return MCP_TOOLS;
  }

  /** 10 FR-06: attach leaf paths ("in: Billing > Timeouts") to entry results. */
  private attachLeafPaths(results: SearchResultItem[]): void {
    for (const r of results) {
      if (!r.pending && r.space) {
        const paths = this.lastEntryLeafPaths.get(`${r.space}:${r.id}`);
        if (paths && paths.length > 0) {
          r.in = paths;
        }
      }
    }
  }

  /**
   * 12 FR-01 / FR-02, 14 FR-02: answer several queries in one call. Each entry appears once in
   * `entries`; the top matches of each query carry their short body (09 FR-05 rule), at most once
   * per response. Each group lists one page of its matches by `ref` in rank order and says through
   * `has_more` / `next_offset` when more matches exist.
   */
  private multiQuerySearch(
    loaded: LoadedAllScopes,
    queries: string[],
    filters: { scope?: Scope; space?: string; type?: EntryType; includePending: boolean },
    limit: number,
    offset: number,
    viaLegacyScope: boolean,
  ): { content: { type: 'text'; text: string }[] } {
    const t0 = performance.now();
    const entries: (SearchResultItem & { ref: string })[] = [];
    const byRef = new Map<string, SearchResultItem & { ref: string }>();
    const groups = queries.map((q) => {
      const { results, totalMatches } = this.index.searchWithTotal(q, { ...filters, limit, offset });
      this.attachLeafPaths(results);
      const refs: string[] = [];
      for (const r of results) {
        const ref = searchResultRef(r);
        refs.push(ref);
        const existing = byRef.get(ref);
        if (!existing) {
          const entry = { ref, ...r };
          byRef.set(ref, entry);
          entries.push(entry);
        } else if (r.body !== undefined && existing.body === undefined) {
          // 14 FR-02: a later query's top match brings the body; it still appears once.
          existing.body = r.body;
        }
      }
      const categories = searchCategories(q, this.lastSpaceTrees, {
        space: filters.space,
        scope: filters.scope,
        type: filters.type,
      });
      const hasMore = offset + results.length < totalMatches;
      return {
        query: q,
        total_matches: totalMatches,
        has_more: hasMore,
        ...(hasMore ? { next_offset: offset + results.length } : {}),
        refs,
        ...(categories.length > 0 ? { categories } : {}),
      };
    });
    const latencyMs = Math.round((performance.now() - t0) * 100) / 100;

    appendMetric(
      {
        type: 'search',
        ts: new Date().toISOString(),
        ...(filters.scope ? { scope: filters.scope } : {}),
        result_count: entries.length,
        zero_result: entries.length === 0,
        empty_query: false,
        latency_ms: latencyMs,
      },
      this.homeDir,
    );

    const warnings = this.drainWarnings(loaded);
    const hint = this.projectScopeHint(
      groups.filter((g) => g.total_matches === 0).map((g) => g.query),
      filters,
      viaLegacyScope,
    );
    if (hint) warnings.push(hint);
    const payload = {
      entries,
      groups,
      metadata: {
        project_root_source: loaded.projectResolution.source,
        active_spaces: loaded.activeSpaces.map((s) => s.name),
        warnings,
      },
    };
    return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
  }

  public handleToolCall(
    name: string,
    args: Record<string, unknown> = {},
  ): { content: { type: 'text'; text: string }[]; isError?: boolean } {
    if (name === 'memory_search') {
      const { loaded } = this.refreshIndexIfNeeded();
      const query = typeof args.query === 'string' ? args.query : '';
      if (args.project_only !== undefined && typeof args.project_only !== 'boolean') {
        return errorResponse('project_only must be a boolean.');
      }
      const rawScope = typeof args.scope === 'string' ? args.scope.trim() : undefined;
      if (rawScope && rawScope !== 'project') {
        return errorResponse(
          `Scope "${rawScope}" is no longer accepted. Use the "space" field to filter by space (e.g. space: "${rawScope}"), or project_only: true for project-local entries.`,
        );
      }
      const viaLegacyScope = rawScope === 'project' && args.project_only !== true;
      const scope = args.project_only === true || rawScope === 'project' ? ('project' as Scope) : undefined;
      const space = typeof args.space === 'string' && args.space.trim() ? args.space.trim() : undefined;
      const type = typeof args.type === 'string' ? (args.type as EntryType) : undefined;
      const includePending = Boolean(args.include_pending);
      let limit: number | undefined;
      if (args.limit !== undefined && args.limit !== null) {
        const n = args.limit;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_SEARCH_LIMIT) {
          return errorResponse(`limit must be a whole number from 1 to ${MAX_SEARCH_LIMIT}.`);
        }
        limit = n;
      }
      let offset = 0;
      if (args.offset !== undefined && args.offset !== null) {
        const n = args.offset;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) {
          return errorResponse('offset must be a whole number of 0 or more.');
        }
        offset = n;
      }
      const filters = { scope, space, type, includePending };

      // 12 FR-01: any supplied "queries" (null included) selects multi-query mode and is validated.
      if (args.queries !== undefined) {
        const parsed = parseSearchQueries(query, args.queries);
        if (!parsed.ok) return errorResponse(parsed.error);
        return this.multiQuerySearch(
          loaded,
          parsed.queries,
          filters,
          limit ?? DEFAULT_MULTI_QUERY_LIMIT,
          offset,
          viaLegacyScope,
        );
      }

      const t0 = performance.now();
      const { results, totalMatches } = this.index.searchWithTotal(query, {
        ...filters,
        limit,
        offset,
      });
      this.attachLeafPaths(results);
      const categories = searchCategories(query, this.lastSpaceTrees, {
        space,
        scope,
        type,
      });
      const latencyMs = Math.round((performance.now() - t0) * 100) / 100;

      appendMetric(
        {
          type: 'search',
          ts: new Date().toISOString(),
          ...(scope ? { scope } : {}),
          result_count: results.length,
          zero_result: results.length === 0,
          empty_query: query.trim().length === 0,
          latency_ms: latencyMs,
        },
        this.homeDir,
      );

      const warnings = this.drainWarnings(loaded);
      const hint = this.projectScopeHint(totalMatches === 0 ? [query] : [], filters, viaLegacyScope);
      if (hint) warnings.push(hint);
      const payload = {
        results,
        ...(categories.length > 0 ? { categories } : {}),
        total_matches: totalMatches,
        metadata: {
          project_root_source: loaded.projectResolution.source,
          active_spaces: loaded.activeSpaces.map((s) => s.name),
          warnings,
        },
      };
      // 09 FR-04: compact JSON, no indentation or line breaks.
      return {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
      };
    }

    if (name === 'memory_get') {
      // 12 FR-03: a single "id" is accepted next to "ids"; both merge in first-seen order. Invalid input
      // is refused before any store file is read.
      const ids = mergeGetIds(args.id, args.ids);
      if (ids.length === 0) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'Pass an "id" string or an "ids" array with at least one non-empty identifier.',
              }),
            },
          ],
        };
      }
      const { config, loaded } = this.refreshIndexIfNeeded();
      const t0 = performance.now();
      const found = [];
      const categoriesFound = [];
      const notFound: string[] = [];
      let projectIndex: Record<string, string> | undefined;
      for (const id of ids) {
        if (isCategoryId(id)) {
          const parsedCat = parseCategoryId(id);
          if (!parsedCat) {
            notFound.push(id);
            continue;
          }
          const loadedSpace = loaded.spaces.get(parsedCat.space);
          const tree = this.lastSpaceTrees.get(parsedCat.space);
          if (!loadedSpace || !tree) {
            notFound.push(id);
            continue;
          }
          const items = entriesToTreeItems(loadedSpace.entries);
          const view = renderCategoryView(tree, parsedCat.slug, items, {
            idPrefix: `${CATEGORY_ID_PREFIX}${parsedCat.space}:`,
            renderItemLine: makeMemoryItemLineRenderer(loadedSpace.entries, {
              spaceName: parsedCat.space,
              collidingIds: this.lastCollidingIds,
            }),
          });
          if (!view) {
            notFound.push(id);
          } else {
            categoriesFound.push(view);
          }
          continue;
        }
        if (id === PROJECT_INDEX_ID) {
          if (loaded.projectResolution.source === 'none' || !loaded.projectResolution.projectId) {
            projectIndex = {
              id: PROJECT_INDEX_ID,
              body: '',
              note: 'no project detected',
            };
          } else {
            const compiled = compileProjectIndex(config, loaded.projectResolution.projectId);
            if (!compiled.ok) {
              projectIndex = {
                id: PROJECT_INDEX_ID,
                body: '',
                note: `project index compile error: ${compiled.errors.join('; ')}`,
              };
            } else if (!compiled.output) {
              projectIndex = {
                id: PROJECT_INDEX_ID,
                body: '',
                note: 'no project index: no project space is enabled here',
              };
            } else {
              projectIndex = {
                id: PROJECT_INDEX_ID,
                body: compiled.output,
              };
            }
          }
          continue;
        }
        const colonIdx = id.indexOf(':');
        const matches =
          colonIdx > 0
            ? loaded.allEntries.filter((e) => {
                const prefix = id.slice(0, colonIdx);
                const entryId = id.slice(colonIdx + 1);
                const entrySpace = e.space || e.scope;
                return entrySpace === prefix && e.id === entryId;
              })
            : loaded.allEntries.filter((e) => e.id === id);
        if (matches.length === 0) {
          notFound.push(id);
        } else {
          for (const e of matches) {
            found.push({
              id: e.id,
              scope: e.scope,
              ...(e.space ? { space: e.space } : {}),
              type: e.type,
              summary: e.summary,
              tags: e.tags,
              ...(e.aliases && e.aliases.length > 0 ? { aliases: e.aliases } : {}),
              status: e.status,
              superseded_by: e.superseded_by,
              l0: e.l0,
              last_verified: e.last_verified,
              body: e.body,
              links: e.links,
              shadowed: e.shadowed,
              shadow_warning: e.shadowWarning,
            });
          }
        }
      }
      const latencyMs = Math.round((performance.now() - t0) * 100) / 100;
      if (categoriesFound.length > 0) {
        appendMetric(
          {
            type: 'category_open',
            ts: new Date().toISOString(),
            category_ids: categoriesFound.map((c) => c.id),
            latency_ms: latencyMs,
          },
          this.homeDir,
        );
      }
      if (found.length > 0 || categoriesFound.length === 0) {
        const allFoundIds = found.map((e) => `${e.space || e.scope}:${e.id}`);
        const idsTruncated = allFoundIds.length > MAX_GET_FOUND_IDS;
        appendMetric(
          {
            type: 'get',
            ts: new Date().toISOString(),
            found_ids: idsTruncated ? allFoundIds.slice(0, MAX_GET_FOUND_IDS) : allFoundIds,
            ...(idsTruncated ? { ids_truncated: true } : {}),
            found_count: found.length,
            not_found_count: notFound.length,
            latency_ms: latencyMs,
          },
          this.homeDir,
        );
      }
      const warnings = this.drainWarnings(loaded);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                entries: projectIndex ? [projectIndex, ...found] : found,
                ...(categoriesFound.length > 0 ? { categories: categoriesFound } : {}),
                not_found: notFound,
                warnings,
                ...(categoriesFound.length > 0 ? { category_note: CATEGORY_SEARCH_NOTE } : {}),
              },
              null,
              2,
            ),
          },
        ],
      };
    }

    if (name === 'memory_propose') {
      return this.handlePropose(args).response;
    }

    return errorResponse(`Unknown tool: ${name}`);
  }

  /**
   * 06 FR-01..FR-08 (and 01 FR-05): validate, then stage in pre-memory, or, for a
   * user-dictated personal memory, save it directly. Pull and push are done by
   * `handleToolCallAsync`; this synchronous path keeps a direct save local.
   */
  private handlePropose(
    args: Record<string, unknown>,
    extraWarnings: string[] = [],
    checkOnly = false,
  ): ProposeHandled {
    const { config, loaded } = this.refreshIndexIfNeeded();
    const action = String(args.action || '') as ProposalAction;
    const rawScope = typeof args.scope === 'string' && args.scope.trim() ? args.scope.trim() : undefined;
    const rawSpace = typeof args.space === 'string' && args.space.trim() ? args.space.trim() : undefined;
    const summary = typeof args.summary === 'string' ? args.summary.trim() : '';
    const type = String(args.type || '') as EntryType;
    const body = typeof args.body === 'string' ? args.body.trim() : '';
    const targetId = typeof args.target_id === 'string' ? args.target_id.trim() : undefined;
    const entryId = typeof args.entry_id === 'string' ? args.entry_id.trim() : undefined;
    const tags = Array.isArray(args.tags) ? args.tags.map(String) : [];
    const aliasCheck = validateAliases(args.aliases);
    const aliases = aliasCheck.aliases && aliasCheck.aliases.length > 0 ? aliasCheck.aliases : undefined;
    let l0 = typeof args.l0 === 'string' ? (args.l0 as L0Mode) : undefined;
    const forceNew = Boolean(args.force_new);
    const reason = typeof args.reason === 'string' ? args.reason.trim() : undefined;
    const rawSource = args.source === undefined || args.source === null ? 'agent' : String(args.source);
    const source: ProposalSource = rawSource === 'user' ? 'user' : 'agent';
    const userQuote =
      source === 'user' && typeof args.user_quote === 'string' ? args.user_quote.trim() : '';

    const metricScope: Scope =
      rawScope === 'project'
        ? 'project'
        : rawSpace && rawSpace !== DEFAULT_SPACE_NAME
          ? 'team'
          : 'personal';
    const metricAction: ProposalAction = ['create', 'update', 'supersede'].includes(action)
      ? action
      : 'create';
    const recordPropose = (
      outcome: ProposeOutcome,
      hygieneCategory?: 'secret' | 'machine-path',
    ) => {
      // A check-only pass (before the pull) records nothing; the real pass does.
      if (checkOnly) return;
      appendMetric(
        {
          type: 'propose',
          ts: new Date().toISOString(),
          source: 'mcp',
          scope: metricScope,
          action: metricAction,
          outcome,
          ...(hygieneCategory ? { hygiene_category: hygieneCategory } : {}),
          origin: source,
        },
        this.homeDir,
      );
    };
    const fail = (message: string, extra?: Record<string, unknown>): ProposeHandled => {
      recordPropose('validation_error');
      return { response: errorResponse(message, extra) };
    };

    if (rawSource !== 'agent' && rawSource !== 'user') {
      return fail('Invalid source; expected "agent" or "user".');
    }
    if (source === 'user' && !userQuote) {
      return fail('user_quote is required when source is "user": pass the user\'s exact words.');
    }
    if (userQuote.length > MAX_USER_QUOTE_CHARS) {
      return fail(`user_quote is too long (max ${MAX_USER_QUOTE_CHARS} characters).`);
    }
    if (!['create', 'update', 'supersede'].includes(action)) {
      return fail('Invalid action; expected create, update, or supersede.');
    }

    // 11 FR-09 / OQ-06 (SPC-50): scope accepts only "project"; personal/team are refused.
    if (rawScope && rawScope !== 'project') {
      return fail(
        `Scope "${rawScope}" is no longer accepted. Use the "space" field to target a space (e.g. space: "${rawScope}"), or omit both for the default space.`,
      );
    }
    if (rawScope === 'project' && rawSpace) {
      return fail('Specify either scope: "project" or a "space", not both.');
    }

    let scope: Scope;
    let targetSpace: SpaceConfig | undefined;
    if (rawScope === 'project') {
      scope = 'project';
    } else {
      const requestedSpace = rawSpace || DEFAULT_SPACE_NAME;
      targetSpace = loaded.activeSpaces.find((s) => s.name === requestedSpace);
      if (!targetSpace) {
        const activeNames = loaded.activeSpaces.map((s) => s.name).join(', ') || '(none)';
        return fail(
          `Space "${requestedSpace}" is not active in the current project. Active spaces: ${activeNames}.`,
        );
      }
      scope = isDefaultSpace(targetSpace) ? 'personal' : 'team';
    }

    if (!summary) return fail('summary is required.');
    if (entryId && isCategoryId(entryId)) {
      return fail(`Invalid entry_id "${entryId}": entry identifiers may not start with "cat:".`);
    }
    if (!VALID_TYPES.includes(type)) {
      return fail(`Invalid type; expected one of: ${VALID_TYPES.join(', ')}`);
    }
    if (!body) return fail('body is required.');
    if (aliasCheck.error) return fail(`Invalid aliases: ${aliasCheck.error}`);

    if (targetSpace?.readOnly) {
      return fail(
        isDefaultSpace(targetSpace)
          ? READ_ONLY_MESSAGE
          : `Space "${targetSpace.name}" is read-only; proposals are refused.`,
      );
    }

    // Validate target_id for update / supersede (AC-08c1, AC-08c2)
    if (action === 'update' || action === 'supersede') {
      if (!targetId) return fail(`target_id is required when action is "${action}".`);
      // The update is written where the proposal targets, so the entry must live there.
      const inTarget = targetSpace
        ? loaded.activeEntries.some((e) => e.id === targetId && e.space === targetSpace!.name)
        : loaded.activeEntries.some((e) => e.id === targetId && e.scope === 'project');
      if (!inTarget) {
        const elsewhere = loaded.activeEntries.find((e) => e.id === targetId);
        if (elsewhere) {
          const where = elsewhere.scope === 'project' ? 'scope "project"' : `space "${elsewhere.space}"`;
          return fail(
            `Target entry "${targetId}" is in ${where}, not in ${targetSpace ? `space "${targetSpace.name}"` : 'the project'}. Pass ${where} to ${action} it.`,
          );
        }
        return fail(`Target entry "${targetId}" not found in active memory.`);
      }
    }

    // Hygiene scan (AC-20a; 06 FR-02 adds the quote)
    const hygieneFindings = scanHygiene(
      `${summary}\n${(aliases || []).join('\n')}\n${body}${userQuote ? `\n${userQuote}` : ''}`,
    );
    if (hygieneFindings.length > 0) {
      const hasSecret = hygieneFindings.some((f) => f.category === 'secret');
      recordPropose('hygiene_blocked', hasSecret ? 'secret' : 'machine-path');
      return {
        response: errorResponse(
          `Hygiene scan rejected proposal:\n${formatHygieneErrors(hygieneFindings)}`,
          { findings: hygieneFindings },
        ),
      };
    }

    // Near-duplicate check on create (AC-10, AC-11)
    if (action === 'create') {
      if (forceNew && !reason) {
        return fail('A non-empty "reason" is required when force_new is true.');
      }
      if (!forceNew) {
        const pending = reconcileAwaitingCommitProposals(this.homeDir);
        const matches = findNearDuplicates(
          summary,
          body,
          loaded.activeEntries,
          pending,
          config.similarityThreshold,
        );
        if (matches.length > 0) {
          recordPropose('duplicate_blocked');
          return {
            response: errorResponse(
              'Near-duplicate entry found. Use action "update" or "supersede", or pass force_new: true with a reason.',
              {
                matches: matches.map((m) => ({
                  id: m.id,
                  scope: m.scope,
                  summary: m.summary,
                  pending: m.pending,
                  similarity: m.similarity,
                })),
              },
            ),
          };
        }
      }
    }

    // 06 FR-03: a rule the user dictates always reaches the startup index.
    let l0Note: string | undefined;
    if (source === 'user' && scope !== 'project' && l0 !== 'body' && l0 !== 'line' && l0 !== 'always') {
      l0Note = `l0 set to "line" (was ${l0 ? `"${l0}"` : 'not set'}): a memory the user asks for is listed in the startup index.`;
      l0 = 'line';
    } else if (
      source === 'agent' &&
      scope !== 'project' &&
      l0 === 'none' &&
      (type === 'rule' || type === 'preference')
    ) {
      // 06 FR-03 amendment: a rule or preference must reach the startup index to be applied.
      l0Note = `l0 set to "line" (was "none"): a ${type} is listed in the startup index so it holds in every session; the reviewer can lower it.`;
      l0 = 'line';
    }

    let stagedReason: StagedReason | undefined;
    if (source === 'user') {
      stagedReason = this.directSaveBlocker(config, targetSpace);
    }
    if (checkOnly) {
      return { response: jsonResponse({}), checksPassed: true, directEligible: source === 'user' && !stagedReason };
    }

    const input = {
      scope,
      ...(targetSpace ? { space: targetSpace.name } : {}),
      action,
      entryId,
      targetId,
      summary,
      type,
      tags,
      aliases,
      l0,
      body,
      forceNew,
      reason,
      projectRootPath: scope === 'project' ? loaded.projectResolution.projectRoot : undefined,
      ...(source === 'user' ? { source, userQuote } : {}),
    };

    try {
      let stagedErrors: string[] = [];
      if (source === 'user' && !stagedReason) {
        const proposal = buildProposal(config, input);
        const saved = directSavePersonal(config, proposal, this.homeDir);
        if (saved.ok) {
          this.directSaveCount++;
          recordPropose('direct_saved');
          this.lastHeadSignature = '';
          // The unpushed reminder is decided after the push step (03 FR-03, 06 FR-02).
          const warnings = [
            ...extraWarnings,
            ...saved.compileWarnings,
            ...this.drainWarnings(loaded, false),
          ];
          this.unpushedReminderShown = false;
          let indexMessage: string;
          if (saved.inStartupIndex) {
            indexMessage = 'It is in the startup index from your next session.';
          } else if (saved.treeMode) {
            indexMessage =
              'It is not in the startup index now, is reachable through memory_search, and faber-memory tree update may place it in a shown category.';
          } else {
            indexMessage =
              'It is not in the startup index now and is reachable through memory_search.';
          }
          const payload: Record<string, unknown> = {
            status: 'saved',
            entry_id: proposal.entryId,
            scope: 'personal',
            space: DEFAULT_SPACE_NAME,
            commit: saved.commit.slice(0, 7),
            l0: proposal.l0,
            ...(l0Note ? { l0_note: l0Note } : {}),
            push: 'local',
            note: CACHE_GUIDANCE_NOTE,
            tell_user:
              `Saved to your personal memory: "${proposal.summary}". ${indexMessage} ` +
              `To undo: faber-memory undo ${proposal.entryId}`,
            warnings,
          };
          return { response: jsonResponse(payload), payload, directSaved: true, commit: saved.commit };
        }
        stagedReason = saved.stagedReason;
        stagedErrors = saved.errors;
      }

      const proposal = createProposal(
        config,
        { ...input, ...(stagedReason ? { stagedReason } : {}) },
        this.homeDir,
      );
      recordPropose('staged');
      // 01 FR-04 amendment: say what the similarity check found, without blocking.
      const similar =
        action === 'create'
          ? findRelatedEntries(
              summary,
              body,
              loaded.activeEntries,
              reconcileAwaitingCommitProposals(this.homeDir).filter((p) => p.id !== proposal.id),
              config.similarityHintFloor ?? DEFAULT_SIMILARITY_HINT_FLOOR,
              config.similarityThreshold,
            ).map((m) => ({
              id: m.id,
              scope: m.scope,
              ...(m.space ? { space: m.space } : {}),
              summary: m.summary,
              pending: m.pending,
              similarity: m.similarity,
            }))
          : [];
      this.lastHeadSignature = '';
      const warnings = [...extraWarnings, ...stagedErrors, ...this.drainWarnings(loaded)];
      const payload: Record<string, unknown> = {
        status: 'staged',
        proposal_id: proposal.id,
        entry_id: proposal.entryId,
        scope: proposal.scope,
        ...(proposal.space ? { space: proposal.space } : {}),
        ...(source === 'user' ? { source: 'user', label: 'user asked' } : {}),
        ...(stagedReason ? { staged_reason: stagedReason, staged_note: STAGED_REASON_TEXT[stagedReason] } : {}),
        ...(l0Note ? { l0_note: l0Note } : {}),
        ...(action === 'create'
          ? {
              similar,
              ...(similar.length > 0
                ? { similar_note: 'a related entry exists; prefer update if it is the same fact' }
                : {}),
            }
          : {}),
        warnings,
      };
      return { response: jsonResponse(payload), payload };
    } catch (err: unknown) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }

  /** 06 FR-02/FR-05/FR-06 & 11 FR-09: direct save only for the default space. */
  private directSaveBlocker(config: UserConfig, targetSpace?: SpaceConfig): StagedReason | undefined {
    if (!targetSpace || !isDefaultSpace(targetSpace)) return 'scope';
    if (!getDefaultSpace(config)) return 'scope';
    if (!isDirectUserSaveOn(config)) return 'disabled';
    if (this.directSaveCount >= DIRECT_SAVE_SESSION_CAP) return 'session_cap';
    return undefined;
  }

  /**
   * Like `handleToolCall`, but a user-dictated personal save pulls before it commits
   * (03 FR-04) and pushes per `pushMode` after (03 FR-02, 06 FR-02).
   */
  public async handleToolCallAsync(
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<ToolResponse> {
    if (name !== 'memory_propose' || args.source !== 'user') {
      return this.handleToolCall(name, args);
    }
    const config = loadConfig(this.homeDir);
    const root = config.roots.personal;
    const extraWarnings: string[] = [];
    // 06 FR-02: validate, scan and check duplicates first; pull only for a call that will be saved.
    const check = this.handlePropose(args, [], true);
    if (check.checksPassed && check.directEligible && root) {
      // Never pull while the startup sync may still be writing the same repository.
      if (this.startupPullPromise) await this.startupPullPromise;
      const pullWarning = await pullRebaseBeforeCommit(root);
      if (pullWarning) extraWarnings.push(pullWarning);
      this.lastHeadSignature = '';
    }
    const handled = this.handlePropose(args, extraWarnings);
    if (!handled.directSaved || !handled.payload || !root || !handled.commit) return handled.response;

    let push: 'pushed' | 'local' | 'push_failed' = 'local';
    if (getPushMode(root) === 'auto' && getAheadInfo(root.path).hasRemote) {
      const res = await pushPersonalRoot(root, this.homeDir);
      push = res.ok ? 'pushed' : 'push_failed';
      if (!res.ok) (handled.payload.warnings as string[]).push(res.message);
      // A push may rebase the save onto origin: keep the log, the result and L0 in step.
      const moved = followRebasedDirectSave(config, handled.commit, this.homeDir);
      if (moved) {
        handled.payload.commit = moved.slice(0, 7);
        this.lastHeadSignature = '';
      }
    }
    handled.payload.push = push;
    return jsonResponse(handled.payload);
  }

  /** JSON-RPC entry for stdio: like `handleJsonRpc`, with `tools/call` via `handleToolCallAsync`. */
  public async handleJsonRpcAsync(req: JsonRpcRequest): Promise<Record<string, unknown> | null> {
    if (req.method !== 'tools/call') return this.handleJsonRpc(req);
    const params = req.params || {};
    const res = await this.handleToolCallAsync(
      String(params.name || ''),
      (params.arguments as Record<string, unknown>) || {},
    );
    return { jsonrpc: '2.0', id: req.id ?? null, result: this.withHistoryWarning(res) };
  }

  public handleJsonRpc(req: JsonRpcRequest): Record<string, unknown> | null {
    // A client response to a request this server did not send gets no reply.
    if (typeof req.method !== 'string') return null;
    if (req.method === 'initialize') {
      const caps = (req.params?.capabilities || {}) as Record<string, unknown>;
      this.clientSupportsRoots = Boolean(caps.roots);
      return {
        jsonrpc: '2.0',
        id: req.id ?? null,
        result: {
          // 16 FR-04: layer guidance always; the feature 07 damage warning follows it when present.
          instructions: this.historyInstructions
            ? `${MCP_LAYER_INSTRUCTIONS}\n\n${this.historyInstructions}`
            : MCP_LAYER_INSTRUCTIONS,
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: '@fabersep/memory',
            version: getPackageVersion(),
          },
        },
      };
    }

    if (req.method === 'notifications/initialized' || req.method === 'notifications/roots/list_changed') {
      this.requestRoots();
      return null;
    }

    if (req.method === 'ping') {
      return { jsonrpc: '2.0', id: req.id ?? null, result: {} };
    }

    if (req.method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id: req.id ?? null,
        result: { tools: this.listTools() },
      };
    }

    if (req.method === 'tools/call') {
      const params = req.params || {};
      const toolName = String(params.name || '');
      const toolArgs = (params.arguments as Record<string, unknown>) || {};
      const res = this.handleToolCall(toolName, toolArgs);
      return {
        jsonrpc: '2.0',
        id: req.id ?? null,
        result: this.withHistoryWarning(res),
      };
    }

    if (req.id === undefined) return null;
    return {
      jsonrpc: '2.0',
      id: req.id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    };
  }

  private withHistoryWarning(response: ToolResponse): ToolResponse {
    if (this.historyInstructions && !this.historyWarningSent) {
      this.historyWarningSent = true;
      response.content.push({ type: 'text', text: this.historyInstructions });
    }
    return response;
  }

  public serveStdio(): void {
    this.startNonBlockingSync();
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const req = JSON.parse(trimmed) as JsonRpcRequest;
        this.queue = this.queue.then(async () => {
          if (this.handleClientResponse(req)) return;
          const resp = await this.handleJsonRpcAsync(req).catch((err: unknown) => ({
            jsonrpc: '2.0',
            id: req.id ?? null,
            error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
          }));
          if (resp) this.send(resp);
        });
      } catch (err: unknown) {
        const errResp = {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32700,
            message: `Parse error: ${err instanceof Error ? err.message : String(err)}`,
          },
        };
        process.stdout.write(JSON.stringify(errResp) + '\n');
      }
    });
  }
}

function errorResponse(
  message: string,
  extra?: Record<string, unknown>,
): { isError: boolean; content: { type: 'text'; text: string }[] } {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message, ...extra }, null, 2) }],
  };
}

function jsonResponse(payload: Record<string, unknown>): ToolResponse {
  return { content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }] };
}
