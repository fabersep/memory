import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  generateProposalId,
  getAllPreMemoryBaseDir,
  getHomeDir,
  getPreMemoryRootDir,
  getProjectRootUuid,
  withStateLock,
} from './config.js';
import { compileGlobalL0 } from './compiler.js';
import {
  parseMarkdownWithFrontmatter,
  isCalendarDate,
  serializeEntryMarkdown,
  slugify,
} from './frontmatter.js';
import {
  createThrowawayWorktree,
  findHeadEntryPath,
  getDefaultBranch,
  getRemoteUrl,
  gitCommitFiles,
  gitPullFfOnly,
  gitSync,
  hasRemote,
  isBranchProtectionRejection,
  readHeadFile,
  removeThrowawayWorktree,
  tryBuildCompareUrl,
} from './git.js';
import { formatHygieneErrors, scanHygiene } from './hygiene.js';
import { pullRebaseBeforeCommit, READ_ONLY_MESSAGE } from './personal-remote.js';
import { appendMetric } from './metrics.js';
import {
  findSpaceByName,
  findSpaceByUuid,
  getActiveSpacesForProject,
  getSpaceDisplayName,
  isDefaultSpace,
  stripRemoteCredentials,
} from './spaces.js';
import { PROJECT_MEMORY_REL_DIR } from './store.js';
import {
  DEFAULT_SPACE_NAME,
  EntryType,
  L0Mode,
  MemoryEntry,
  Proposal,
  ProposalAction,
  ProposalSource,
  Scope,
  SpaceConfig,
  StagedReason,
  TeamSubmitMode,
  TreeProposal,
  UserConfig,
} from './types.js';
import { getHeadSha } from './git.js';
import { loadSpaceFromHead } from './store.js';
import {
  ModelClient,
  placeAndUpdateTree,
  refreshFingerprints,
  SummaryTree,
  validateTree,
} from './summary-tree/index.js';
import {
  CATEGORY_ID_PREFIX,
  createModelClientFromConfig,
  deleteTreeProposal,
  entriesToTreeItems,
  estimateTreeTokens,
  findTreeProposalById,
  getTreeLimitsFromConfig,
  hashTreeContent,
  isCategoryId,
  isTreeAutoEnabled,
  loadSpaceTreeFromHead,
  makeMemoryHygieneChecker,
  makeMemoryItemLineRenderer,
  serializeTreeFile,
  TREE_FILENAME,
} from './tree.js';

export const CACHE_GUIDANCE_NOTE =
  'Note: Updated L0 applies to new sessions; batching reviews at session end maximizes prompt-cache reuse.';

export function saveProposal(proposal: Proposal, homeDir = getHomeDir()): string {
  const dir = getPreMemoryRootDir(proposal.rootUuid, homeDir);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `${proposal.id}.json`);
  fs.writeFileSync(filePath, JSON.stringify(proposal, null, 2) + '\n', 'utf8');
  return filePath;
}

export function deleteProposal(proposal: Proposal, homeDir = getHomeDir()): void {
  const filePath = path.join(getPreMemoryRootDir(proposal.rootUuid, homeDir), `${proposal.id}.json`);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

export function listAllProposals(homeDir = getHomeDir()): Proposal[] {
  const baseDir = getAllPreMemoryBaseDir(homeDir);
  if (!fs.existsSync(baseDir)) return [];

  const proposals: Proposal[] = [];
  for (const rootUuid of fs.readdirSync(baseDir)) {
    const rootDir = path.join(baseDir, rootUuid);
    if (!fs.statSync(rootDir).isDirectory()) continue;
    for (const file of fs.readdirSync(rootDir)) {
      if (!file.endsWith('.json') || file.startsWith('tree-')) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(rootDir, file), 'utf8')) as Proposal;
        proposals.push(raw);
      } catch {
        // Skip malformed file
      }
    }
  }
  proposals.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return proposals;
}

export function reconcileAwaitingCommitProposals(homeDir = getHomeDir()): Proposal[] {
  const all = listAllProposals(homeDir);
  const remaining: Proposal[] = [];

  for (const p of all) {
    if (p.status === 'awaiting_commit' && p.projectRootPath && p.targetFilePath) {
      const committed = readHeadFile(p.projectRootPath, p.targetFilePath);
      if (committed !== null) {
        deleteProposal(p, homeDir);
        continue;
      }
    }
    remaining.push(p);
  }

  return remaining;
}

export function findProposalById(id: string, homeDir = getHomeDir()): Proposal | null {
  const all = reconcileAwaitingCommitProposals(homeDir);
  return all.find((p) => p.id === id) || null;
}

export interface ProposalInput {
  scope?: Scope;
  /** Feature 11: target space name (e.g. 'personal', 'acme'). Undefined when scope is 'project'. */
  space?: string;
  action: ProposalAction;
  entryId?: string;
  targetId?: string;
  summary: string;
  type: EntryType;
  tags?: string[];
  aliases?: string[];
  l0?: L0Mode;
  body: string;
  forceNew?: boolean;
  reason?: string;
  projectRootPath?: string;
  source?: ProposalSource;
  userQuote?: string;
  stagedReason?: StagedReason;
}

/** Resolves a proposal's target space by UUID (so removed spaces orphan their proposals, SPC-137). */
export function resolveProposalSpace(config: UserConfig, proposal: Proposal): SpaceConfig | undefined {
  if (proposal.scope === 'project') return undefined;
  return findSpaceByUuid(config, proposal.rootUuid);
}

/**
 * 11 FR-09 (SPC-53, SPC-106): changes a pending proposal's target space before approval.
 * Checks that the target space exists, is active in the proposal's project (if known),
 * is not read-only, and holds `targetId` for update/supersede proposals.
 */
export function retargetProposal(
  config: UserConfig,
  proposal: Proposal,
  targetSpaceName: string,
  options: { homeDir?: string; projectId?: string } = {},
): { ok: boolean; proposal?: Proposal; error?: string } {
  const homeDir = options.homeDir || getHomeDir();
  if (proposal.scope === 'project') {
    return { ok: false, error: 'Project-scope proposals cannot be retargeted to a space.' };
  }
  const targetSpace = findSpaceByName(config, targetSpaceName);
  if (!targetSpace) {
    return { ok: false, error: `Target space "${targetSpaceName}" does not exist.` };
  }
  if (targetSpace.readOnly) {
    return { ok: false, error: `Target space "${targetSpaceName}" is read-only.` };
  }
  if (options.projectId) {
    const active = getActiveSpacesForProject(config, options.projectId);
    if (!active.some((s) => s.name === targetSpace.name)) {
      return {
        ok: false,
        error: `Target space "${targetSpaceName}" is not active in this project. Active spaces: ${active.map((s) => s.name).join(', ')}.`,
      };
    }
  }
  if ((proposal.action === 'update' || proposal.action === 'supersede') && proposal.targetId) {
    const exists = findHeadEntryPath(targetSpace.path, proposal.targetId) !== null;
    if (!exists) {
      return {
        ok: false,
        error: `Target space "${targetSpaceName}" does not hold entry "${proposal.targetId}" referenced by this ${proposal.action} proposal.`,
      };
    }
  }

  deleteProposal(proposal, homeDir);
  proposal.rootUuid = targetSpace.uuid;
  proposal.space = targetSpace.name;
  proposal.scope = isDefaultSpace(targetSpace) ? 'personal' : 'team';
  delete proposal.targetHash; // it describes the entry of the old space
  saveProposal(proposal, homeDir);
  return { ok: true, proposal };
}

/** 18 FR-01: identifies the committed content of an entry, wherever and whenever it was committed. */
export function hashCommittedEntry(repoDir: string, relPath: string): string | undefined {
  const raw = readHeadFile(repoDir, relPath);
  return raw === null ? undefined : crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function hashProposalTarget(config: UserConfig, p: Proposal): string | undefined {
  if (p.action === 'create' || !p.targetId) return undefined;
  if (p.scope === 'project') {
    return p.projectRootPath
      ? hashCommittedEntry(p.projectRootPath, path.posix.join(PROJECT_MEMORY_REL_DIR, `${p.targetId}.md`))
      : undefined;
  }
  const space = resolveProposalSpace(config, p);
  const relPath = space ? findHeadEntryPath(space.path, p.targetId) : null;
  return space && relPath ? hashCommittedEntry(space.path, relPath) : undefined;
}

export function createProposal(
  config: UserConfig,
  input: ProposalInput,
  homeDir = getHomeDir(),
): Proposal {
  const proposal = buildProposal(config, input);
  const targetHash = hashProposalTarget(config, proposal);
  if (targetHash) proposal.targetHash = targetHash;
  saveProposal(proposal, homeDir);
  return proposal;
}

/** Builds a proposal record without writing it (06 FR-02 uses it for a direct save). */
export function buildProposal(
  config: UserConfig,
  input: ProposalInput,
): Proposal {
  let rootUuid: string;
  let scope: Scope;
  let spaceName: string | undefined;

  if (input.scope === 'project') {
    if (!input.projectRootPath) {
      throw new Error('Project scope requires an active project root.');
    }
    rootUuid = getProjectRootUuid(input.projectRootPath);
    scope = 'project';
  } else {
    const requestedSpace = input.space || (input.scope === 'team' ? 'team' : DEFAULT_SPACE_NAME);
    const space = findSpaceByName(config, requestedSpace);
    if (!space) {
      throw new Error(`Space "${requestedSpace}" is not configured.`);
    }
    rootUuid = space.uuid;
    spaceName = space.name;
    scope = isDefaultSpace(space) ? 'personal' : 'team';
  }

  const entryId =
    input.action === 'update' && input.targetId
      ? input.targetId
      : input.entryId
        ? slugify(input.entryId)
        : slugify(input.summary);

  const proposal: Proposal = {
    id: generateProposalId(config.userTag),
    rootUuid,
    scope,
    ...(spaceName ? { space: spaceName } : {}),
    action: input.action,
    entryId,
    targetId: input.targetId,
    summary: input.summary.replace(/\s+/g, ' ').trim(),
    type: input.type,
    tags: input.tags || [],
    ...(input.aliases && input.aliases.length > 0 ? { aliases: input.aliases } : {}),
    l0: input.l0,
    body: input.body.trim(),
    forceNew: input.forceNew,
    reason: input.reason,
    status: 'pending',
    createdAt: new Date().toISOString(),
    projectRootPath: input.projectRootPath,
    ...(input.source === 'user'
      ? {
          source: 'user' as const,
          userQuote: input.userQuote,
          ...(input.stagedReason ? { stagedReason: input.stagedReason } : {}),
        }
      : {}),
  };
  return proposal;
}

export function rejectProposal(id: string, homeDir = getHomeDir()): Proposal {
  const proposal = findProposalById(id, homeDir);
  if (!proposal) {
    throw new Error(`Proposal "${id}" not found in pre-memory.`);
  }
  deleteProposal(proposal, homeDir);
  appendMetric(
    {
      type: 'review_outcome',
      ts: new Date().toISOString(),
      scope: proposal.scope,
      outcome: 'rejected',
    },
    homeDir,
  );
  return proposal;
}

export function applyProposalFilesToDir(
  repoDir: string,
  subDir: string,
  proposal: Proposal,
): string[] {
  const touched: string[] = [];
  const targetDir = subDir ? path.join(repoDir, subDir) : repoDir;
  fs.mkdirSync(targetDir, { recursive: true });

  const relEntryPath = subDir
    ? path.posix.join(subDir, `${proposal.entryId}.md`)
    : `${proposal.entryId}.md`;
  const absEntryPath = path.join(repoDir, relEntryPath);

  // 09 FR-01: an update that names no aliases keeps the entry's current ones.
  let aliases = proposal.aliases;
  // 17 FR-06: an update keeps the entry's valid review date.
  let reviewAt: string | undefined;
  if (proposal.action === 'update' && fs.existsSync(absEntryPath)) {
    const currentFm = parseMarkdownWithFrontmatter(fs.readFileSync(absEntryPath, 'utf8')).rawFrontmatter;
    if (aliases === undefined && Array.isArray(currentFm.aliases)) aliases = currentFm.aliases.map(String);
    if (typeof currentFm.review_at === 'string' && isCalendarDate(currentFm.review_at.trim())) {
      reviewAt = currentFm.review_at.trim();
    }
  }

  const markdown = serializeEntryMarkdown(
    {
      summary: proposal.summary,
      type: proposal.type,
      tags: proposal.tags,
      aliases,
      ...(reviewAt ? { review_at: reviewAt } : {}),
      status: 'active',
      l0: proposal.l0 || (proposal.scope === 'project' ? 'none' : 'line'),
    },
    proposal.body,
  );
  fs.writeFileSync(absEntryPath, markdown, 'utf8');
  touched.push(relEntryPath);

  if (proposal.action === 'supersede' && proposal.targetId && proposal.targetId !== proposal.entryId) {
    const targetRel = subDir
      ? path.posix.join(subDir, `${proposal.targetId}.md`)
      : `${proposal.targetId}.md`;
    const targetAbs = path.join(repoDir, targetRel);
    if (fs.existsSync(targetAbs)) {
      const existingRaw = fs.readFileSync(targetAbs, 'utf8');
      const parsed = parseMarkdownWithFrontmatter(existingRaw);
      const oldSummary =
        typeof parsed.rawFrontmatter.summary === 'string'
          ? parsed.rawFrontmatter.summary
          : proposal.targetId;
      const oldType =
        typeof parsed.rawFrontmatter.type === 'string'
          ? (parsed.rawFrontmatter.type as EntryType)
          : 'rule';
      const oldTags = Array.isArray(parsed.rawFrontmatter.tags)
        ? parsed.rawFrontmatter.tags.map(String)
        : [];
      const oldAliases = Array.isArray(parsed.rawFrontmatter.aliases)
        ? parsed.rawFrontmatter.aliases.map(String)
        : undefined;
      const updatedOld = serializeEntryMarkdown(
        {
          summary: oldSummary,
          type: oldType,
          tags: oldTags,
          aliases: oldAliases,
          status: 'superseded',
          superseded_by: proposal.entryId,
          l0: 'none',
        },
        parsed.body,
      );
      fs.writeFileSync(targetAbs, updatedOld, 'utf8');
      touched.push(targetRel);
    }
  }

  return touched;
}

export interface ApproveOutcome {
  ok: boolean;
  approvedIds: string[];
  messages: string[];
  errors: string[];
  compareUrl?: string;
  recompiledL0?: boolean;
  /** True when approved entries were committed to the personal root (feature 03 push step). */
  personalCommitted?: boolean;
}

export async function approveProposalsBatch(
  config: UserConfig,
  proposals: Proposal[],
  options: {
    homeDir?: string;
    teamSubmitModeOverride?: TeamSubmitMode;
    treeClient?: ModelClient;
    envPath?: string;
  } = {},
): Promise<ApproveOutcome> {
  const homeDir = options.homeDir || getHomeDir();
  const messages: string[] = [];
  const errors: string[] = [];
  const approvedIds: string[] = [];
  let compareUrl: string | undefined;
  let recompiledL0 = false;
  let personalCommitted = false;

  if (proposals.length === 0) {
    return { ok: true, approvedIds: [], messages: ['No proposals to approve.'], errors: [] };
  }

  // Hygiene & identifier check every proposal first (AC-20b1, 10 FR-03 / CTI-035)
  for (const p of proposals) {
    if (isCategoryId(p.entryId)) {
      errors.push(
        `Validation error: proposal ${p.id} uses reserved entry identifier "${p.entryId}" (cannot start with "cat:").`,
      );
    }
    const findings = scanHygiene(`${p.summary}\n${(p.aliases || []).join('\n')}\n${p.body}`);
    if (findings.length > 0) {
      errors.push(formatHygieneErrors(findings, `proposal ${p.id}`));
    }
  }
  if (errors.length > 0) {
    return { ok: false, approvedIds: [], messages: [], errors };
  }

  // Validate targets & group proposals: project vs per-space (by rootUuid)
  const projectProps: Proposal[] = [];
  const bySpaceUuid = new Map<string, { space: SpaceConfig; proposals: Proposal[] }>();

  for (const p of proposals) {
    if (p.scope === 'project') {
      projectProps.push(p);
      continue;
    }
    const space = resolveProposalSpace(config, p);
    if (!space) {
      errors.push(
        `Proposal ${p.id} has no target space (its original space "${p.space || p.scope}" was removed). Retarget it in review before approving.`,
      );
      continue;
    }
    if (space.readOnly) {
      errors.push(
        isDefaultSpace(space)
          ? READ_ONLY_MESSAGE
          : `Space "${space.name}" is read-only; approvals are refused.`,
      );
      continue;
    }
    const bucket = bySpaceUuid.get(space.uuid) || { space, proposals: [] };
    bucket.proposals.push(p);
    bySpaceUuid.set(space.uuid, bucket);
  }
  if (errors.length > 0) {
    return { ok: false, approvedIds: [], messages: [], errors };
  }

  // 1. Default space and named spaces
  for (const { space, proposals: spaceProps } of bySpaceUuid.values()) {
    const remoteDisplay = space.remote
      ? stripRemoteCredentials(space.remote)
      : getRemoteUrl(space.path)
        ? stripRemoteCredentials(getRemoteUrl(space.path)!)
        : 'local only';
    messages.push(`Target space: ${getSpaceDisplayName(space)} (remote: ${remoteDisplay})`);

    if (isDefaultSpace(space)) {
      const pullWarning = await pullRebaseBeforeCommit({
        uuid: space.uuid,
        path: space.path,
        scope: 'personal',
        remote: space.remote,
        defaultBranch: space.defaultBranch,
        pushMode: space.pushMode,
        readOnly: space.readOnly,
      });
      if (pullWarning) messages.push(pullWarning);
      const touched: string[] = [];
      for (const p of spaceProps) {
        touched.push(...applyProposalFilesToDir(space.path, '', p));
      }
      // 10 FR-09: auto-update tree in the same commit when enabled
      const autoTree = await tryAutoUpdateTreeForSpace(config, space, space.path, spaceProps, {
        treeClient: options.treeClient,
        envPath: options.envPath,
      });
      if (autoTree.treeWritten) {
        touched.push(TREE_FILENAME);
      }
      messages.push(...autoTree.warnings.map((w) => `Warning: ${w}`));

      const commitMsg =
        spaceProps.length === 1
          ? `memory(${spaceProps[0].action}): ${spaceProps[0].entryId} [${spaceProps[0].id}]`
          : `memory(batch): approve ${spaceProps.length} proposals (${spaceProps.map((p) => p.id).join(', ')})`;

      gitCommitFiles(space.path, touched, commitMsg);
      for (const p of spaceProps) {
        deleteProposal(p, homeDir);
        approvedIds.push(p.id);
        appendMetric(
          {
            type: 'review_outcome',
            ts: new Date().toISOString(),
            scope: 'personal',
            outcome: 'approved_committed',
          },
          homeDir,
        );
      }
      const comp = compileGlobalL0(config, { homeDir, trigger: 'approve' });
      if (!comp.ok) {
        errors.push(...comp.errors);
        return { ok: false, approvedIds, messages, errors };
      }
      for (const w of comp.warnings) {
        messages.push(`Warning: ${w}`);
      }
      recompiledL0 = true;
      personalCommitted = true;
      messages.push(
        `Approved ${spaceProps.length} proposal(s) for ${getSpaceDisplayName(space)} in 1 commit and recompiled L0 (${comp.estimatedTokens}/${comp.budget} tokens).`,
      );
    } else {
      const res = await approveNamedSpaceBatch(
        config,
        space,
        spaceProps,
        homeDir,
        options.teamSubmitModeOverride,
        options.treeClient,
        options.envPath,
      );
      if (!res.ok) {
        errors.push(...res.errors);
        return { ok: false, approvedIds, messages, errors };
      }
      approvedIds.push(...res.approvedIds);
      messages.push(...res.messages);
      if (res.compareUrl) compareUrl = res.compareUrl;
      if (res.recompiledL0) recompiledL0 = true;
    }
  }

  // 2. Project scope: write uncommitted file(s) and mark awaiting_commit
  if (projectProps.length > 0) {
    for (const p of projectProps) {
      if (!p.projectRootPath) {
        errors.push(`Project proposal ${p.id} is missing projectRootPath.`);
        continue;
      }
      const touched = applyProposalFilesToDir(p.projectRootPath, PROJECT_MEMORY_REL_DIR, p);
      p.status = 'awaiting_commit';
      p.targetFilePath = touched[0];
      saveProposal(p, homeDir);
      approvedIds.push(p.id);
      appendMetric(
        {
          type: 'review_outcome',
          ts: new Date().toISOString(),
          scope: 'project',
          outcome: 'awaiting_commit',
        },
        homeDir,
      );
      messages.push(
        `Staged project memory file ${touched[0]} (uncommitted). Run: git add ${touched.join(' ')} && git commit -m "memory: ${p.entryId}"`,
      );
    }
    if (errors.length > 0) {
      return { ok: false, approvedIds, messages, errors };
    }
  }

  if (recompiledL0) {
    messages.push(CACHE_GUIDANCE_NOTE);
  }

  return {
    ok: true,
    approvedIds,
    messages,
    errors: [],
    compareUrl,
    recompiledL0,
    personalCommitted,
  };
}

async function approveNamedSpaceBatch(
  config: UserConfig,
  space: SpaceConfig,
  spaceProps: Proposal[],
  homeDir: string,
  overrideMode?: TeamSubmitMode,
  treeClient?: ModelClient,
  envPath?: string,
): Promise<ApproveOutcome> {
  const defaultBranch = space.defaultBranch || getDefaultBranch(space.path);
  const submitMode: TeamSubmitMode = overrideMode || space.submitMode || 'auto';
  const spaceHasRemote = hasRemote(space.path);
  const remoteUrl = space.remote || getRemoteUrl(space.path);

  if (!spaceHasRemote) {
    if (submitMode === 'pr') {
      return {
        ok: false,
        approvedIds: [],
        messages: [],
        errors: [`Space "${space.name}" is in pr mode but has no Git remote.`],
      };
    }
    // Local-only named space: commit directly
    const touched: string[] = [];
    for (const p of spaceProps) {
      touched.push(...applyProposalFilesToDir(space.path, '', p));
    }
    const autoTree = await tryAutoUpdateTreeForSpace(config, space, space.path, spaceProps, {
      treeClient,
      envPath,
    });
    if (autoTree.treeWritten) touched.push(TREE_FILENAME);

    const commitMsg =
      spaceProps.length === 1
        ? `memory(${spaceProps[0].action}): ${spaceProps[0].entryId} [${spaceProps[0].id}]`
        : `memory(batch): approve ${spaceProps.length} proposals (${spaceProps.map((p) => p.id).join(', ')})`;
    gitCommitFiles(space.path, touched, commitMsg);
    for (const p of spaceProps) {
      deleteProposal(p, homeDir);
      appendMetric(
        {
          type: 'review_outcome',
          ts: new Date().toISOString(),
          scope: 'team',
          outcome: 'approved_committed',
        },
        homeDir,
      );
    }
    let recompiledL0 = false;
    const comp = compileGlobalL0(config, { homeDir, trigger: 'approve' });
    if (comp.ok) recompiledL0 = true;
    return {
      ok: true,
      approvedIds: spaceProps.map((p) => p.id),
      messages: [
        ...autoTree.warnings.map((w) => `Warning: ${w}`),
        `Committed ${spaceProps.length} proposal(s) to local space "${space.name}".`,
      ],
      errors: [],
      recompiledL0,
    };
  }

  const branchName =
    spaceProps.length === 1
      ? `memory/proposal-${spaceProps[0].id}`
      : `memory/proposal-${spaceProps[0].id}-batch`;

  let worktreeDir: string | null = null;
  try {
    worktreeDir = createThrowawayWorktree(space.path, defaultBranch);
    const baseHead = getHeadSha(worktreeDir) || '';
    const entryTouched: string[] = [];
    for (const p of spaceProps) {
      entryTouched.push(...applyProposalFilesToDir(worktreeDir, '', p));
    }
    const touched = [...entryTouched];
    const extraWarnings: string[] = [];
    let treeWritten = false;

    // 10 FR-09: auto-update only in `auto` mode (never in `pr` mode, CTI-131)
    if (submitMode === 'auto') {
      const autoTree = await tryAutoUpdateTreeForSpace(config, space, worktreeDir, spaceProps, {
        treeClient,
        envPath,
      });
      if (autoTree.treeWritten) {
        treeWritten = true;
        touched.push(TREE_FILENAME);
      }
      extraWarnings.push(...autoTree.warnings);
    }

    const commitMsg =
      spaceProps.length === 1
        ? `memory(${spaceProps[0].action}): ${spaceProps[0].entryId} [${spaceProps[0].id}]`
        : `memory(batch): approve ${spaceProps.length} proposals (${spaceProps.map((p) => p.id).join(', ')})`;

    gitCommitFiles(worktreeDir, touched, commitMsg);

    if (submitMode === 'auto') {
      const directPush = gitSync(['-C', worktreeDir, 'push', 'origin', `HEAD:${defaultBranch}`]);
      if (directPush.ok) {
        for (const p of spaceProps) {
          deleteProposal(p, homeDir);
          appendMetric(
            {
              type: 'review_outcome',
              ts: new Date().toISOString(),
              scope: 'team',
              outcome: 'approved_pushed',
            },
            homeDir,
          );
        }
        const pull = await gitPullFfOnly(space.path, 5000);
        let recompiledL0 = false;
        if (pull.ok) {
          const comp = compileGlobalL0(config, { homeDir, trigger: 'approve' });
          if (comp.ok) recompiledL0 = true;
        }
        return {
          ok: true,
          approvedIds: spaceProps.map((p) => p.id),
          messages: [
            ...extraWarnings.map((w) => `Warning: ${w}`),
            `Pushed ${spaceProps.length} proposal(s) for space "${space.name}" directly to origin/${defaultBranch} and synced local L0.`,
          ],
          errors: [],
          recompiledL0,
        };
      }

      if (!isBranchProtectionRejection(directPush.stderr)) {
        // 10 FR-09 / CTI-135: if push failed because memory-tree.json changed upstream, push entries alone!
        if (treeWritten) {
          const fetched = gitSync(['-C', worktreeDir, 'fetch', 'origin', defaultBranch]);
          if (fetched.ok) {
            const remoteTree = gitSync(['-C', worktreeDir, 'show', `FETCH_HEAD:${TREE_FILENAME}`]);
            const localBaseTree = readHeadFile(space.path, TREE_FILENAME);
            if (remoteTree.ok && remoteTree.stdout !== (localBaseTree ?? '')) {
              gitSync(['-C', worktreeDir, 'reset', '--hard', 'FETCH_HEAD']);
              const retryTouched: string[] = [];
              for (const p of spaceProps) {
                retryTouched.push(...applyProposalFilesToDir(worktreeDir, '', p));
              }
              gitCommitFiles(worktreeDir, retryTouched, commitMsg);
              const retryPush = gitSync(['-C', worktreeDir, 'push', 'origin', `HEAD:${defaultBranch}`]);
              if (retryPush.ok) {
                for (const p of spaceProps) {
                  deleteProposal(p, homeDir);
                  appendMetric(
                    {
                      type: 'review_outcome',
                      ts: new Date().toISOString(),
                      scope: 'team',
                      outcome: 'approved_pushed',
                    },
                    homeDir,
                  );
                }
                const pull = await gitPullFfOnly(space.path, 5000);
                let recompiledL0 = false;
                if (pull.ok) {
                  const comp = compileGlobalL0(config, { homeDir, trigger: 'approve' });
                  if (comp.ok) recompiledL0 = true;
                }
                return {
                  ok: true,
                  approvedIds: spaceProps.map((p) => p.id),
                  messages: [
                    `Warning: ${TREE_FILENAME} changed upstream; pushed entries alone without the tree change (entries stay unplaced). Run "faber-memory tree update ${space.name}".`,
                    `Pushed ${spaceProps.length} proposal(s) for space "${space.name}" directly to origin/${defaultBranch} and synced local L0.`,
                  ],
                  errors: [],
                  recompiledL0,
                };
              }
            }
          }
        }
        markPushFailed(spaceProps, directPush.stderr.trim() || 'git push failed', homeDir);
        return {
          ok: false,
          approvedIds: [],
          messages: [],
          errors: [
            `Space "${space.name}" push failed: ${directPush.stderr.trim() || 'unknown remote error'}`,
          ],
        };
      }
      // Fall through to PR branch push only on branch protection rejection (SPC-93, 10 FR-09 / CTI-133)
      if (treeWritten && baseHead) {
        // Drop the tree change from the PR branch so entry PRs never carry tree changes
        gitSync(['-C', worktreeDir, 'reset', '--hard', baseHead]);
        const retryTouched: string[] = [];
        for (const p of spaceProps) {
          retryTouched.push(...applyProposalFilesToDir(worktreeDir, '', p));
        }
        gitCommitFiles(worktreeDir, retryTouched, commitMsg);
        extraWarnings.push(
          `Direct push was rejected by branch protection; dropped the tree change from the pull request branch. Entries stay unplaced; run "faber-memory tree update ${space.name}".`,
        );
      }
    }

    const prPush = gitSync([
      '-C',
      worktreeDir,
      'push',
      'origin',
      `HEAD:refs/heads/${branchName}`,
    ]);
    if (!prPush.ok) {
      markPushFailed(spaceProps, prPush.stderr.trim() || 'git push branch failed', homeDir);
      return {
        ok: false,
        approvedIds: [],
        messages: [],
        errors: [
          `Space "${space.name}" PR branch push failed: ${prPush.stderr.trim() || 'unknown remote error'}`,
        ],
      };
    }

    const derivedUrl = tryBuildCompareUrl(remoteUrl, defaultBranch, branchName);
    for (const p of spaceProps) {
      deleteProposal(p, homeDir);
      appendMetric(
        {
          type: 'review_outcome',
          ts: new Date().toISOString(),
          scope: 'team',
          outcome: 'approved_pr',
        },
        homeDir,
      );
    }
    const cleanRemote = remoteUrl ? stripRemoteCredentials(remoteUrl) : 'origin';
    const prMessages = [
      ...extraWarnings.map((w) => `Warning: ${w}`),
      ...(derivedUrl
        ? [`Pushed branch ${branchName} to ${cleanRemote}.`, `Create PR: ${derivedUrl}`]
        : [
            `Pushed branch ${branchName} to ${cleanRemote}.`,
            `Create PR: remote ${cleanRemote}, branch ${branchName} (into ${defaultBranch})`,
          ]),
    ];
    return {
      ok: true,
      approvedIds: spaceProps.map((p) => p.id),
      messages: prMessages,
      errors: [],
      compareUrl: derivedUrl || `${cleanRemote} (${branchName})`,
      recompiledL0: false,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    markPushFailed(spaceProps, msg, homeDir);
    return {
      ok: false,
      approvedIds: [],
      messages: [],
      errors: [`Space "${space.name}" approval failed: ${msg}`],
    };
  } finally {
    if (worktreeDir) {
      removeThrowawayWorktree(space.path, worktreeDir);
    }
  }
}

/**
 * 10 FR-09: Places approved listed entries into the space's committed tree in one pass.
 * Never throws or blocks entry approval; returns warnings on any failure or cap exceed.
 */
async function tryAutoUpdateTreeForSpace(
  config: UserConfig,
  space: SpaceConfig,
  targetDir: string,
  spaceProps: Proposal[],
  options: { treeClient?: ModelClient; envPath?: string } = {},
): Promise<{ treeWritten: boolean; warnings: string[] }> {
  if (!isTreeAutoEnabled(config, space)) {
    return { treeWritten: false, warnings: [] };
  }
  const currentLoaded = loadSpaceFromHead(space);
  const loadedTree = loadSpaceTreeFromHead(space, currentLoaded.entries, config);
  if (!loadedTree.valid || !loadedTree.tree) {
    return { treeWritten: false, warnings: [] };
  }

  // Overlay approved proposals onto current entries
  const entriesById = new Map<string, MemoryEntry>(currentLoaded.entries.map((e) => [e.id, { ...e }]));
  const changedListedIds: string[] = [];
  let anyTreeRelevantChange = false;

  for (const p of spaceProps) {
    const effectiveL0: L0Mode = p.l0 || 'line';
    entriesById.set(p.entryId, {
      id: p.entryId,
      scope: p.scope,
      space: space.name,
      filePath: `${p.entryId}.md`,
      summary: p.summary,
      type: p.type,
      tags: p.tags,
      aliases: p.aliases,
      status: 'active',
      l0: effectiveL0,
      body: p.body,
      links: [],
    });
    if (effectiveL0 === 'line') {
      changedListedIds.push(p.entryId);
      anyTreeRelevantChange = true;
    } else {
      // If an entry changed to none/always/body and was in the tree, remove it
      if (loadedTree.tree.categories.some((c) => c.members?.includes(p.entryId))) {
        anyTreeRelevantChange = true;
      }
    }
    if (p.action === 'supersede' && p.targetId && p.targetId !== p.entryId) {
      const old = entriesById.get(p.targetId);
      if (old) {
        old.status = 'superseded';
        old.l0 = 'none';
      }
      if (loadedTree.tree.categories.some((c) => c.members?.includes(p.targetId!))) {
        anyTreeRelevantChange = true;
      }
    }
  }

  if (!anyTreeRelevantChange) {
    return { treeWritten: false, warnings: [] };
  }

  const nextEntries = [...entriesById.values()];
  const allItems = entriesToTreeItems(nextEntries);
  const renderItemLine = makeMemoryItemLineRenderer(nextEntries);
  const limits = getTreeLimitsFromConfig(config);

  // If only removals (no new/changed listed entries to place), prune deterministically without calling a model
  if (changedListedIds.length === 0) {
    const activeIds = new Set(allItems.map((it) => it.id));
    const pruned: SummaryTree = {
      ...loadedTree.tree,
      categories: loadedTree.tree.categories.map((c) => ({
        ...c,
        ...(c.members ? { members: c.members.filter((m) => activeIds.has(m)) } : {}),
      })),
    };
    const refreshed = refreshFingerprints(pruned, allItems, renderItemLine);
    fs.writeFileSync(path.join(targetDir, TREE_FILENAME), serializeTreeFile(refreshed), 'utf8');
    return { treeWritten: true, warnings: [] };
  }

  let client = options.treeClient;
  if (!client) {
    const cli = createModelClientFromConfig(config, { envPath: options.envPath });
    if (!cli.ok || !cli.client) {
      return {
        treeWritten: false,
        warnings: [
          `Skipped automatic tree placement for "${space.name}" (no model client available); entries stay unplaced.`,
        ],
      };
    }
    if (cli.resolved.needsConfirmation) {
      return {
        treeWritten: false,
        warnings: [
          `Skipped automatic tree placement for "${space.name}" because user client "${cli.resolved.activeDef?.name}" is not confirmed for unrestricted access.`,
        ],
      };
    }
    client = cli.client;
  }

  const res = await placeAndUpdateTree(loadedTree.tree, allItems, changedListedIds, client, {
    limits,
    renderItemLine,
    estimateTokens: estimateTreeTokens,
    checkHygiene: makeMemoryHygieneChecker(),
    idPrefix: `${CATEGORY_ID_PREFIX}${space.name}:`,
    refreshStale: false,
  });

  if (!res.ok || !res.tree) {
    const reason = res.inputCapExceeded
      ? `Automatic tree update exceeded treeInputCap (${limits.inputCap} tokens); entries stay unplaced. Run "faber-memory tree update ${space.name}".`
      : `Automatic tree update failed (${res.errors.join('; ')}); entries stay unplaced. Run "faber-memory tree update ${space.name}".`;
    return { treeWritten: false, warnings: [reason] };
  }

  fs.writeFileSync(path.join(targetDir, TREE_FILENAME), serializeTreeFile(res.tree), 'utf8');
  return { treeWritten: true, warnings: res.warnings };
}

/**
 * 10 FR-10: Approves a pending TreeProposal, re-checking against current HEAD.
 */
export async function approveTreeProposal(
  config: UserConfig,
  proposal: TreeProposal,
  options: { homeDir?: string; teamSubmitModeOverride?: TeamSubmitMode } = {},
): Promise<ApproveOutcome> {
  const homeDir = options.homeDir || getHomeDir();
  const space = findSpaceByUuid(config, proposal.rootUuid) || findSpaceByName(config, proposal.space);
  if (!space) {
    return {
      ok: false,
      approvedIds: [],
      messages: [],
      errors: [`Target space "${proposal.space}" is not configured.`],
    };
  }
  if (space.readOnly) {
    return {
      ok: false,
      approvedIds: [],
      messages: [],
      errors: [isDefaultSpace(space) ? READ_ONLY_MESSAGE : `Space "${space.name}" is read-only.`],
    };
  }

  // FR-10 / CTI-203: refuse if memory-tree.json itself changed since the proposal was built
  const currentTreeRaw = readHeadFile(space.path, TREE_FILENAME);
  const currentTreeHash = currentTreeRaw !== null ? hashTreeContent(currentTreeRaw) : undefined;
  if (currentTreeHash !== proposal.baseTreeHash) {
    return {
      ok: false,
      approvedIds: [],
      messages: [],
      errors: [
        `The tree file in space "${space.name}" changed since this proposal was created. Run "faber-memory tree build ${space.name}" or "faber-memory tree update ${space.name}" again.`,
      ],
    };
  }

  // Re-check against current HEAD entries: drop missing members (CTI-142), keep new entries unplaced (CTI-143)
  const loaded = loadSpaceFromHead(space);
  const activeItems = entriesToTreeItems(loaded.entries);
  const activeIds = new Set(activeItems.map((it) => it.id));
  const renderItemLine = makeMemoryItemLineRenderer(loaded.entries);
  const limits = getTreeLimitsFromConfig(config);

  const cleanedTree: SummaryTree = {
    ...proposal.tree,
    categories: proposal.tree.categories.map((c) => ({
      ...c,
      ...(c.members ? { members: c.members.filter((m) => activeIds.has(m)) } : {}),
    })),
  };

  // Validate (hard errors refuse CTI-144; size warnings are accepted CTI-207)
  const validation = validateTree(cleanedTree, activeItems, {
    limits,
    renderItemLine,
    estimateTokens: estimateTreeTokens,
    checkHygiene: makeMemoryHygieneChecker(),
    idPrefix: `${CATEGORY_ID_PREFIX}${space.name}:`,
  });
  if (!validation.valid) {
    return {
      ok: false,
      approvedIds: [],
      messages: [],
      errors: [
        `Tree proposal ${proposal.id} no longer passes validation: ${validation.errors.map((e) => e.message).join('; ')}. Run "faber-memory tree update ${space.name}".`,
      ],
    };
  }

  const finalTree = refreshFingerprints(cleanedTree, activeItems, renderItemLine);
  const treeJson = serializeTreeFile(finalTree);
  const warnings = [
    ...(proposal.warnings || []),
    ...validation.warnings
      .filter((w) => w.code === 'oversized_leaf' || w.code === 'oversized_branch')
      .map((w) => w.message),
  ];
  const messages: string[] = warnings.map((w) => `Warning: ${w}`);

  if (isDefaultSpace(space)) {
    fs.writeFileSync(path.join(space.path, TREE_FILENAME), treeJson, 'utf8');
    gitCommitFiles(space.path, [TREE_FILENAME], `memory(tree): update category tree [${proposal.id}]`);
    deleteTreeProposal(proposal, homeDir);
    const comp = compileGlobalL0(config, { homeDir, trigger: 'approve' });
    if (!comp.ok) {
      return { ok: false, approvedIds: [proposal.id], messages, errors: comp.errors };
    }
    messages.push(
      `Approved tree proposal ${proposal.id} for ${getSpaceDisplayName(space)} and recompiled L0 (${comp.estimatedTokens}/${comp.budget} tokens).`,
    );
    return {
      ok: true,
      approvedIds: [proposal.id],
      messages,
      errors: [],
      recompiledL0: true,
      personalCommitted: true,
    };
  }

  // Named space: submit mode auto or pr (CTI-132, CTI-140)
  const defaultBranch = space.defaultBranch || getDefaultBranch(space.path);
  const submitMode: TeamSubmitMode = options.teamSubmitModeOverride || space.submitMode || 'auto';
  const spaceHasRemote = hasRemote(space.path);
  const remoteUrl = space.remote || getRemoteUrl(space.path);

  if (!spaceHasRemote) {
    if (submitMode === 'pr') {
      return {
        ok: false,
        approvedIds: [],
        messages: [],
        errors: [`Space "${space.name}" is in pr mode but has no Git remote.`],
      };
    }
    fs.writeFileSync(path.join(space.path, TREE_FILENAME), treeJson, 'utf8');
    gitCommitFiles(space.path, [TREE_FILENAME], `memory(tree): update category tree [${proposal.id}]`);
    deleteTreeProposal(proposal, homeDir);
    const comp = compileGlobalL0(config, { homeDir, trigger: 'approve' });
    messages.push(`Committed tree proposal ${proposal.id} to local space "${space.name}".`);
    return {
      ok: true,
      approvedIds: [proposal.id],
      messages,
      errors: [],
      recompiledL0: comp.ok,
    };
  }

  const branchName = `memory/tree-${proposal.id}`;
  let worktreeDir: string | null = null;
  try {
    worktreeDir = createThrowawayWorktree(space.path, defaultBranch);
    fs.writeFileSync(path.join(worktreeDir, TREE_FILENAME), treeJson, 'utf8');
    gitCommitFiles(worktreeDir, [TREE_FILENAME], `memory(tree): update category tree [${proposal.id}]`);

    if (submitMode === 'auto') {
      const directPush = gitSync(['-C', worktreeDir, 'push', 'origin', `HEAD:${defaultBranch}`]);
      if (directPush.ok) {
        deleteTreeProposal(proposal, homeDir);
        const pull = await gitPullFfOnly(space.path, 5000);
        let recompiledL0 = false;
        if (pull.ok) {
          const comp = compileGlobalL0(config, { homeDir, trigger: 'approve' });
          if (comp.ok) recompiledL0 = true;
        }
        messages.push(`Pushed tree proposal ${proposal.id} directly to origin/${defaultBranch} for space "${space.name}".`);
        return { ok: true, approvedIds: [proposal.id], messages, errors: [], recompiledL0 };
      }
      if (!isBranchProtectionRejection(directPush.stderr)) {
        return {
          ok: false,
          approvedIds: [],
          messages,
          errors: [`Tree push failed: ${directPush.stderr.trim() || 'unknown remote error'}`],
        };
      }
    }

    const prPush = gitSync(['-C', worktreeDir, 'push', 'origin', `HEAD:refs/heads/${branchName}`]);
    if (!prPush.ok) {
      return {
        ok: false,
        approvedIds: [],
        messages,
        errors: [`Tree PR branch push failed: ${prPush.stderr.trim() || 'unknown remote error'}`],
      };
    }

    deleteTreeProposal(proposal, homeDir);
    const derivedUrl = tryBuildCompareUrl(remoteUrl, defaultBranch, branchName);
    const cleanRemote = remoteUrl ? stripRemoteCredentials(remoteUrl) : 'origin';
    if (derivedUrl) {
      messages.push(`Pushed tree branch ${branchName} to ${cleanRemote}.`, `Create PR: ${derivedUrl}`);
    } else {
      messages.push(
        `Pushed tree branch ${branchName} to ${cleanRemote}.`,
        `Create PR: remote ${cleanRemote}, branch ${branchName} (into ${defaultBranch})`,
      );
    }
    return {
      ok: true,
      approvedIds: [proposal.id],
      messages,
      errors: [],
      compareUrl: derivedUrl || `${cleanRemote} (${branchName})`,
      recompiledL0: false,
    };
  } finally {
    if (worktreeDir) removeThrowawayWorktree(space.path, worktreeDir);
  }
}

export function rejectTreeProposal(id: string, homeDir = getHomeDir()): TreeProposal {
  const proposal = findTreeProposalById(id, homeDir);
  if (!proposal) {
    throw new Error(`Tree proposal "${id}" not found in pre-memory.`);
  }
  deleteTreeProposal(proposal, homeDir);
  return proposal;
}

function markPushFailed(proposals: Proposal[], error: string, homeDir: string): void {
  withStateLock(() => {
    for (const p of proposals) {
      p.status = 'push_failed';
      p.error = error;
      saveProposal(p, homeDir);
      appendMetric(
        {
          type: 'review_outcome',
          ts: new Date().toISOString(),
          scope: p.scope,
          outcome: 'push_failed',
        },
        homeDir,
      );
    }
  }, homeDir);
}
