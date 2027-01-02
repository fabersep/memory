import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  generateProposalId,
  getAllPreMemoryBaseDir,
  getHomeDir,
  getPreMemoryRootDir,
  saveConfig,
} from './config.js';
import { BLOCK_END, BLOCK_START } from './engines.js';
import { getHeadSha, readHeadFile } from './git.js';
import { scanHygiene } from './hygiene.js';
import {
  findSpaceByName,
  getGlobalSpacesInSectionOrder,
  getProjectEnabledSpacesInSectionOrder,
  getSpaceDisplayName,
  isDefaultSpace,
} from './spaces.js';
import { loadSpaceFromHead } from './store.js';
import {
  buildTree,
  checkFullBuildSuggestion,
  clientDefinitionHash,
  ClientDefinition,
  createCliModelClient,
  DEFAULT_TREE_LIMITS,
  detectInstalledClients,
  DetectedClient,
  findStaleCategories,
  getCategoryDepth,
  getCheapestModel,
  getChildrenMap,
  HygieneChecker,
  isClientUnrestricted,
  ItemLineRenderer,
  mergeClientDefinitions,
  findMissingBuildItems,
  ModelClient,
  normalizeMemberships,
  placeAndUpdateTree,
  planBuildCost,
  planUpdateCost,
  renderTreeSection,
  SummaryTree,
  TreeCostPlan,
  TreeItem,
  TreeLimits,
  ValidationResult,
  validateTree,
} from './summary-tree/index.js';
import {
  DEFAULT_LEAF_BUDGET,
  DEFAULT_TOKEN_BUDGET,
  DEFAULT_TREE_BUDGET,
  DEFAULT_TREE_INPUT_CAP,
  MemoryEntry,
  SpaceConfig,
  TreeProposal,
  UserConfig,
} from './types.js';

export const TREE_FILENAME = 'memory-tree.json';
export const TREE_GUIDANCE_LINE =
  '- Open a category with memory_get using its cat: identifier only when the startup index or returned search entries do not already answer your question.';
export const CATEGORY_ID_PREFIX = 'cat:';

export function isCategoryId(id: string): boolean {
  return id.startsWith(CATEGORY_ID_PREFIX);
}

export function formatSpaceCategoryId(spaceName: string, slug: string): string {
  return `${CATEGORY_ID_PREFIX}${spaceName}:${slug}`;
}

export function parseCategoryId(id: string): { space: string; slug: string } | null {
  if (!id.startsWith(CATEGORY_ID_PREFIX)) return null;
  const rest = id.slice(CATEGORY_ID_PREFIX.length);
  const colonIdx = rest.indexOf(':');
  if (colonIdx <= 0 || colonIdx === rest.length - 1) return null;
  return {
    space: rest.slice(0, colonIdx),
    slug: rest.slice(colonIdx + 1),
  };
}

export function estimateTreeTokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, 'utf8') / 4);
}

export function getActiveListedEntries(entries: MemoryEntry[]): MemoryEntry[] {
  return entries
    .filter((e) => e.status === 'active' && e.l0 === 'line')
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function entriesToTreeItems(entries: MemoryEntry[]): TreeItem[] {
  return getActiveListedEntries(entries).map((e) => ({
    id: e.id,
    summary: e.summary,
    sortKey: e.id,
  }));
}

export function makeMemoryItemLineRenderer(
  entries: MemoryEntry[],
  options: { spaceName?: string; collidingIds?: Set<string> } = {},
): ItemLineRenderer {
  const byId = new Map(entries.map((e) => [e.id, e]));
  return (item: TreeItem) => {
    const entry = byId.get(item.id);
    const displayId =
      options.spaceName && options.collidingIds?.has(item.id)
        ? `${options.spaceName}:${item.id}`
        : item.id;
    const type = entry?.type || 'rule';
    return `- \`${displayId}\` (${type}): ${item.summary}`;
  };
}

export function makeMemoryHygieneChecker(): HygieneChecker {
  return (text: string) => {
    const findings = scanHygiene(text).map((f) => ({
      message: f.message,
      redactedSnippet: f.redactedSnippet,
    }));
    if (text.includes(BLOCK_START) || text.includes(BLOCK_END)) {
      findings.push({
        message: 'contains faber-memory managed-block marker',
        redactedSnippet: '[MANAGED_BLOCK_MARKER]',
      });
    }
    return findings;
  };
}

export function getTreeLimitsFromConfig(config: UserConfig): TreeLimits {
  return {
    ...DEFAULT_TREE_LIMITS,
    treeBudget: config.treeBudget ?? DEFAULT_TREE_BUDGET,
    leafBudget: config.leafBudget ?? DEFAULT_LEAF_BUDGET,
    inputCap: config.treeInputCap ?? DEFAULT_TREE_INPUT_CAP,
  };
}

export function isTreeAutoEnabled(config: UserConfig, space: SpaceConfig): boolean {
  // FR-09: always treated as off for a space whose submit mode is 'pr'
  if (!isDefaultSpace(space) && space.submitMode === 'pr') {
    return false;
  }
  if (typeof space.treeAutoUpdate === 'boolean') return space.treeAutoUpdate;
  if (config.treeAuto && typeof config.treeAuto[space.name] === 'boolean') {
    return config.treeAuto[space.name];
  }
  return true;
}

export function getConfiguredTreeClient(config: UserConfig): {
  client?: string;
  model?: string;
  disabled: boolean;
} {
  const rawClient = config.treeClient ?? config.tree?.client;
  const rawModel = config.treeModel ?? config.tree?.model;
  if (rawClient === 'none') {
    return { disabled: true };
  }
  return {
    ...(rawClient ? { client: rawClient } : {}),
    ...(rawModel ? { model: rawModel } : {}),
    disabled: false,
  };
}

export interface ResolvedTreeClient {
  allDefs: ClientDefinition[];
  detected: DetectedClient[];
  disabled: boolean;
  chosenExplicitly: boolean;
  activeDef?: ClientDefinition;
  activeModel?: string;
  installed: boolean;
  unrestricted: boolean;
  needsConfirmation: boolean;
}

export function resolveTreeClient(
  config: UserConfig,
  envPath = process.env.PATH || '',
): ResolvedTreeClient {
  const allDefs = mergeClientDefinitions(config.treeClients || []);
  const detected = detectInstalledClients(allDefs, envPath);
  const configured = getConfiguredTreeClient(config);

  if (configured.disabled) {
    return {
      allDefs,
      detected,
      disabled: true,
      chosenExplicitly: true,
      installed: false,
      unrestricted: false,
      needsConfirmation: false,
    };
  }

  let activeDef: ClientDefinition | undefined;
  let installed = false;
  const chosenExplicitly = Boolean(configured.client);

  if (configured.client) {
    const match = detected.find((d) => d.definition.name === configured.client);
    if (match) {
      activeDef = match.definition;
      installed = match.installed;
    }
  } else {
    const firstInstalled = detected.find((d) => d.installed);
    if (firstInstalled) {
      activeDef = firstInstalled.definition;
      installed = true;
    }
  }

  const activeModel =
    configured.model || (activeDef ? getCheapestModel(activeDef) : undefined);

  const unrestricted = activeDef ? isClientUnrestricted(activeDef) : false;
  const confirmedHash = activeDef ? config.treeConfirmedClients?.[activeDef.name] : undefined;
  const currentHash = activeDef ? clientDefinitionHash(activeDef) : undefined;
  const needsConfirmation = Boolean(unrestricted && activeDef && confirmedHash !== currentHash);

  return {
    allDefs,
    detected,
    disabled: false,
    chosenExplicitly,
    activeDef,
    activeModel,
    installed,
    unrestricted,
    needsConfirmation,
  };
}

export function confirmUnrestrictedClient(
  config: UserConfig,
  def: ClientDefinition,
  homeDir = getHomeDir(),
): void {
  config.treeConfirmedClients = {
    ...(config.treeConfirmedClients || {}),
    [def.name]: clientDefinitionHash(def),
  };
  saveConfig(config, homeDir);
}

export function formatNoClientGuidance(defs: ClientDefinition[]): string {
  const names = defs.map((d) => `${d.label || d.name} (${d.command})`).join(', ');
  return [
    `No model CLI client is available for tree operations.`,
    `Defined clients: ${names}.`,
    `To configure a client, install one and run "faber-memory config set-tree-model <client> [model]", or add a custom client definition under "treeClients" in config.json.`,
    `Manual alternative: edit categories on the web UI Tree page ("faber-memory web") or edit memory-tree.json in the store repository.`,
  ].join('\n');
}

export function hashTreeContent(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 16);
}

export function serializeTreeFile(tree: SummaryTree): string {
  const clean: SummaryTree = {
    formatVersion: tree.formatVersion,
    ...(tree.client ? { client: tree.client } : {}),
    ...(tree.model ? { model: tree.model } : {}),
    categories: [...tree.categories]
      .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
      .map((c) => ({
        slug: c.slug,
        title: c.title,
        description: c.description,
        ...(c.parent ? { parent: c.parent } : {}),
        ...(c.members && c.members.length > 0 ? { members: [...new Set(c.members)].sort() } : {}),
        ...(c.alwaysOpen ? { alwaysOpen: true } : {}),
        fingerprint: c.fingerprint,
        origin: c.origin,
      })),
  };
  return JSON.stringify(clean, null, 2) + '\n';
}

export interface LoadedSpaceTree {
  exists: boolean;
  valid: boolean;
  unknownVersion?: boolean;
  raw?: string;
  treeHash?: string;
  tree?: SummaryTree;
  errors: string[];
  warnings: string[];
  validation?: ValidationResult;
}

export function loadSpaceTreeFromHead(
  space: SpaceConfig,
  entries: MemoryEntry[],
  config: UserConfig,
): LoadedSpaceTree {
  const raw = readHeadFile(space.path, TREE_FILENAME);
  if (raw === null) {
    return { exists: false, valid: false, errors: [], warnings: [] };
  }
  return parseAndValidateTreeRaw(raw, space.name, entries, config);
}

export function parseAndValidateTreeRaw(
  raw: string,
  spaceName: string,
  entries: MemoryEntry[],
  config: UserConfig,
): LoadedSpaceTree {
  const treeHash = hashTreeContent(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err: unknown) {
    return {
      exists: true,
      valid: false,
      raw,
      treeHash,
      errors: [`Invalid JSON in ${TREE_FILENAME}: ${err instanceof Error ? err.message : String(err)}`],
      warnings: [],
    };
  }

  const limits = getTreeLimitsFromConfig(config);
  const items = entriesToTreeItems(entries);
  const renderItemLine = makeMemoryItemLineRenderer(entries);
  const validation = validateTree(parsed, items, {
    limits,
    renderItemLine,
    estimateTokens: estimateTreeTokens,
    checkHygiene: makeMemoryHygieneChecker(),
    idPrefix: `${CATEGORY_ID_PREFIX}${spaceName}:`,
  });

  if (!validation.valid) {
    return {
      exists: true,
      valid: false,
      unknownVersion: validation.unknownVersion,
      raw,
      treeHash,
      errors: validation.errors.map((e) => e.message),
      warnings: validation.warnings.map((w) => w.message),
      validation,
    };
  }

  return {
    exists: true,
    valid: true,
    raw,
    treeHash,
    tree: parsed as SummaryTree,
    errors: [],
    warnings: validation.warnings.map((w) => w.message),
    validation,
  };
}

// ---------- Tree Proposals in pre-memory (FR-10) ----------

export function listTreeProposals(homeDir = getHomeDir()): TreeProposal[] {
  const baseDir = getAllPreMemoryBaseDir(homeDir);
  if (!fs.existsSync(baseDir)) return [];
  const proposals: TreeProposal[] = [];
  for (const rootUuid of fs.readdirSync(baseDir)) {
    const rootDir = path.join(baseDir, rootUuid);
    if (!fs.statSync(rootDir).isDirectory()) continue;
    for (const file of fs.readdirSync(rootDir)) {
      if (!file.startsWith('tree-') || !file.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(rootDir, file), 'utf8')) as TreeProposal;
        if (raw && raw.kind === 'tree') proposals.push(raw);
      } catch {
        // skip malformed
      }
    }
  }
  proposals.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return proposals;
}

export function findTreeProposalForSpace(
  rootUuid: string,
  homeDir = getHomeDir(),
): TreeProposal | null {
  return listTreeProposals(homeDir).find((p) => p.rootUuid === rootUuid) || null;
}

export function findTreeProposalById(id: string, homeDir = getHomeDir()): TreeProposal | null {
  return listTreeProposals(homeDir).find((p) => p.id === id) || null;
}

export function deleteTreeProposal(proposal: TreeProposal, homeDir = getHomeDir()): void {
  const filePath = path.join(getPreMemoryRootDir(proposal.rootUuid, homeDir), `${proposal.id}.json`);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

export function saveTreeProposal(
  config: UserConfig,
  space: SpaceConfig,
  tree: SummaryTree,
  source: 'build' | 'update' | 'manual',
  options: { homeDir?: string; warnings?: string[] } = {},
): TreeProposal {
  const homeDir = options.homeDir || getHomeDir();
  // FR-10 / CTI-145: only one tree proposal per space; replace any existing one
  const existing = findTreeProposalForSpace(space.uuid, homeDir);
  if (existing) {
    deleteTreeProposal(existing, homeDir);
  }

  const baseCommit = getHeadSha(space.path) || '';
  const currentTreeRaw = readHeadFile(space.path, TREE_FILENAME);
  const baseTreeHash = currentTreeRaw !== null ? hashTreeContent(currentTreeRaw) : undefined;
  const id = `tree-${generateProposalId(config.userTag)}`;

  const proposal: TreeProposal = {
    id,
    kind: 'tree',
    rootUuid: space.uuid,
    scope: isDefaultSpace(space) ? 'personal' : 'team',
    space: space.name,
    baseCommit,
    ...(baseTreeHash ? { baseTreeHash } : {}),
    tree,
    source,
    status: 'pending',
    createdAt: new Date().toISOString(),
    ...(options.warnings && options.warnings.length > 0 ? { warnings: options.warnings } : {}),
  };

  const dir = getPreMemoryRootDir(space.uuid, homeDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${proposal.id}.json`), JSON.stringify(proposal, null, 2) + '\n', 'utf8');
  return proposal;
}

export function formatTreeDiff(
  oldTree: SummaryTree | undefined,
  newTree: SummaryTree,
  entries: MemoryEntry[],
  spaceName: string,
  config: UserConfig,
): string {
  const limits = getTreeLimitsFromConfig(config);
  const items = entriesToTreeItems(entries);
  const renderItemLine = makeMemoryItemLineRenderer(entries);
  const idPrefix = `${CATEGORY_ID_PREFIX}${spaceName}:`;

  const oldBySlug = new Map((oldTree?.categories || []).map((c) => [c.slug, c]));
  const newBySlug = new Map(newTree.categories.map((c) => [c.slug, c]));

  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];

  for (const [slug, cat] of newBySlug.entries()) {
    const prev = oldBySlug.get(slug);
    if (!prev) {
      added.push(`+ ${idPrefix}${slug} ${cat.title}: ${cat.description}`);
    } else if (prev.title !== cat.title || prev.description !== cat.description) {
      changed.push(`~ ${idPrefix}${slug}: "${prev.title}" -> "${cat.title}" (${cat.description})`);
    }
  }
  for (const [slug, prev] of oldBySlug.entries()) {
    if (!newBySlug.has(slug)) {
      removed.push(`- ${idPrefix}${slug} ${prev.title}`);
    }
  }

  // Entry placement diff
  const oldLeaves = oldTree ? normalizeMemberships(oldTree).itemLeaves : new Map<string, string[]>();
  const newLeaves = normalizeMemberships(newTree).itemLeaves;
  const allItemIds = new Set([...oldLeaves.keys(), ...newLeaves.keys()]);
  const placed: string[] = [];
  const moved: string[] = [];
  const takenOut: string[] = [];

  for (const id of [...allItemIds].sort()) {
    const before = (oldLeaves.get(id) || []).join(', ');
    const after = (newLeaves.get(id) || []).join(', ');
    if (!before && after) placed.push(`+ ${id} -> ${after}`);
    else if (before && !after) takenOut.push(`- ${id} (was in ${before})`);
    else if (before !== after) moved.push(`~ ${id}: ${before} -> ${after}`);
  }

  const beforeRender = oldTree
    ? renderTreeSection(oldTree, items, {
        idPrefix,
        budget: limits.treeBudget,
        renderItemLine,
        estimateTokens: estimateTreeTokens,
        limits,
      })
    : null;
  const afterRender = renderTreeSection(newTree, items, {
    idPrefix,
    budget: limits.treeBudget,
    renderItemLine,
    estimateTokens: estimateTreeTokens,
    limits,
  });

  const lines: string[] = [];
  lines.push(`Tree proposal for space "${spaceName}":`);
  if (added.length > 0) lines.push(`Categories added (${added.length}):\n  ${added.join('\n  ')}`);
  if (removed.length > 0) lines.push(`Categories removed (${removed.length}):\n  ${removed.join('\n  ')}`);
  if (changed.length > 0) lines.push(`Categories renamed/re-described (${changed.length}):\n  ${changed.join('\n  ')}`);
  if (placed.length > 0) lines.push(`Entries placed (${placed.length}):\n  ${placed.slice(0, 20).join('\n  ')}`);
  if (moved.length > 0) lines.push(`Entries moved (${moved.length}):\n  ${moved.slice(0, 20).join('\n  ')}`);
  if (takenOut.length > 0) lines.push(`Entries taken out (${takenOut.length}):\n  ${takenOut.slice(0, 20).join('\n  ')}`);
  lines.push(
    `Before (${beforeRender ? `~${beforeRender.estimatedTokens} tokens` : 'flat / no tree'}):`,
  );
  if (beforeRender?.text) lines.push(beforeRender.text);
  lines.push(`After (~${afterRender.estimatedTokens} / ${limits.treeBudget} tokens):`);
  if (afterRender.text) lines.push(afterRender.text);
  return lines.join('\n');
}

// ---------- Tree Status & Check (FR-11, FR-12) ----------

export interface SpaceTreeStatus {
  space: string;
  label: string;
  mode: 'flat' | 'tree';
  hasTree: boolean;
  treeValid: boolean;
  treeNotShown: boolean;
  flatTokensUsed: number;
  flatBudget: number;
  treeTokensUsed: number;
  treeBudget: number;
  leafBudget: number;
  inputCap: number;
  categoryCount: number;
  levelCount: number;
  largestLeaves: { slug: string; title: string; tokens: number; count: number }[];
  unplacedCount: number;
  unplacedIds: string[];
  staleCount: number;
  staleSlugs: string[];
  generalShare: number;
  updateLeafShare: number;
  suggestFullBuild: boolean;
  autoUpdate: boolean;
  pendingProposalId?: string;
  errors: string[];
  warnings: string[];
}

export function computeIndexFlatOverflowForSpace(
  config: UserConfig,
  space: SpaceConfig,
): boolean {
  const budget = config.tokenBudget ?? DEFAULT_TOKEN_BUDGET;
  const checkSpaces = (spaces: SpaceConfig[]): boolean => {
    let total = 0;
    for (const s of spaces) {
      const loaded = loadSpaceFromHead(s);
      for (const e of loaded.entries) {
        if (e.status !== 'active' || e.l0 === 'none') continue;
        const text =
          e.l0 === 'body'
            ? `### ${e.id} (${e.type})\n\n${e.body}`
            : `- \`${e.id}\` (${e.type}): ${e.summary}`;
        total += estimateTreeTokens(text);
      }
    }
    return total > budget;
  };

  if (space.everywhere || isDefaultSpace(space)) {
    if (checkSpaces(getGlobalSpacesInSectionOrder(config))) return true;
  }
  for (const [projId, proj] of Object.entries(config.projects || {})) {
    if (proj.enabledSpaces.includes(space.name)) {
      if (checkSpaces(getProjectEnabledSpacesInSectionOrder(config, projId))) return true;
    }
  }
  return false;
}

export function getSpaceTreeStatus(
  config: UserConfig,
  space: SpaceConfig,
  homeDir = getHomeDir(),
): SpaceTreeStatus {
  const limits = getTreeLimitsFromConfig(config);
  const flatBudget = config.tokenBudget ?? DEFAULT_TOKEN_BUDGET;
  const loaded = loadSpaceFromHead(space);
  const listed = getActiveListedEntries(loaded.entries);
  const items = entriesToTreeItems(loaded.entries);
  const renderItemLine = makeMemoryItemLineRenderer(loaded.entries);
  const loadedTree = loadSpaceTreeFromHead(space, loaded.entries, config);
  const flatTokensUsed = loaded.entries
    .filter((e) => e.status === 'active' && e.l0 !== 'none')
    .reduce(
      (sum, e) =>
        sum +
        estimateTreeTokens(
          e.l0 === 'body'
            ? `### ${e.id} (${e.type})\n\n${e.body}`
            : `- \`${e.id}\` (${e.type}): ${e.summary}`,
        ),
      0,
    );

  const indexOverflows = computeIndexFlatOverflowForSpace(config, space);
  const mode: 'flat' | 'tree' = indexOverflows && loadedTree.valid ? 'tree' : 'flat';
  const treeNotShown = loadedTree.valid && !indexOverflows;

  let treeTokensUsed = 0;
  let categoryCount = 0;
  let levelCount = 0;
  const largestLeaves: { slug: string; title: string; tokens: number; count: number }[] = [];
  let unplacedIds: string[] = listed.map((e) => e.id);
  let staleSlugs: string[] = [];
  let generalShare = 0;
  let updateLeafShare = 0;
  let suggestFullBuild = false;

  if (loadedTree.valid && loadedTree.tree) {
    const tree = loadedTree.tree;
    categoryCount = tree.categories.length;
    const bySlug = new Map(tree.categories.map((c) => [c.slug, c]));
    const childrenMap = getChildrenMap(tree.categories);
    const itemsById = new Map(items.map((it) => [it.id, it]));
    const { itemLeaves, leafMembers } = normalizeMemberships(tree, limits.maxMembership);

    for (const c of tree.categories) {
      const { depth } = getCategoryDepth(c.slug, bySlug);
      if (depth > levelCount) levelCount = depth;
      if ((childrenMap.get(c.slug)?.length || 0) === 0) {
        const members = (leafMembers.get(c.slug) || []).filter((id) => itemsById.has(id));
        const tokens = members.reduce((sum, id) => sum + estimateTreeTokens(renderItemLine(itemsById.get(id)!)), 0);
        largestLeaves.push({ slug: c.slug, title: c.title, tokens, count: members.length });
      }
    }
    largestLeaves.sort((a, b) => b.tokens - a.tokens || (a.slug < b.slug ? -1 : 1));

    unplacedIds = listed.filter((e) => (itemLeaves.get(e.id)?.length || 0) === 0).map((e) => e.id);
    staleSlugs = findStaleCategories(tree, items, renderItemLine);

    const rendered = renderTreeSection(tree, items, {
      idPrefix: `${CATEGORY_ID_PREFIX}${space.name}:`,
      budget: limits.treeBudget,
      renderItemLine,
      estimateTokens: estimateTreeTokens,
      limits,
    });
    treeTokensUsed = rendered.estimatedTokens;

    const drift = checkFullBuildSuggestion(tree, items, renderItemLine, estimateTreeTokens);
    generalShare = drift.generalShare;
    updateLeafShare = drift.updateLeafShare;
    suggestFullBuild = drift.suggestFullBuild;
  }

  const pending = findTreeProposalForSpace(space.uuid, homeDir);

  return {
    space: space.name,
    label: getSpaceDisplayName(space),
    mode,
    hasTree: loadedTree.exists,
    treeValid: loadedTree.valid,
    treeNotShown,
    flatTokensUsed,
    flatBudget,
    treeTokensUsed,
    treeBudget: limits.treeBudget,
    leafBudget: limits.leafBudget,
    inputCap: limits.inputCap,
    categoryCount,
    levelCount,
    largestLeaves: largestLeaves.slice(0, 5),
    unplacedCount: unplacedIds.length,
    unplacedIds,
    staleCount: staleSlugs.length,
    staleSlugs,
    generalShare,
    updateLeafShare,
    suggestFullBuild,
    autoUpdate: isTreeAutoEnabled(config, space),
    ...(pending ? { pendingProposalId: pending.id } : {}),
    errors: loadedTree.errors,
    warnings: loadedTree.warnings,
  };
}

export function formatTreeStatusReport(
  config: UserConfig,
  spaces: SpaceConfig[],
  options: { homeDir?: string; envPath?: string } = {},
): string {
  const homeDir = options.homeDir || getHomeDir();
  const resolved = resolveTreeClient(config, options.envPath);
  const limits = getTreeLimitsFromConfig(config);
  const lines: string[] = [];

  lines.push(
    `Tree limits: treeBudget=${limits.treeBudget}, leafBudget=${limits.leafBudget}, treeInputCap=${limits.inputCap}`,
  );
  if (resolved.disabled) {
    lines.push('Model client: none (manual editing only; no model is used)');
  } else if (resolved.activeDef) {
    const status = resolved.installed ? 'available' : 'missing';
    lines.push(
      `Model client: ${resolved.activeDef.label || resolved.activeDef.name} (${resolved.activeDef.command}) [${status}]${resolved.activeModel ? `, model: ${resolved.activeModel}` : ''}`,
    );
  } else {
    lines.push('Model client: none detected');
  }
  lines.push(
    `Detected clients: ${resolved.detected.map((d) => `${d.definition.label || d.definition.name} (${d.definition.command}): ${d.installed ? 'available' : 'missing'}`).join(', ')}`,
  );

  for (const space of spaces) {
    const st = getSpaceTreeStatus(config, space, homeDir);
    lines.push('');
    lines.push(`Space: ${st.space} (${st.label})`);
    lines.push(
      `  Mode: ${st.mode}${st.treeNotShown ? ' (tree exists, not shown because flat index fits)' : ''}`,
    );
    lines.push(`  Flat budget: ${st.flatTokensUsed} / ${st.flatBudget} tokens`);
    lines.push(`  Tree slice: ${st.treeTokensUsed} / ${st.treeBudget} tokens`);
    lines.push(`  Categories: ${st.categoryCount} across ${st.levelCount} level(s)`);
    if (st.largestLeaves.length > 0) {
      lines.push(
        `  Largest leaves: ${st.largestLeaves.map((l) => `${l.slug} (~${l.tokens} tokens, ${l.count} entries)`).join(', ')}`,
      );
    }
    lines.push(`  Unplaced entries: ${st.unplacedCount}`);
    lines.push(`  Stale categories: ${st.staleCount}${st.staleSlugs.length > 0 ? ` (${st.staleSlugs.join(', ')})` : ''}`);
    lines.push(`  General share: ${Math.round(st.generalShare * 100)}%`);
    lines.push(`  Update-created leaves: ${Math.round(st.updateLeafShare * 100)}%`);
    lines.push(`  Auto-update: ${st.autoUpdate ? 'on' : 'off'}`);
    lines.push(`  Pending tree proposal: ${st.pendingProposalId || 'none'}`);
    if (st.suggestFullBuild) {
      lines.push(`  Suggestion: run "faber-memory tree build ${st.space}" for a fresh tree.`);
    }
    for (const err of st.errors) lines.push(`  Error: ${err}`);
  }

  return lines.join('\n');
}

export function createModelClientFromConfig(
  config: UserConfig,
  options: { envPath?: string; timeoutMs?: number } = {},
): {
  ok: boolean;
  client?: ModelClient;
  resolved: ResolvedTreeClient;
  error?: string;
} {
  const resolved = resolveTreeClient(config, options.envPath);
  if (resolved.disabled) {
    return {
      ok: false,
      resolved,
      error:
        'Tree model client is set to "none" (manual editing only). Run "faber-memory config set-tree-model <client> [model]" to enable a model.',
    };
  }
  if (!resolved.activeDef || !resolved.installed) {
    return {
      ok: false,
      resolved,
      error: formatNoClientGuidance(resolved.allDefs),
    };
  }
  const client = createCliModelClient(resolved.activeDef, {
    model: resolved.activeModel,
    effort: config.treeEffort,
    timeoutMs: options.timeoutMs,
    checkHygiene: makeMemoryHygieneChecker(),
  });
  return { ok: true, client, resolved };
}

export interface RunBuildOptions {
  homeDir?: string;
  force?: boolean;
  allowLarge?: boolean;
  client?: ModelClient;
  envPath?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface RunBuildOutcome {
  ok: boolean;
  notNeeded?: boolean;
  exceedsCap?: boolean;
  costPlan?: TreeCostPlan;
  proposal?: TreeProposal;
  summary?: string;
  warnings: string[];
  errors: string[];
}

export async function runTreeBuild(
  config: UserConfig,
  spaceName: string,
  options: RunBuildOptions = {},
): Promise<RunBuildOutcome> {
  const homeDir = options.homeDir || getHomeDir();
  const space = findSpaceByName(config, spaceName);
  if (!space) {
    return { ok: false, warnings: [], errors: [`Space "${spaceName}" is not configured.`] };
  }

  const loaded = loadSpaceFromHead(space);
  const items = entriesToTreeItems(loaded.entries);
  const renderItemLine = makeMemoryItemLineRenderer(loaded.entries);
  const limits = getTreeLimitsFromConfig(config);
  const costPlan = planBuildCost(items, {
    limits,
    renderItemLine,
    estimateTokens: estimateTreeTokens,
  });

  if (!options.force && !computeIndexFlatOverflowForSpace(config, space)) {
    return {
      ok: true,
      notNeeded: true,
      costPlan,
      warnings: [],
      errors: [],
      summary: `Space "${space.name}" fits the flat budget in every index it appears in; a tree is not needed (pass --force to build anyway).`,
    };
  }

  if (costPlan.exceedsCap && !options.allowLarge) {
    return {
      ok: false,
      exceedsCap: true,
      costPlan,
      warnings: [],
      errors: [
        `Input size (~${costPlan.inputTokens} estimated tokens) exceeds treeInputCap (${costPlan.cap}). Results may be weaker with a small model; consider choosing a larger model and re-run with --allow-large.`,
      ],
    };
  }

  let client = options.client;
  if (!client) {
    const cli = createModelClientFromConfig(config, {
      envPath: options.envPath,
      timeoutMs: options.timeoutMs,
    });
    if (!cli.ok || !cli.client) {
      return { ok: false, costPlan, warnings: [], errors: [cli.error || 'No model client available.'] };
    }
    client = cli.client;
  }

  const built = await buildTree(items, client, {
    limits,
    renderItemLine,
    estimateTokens: estimateTreeTokens,
    checkHygiene: makeMemoryHygieneChecker(),
    idPrefix: `${CATEGORY_ID_PREFIX}${space.name}:`,
    timeoutMs: options.timeoutMs,
    signal: options.signal,
  });

  if (!built.ok || !built.tree) {
    return {
      ok: false,
      costPlan,
      warnings: built.warnings,
      errors: [
        `Tree build failed at step "${built.failedStep || 'unknown'}": ${built.errors.join('; ')}`,
      ],
    };
  }

  // 12 FR-06: full-build proposal gate: every active listed entry must be placed.
  const missing = findMissingBuildItems(built.tree, items.map((it) => it.id));
  if (missing.length > 0) {
    return {
      ok: false,
      costPlan,
      warnings: built.warnings,
      errors: [
        `Tree build proposal blocked: ${missing.length} active listed entr${missing.length === 1 ? 'y is' : 'ies are'} missing from the tree: ${missing.join(', ')}.`,
      ],
    };
  }

  const proposal = saveTreeProposal(config, space, built.tree, 'build', {
    homeDir,
    warnings: built.warnings,
  });

  const bySlug = new Map(built.tree.categories.map((c) => [c.slug, c]));
  let maxDepth = 0;
  for (const c of built.tree.categories) {
    const { depth } = getCategoryDepth(c.slug, bySlug);
    if (depth > maxDepth) maxDepth = depth;
  }
  const itemsById = new Map(items.map((it) => [it.id, it]));
  const childrenMap = getChildrenMap(built.tree.categories);
  const leaves = built.tree.categories
    .filter((c) => (childrenMap.get(c.slug)?.length || 0) === 0)
    .map((c) => {
      const tokens = (c.members || []).reduce((sum, id) => {
        const it = itemsById.get(id);
        return sum + (it ? estimateTreeTokens(renderItemLine(it)) : 0);
      }, 0);
      return { slug: c.slug, tokens };
    })
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 3);

  const summary = [
    `Created tree proposal ${proposal.id} for space "${space.name}".`,
    `Categories: ${built.tree.categories.length}, levels: ${maxDepth}, largest leaves: ${leaves.map((l) => `${l.slug} (~${l.tokens} tokens)`).join(', ') || 'none'}.`,
    `Run "faber-memory review" to inspect and "faber-memory approve ${proposal.id}" to apply.`,
  ].join('\n');

  return {
    ok: true,
    costPlan,
    proposal,
    summary,
    warnings: built.warnings,
    errors: [],
  };
}

export async function runTreeUpdate(
  config: UserConfig,
  spaceName: string,
  options: {
    homeDir?: string;
    allowLarge?: boolean;
    client?: ModelClient;
    envPath?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<RunBuildOutcome> {
  const homeDir = options.homeDir || getHomeDir();
  const space = findSpaceByName(config, spaceName);
  if (!space) {
    return { ok: false, warnings: [], errors: [`Space "${spaceName}" is not configured.`] };
  }
  const loaded = loadSpaceFromHead(space);
  const loadedTree = loadSpaceTreeFromHead(space, loaded.entries, config);
  if (!loadedTree.valid || !loadedTree.tree) {
    return {
      ok: false,
      warnings: [],
      errors: [
        `Space "${space.name}" does not have a valid committed tree. Run "faber-memory tree build ${space.name}" first.`,
      ],
    };
  }

  const items = entriesToTreeItems(loaded.entries);
  const renderItemLine = makeMemoryItemLineRenderer(loaded.entries);
  const limits = getTreeLimitsFromConfig(config);
  const { itemLeaves } = normalizeMemberships(loadedTree.tree, limits.maxMembership);
  const unplacedIds = items.filter((it) => (itemLeaves.get(it.id)?.length || 0) === 0).map((it) => it.id);
  const staleSlugs = findStaleCategories(loadedTree.tree, items, renderItemLine);

  const costPlan = planUpdateCost(loadedTree.tree, items, unplacedIds, staleSlugs, {
    limits,
    renderItemLine,
    estimateTokens: estimateTreeTokens,
  });

  if (costPlan.exceedsCap && !options.allowLarge) {
    return {
      ok: false,
      exceedsCap: true,
      costPlan,
      warnings: [],
      errors: [
        `Update input size (~${costPlan.inputTokens} estimated tokens) exceeds treeInputCap (${costPlan.cap}). Re-run with --allow-large to continue.`,
      ],
    };
  }

  let client = options.client;
  if (!client) {
    const cli = createModelClientFromConfig(config, {
      envPath: options.envPath,
      timeoutMs: options.timeoutMs,
    });
    if (!cli.ok || !cli.client) {
      return { ok: false, costPlan, warnings: [], errors: [cli.error || 'No model client available.'] };
    }
    client = cli.client;
  }

  const updated = await placeAndUpdateTree(loadedTree.tree, items, unplacedIds, client, {
    limits: options.allowLarge ? { ...limits, inputCap: Number.MAX_SAFE_INTEGER } : limits,
    renderItemLine,
    estimateTokens: estimateTreeTokens,
    checkHygiene: makeMemoryHygieneChecker(),
    idPrefix: `${CATEGORY_ID_PREFIX}${space.name}:`,
    refreshStale: true,
    timeoutMs: options.timeoutMs,
    signal: options.signal,
  });

  if (!updated.ok || !updated.tree) {
    return {
      ok: false,
      costPlan,
      warnings: updated.warnings,
      errors: [
        `Tree update failed at step "${updated.failedStep || 'unknown'}": ${updated.errors.join('; ')}`,
      ],
    };
  }

  const proposal = saveTreeProposal(config, space, updated.tree, 'update', {
    homeDir,
    warnings: updated.warnings,
  });

  const summary = [
    `Created tree update proposal ${proposal.id} for space "${space.name}" (placed ${unplacedIds.length} unplaced, refreshed ${staleSlugs.length} stale).`,
    ...(updated.suggestFullBuild
      ? [`Suggestion: run "faber-memory tree build ${space.name}" for a fresh tree.`]
      : []),
    `Run "faber-memory review" to inspect and "faber-memory approve ${proposal.id}" to apply.`,
  ].join('\n');

  return {
    ok: true,
    costPlan,
    proposal,
    summary,
    warnings: updated.warnings,
    errors: [],
  };
}
