export const SUMMARY_TREE_FORMAT_VERSION = 1;

export interface TreeLimits {
  treeBudget: number;
  leafBudget: number;
  branchViewBudget: number;
  batchBudget: number;
  /** 12 FR-05: most listed items sent in one grouping batch. */
  maxBatchItems: number;
  maxDepth: number;
  maxMembership: number;
  inputCap: number;
  maxSplitMergePasses: number;
  avgMembershipWarn: number;
  maxSlugLength: number;
  maxTitleLength: number;
  maxDescriptionLength: number;
}

export const DEFAULT_TREE_LIMITS: TreeLimits = {
  treeBudget: 1500,
  leafBudget: 1500,
  branchViewBudget: 500,
  batchBudget: 20000,
  maxBatchItems: 150,
  maxDepth: 3,
  maxMembership: 3,
  inputCap: 100000,
  maxSplitMergePasses: 2,
  avgMembershipWarn: 1.3,
  maxSlugLength: 60,
  maxTitleLength: 60,
  maxDescriptionLength: 300,
};

export interface TreeItem {
  id: string;
  summary: string;
  text?: string;
  sortKey?: string;
}

export type CategoryOrigin = 'build' | 'update' | 'manual';

export interface CategoryNode {
  slug: string;
  title: string;
  description: string;
  parent?: string;
  members?: string[];
  alwaysOpen?: boolean;
  fingerprint: string;
  origin: CategoryOrigin;
}

export interface SummaryTree {
  formatVersion: number;
  client?: string;
  model?: string;
  categories: CategoryNode[];
}

export type TokenEstimator = (text: string) => number;
export type ItemLineRenderer = (item: TreeItem) => string;

export interface HygieneProblem {
  message: string;
  redactedSnippet?: string;
}

export type HygieneChecker = (text: string) => HygieneProblem[];

export interface ModelCallOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ModelClient {
  readonly name: string;
  readonly model?: string;
  call(prompt: string, options?: ModelCallOptions): Promise<string>;
}

export interface KnownModel {
  id: string;
  label?: string;
  cheapest?: boolean;
  /** 18 FR-05: mid-range model, the default where judgement matters more than price. */
  balanced?: boolean;
}

export interface ClientDefinition {
  name: string;
  label?: string;
  command: string;
  args?: string[];
  modelFlag?: string[];
  promptMode?: 'stdin' | 'arg';
  disableToolsArgs?: string[];
  /** 18 FR-05: arguments that set the effort; `{effort}` is replaced. Absent when the client has no such setting. */
  effortArgs?: string[];
  /** 18 FR-05: command that prints the client's models. Absent when the client has none. */
  listModels?: { args: string[]; format: 'tab-lines' | 'codex-json' };
  /** 18 FR-06: arguments that keep the user's own instruction files out of the call. */
  isolateArgs?: string[];
  outputFormat?: 'text' | 'json-result';
  models?: KnownModel[];
  timeoutMs?: number;
  builtIn?: boolean;
}

export interface DetectedClient {
  definition: ClientDefinition;
  installed: boolean;
  resolvedPath?: string;
}

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  message: string;
  category?: string;
  itemId?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  unknownVersion?: boolean;
}

export interface RenderTreeOptions {
  idPrefix: string;
  budget: number;
  renderItemLine?: ItemLineRenderer;
  estimateTokens?: TokenEstimator;
  limits?: Partial<TreeLimits>;
}

export interface DroppedSummary {
  alwaysOpen: string[];
  insideParts: string[];
  unplaced: string[];
  categories: string[];
}

export interface RenderTreeResult {
  categoriesLines: string[];
  alwaysOpenBlocks: { slug: string; title: string; lines: string[] }[];
  unplacedLines: string[];
  text: string;
  estimatedTokens: number;
  dropped: DroppedSummary;
  anyDropped: boolean;
  shownCategorySlugs: string[];
  shownUnplacedIds: string[];
  unrenderableMembers: { category: string; itemId: string }[];
  hiddenCategories: string[];
}

export interface RenderCategoryViewOptions {
  idPrefix: string;
  renderItemLine?: ItemLineRenderer;
}

export interface CategoryViewResult {
  id: string;
  slug: string;
  title: string;
  path: string[];
  description: string;
  kind: 'branch' | 'leaf';
  lines: string[];
  text: string;
}

export interface BuildTreeOptions {
  limits?: Partial<TreeLimits>;
  renderItemLine?: ItemLineRenderer;
  estimateTokens?: TokenEstimator;
  checkHygiene?: HygieneChecker;
  idPrefix?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface BuildTreeResult {
  ok: boolean;
  tree?: SummaryTree;
  errors: string[];
  warnings: string[];
  failedStep?: string;
  callsMade: number;
  inputTokens: number;
}

export interface UpdateTreeOptions {
  limits?: Partial<TreeLimits>;
  renderItemLine?: ItemLineRenderer;
  estimateTokens?: TokenEstimator;
  checkHygiene?: HygieneChecker;
  idPrefix?: string;
  refreshStale?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface UpdateTreeResult {
  ok: boolean;
  tree?: SummaryTree;
  errors: string[];
  warnings: string[];
  failedStep?: string;
  inputCapExceeded?: boolean;
  suggestFullBuild?: boolean;
  callsMade: number;
  inputTokens: number;
}

export interface TreeCostPlan {
  inputTokens: number;
  plannedCalls: number;
  /** 12 FR-05: present when plannedCalls is a baseline that later passes may exceed. */
  baselineNote?: string;
  exceedsCap: boolean;
  cap: number;
}

export function resolveLimits(partial?: Partial<TreeLimits>): TreeLimits {
  return { ...DEFAULT_TREE_LIMITS, ...(partial || {}) };
}

export function defaultTokenEstimator(text: string): number {
  return Math.ceil(Buffer.byteLength(text, 'utf8') / 4);
}

export function defaultItemLineRenderer(item: TreeItem): string {
  return `- \`${item.id}\`: ${item.summary}`;
}

export function compareTreeItems(a: TreeItem, b: TreeItem): number {
  const ka = a.sortKey ?? a.id;
  const kb = b.sortKey ?? b.id;
  if (ka !== kb) return ka < kb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function slugifyCategory(input: string, maxLen = 60): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
  return cleaned || 'category';
}
