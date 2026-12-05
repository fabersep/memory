import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getCompiledL0Path, getHomeDir, getStateDir, withStateLock } from './config.js';
import { refreshInlineIndexBlocks, resolveEngineUserHome } from './engine-blocks.js';
import { BLOCK_END, BLOCK_START } from './engines.js';
import { formatHygieneErrors, scanHygiene } from './hygiene.js';
import { appendMetric, CompileTrigger } from './metrics.js';
import { refreshAllRememberedProjectIndexes } from './project-index.js';
import {
  completeSpacesMigration,
  ensureSpacesMigrated,
  getGlobalSpacesInSectionOrder,
  getProjectEnabledSpacesInSectionOrder,
  getSpaceDisplayName,
} from './spaces.js';
import {
  loadScopeFromHead,
  loadSpaceFromHead,
  LoadedScopeResult,
  PROJECT_MEMORY_REL_DIR,
  resolveProjectRoot,
} from './store.js';
import {
  COMPILER_VERSION,
  DEFAULT_TOKEN_BUDGET,
  MemoryEntry,
  SpaceConfig,
  UserConfig,
} from './types.js';

export const PRECEDENCE_LINE =
  '> Precedence: project rules > enabled/everywhere spaces > Personal (default). If two non-default spaces disagree, ask the user.';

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
}

export interface RenderedIndex {
  output: string;
  entryTokens: number;
  pinnedTokens: number;
  pinnedOverflow: boolean;
  overflowSpaces: string[];
  omittedBySpace: { name: string; count: number }[];
  pinnedContributors: { id: string; space: string; tokens: number }[];
}

export function renderSpacesIndex(
  sections: SpaceIndexSection[],
  options: {
    budget?: number;
    title?: string;
    emptyText?: string;
  } = {},
): RenderedIndex {
  const budget = options.budget ?? DEFAULT_TOKEN_BUDGET;
  const title = options.title || '# Memory (L0)';
  const emptyText = options.emptyText || '_No active L0 memory entries._';

  const prepared = sections.map((sec) => {
    const active = sec.entries
      .filter((e) => e.status === 'active' && e.l0 !== 'none')
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const pinned = active.filter(isPinned);
    const listed = active.filter((e) => !isPinned(e));
    const pinnedItems = pinned.map((e) => {
      const text = renderEntryL0(e);
      return { entry: e, text, tokens: estimateTokens(text) };
    });
    const listedItems = listed.map((e) => {
      const text = renderEntryL0(e);
      return { entry: e, text, tokens: estimateTokens(text) };
    });
    return {
      name: sec.name,
      label: sec.label,
      pinnedItems,
      listedItems,
      pinnedTokens: pinnedItems.reduce((sum, x) => sum + x.tokens, 0),
      listedNeed: listedItems.reduce((sum, x) => sum + x.tokens, 0),
    };
  });

  const pinnedTokens = prepared.reduce((sum, s) => sum + s.pinnedTokens, 0);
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
    };
  }

  const remainingForListed = budget - pinnedTokens;
  const shares = allocateFlatBudgets(
    prepared.map((s) => s.listedNeed),
    remainingForListed,
  );

  const blocks: string[] = [
    `<!-- generated by @fabersep/memory v${COMPILER_VERSION} — do not edit manually -->`,
    title,
    PRECEDENCE_LINE,
  ];

  const omittedBySpace: { name: string; count: number }[] = [];
  let totalListedTokens = 0;
  let anySectionRendered = false;

  for (let i = 0; i < prepared.length; i++) {
    const sec = prepared[i];
    const share = shares[i];
    let usedListed = 0;
    const keptListed: typeof sec.listedItems = [];
    for (const item of sec.listedItems) {
      if (usedListed + item.tokens <= share) {
        keptListed.push(item);
        usedListed += item.tokens;
      }
    }
    const omitted = sec.listedItems.length - keptListed.length;
    if (omitted > 0) {
      omittedBySpace.push({ name: sec.name, count: omitted });
    }
    totalListedTokens += usedListed;

    // Combine pinned + kept listed sorted by ID (deterministic order)
    const keptAll = [...sec.pinnedItems, ...keptListed].sort((a, b) =>
      a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0,
    );
    if (keptAll.length > 0) {
      anySectionRendered = true;
      blocks.push(`## ${sec.label}\n\n${keptAll.map((x) => x.text).join('\n')}`);
    }
  }

  if (!anySectionRendered) {
    blocks.push(emptyText);
  }

  if (omittedBySpace.length > 0) {
    blocks.push(CLOSING_LINE);
  }

  return {
    output: blocks.join('\n\n') + '\n',
    entryTokens: pinnedTokens + totalListedTokens,
    pinnedTokens,
    pinnedOverflow: false,
    overflowSpaces: [],
    omittedBySpace,
    pinnedContributors,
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

export function compileProjectIndex(
  config: UserConfig,
  projectId: string,
  options: { budget?: number } = {},
): CompileResult {
  const budget = options.budget ?? config.tokenBudget;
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

  const sections: SpaceIndexSection[] = spaces.map((s, idx) => ({
    name: s.name,
    label: getSpaceDisplayName(s),
    entries: loadedList[idx].entries,
  }));

  const rendered = renderSpacesIndex(sections, {
    budget,
    title: '# Project Spaces (L0)',
    emptyText: '_No active entries in enabled spaces._',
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
    sections = globalSpaces.map((s, idx) => ({
      name: s.name,
      label: getSpaceDisplayName(s),
      entries: loadedList[idx].entries,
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

  const rendered = renderSpacesIndex(sections, { budget: config.tokenBudget });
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
      const userHome = resolveEngineUserHome(homeDir, options.userHome);
      if (userHome) {
        const refreshed = refreshInlineIndexBlocks(outputPath, output, { homeDir, userHome, config });
        engineWarnings = refreshed.warnings;
        warnings.push(...refreshed.warnings);
      }
      const projRefreshed = refreshAllRememberedProjectIndexes(config, {
        homeDir,
        userHome: options.userHome,
      });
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
    ...(migrationNote ? { migrationNote } : {}),
  };
}
