import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  getCompiledL0Path,
  getHomeDir,
  getStateDir,
  validateTreeConfig,
  withStateLock,
} from './config.js';
import { refreshInlineIndexBlocks, resolveEngineUserHome } from './engine-blocks.js';
import {
  ALL_EXPANDED_NOTE,
  BLOCK_END,
  BLOCK_START,
  LAYER_NOTE,
  PARTIAL_EXPANDED_NOTE,
  PROJECT_ALL_EXPANDED_NOTE,
  SEARCH_ONLY_LINE,
} from './engines.js';
import { formatHygieneErrors, scanHygiene } from './hygiene.js';
import { appendMetric, CompileTrigger } from './metrics.js';
import { refreshAllRememberedProjectIndexes } from './project-index.js';
import {
  completeSpacesMigration,
  ensureSpacesMigrated,
  getGlobalSpacesInSectionOrder,
  getProjectEnabledSpacesInSectionOrder,
  getSpaceDisplayName,
  projectFoldersWithEnabledSpaces,
} from './spaces.js';
import {
  loadScopeFromHead,
  loadSpaceFromHead,
  LoadedScopeResult,
  PROJECT_MEMORY_REL_DIR,
  resolveProjectRoot,
} from './store.js';
import { renderTreeSection, SummaryTree } from './summary-tree/index.js';
import {
  CATEGORY_ID_PREFIX,
  entriesToTreeItems,
  getTreeLimitsFromConfig,
  isCategoryId,
  LoadedSpaceTree,
  loadSpaceTreeFromHead,
  makeMemoryItemLineRenderer,
  TREE_GUIDANCE_LINE,
} from './tree.js';
import {
  COMPILER_VERSION,
  DEFAULT_TOKEN_BUDGET,
  DEFAULT_TREE_BUDGET,
  MemoryEntry,
  SpaceConfig,
  UserConfig,
} from './types.js';

export { ALL_EXPANDED_NOTE, LAYER_NOTE, PARTIAL_EXPANDED_NOTE, PROJECT_ALL_EXPANDED_NOTE, SEARCH_ONLY_LINE };

export const PRECEDENCE_LINE =
  '> Precedence: project rules > enabled/everywhere spaces > Personal (default). If two non-default spaces disagree, ask the user.';

/** 16 FR-01: the layer note sits after the generated comment, the title and the precedence line. */
const LAYER_NOTE_POSITION = 3;

export const CLOSING_LINE =
  '- Some entries are not listed here; use memory_search for anything not covered above.';

export function estimateTokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, 'utf8') / 4);
}

export interface CompileResult {
  ok: boolean;
  output?: string;
  estimatedTokens: number;
  budget: number;
  outputPath?: string;
  errors: string[];
  warnings: string[];
  /** 09 FR-06: warnings about inlined engine blocks (also in `warnings`). */
  engineWarnings?: string[];
  /** 11 FR-16: one-time migration note when legacy personal/team config was migrated. */
  migrationNote?: string;
  /** 10 FR-04: spaces rendered in tree mode. */
  treeSpaces?: string[];
  /** 10 FR-02/FR-04: whether the closing line was written. */
  hasClosingLine?: boolean;
  /** 10 FR-09: entry IDs printed directly in the compiled index, per space. */
  shownEntryIdsBySpace?: Map<string, Set<string>>;
  /** 13 FR-04: entries shown whole in place of their summary line. */
  expandedCount?: number;
}

/** 13 FR-04: expansion is on unless the configuration turns it off (OQ-01). */
export function isL0ExpandEnabled(config: UserConfig): boolean {
  return config.l0Expand !== false;
}

export function renderEntryFullBody(entry: MemoryEntry): string {
  return `### ${entry.id} (${entry.type})\n\n${entry.body}`;
}

export function estimateCorpusTokens(entries: MemoryEntry[]): number {
  const active = entries
    .filter((e) => e.status === 'active')
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (active.length === 0) return 0;
  return estimateTokens(active.map(renderEntryFullBody).join('\n'));
}

export function renderEntryL0(entry: MemoryEntry): string {
  if (entry.l0 === 'body') {
    return renderEntryFullBody(entry);
  }
  return `- \`${entry.id}\` (${entry.type}): ${entry.summary}`;
}

function isPinned(entry: MemoryEntry): boolean {
  return entry.l0 === 'body' || entry.l0 === 'always';
}

/**
 * 11 FR-07: splits `totalBudget` evenly among spaces that still need tokens, rounded down,
 * giving the remainder to the first space in section order, and rolling unused shares over
 * to spaces that still have lines left out until no space can use more.
 */
export function allocateFlatBudgets(needs: number[], totalBudget: number): number[] {
  const alloc = needs.map(() => 0);
  let leftover = Math.max(0, Math.floor(totalBudget));

  while (leftover > 0) {
    const active: number[] = [];
    for (let i = 0; i < needs.length; i++) {
      if (alloc[i] < needs[i]) active.push(i);
    }
    if (active.length === 0) break;

    const base = Math.floor(leftover / active.length);
    const rem = leftover % active.length;

    if (base === 0) {
      // Fewer tokens left than active spaces: give remainder to the first active space in section order
      const first = active[0];
      const take = Math.min(rem, needs[first] - alloc[first]);
      alloc[first] += take;
      leftover -= take;
    } else {
      for (let k = 0; k < active.length; k++) {
        const idx = active[k];
        const share = base + (k === 0 ? rem : 0);
        const take = Math.min(share, needs[idx] - alloc[idx]);
        alloc[idx] += take;
        leftover -= take;
      }
    }
  }

  return alloc;
}

export interface SpaceIndexSection {
  name: string;
  label: string;
  entries: MemoryEntry[];
  /** Feature 10: valid committed tree for this space, if any. */
  tree?: SummaryTree;
}

export interface RenderedIndex {
  output: string;
  entryTokens: number;
  pinnedTokens: number;
  pinnedOverflow: boolean;
  overflowSpaces: string[];
  omittedBySpace: { name: string; count: number }[];
  pinnedContributors: { id: string; space: string; tokens: number }[];
  /** Feature 10: spaces rendered in tree mode. */
  treeSpaces: string[];
  /** Feature 10: spaces with >=80% flat budget and no tree (for early warning). */
  nearlyFullSpaces: { name: string; used: number; budget: number; pct: number }[];
  /** Feature 10: warnings about dropped tree parts or unrenderable members. */
  treeWarnings: string[];
  /** Feature 10: whether the closing line was written (any entry/tree part omitted). */
  hasClosingLine: boolean;
  /** Feature 10: per-space rendered entry IDs (pinned + shown flat/unplaced) for direct-save check. */
  shownEntryIdsBySpace: Map<string, Set<string>>;
  /** 04 FR-04: per space, the shown entries whose whole text is in the index. */
  fullEntryIdsBySpace: Map<string, Set<string>>;
  /** 13 FR-04: entries shown whole in place of their summary line (flat path only). */
  expandedCount: number;
  /** 15 FR-02: true only when every active entry in the compiled sections is shown in full. */
  allActiveFullBody: boolean;
}

interface IndexItem {
  entry: MemoryEntry;
  text: string;
  tokens: number;
}

/**
 * 13 FR-01/FR-02: on the flat path, replaces summary lines (`line` and `always` entries) with the
 * entry's whole text while the entry texts stay within the budget. Walks sections in order and
 * entries by identifier; an entry that does not fit stays one line and the walk goes on.
 * Returns the number of expanded entries and the tokens they added.
 */
function expandWithinBudget(
  sections: { pinnedItems: IndexItem[]; listedItems: IndexItem[] }[],
  room: number,
): { count: number; addedTokens: number } {
  let left = room;
  let count = 0;
  let addedTokens = 0;
  for (const sec of sections) {
    const eligible = [...sec.pinnedItems, ...sec.listedItems]
      .filter((x) => x.entry.l0 !== 'body')
      .sort((a, b) => (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0));
    for (const item of eligible) {
      const whole = renderEntryFullBody(item.entry);
      const wholeTokens = estimateTokens(whole);
      const extra = wholeTokens - item.tokens;
      if (extra > left) continue;
      item.text = whole;
      item.tokens = wholeTokens;
      left -= extra;
      addedTokens += extra;
      count++;
    }
  }
  return { count, addedTokens };
}

export function renderSpacesIndex(
  sections: SpaceIndexSection[],
  options: {
    budget?: number;
    treeBudget?: number;
    title?: string;
    emptyText?: string;
    /** 13 FR-04: fill the unused flat budget with whole entries (callers pass the config value). */
    expand?: boolean;
    /** 15 FR-02: scope of the compiled index for deterministic expansion guidance. */
    guidanceScope?: 'global' | 'project';
    /** 15 FR-02: true when global L0 has remembered project folders with enabled spaces. */
    hasProjectEnabledSpaces?: boolean;
  } = {},
): RenderedIndex {
  const budget = options.budget ?? DEFAULT_TOKEN_BUDGET;
  const treeBudget = options.treeBudget ?? DEFAULT_TREE_BUDGET;
  const title = options.title || '# Memory (L0)';
  const emptyText = options.emptyText || '_No active L0 memory entries._';
  const noneCount = sections.reduce(
    (sum, sec) => sum + sec.entries.filter((e) => e.status === 'active' && e.l0 === 'none').length,
    0,
  );

  const prepared = sections.map((sec) => {
    const active = sec.entries
      .filter((e) => e.status === 'active' && e.l0 !== 'none')
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const pinned = active.filter(isPinned);
    const listed = active.filter((e) => !isPinned(e));
    const pinnedItems: IndexItem[] = pinned.map((e) => {
      const text = renderEntryL0(e);
      return { entry: e, text, tokens: estimateTokens(text) };
    });
    const listedItems: IndexItem[] = listed.map((e) => {
      const text = renderEntryL0(e);
      return { entry: e, text, tokens: estimateTokens(text) };
    });
    return {
      name: sec.name,
      label: sec.label,
      entries: sec.entries,
      tree: sec.tree,
      pinnedItems,
      listedItems,
      pinnedTokens: pinnedItems.reduce((sum, x) => sum + x.tokens, 0),
      listedNeed: listedItems.reduce((sum, x) => sum + x.tokens, 0),
    };
  });

  const pinnedTokens = prepared.reduce((sum, s) => sum + s.pinnedTokens, 0);
  const totalListedNeed = prepared.reduce((sum, s) => sum + s.listedNeed, 0);
  const pinnedContributors = prepared
    .flatMap((s) =>
      s.pinnedItems.map((p) => ({
        id: p.entry.id,
        space: s.name,
        tokens: p.tokens,
      })),
    )
    .sort((a, b) => b.tokens - a.tokens);

  if (pinnedTokens > budget) {
    const overflowSpaces = prepared.filter((s) => s.pinnedTokens > 0).map((s) => s.name);
    return {
      output: '',
      entryTokens: pinnedTokens,
      pinnedTokens,
      pinnedOverflow: true,
      overflowSpaces,
      omittedBySpace: [],
      pinnedContributors,
      treeSpaces: [],
      nearlyFullSpaces: [],
      treeWarnings: [],
      hasClosingLine: false,
      shownEntryIdsBySpace: new Map(),
      fullEntryIdsBySpace: new Map(),
      expandedCount: 0,
      allActiveFullBody: false,
    };
  }

  const fitsFlat = pinnedTokens + totalListedNeed <= budget;
  const blocks: string[] = [
    `<!-- generated by @fabersep/memory v${COMPILER_VERSION} — do not edit manually -->`,
    title,
    PRECEDENCE_LINE,
  ];

  const omittedBySpace: { name: string; count: number }[] = [];
  const treeSpaces: string[] = [];
  const nearlyFullSpaces: { name: string; used: number; budget: number; pct: number }[] = [];
  const treeWarnings: string[] = [];
  const shownEntryIdsBySpace = new Map<string, Set<string>>();
  const fullEntryIdsBySpace = new Map<string, Set<string>>();
  const fullIds = (items: IndexItem[]) => new Set(items.filter((x) => x.text.startsWith('### ')).map((x) => x.entry.id));
  let totalListedTokens = 0;
  let totalTreeTokens = 0;
  let anySectionRendered = false;
  let anyTreeDropped = false;

  if (fitsFlat) {
    // FR-02 / CTI-010: byte-identical flat output when everything fits (amended by 13 FR-05:
    // whole entries fill the unused budget when expansion is on).
    const expansion = options.expand
      ? expandWithinBudget(prepared, budget - pinnedTokens - totalListedNeed)
      : { count: 0, addedTokens: 0 };
    let oneLineCount = 0;
    for (const sec of prepared) {
      const keptAll = [...sec.pinnedItems, ...sec.listedItems].sort((a, b) =>
        a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0,
      );
      for (const item of keptAll) {
        if (!item.text.startsWith('### ')) oneLineCount++;
      }
      totalListedTokens += sec.listedNeed;
      shownEntryIdsBySpace.set(sec.name, new Set(keptAll.map((x) => x.entry.id)));
      fullEntryIdsBySpace.set(sec.name, fullIds(keptAll));
      if (keptAll.length > 0) {
        anySectionRendered = true;
        blocks.push(`## ${sec.label}\n\n${keptAll.map((x) => x.text).join('\n')}`);
      }
      // FR-02 / CTI-017 / CTI-018: 80% early warning when no valid tree exists
      if (!sec.tree && sec.listedNeed >= Math.ceil(budget * 0.8)) {
        nearlyFullSpaces.push({
          name: sec.name,
          used: sec.listedNeed,
          budget,
          pct: Math.round((sec.listedNeed / budget) * 100),
        });
      }
    }
    // 16 FR-01 / FR-02: layer note under the title, or the search-only line, only on compiled indexes.
    const layerNote = Boolean(options.guidanceScope) && oneLineCount > 0;
    const searchOnly = Boolean(options.guidanceScope) && oneLineCount === 0 && noneCount > 0;
    if (layerNote) blocks.splice(LAYER_NOTE_POSITION, 0, LAYER_NOTE);
    if (!anySectionRendered && !searchOnly) {
      blocks.push(emptyText);
    }
    const allActiveFullBody =
      expansion.count > 0 &&
      omittedBySpace.length === 0 &&
      treeSpaces.length === 0 &&
      noneCount === 0 &&
      oneLineCount === 0;
    if (options.guidanceScope) {
      if (allActiveFullBody) {
        if (options.guidanceScope === 'project') {
          blocks.push(PROJECT_ALL_EXPANDED_NOTE);
        } else if (!options.hasProjectEnabledSpaces) {
          blocks.push(ALL_EXPANDED_NOTE);
        } else {
          blocks.push(PARTIAL_EXPANDED_NOTE);
        }
      } else if (expansion.count > 0 && !layerNote) {
        blocks.push(PARTIAL_EXPANDED_NOTE);
      }
      if (searchOnly) blocks.push(SEARCH_ONLY_LINE);
    }
    return {
      output: blocks.join('\n\n') + '\n',
      entryTokens: pinnedTokens + totalListedTokens + expansion.addedTokens,
      pinnedTokens,
      pinnedOverflow: false,
      overflowSpaces: [],
      omittedBySpace,
      pinnedContributors,
      treeSpaces,
      nearlyFullSpaces,
      treeWarnings,
      hasClosingLine: false,
      shownEntryIdsBySpace,
      fullEntryIdsBySpace,
      expandedCount: expansion.count,
      allActiveFullBody,
    };
  }

  // Overflow path: spaces with a valid tree render in tree mode; others stay flat (FR-04 / CTI-038 / CTI-039)
  const flatIndices: number[] = [];
  const treeIndices: number[] = [];
  for (let i = 0; i < prepared.length; i++) {
    if (prepared[i].tree) treeIndices.push(i);
    else flatIndices.push(i);
  }

  const remainingForFlat = budget - pinnedTokens;
  const flatSharesArr = allocateFlatBudgets(
    flatIndices.map((i) => prepared[i].listedNeed),
    remainingForFlat,
  );
  const flatShareByIdx = new Map<number, number>();
  flatIndices.forEach((secIdx, k) => flatShareByIdx.set(secIdx, flatSharesArr[k]));

  // Compute full tree needs for tree-mode spaces and split treeBudget (minus guidance line)
  const treeNeeds: number[] = treeIndices.map((secIdx) => {
    const sec = prepared[secIdx];
    const items = entriesToTreeItems(sec.entries);
    const renderLine = makeMemoryItemLineRenderer(sec.entries);
    const full = renderTreeSection(sec.tree!, items, {
      idPrefix: `${CATEGORY_ID_PREFIX}${sec.name}:`,
      budget: Number.MAX_SAFE_INTEGER,
      renderItemLine: renderLine,
      estimateTokens,
    });
    return full.estimatedTokens;
  });
  const guidanceTokens = treeIndices.length > 0 ? estimateTokens(TREE_GUIDANCE_LINE) : 0;
  const effectiveTreeBudget = Math.max(0, treeBudget - guidanceTokens);
  const treeSharesArr = allocateFlatBudgets(treeNeeds, effectiveTreeBudget);
  const treeShareByIdx = new Map<number, number>();
  treeIndices.forEach((secIdx, k) => treeShareByIdx.set(secIdx, treeSharesArr[k]));

  let overflowOneLine = 0;
  for (let i = 0; i < prepared.length; i++) {
    const sec = prepared[i];
    const shownIds = new Set<string>(sec.pinnedItems.map((p) => p.entry.id));
    fullEntryIdsBySpace.set(sec.name, fullIds(sec.pinnedItems));

    if (sec.tree) {
      treeSpaces.push(sec.name);
      const share = treeShareByIdx.get(i) ?? 0;
      const items = entriesToTreeItems(sec.entries);
      const renderLine = makeMemoryItemLineRenderer(sec.entries);
      const renderedTree = renderTreeSection(sec.tree, items, {
        idPrefix: `${CATEGORY_ID_PREFIX}${sec.name}:`,
        budget: share,
        renderItemLine: renderLine,
        estimateTokens,
      });
      totalTreeTokens += renderedTree.estimatedTokens;
      for (const uid of renderedTree.shownUnplacedIds) shownIds.add(uid);
      shownEntryIdsBySpace.set(sec.name, shownIds);

      if (renderedTree.unrenderableMembers.length > 0) {
        const list = renderedTree.unrenderableMembers
          .map((u) => `${u.itemId} in ${u.category}`)
          .join(', ');
        treeWarnings.push(
          `Space "${sec.name}" tree skips non-renderable member(s): ${list}.`,
        );
      }
      if (renderedTree.anyDropped) {
        anyTreeDropped = true;
        const parts: string[] = [];
        if (renderedTree.dropped.alwaysOpen.length > 0) {
          parts.push(`${renderedTree.dropped.alwaysOpen.length} always-open block(s)`);
        }
        if (renderedTree.dropped.insideParts.length > 0) {
          parts.push(`${renderedTree.dropped.insideParts.length} inside list(s)`);
        }
        if (renderedTree.dropped.unplaced.length > 0) {
          parts.push(`${renderedTree.dropped.unplaced.length} unplaced entr${renderedTree.dropped.unplaced.length === 1 ? 'y' : 'ies'}`);
        }
        if (renderedTree.dropped.categories.length > 0) {
          parts.push(`${renderedTree.dropped.categories.length} category line(s)`);
        }
        treeWarnings.push(
          `Space "${sec.name}" tree slice (${share} tokens) omitted ${parts.join(', ')}.`,
        );
      }

      const sectionParts: string[] = [];
      if (sec.pinnedItems.length > 0) {
        sectionParts.push(sec.pinnedItems.map((x) => x.text).join('\n'));
      }
      if (renderedTree.text) {
        sectionParts.push(renderedTree.text);
      }
      if (sectionParts.length > 0) {
        anySectionRendered = true;
        blocks.push(`## ${sec.label}\n\n${sectionParts.join('\n\n')}`);
      }
    } else {
      const share = flatShareByIdx.get(i) ?? 0;
      let usedListed = 0;
      const keptListed: typeof sec.listedItems = [];
      for (const item of sec.listedItems) {
        if (usedListed + item.tokens <= share) {
          keptListed.push(item);
          usedListed += item.tokens;
          shownIds.add(item.entry.id);
        }
      }
      shownEntryIdsBySpace.set(sec.name, shownIds);
      const omitted = sec.listedItems.length - keptListed.length;
      if (omitted > 0) {
        omittedBySpace.push({ name: sec.name, count: omitted });
      }
      totalListedTokens += usedListed;

      const keptAll = [...sec.pinnedItems, ...keptListed].sort((a, b) =>
        a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0,
      );
      // 16 FR-01: pinned `l0: always` entries are one-line too, as on the flat path.
      for (const item of keptAll) {
        if (!item.text.startsWith('### ')) overflowOneLine++;
      }
      if (keptAll.length > 0) {
        anySectionRendered = true;
        blocks.push(`## ${sec.label}\n\n${keptAll.map((x) => x.text).join('\n')}`);
      }
    }
  }

  // 16 FR-01 / FR-02 on the overflow path: categories or one-line entries shown -> layer note.
  const overflowLayerNote =
    Boolean(options.guidanceScope) && (treeSpaces.length > 0 || overflowOneLine > 0);
  const overflowSearchOnly = Boolean(options.guidanceScope) && !overflowLayerNote && noneCount > 0;
  if (overflowLayerNote) blocks.splice(LAYER_NOTE_POSITION, 0, LAYER_NOTE);

  if (!anySectionRendered && treeSpaces.length === 0 && !overflowSearchOnly) {
    blocks.push(emptyText);
  }
  if (overflowSearchOnly) blocks.push(SEARCH_ONLY_LINE);

  if (treeSpaces.length > 0) {
    blocks.push(TREE_GUIDANCE_LINE);
  }

  const hasClosingLine = omittedBySpace.length > 0 || anyTreeDropped;
  if (hasClosingLine) {
    blocks.push(CLOSING_LINE);
  }

  return {
    output: blocks.join('\n\n') + '\n',
    entryTokens: pinnedTokens + totalListedTokens + totalTreeTokens,
    pinnedTokens,
    pinnedOverflow: false,
    overflowSpaces: [],
    omittedBySpace,
    pinnedContributors,
    treeSpaces,
    nearlyFullSpaces,
    treeWarnings,
    hasClosingLine,
    shownEntryIdsBySpace,
    fullEntryIdsBySpace,
    expandedCount: 0,
    allActiveFullBody: false,
  };
}

/** Back-compatible helper for rendering two-section L0 output. */
export function renderGlobalL0(teamEntries: MemoryEntry[], personalEntries: MemoryEntry[]): string {
  const sections: SpaceIndexSection[] = [];
  if (teamEntries.length > 0) {
    sections.push({ name: 'team', label: 'team', entries: teamEntries });
  }
  if (personalEntries.length > 0) {
    sections.push({
      name: 'personal',
      label: getSpaceDisplayName('personal'),
      entries: personalEntries,
    });
  }
  return renderSpacesIndex(sections, { budget: Number.MAX_SAFE_INTEGER }).output;
}

function validateLoadedSpaces(
  loadedList: LoadedScopeResult[],
  errors: string[],
  warnings: string[],
): void {
  for (const sc of loadedList) {
    const label = sc.space || sc.scope;
    for (const err of sc.errors) {
      errors.push(`[${err.space || err.scope}] ${err.filePath}: ${err.message}`);
    }
    if (sc.uncommittedFiles.length > 0) {
      warnings.push(
        `Uncommitted edits in ${label} root (${sc.uncommittedFiles.join(', ')}); compiled from committed HEAD only.`,
      );
    }
    const seenIds = new Set<string>();
    for (const entry of sc.entries) {
      // 10 FR-03 / CTI-035: entry identifiers may not start with "cat:"
      if (isCategoryId(entry.id)) {
        errors.push(
          `[${label}] ${entry.filePath}: entry identifier "${entry.id}" is reserved (cannot start with "cat:").`,
        );
      }
      const contentToScan = `${entry.summary}\n${(entry.aliases || []).join('\n')}\n${entry.body}`;
      const hygiene = scanHygiene(contentToScan);
      if (hygiene.length > 0) {
        errors.push(formatHygieneErrors(hygiene, `[${label}] ${entry.filePath}`));
      }
      if (entry.status === 'active') {
        if (seenIds.has(entry.id)) {
          errors.push(`Duplicate active entry ID "${entry.id}" within ${label} space.`);
        }
        seenIds.add(entry.id);
        if (entry.l0 !== 'none') {
          const rendered = renderEntryL0(entry);
          if (rendered.includes(BLOCK_START) || rendered.includes(BLOCK_END)) {
            errors.push(
              `Hygiene: [${label}] ${entry.filePath}: entry "${entry.id}" contains the faber-memory managed-block marker; remove it so the startup index can be written into instruction files.`,
            );
          }
        }
      }
    }
  }
}

function loadAndValidateSpaceTrees(
  spaces: SpaceConfig[],
  loadedList: LoadedScopeResult[],
  config: UserConfig,
  errors: string[],
  warnings: string[],
): (SummaryTree | undefined)[] {
  return spaces.map((space, idx) => {
    const loadedTree: LoadedSpaceTree = loadSpaceTreeFromHead(space, loadedList[idx].entries, config);
    if (!loadedTree.exists) return undefined;
    if (!loadedTree.valid) {
      const hygieneErrors =
        loadedTree.validation?.errors.filter((e) => e.code === 'hygiene') || [];
      if (hygieneErrors.length > 0) {
        for (const h of hygieneErrors) {
          errors.push(`[${space.name}] memory-tree.json: ${h.message}`);
        }
        return undefined;
      }
      if (loadedTree.unknownVersion) {
        warnings.push(
          `Space "${space.name}" tree ignored: ${loadedTree.errors.join('; ')}`,
        );
      } else {
        warnings.push(
          `Space "${space.name}" tree is invalid and ignored: ${loadedTree.errors.join('; ')}`,
        );
      }
      return undefined;
    }
    for (const w of loadedTree.warnings) {
      if (w.includes('over the leaf limit') || w.includes('limit')) {
        warnings.push(`Space "${space.name}" tree: ${w}`);
      }
    }
    return loadedTree.tree;
  });
}

export function compileProjectIndex(
  config: UserConfig,
  projectId: string,
  options: { budget?: number } = {},
): CompileResult {
  const budget = options.budget ?? config.tokenBudget;
  const configErrors = validateTreeConfig(config);
  if (configErrors.length > 0) {
    return {
      ok: false,
      estimatedTokens: 0,
      budget,
      errors: configErrors,
      warnings: [],
    };
  }
  const spaces: SpaceConfig[] = getProjectEnabledSpacesInSectionOrder(config, projectId);
  if (spaces.length === 0) {
    return {
      ok: true,
      output: '',
      estimatedTokens: 0,
      budget,
      errors: [],
      warnings: [],
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  const loadedList = spaces.map((s) => loadSpaceFromHead(s));
  validateLoadedSpaces(loadedList, errors, warnings);
  const spaceTrees = loadAndValidateSpaceTrees(spaces, loadedList, config, errors, warnings);

  const sections: SpaceIndexSection[] = spaces.map((s, idx) => ({
    name: s.name,
    label: getSpaceDisplayName(s),
    entries: loadedList[idx].entries,
    ...(spaceTrees[idx] ? { tree: spaceTrees[idx] } : {}),
  }));

  const limits = getTreeLimitsFromConfig(config);
  const rendered = renderSpacesIndex(sections, {
    budget,
    treeBudget: limits.treeBudget,
    title: '# Project Spaces (L0)',
    emptyText: '_No active entries in enabled spaces._',
    expand: isL0ExpandEnabled(config),
    guidanceScope: 'project',
  });

  if (rendered.pinnedOverflow) {
    const list = rendered.pinnedContributors
      .slice(0, 10)
      .map((c) => `  - ${c.id} (${c.space}): ~${c.tokens} tokens`)
      .join('\n');
    errors.push(
      `Compiled project index pinned entries exceed token budget (${rendered.pinnedTokens} > ${budget} estimated tokens) across spaces: ${rendered.overflowSpaces.join(', ')}. Largest pinned entries:\n${list}`,
    );
  } else {
    const outHygiene = scanHygiene(rendered.output);
    if (outHygiene.length > 0) {
      errors.push(formatHygieneErrors(outHygiene, 'compiled project index'));
    }
    for (const om of rendered.omittedBySpace) {
      warnings.push(
        `Project index: ${om.count} listed entr${om.count === 1 ? 'y' : 'ies'} in space "${om.name}" omitted to fit the ${budget}-token budget.`,
      );
    }
    for (const nf of rendered.nearlyFullSpaces) {
      warnings.push(
        `Space "${nf.name}" is nearly full (${nf.pct}% of the ${nf.budget}-token flat budget) with no tree. Run "faber-memory tree build ${nf.name}" or use the web UI tree page.`,
      );
    }
    warnings.push(...rendered.treeWarnings);
  }

  if (errors.length > 0) {
    return {
      ok: false,
      estimatedTokens: rendered.entryTokens,
      budget,
      errors,
      warnings,
    };
  }

  return {
    ok: true,
    output: rendered.output,
    estimatedTokens: rendered.entryTokens,
    budget,
    errors: [],
    warnings,
    expandedCount: rendered.expandedCount,
  };
}

/**
 * 04 FR-04: how an active entry reaches a new session: whole, as one line, left out because the
 * budget is full, through a category of a tree, with the project it is on in, or only by search.
 */
export type StartupLoad = 'full' | 'line' | 'left-out' | 'category' | 'project' | 'search';

export interface StartupState {
  output: string;
  entryTokens: number;
  budget: number;
  /** Null for an entry that is not active. */
  loadOf(entry: MemoryEntry): StartupLoad | null;
  loaded: number;
  leftOut: number;
}

/** What the startup index holds for the committed entries, with the rules of `compileGlobalL0`; writes nothing. */
export function getStartupState(config: UserConfig): StartupState {
  const spaces = getGlobalSpacesInSectionOrder(config);
  const loadedList = spaces.map((s) => loadSpaceFromHead(s));
  const trees = loadAndValidateSpaceTrees(spaces, loadedList, config, [], []);
  const rendered = renderSpacesIndex(
    spaces.map((s, i) => ({
      name: s.name,
      label: getSpaceDisplayName(s),
      entries: loadedList[i].entries,
      ...(trees[i] ? { tree: trees[i] } : {}),
    })),
    {
      budget: config.tokenBudget,
      treeBudget: getTreeLimitsFromConfig(config).treeBudget,
      expand: isL0ExpandEnabled(config),
      guidanceScope: 'global',
      hasProjectEnabledSpaces: projectFoldersWithEnabledSpaces(config).length > 0,
    },
  );
  const globalNames = new Set(spaces.map((s) => s.name));
  const loadOf = (entry: MemoryEntry): StartupLoad | null => {
    if (entry.status !== 'active') return null;
    if (entry.l0 === 'none') return 'search';
    if (entry.scope === 'project' || !entry.space || !globalNames.has(entry.space)) return 'project';
    if (rendered.fullEntryIdsBySpace.get(entry.space)?.has(entry.id)) return 'full';
    if (rendered.shownEntryIdsBySpace.get(entry.space)?.has(entry.id)) return 'line';
    return rendered.treeSpaces.includes(entry.space) ? 'category' : 'left-out';
  };
  const loads = loadedList.flatMap((l) => l.entries).map(loadOf);
  return {
    output: rendered.output,
    entryTokens: rendered.entryTokens,
    budget: config.tokenBudget,
    loadOf,
    loaded: loads.filter((l) => l === 'full' || l === 'line').length,
    leftOut: loads.filter((l) => l === 'left-out').length,
  };
}

export function compileGlobalL0(
  config: UserConfig,
  options: {
    homeDir?: string;
    checkOnly?: boolean;
    includeProjectCheck?: boolean;
    cwd?: string;
    standaloneRepoDir?: string;
    trigger?: CompileTrigger;
    /** 09 FR-06: rewrite stale inlined engine blocks after writing (default true). */
    refreshEngineBlocks?: boolean;
    /** User home holding the engine instruction files (defaults per resolveEngineUserHome). */
    userHome?: string;
  } = {},
): CompileResult {
  const homeDir = options.homeDir || getHomeDir();
  const errors: string[] = [];
  const warnings: string[] = [];

  // 10 FR-15: validate tree config before compiling
  const configErrors = validateTreeConfig(config);
  if (configErrors.length > 0) {
    return {
      ok: false,
      estimatedTokens: 0,
      budget: config.tokenBudget,
      errors: configErrors,
      warnings: [],
    };
  }

  // FR-16: migrate legacy personal/team roots before compiling (unless checkOnly)
  let wasMigrating = false;
  if (!options.checkOnly && !options.standaloneRepoDir) {
    const mig = ensureSpacesMigrated(config, homeDir);
    wasMigrating = mig.migrated || (!config.spacesMigrated && Boolean(config.spaces?.length));
  }

  const globalSpaces = getGlobalSpacesInSectionOrder(config);
  let loadedList: LoadedScopeResult[] = [];
  let sections: SpaceIndexSection[] = [];

  if (options.standaloneRepoDir) {
    const sc = loadScopeFromHead(options.standaloneRepoDir, 'team', '', 'team');
    loadedList = [sc];
    sections = [{ name: 'team', label: 'team', entries: sc.entries }];
  } else if (globalSpaces.length === 0 && options.checkOnly && options.cwd) {
    const sc = loadScopeFromHead(options.cwd, 'team', '', 'team');
    loadedList = [sc];
    sections = [{ name: 'team', label: 'team', entries: sc.entries }];
  } else {
    loadedList = globalSpaces.map((s) => loadSpaceFromHead(s));
    const spaceTrees = loadAndValidateSpaceTrees(globalSpaces, loadedList, config, errors, warnings);
    sections = globalSpaces.map((s, idx) => ({
      name: s.name,
      label: getSpaceDisplayName(s),
      entries: loadedList[idx].entries,
      ...(spaceTrees[idx] ? { tree: spaceTrees[idx] } : {}),
    }));
  }

  validateLoadedSpaces(loadedList, errors, warnings);

  // Optional project-level check (only in compile --check when inside a project repo)
  if (options.includeProjectCheck) {
    const projRes = resolveProjectRoot(undefined, options.cwd || process.cwd());
    if (projRes.source !== 'none' && projRes.projectRoot && projRes.memoryDir) {
      const projScope = loadScopeFromHead(
        projRes.projectRoot,
        'project',
        PROJECT_MEMORY_REL_DIR,
      );
      const globalIdsBySpace = new Map<string, string>();
      for (const sc of loadedList) {
        const label = sc.space || sc.scope;
        for (const e of sc.entries) {
          if (e.status === 'active' && !globalIdsBySpace.has(e.id)) {
            globalIdsBySpace.set(e.id, label);
          }
        }
      }
      for (const err of projScope.errors) {
        errors.push(`[project] ${err.filePath}: ${err.message}`);
      }
      for (const entry of projScope.entries) {
        const hygiene = scanHygiene(`${entry.summary}\n${entry.body}`);
        if (hygiene.length > 0) {
          errors.push(formatHygieneErrors(hygiene, `[project] ${entry.filePath}`));
        }
        if (entry.status === 'active' && globalIdsBySpace.has(entry.id)) {
          errors.push(
            `Duplicate active entry ID "${entry.id}" across scopes "project" and "${globalIdsBySpace.get(entry.id)}".`,
          );
        }
      }
    }
  }

  const limits = getTreeLimitsFromConfig(config);
  const rendered = renderSpacesIndex(sections, {
    budget: config.tokenBudget,
    treeBudget: limits.treeBudget,
    expand: isL0ExpandEnabled(config),
    guidanceScope: 'global',
    hasProjectEnabledSpaces: projectFoldersWithEnabledSpaces(config).length > 0,
  });
  if (rendered.pinnedOverflow) {
    const list = rendered.pinnedContributors
      .slice(0, 10)
      .map((c) => `  - ${c.id} (${c.space}): ~${c.tokens} tokens`)
      .join('\n');
    errors.push(
      `Compiled L0 exceeds token budget (${rendered.pinnedTokens} > ${config.tokenBudget} estimated tokens) across spaces: ${rendered.overflowSpaces.join(', ')}. Largest entries:\n${list}`,
    );
  } else {
    const outHygiene = scanHygiene(rendered.output);
    if (outHygiene.length > 0) {
      errors.push(formatHygieneErrors(outHygiene, 'compiled MEMORY.md'));
    }
    for (const om of rendered.omittedBySpace) {
      warnings.push(
        `Global index: ${om.count} listed entr${om.count === 1 ? 'y' : 'ies'} in space "${om.name}" omitted to fit the ${config.tokenBudget}-token budget.`,
      );
    }
    for (const nf of rendered.nearlyFullSpaces) {
      warnings.push(
        `Space "${nf.name}" is nearly full (${nf.pct}% of the ${nf.budget}-token flat budget) with no tree. Run "faber-memory tree build ${nf.name}" or use the web UI tree page.`,
      );
    }
    warnings.push(...rendered.treeWarnings);
  }

  if (errors.length > 0) {
    return {
      ok: false,
      estimatedTokens: rendered.entryTokens,
      budget: config.tokenBudget,
      errors,
      warnings,
    };
  }

  const output = rendered.output;
  const tokens = rendered.entryTokens;
  const outputPath = getCompiledL0Path(homeDir);
  let engineWarnings: string[] = [];
  let migrationNote: string | undefined;

  if (options.checkOnly && !options.standaloneRepoDir && fs.existsSync(outputPath)) {
    const existing = fs.readFileSync(outputPath, 'utf8');
    if (
      existing !== output &&
      (rendered.treeSpaces.length > 0 || existing.includes('### Categories'))
    ) {
      return {
        ok: false,
        estimatedTokens: tokens,
        budget: config.tokenBudget,
        outputPath,
        errors: [
          `Compiled index is out of date (${outputPath}); run "faber-memory compile" to update it.`,
        ],
        warnings,
      };
    }
  }

  if (!options.checkOnly) {
    let initial = false;
    let changed = false;
    const newHash = crypto.createHash('sha256').update(output, 'utf8').digest('hex');

    withStateLock(() => {
      const stateDir = getStateDir(homeDir);
      fs.mkdirSync(stateDir, { recursive: true });
      if (fs.existsSync(outputPath)) {
        const priorBytes = fs.readFileSync(outputPath);
        const priorHash = crypto.createHash('sha256').update(priorBytes).digest('hex');
        initial = false;
        changed = priorHash !== newHash;
      } else {
        initial = true;
        changed = false;
      }
      const tmpPath = path.join(
        stateDir,
        `MEMORY.md.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`,
      );
      fs.writeFileSync(tmpPath, output, 'utf8');
      fs.renameSync(tmpPath, outputPath);
    }, homeDir);

    const activeGlobalEntries = loadedList.flatMap((sc) =>
      sc.entries.filter((e) => e.status === 'active'),
    );

    if (options.refreshEngineBlocks !== false) {
      // 14 FR-01: prune deleted or reassigned folders first, so the Codex block lists only live ones.
      const projRefreshed = refreshAllRememberedProjectIndexes(config, {
        homeDir,
        userHome: options.userHome,
      });
      const userHome = resolveEngineUserHome(homeDir, options.userHome);
      if (userHome) {
        const refreshed = refreshInlineIndexBlocks(outputPath, output, { homeDir, userHome, config });
        engineWarnings = refreshed.warnings;
        warnings.push(...refreshed.warnings);
      }
      warnings.push(...projRefreshed.warnings);
    }

    if (wasMigrating) {
      const note = completeSpacesMigration(config, homeDir);
      if (note) migrationNote = note;
    }

    appendMetric(
      {
        type: 'compile',
        ts: new Date().toISOString(),
        trigger: options.trigger || 'cli',
        initial,
        changed,
        l0_sha256: newHash,
        l0_tokens: tokens,
        corpus_tokens: estimateCorpusTokens(activeGlobalEntries),
        active_entries: activeGlobalEntries.length,
      },
      homeDir,
    );
  }

  return {
    ok: true,
    output,
    estimatedTokens: tokens,
    budget: config.tokenBudget,
    outputPath,
    errors: [],
    warnings,
    engineWarnings,
    treeSpaces: rendered.treeSpaces,
    hasClosingLine: rendered.hasClosingLine,
    shownEntryIdsBySpace: rendered.shownEntryIdsBySpace,
    expandedCount: rendered.expandedCount,
    ...(migrationNote ? { migrationNote } : {}),
  };
}
