import { getPackageVersion } from './version.js';
export type Scope = 'personal' | 'team' | 'project';

export type EntryType = 'rule' | 'decision' | 'lesson' | 'preference' | 'reference';

export type EntryStatus = 'active' | 'deprecated' | 'superseded';

export type L0Mode = 'none' | 'line' | 'body';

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
export const VALID_L0_MODES: readonly L0Mode[] = ['none', 'line', 'body'];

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
  /** Lower bound for the related-entry notice on a staged create (01 FR-04 amendment). */
  similarityHintFloor?: number;
  roots: {
    personal?: RootConfig;
    team?: RootConfig;
  };
}

export interface EntryFrontmatter {
  summary: string;
  type: EntryType;
  tags: string[];
  status: EntryStatus;
  superseded_by?: string;
  l0: L0Mode;
  last_verified?: string;
  /** 09 FR-01: alternative phrasings a user might search with. */
  aliases?: string[];
}

export interface MemoryEntry extends EntryFrontmatter {
  id: string;
  scope: Scope;
  filePath: string;
  body: string;
  links: string[];
  shadowed?: boolean;
  shadowWarning?: string;
}

export interface ValidationError {
  scope: Scope;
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
}

export interface SearchResultItem {
  id: string;
  scope: Scope;
  type: EntryType;
  summary: string;
  tags: string[];
  pending?: boolean;
  proposal_id?: string;
  shadowed?: boolean;
  shadow_warning?: string;
  /** 09 FR-05: short body inlined for the top results. */
  body?: string;
}
