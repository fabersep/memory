import { getPackageVersion } from './version.js';
import type { ClientDefinition, SummaryTree } from './summary-tree/types.js';
export type Scope = 'personal' | 'team' | 'project';

export type EntryType = 'rule' | 'decision' | 'lesson' | 'preference' | 'reference';

export type EntryStatus = 'active' | 'deprecated' | 'superseded';

export type L0Mode = 'none' | 'line' | 'body' | 'always';

export type TeamSubmitMode = 'auto' | 'pr';

export type PushMode = 'ask' | 'auto' | 'never';

export type ProposalAction = 'create' | 'update' | 'supersede';

export type ProposalStatus = 'pending' | 'awaiting_commit' | 'push_failed';

/** 06 FR-01: who asked for a memory. */
export type ProposalSource = 'agent' | 'user';

/** 06 FR-04: why a user-dictated proposal was staged instead of saved directly. */
export type StagedReason = 'scope' | 'disabled' | 'session_cap' | 'l0_budget' | 'compile_error';

export type ProjectRootSource = 'mcp-roots' | 'cwd' | 'none';

export const COMPILER_VERSION = getPackageVersion();
export const DEFAULT_TOKEN_BUDGET = 1500;
export const DEFAULT_TREE_BUDGET = 1500;
export const DEFAULT_LEAF_BUDGET = 1500;
export const DEFAULT_TREE_INPUT_CAP = 100000;
export const MIN_TREE_BUDGET = 500;
export const MAX_TREE_BUDGET = 4000;
export const MIN_LEAF_BUDGET = 500;
export const MAX_LEAF_BUDGET = 3000;
export const MIN_TREE_INPUT_CAP = 10000;
export const MAX_TREE_INPUT_CAP = 1000000;
export const DEFAULT_STALE_DAYS = 14;
export const DEFAULT_SIMILARITY_THRESHOLD = 0.45;
export const DEFAULT_SIMILARITY_HINT_FLOOR = 0.25;
export const VALID_TYPES: readonly EntryType[] = [
  'rule',
  'decision',
  'lesson',
  'preference',
  'reference',
];
export const VALID_STATUSES: readonly EntryStatus[] = [
  'active',
  'deprecated',
  'superseded',
];
export const VALID_L0_MODES: readonly L0Mode[] = ['none', 'line', 'body', 'always'];
export const DEFAULT_SPACE_NAME = 'personal';
export const DEFAULT_SPACE_LABEL = 'Personal (default)';
export const RESERVED_SPACE_NAMES: ReadonlySet<string> = new Set(['project', 'all', 'cat']);

export interface SpaceConfig {
  uuid: string;
  name: string;
  path: string;
  remote?: string;
  defaultBranch?: string;
  /** Named spaces: 'auto' (direct push, PR fallback only on branch protection) or 'pr'. */
  submitMode?: TeamSubmitMode;
  /** Default space only: what happens after an approve commits (feature 03 FR-02). */
  pushMode?: PushMode;
  /** A space that only reads. */
  readOnly?: boolean;
  /** True when active in every project (always true for default space). */
  everywhere: boolean;
  /** True for the single default space ('personal'). */
  isDefault?: boolean;
  /** Feature 10 / 11 FR-19: per-space tree auto-update (off for pr spaces). */
  treeAutoUpdate?: boolean;
}

export interface ProjectConfig {
  id: string;
  /** True when identified by absolute path (no remote or local-path remote). */
  isPathBased?: boolean;
  /** Space names enabled in this project. */
  enabledSpaces: string[];
  /** Local checkout / worktree folders where this project was last seen. */
  lastFolders: string[];
}

export interface TreePreferences {
  client?: string;
  model?: string;
}

/** 18 FR-05: model used to analyze pending proposals. Unset fields fall back to defaults. */
export interface AnalysisPreferences {
  client?: string;
  model?: string;
  effort?: string;
  /** Language of the summaries and reasons (default English). */
  language?: string;
}

export interface RootConfig {
  uuid: string;
  path: string;
  scope: 'personal' | 'team';
  remote?: string;
  defaultBranch?: string;
  submitMode?: TeamSubmitMode;
  /** Personal root only: what happens after an approve commits (feature 03 `FR-02`). */
  pushMode?: PushMode;
  /** Personal root only: a host that only reads (feature 03 `FR-05`). */
  readOnly?: boolean;
}

export interface UserConfig {
  history?: { keep?: number };
  version: 1;
  userTag: string;
  tokenBudget: number;
  staleDays: number;
  similarityThreshold: number;
  /** 06 FR-05: save user-dictated personal memories directly (default true). */
  directUserSave?: boolean;
  /** 13 FR-04: fill the unused flat L0 budget with whole entries (default true). */
  l0Expand?: boolean;
  /** Lower bound for the related-entry notice on a staged create (01 FR-04 amendment). */
  similarityHintFloor?: number;
  roots: {
    personal?: RootConfig;
    team?: RootConfig;
  };
  /** Feature 11: configured spaces (default space + named spaces). */
  spaces?: SpaceConfig[];
  /** Feature 11: per-project space enables and remembered folders, keyed by project identity. */
  projects?: Record<string, ProjectConfig>;
  /** Feature 10 / 11 FR-14: portable tree builder preferences. */
  tree?: TreePreferences;
  /** Feature 10 FR-15: tree slice budget (500..4000, default 1500). */
  treeBudget?: number;
  /** Feature 10 FR-15: leaf token budget (500..3000, default 1500). */
  leafBudget?: number;
  /** Feature 10 FR-15: max input tokens per build/update (10000..1000000, default 100000). */
  treeInputCap?: number;
  /** Feature 10 FR-15: chosen tree model client name (or 'none' for manual only). */
  treeClient?: string;
  /** Feature 10 FR-15: chosen tree model name. */
  treeModel?: string;
  /** 18 FR-05: effort for tree calls; unset leaves the client's own default. */
  treeEffort?: string;
  /** 18 FR-05: model settings of the pending-proposal analysis. */
  analysis?: AnalysisPreferences;
  /** Feature 10 FR-07/FR-15: user-defined CLI model clients. */
  treeClients?: ClientDefinition[];
  /** Feature 10 FR-15: per-space auto-update map (fallback to SpaceConfig.treeAutoUpdate). */
  treeAuto?: Record<string, boolean>;
  /** Feature 10 FR-07: confirmation hashes for unrestricted user client definitions. */
  treeConfirmedClients?: Record<string, string>;
  /** Feature 11 FR-16: true once migration from roots to spaces has completed with a successful compile. */
  spacesMigrated?: boolean;
}

export interface EntryFrontmatter {
  summary: string;
  type: EntryType;
  tags: string[];
  status: EntryStatus;
  superseded_by?: string;
  l0: L0Mode;
  last_verified?: string;
  /** 17 FR-06: optional YYYY-MM-DD date to revisit the entry. */
  review_at?: string;
  /** 09 FR-01: alternative phrasings a user might search with. */
  aliases?: string[];
}

export interface MemoryEntry extends EntryFrontmatter {
  id: string;
  scope: Scope;
  /** Feature 11: space name (e.g. 'personal', 'acme'); undefined for project scope. */
  space?: string;
  filePath: string;
  body: string;
  links: string[];
  shadowed?: boolean;
  shadowWarning?: string;
}

export interface ValidationError {
  scope: Scope;
  space?: string;
  filePath: string;
  message: string;
}

export interface HygieneFinding {
  line: number;
  category: 'secret' | 'machine-path';
  pattern: string;
  message: string;
  redactedSnippet: string;
}

export interface Proposal {
  id: string;
  rootUuid: string;
  scope: Scope;
  /** Feature 11: target space name (undefined for project scope). */
  space?: string;
  action: ProposalAction;
  entryId: string;
  targetId?: string;
  summary: string;
  type: EntryType;
  tags: string[];
  /** 09 FR-01: alternative phrasings. */
  aliases?: string[];
  l0?: L0Mode;
  body: string;
  forceNew?: boolean;
  reason?: string;
  status: ProposalStatus;
  createdAt: string;
  error?: string;
  projectRootPath?: string;
  targetFilePath?: string;
  /** 18 FR-01: hash of the committed target entry when this was proposed. */
  targetHash?: string;
  /** 06 FR-04: set to "user" when the user dictated this memory. */
  source?: ProposalSource;
  /** 06 FR-04: the user's verbatim words. */
  userQuote?: string;
  /** 06 FR-04: why it was staged instead of saved directly. */
  stagedReason?: StagedReason;
}

export interface ProjectRootResolution {
  source: ProjectRootSource;
  projectRoot?: string;
  memoryDir?: string;
  /** Feature 11 FR-05: normalized project identity (remote URL or absolute path). */
  projectId?: string;
  /** True when projectId is a local path rather than a normalized remote URL. */
  isPathBased?: boolean;
  /** Reason when no project was detected. */
  reason?: string;
}

export interface SearchResultItem {
  id: string;
  scope: Scope;
  /** Feature 11 FR-11: space name for space entries ('project' or undefined for project scope). */
  space?: string;
  type: EntryType;
  summary: string;
  tags: string[];
  pending?: boolean;
  proposal_id?: string;
  shadowed?: boolean;
  shadow_warning?: string;
  /** 09 FR-05: short body inlined for the top results. */
  body?: string;
  /** 10 FR-06: leaf paths this entry belongs to (e.g. ["Billing > Timeouts"]). */
  in?: string[];
}

/** 10 FR-06: category match returned in a separate group of memory_search. */
export interface CategorySearchResult {
  id: string;
  space: string;
  slug: string;
  title: string;
  description: string;
  path: string[];
}

/** 10 FR-10: staged category tree proposal stored in pre-memory. */
export interface TreeProposal {
  id: string;
  kind: 'tree';
  rootUuid: string;
  scope: 'personal' | 'team';
  space: string;
  baseCommit: string;
  baseTreeHash?: string;
  tree: SummaryTree;
  source: 'build' | 'update' | 'manual';
  status: ProposalStatus;
  createdAt: string;
  warnings?: string[];
  error?: string;
}
