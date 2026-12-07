import {
  BuildTreeOptions,
  BuildTreeResult,
  CategoryNode,
  compareTreeItems,
  defaultItemLineRenderer,
  defaultTokenEstimator,
  HygieneChecker,
  ItemLineRenderer,
  ModelClient,
  resolveLimits,
  slugifyCategory,
  SUMMARY_TREE_FORMAT_VERSION,
  SummaryTree,
  TokenEstimator,
  TreeCostPlan,
  TreeItem,
  TreeLimits,
  UpdateTreeOptions,
  UpdateTreeResult,
} from './types.js';
import { formatCategoryLine } from './render.js';
import {
  computeBranchFingerprint,
  computeLeafFingerprint,
  findStaleCategories,
  getCategoryDepth,
  getChildrenMap,
  normalizeMemberships,
  refreshFingerprints,
  validateTree,
} from './validate.js';

interface RawGroup {
  slug?: string;
  title: string;
  description: string;
  members: string[];
}

interface RawMergeGroup {
  slug?: string;
  title: string;
  description: string;
  groups: string[];
}

interface RawParentGroup {
  slug?: string;
  title: string;
  description: string;
  children: string[];
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('Model answer is not valid JSON.');
  }
}

function allocateUniqueSlug(desired: string, used: Set<string>, maxLen: number): string {
  const base = slugifyCategory(desired, maxLen);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  for (let i = 2; i < 10000; i++) {
    const suffix = `-${i}`;
    const candidate = `${base.slice(0, maxLen - suffix.length)}${suffix}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  throw new Error(`Could not allocate unique slug for "${desired}".`);
}

function checkTextHygiene(
  text: string,
  label: string,
  checkHygiene?: HygieneChecker,
): string[] {
  if (!checkHygiene) return [];
  const findings = checkHygiene(text);
  return findings.map(
    (f) => `${label}: hygiene problem (${f.message}${f.redactedSnippet ? `: ${f.redactedSnippet}` : ''})`,
  );
}

interface CallTracker {
  callsMade: number;
  inputTokens: number;
  enforceCap: boolean;
  inputCap: number;
  capExceeded: boolean;
}

type CallOutcome = { ok: true; raw: string } | { ok: false; errors: string[]; inputCapExceeded?: boolean };

/** One model call: outgoing hygiene check, input cap, call accounting, per-call timeout. */
async function callOnce(
  client: ModelClient,
  prompt: string,
  tracker: CallTracker,
  estimate: TokenEstimator,
  options: { timeoutMs?: number; signal?: AbortSignal; checkHygiene?: HygieneChecker },
): Promise<CallOutcome> {
  if (options.checkHygiene) {
    const promptFindings = options.checkHygiene(prompt);
    if (promptFindings.length > 0) {
      return {
        ok: false,
        errors: promptFindings.map(
          (f) => `Outgoing prompt failed hygiene: ${f.message}${f.redactedSnippet ? ` (${f.redactedSnippet})` : ''}`,
        ),
      };
    }
  }
  const callTokens = estimate(prompt);
  if (tracker.enforceCap && tracker.inputTokens + callTokens > tracker.inputCap) {
    tracker.capExceeded = true;
    return {
      ok: false,
      inputCapExceeded: true,
      errors: [`Input cap exceeded (${tracker.inputTokens + callTokens} > ${tracker.inputCap} estimated tokens).`],
    };
  }

  tracker.inputTokens += callTokens;
  tracker.callsMade++;

  try {
    return { ok: true, raw: await client.call(prompt, { timeoutMs: options.timeoutMs, signal: options.signal }) };
  } catch (err: unknown) {
    return { ok: false, errors: [err instanceof Error ? err.message : String(err)] };
  }
}

function retryPrompt(basePrompt: string, errors: string[]): string {
  return `${basePrompt}\n\nYour previous answer had these problems — fix every one and reply with valid JSON only:\n${errors.map((e) => `- ${e}`).join('\n')}`;
}

async function callWithRetry<T>(
  client: ModelClient,
  basePrompt: string,
  parseAndValidate: (raw: string) => { ok: true; value: T } | { ok: false; errors: string[] },
  tracker: CallTracker,
  estimate: TokenEstimator,
  options: { timeoutMs?: number; signal?: AbortSignal; checkHygiene?: HygieneChecker },
): Promise<{ ok: true; value: T } | { ok: false; errors: string[]; inputCapExceeded?: boolean }> {
  let prompt = basePrompt;
  let lastErrors: string[] = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    const called = await callOnce(client, prompt, tracker, estimate, options);
    if (!called.ok) return called;
    const checked = parseAndValidate(called.raw);
    if (checked.ok) {
      return checked;
    }
    lastErrors = checked.errors;
    if (attempt === 0) {
      prompt = retryPrompt(basePrompt, lastErrors);
    }
  }

  return { ok: false, errors: lastErrors };
}

/**
 * FR-14 / CTI-164: Summarise a longer text into a single one-line summary.
 */
export async function summariseText(
  client: ModelClient,
  text: string,
  options: {
    maxLength?: number;
    estimateTokens?: TokenEstimator;
    checkHygiene?: HygieneChecker;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<{ ok: boolean; summary?: string; errors: string[] }> {
  const maxLength = options.maxLength ?? 160;
  const estimate = options.estimateTokens || defaultTokenEstimator;
  const tracker: CallTracker = {
    callsMade: 0,
    inputTokens: 0,
    enforceCap: false,
    inputCap: Number.MAX_SAFE_INTEGER,
    capExceeded: false,
  };
  const prompt = [
    `TASK: SUMMARISE_TEXT`,
    `Summarise the text below into one concise single-line summary (at most ${maxLength} characters).`,
    `Reply with JSON only: {"summary": "..."}`,
    ``,
    text,
  ].join('\n');

  const res = await callWithRetry(
    client,
    prompt,
    (raw) => {
      try {
        const obj = extractJsonObject(raw) as Record<string, unknown>;
        const summary = typeof obj.summary === 'string' ? obj.summary.replace(/\s+/g, ' ').trim() : '';
        const errs: string[] = [];
        if (!summary) errs.push('summary must be a non-empty string');
        if (summary.length > maxLength) errs.push(`summary exceeds ${maxLength} characters`);
        errs.push(...checkTextHygiene(summary, 'summary', options.checkHygiene));
        return errs.length > 0 ? { ok: false, errors: errs } : { ok: true, value: summary };
      } catch (e) {
        return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
      }
    },
    tracker,
    estimate,
    options,
  );
  return res.ok ? { ok: true, summary: res.value, errors: [] } : { ok: false, errors: res.errors };
}

/**
 * FR-14 / CTI-164: Summarise a set of summaries into a category title and description.
 */
export async function summariseGroup(
  client: ModelClient,
  summaries: string[],
  options: {
    limits?: Partial<TreeLimits>;
    estimateTokens?: TokenEstimator;
    checkHygiene?: HygieneChecker;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<{ ok: boolean; title?: string; description?: string; errors: string[] }> {
  const limits = resolveLimits(options.limits);
  const estimate = options.estimateTokens || defaultTokenEstimator;
  const tracker: CallTracker = {
    callsMade: 0,
    inputTokens: 0,
    enforceCap: false,
    inputCap: Number.MAX_SAFE_INTEGER,
    capExceeded: false,
  };
  const prompt = [
    `TASK: SUMMARISE_GROUP`,
    `Write a short category title (at most ${limits.maxTitleLength} characters) and a one- or two-sentence description (at most ${limits.maxDescriptionLength} characters) saying what is inside and when to look.`,
    `Reply with JSON only: {"title": "...", "description": "..."}`,
    ``,
    ...summaries.map((s) => `- ${s}`),
  ].join('\n');

  const res = await callWithRetry(
    client,
    prompt,
    (raw) => {
      try {
        const obj = extractJsonObject(raw) as Record<string, unknown>;
        const title = typeof obj.title === 'string' ? obj.title.replace(/\s+/g, ' ').trim() : '';
        const description =
          typeof obj.description === 'string' ? obj.description.replace(/\s+/g, ' ').trim() : '';
        const errs: string[] = [];
        if (!title) errs.push('title must be non-empty');
        if (title.length > limits.maxTitleLength) errs.push(`title exceeds ${limits.maxTitleLength} chars`);
        if (!description) errs.push('description must be non-empty');
        if (description.length > limits.maxDescriptionLength) {
          errs.push(`description exceeds ${limits.maxDescriptionLength} chars`);
        }
        errs.push(...checkTextHygiene(`${title}\n${description}`, 'group', options.checkHygiene));
        return errs.length > 0
          ? { ok: false, errors: errs }
          : { ok: true, value: { title, description } };
      } catch (e) {
        return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
      }
    },
    tracker,
    estimate,
    options,
  );
  return res.ok
    ? { ok: true, title: res.value.title, description: res.value.description, errors: [] }
    : { ok: false, errors: res.errors };
}

/** 12 FR-05: how the build cost plan labels its call count. */
export const BUILD_CALLS_BASELINE_NOTE =
  'baseline estimate (grouping batches plus one merge); repair, retry, extra merge rounds, or leaf-split passes may add calls';

function batchItems(
  items: TreeItem[],
  renderLine: ItemLineRenderer,
  estimate: TokenEstimator,
  batchBudget: number,
  maxBatchItems: number,
): TreeItem[][] {
  const sorted = [...items].sort(compareTreeItems);
  const batches: TreeItem[][] = [];
  let current: TreeItem[] = [];
  let currentTokens = 0;

  for (const item of sorted) {
    const lineTokens = estimate(renderLine(item));
    // 12 FR-05: a batch closes at the token budget or at the item cap, whichever comes first.
    if (current.length > 0 && (currentTokens + lineTokens > batchBudget || current.length >= maxBatchItems)) {
      batches.push(current);
      current = [item];
      currentTokens = lineTokens;
    } else {
      current.push(item);
      currentTokens += lineTokens;
    }
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export function planBuildCost(
  items: TreeItem[],
  options: {
    limits?: Partial<TreeLimits>;
    renderItemLine?: ItemLineRenderer;
    estimateTokens?: TokenEstimator;
  } = {},
): TreeCostPlan {
  const limits = resolveLimits(options.limits);
  const renderLine = options.renderItemLine || defaultItemLineRenderer;
  const estimate = options.estimateTokens || defaultTokenEstimator;
  const sorted = [...items].sort(compareTreeItems);
  const inputTokens = sorted.reduce((sum, it) => sum + estimate(renderLine(it)), 0);
  const batches = batchItems(sorted, renderLine, estimate, limits.batchBudget, limits.maxBatchItems);
  const plannedCalls = Math.max(1, batches.length + (batches.length > 1 ? 1 : 0));
  return {
    inputTokens,
    plannedCalls,
    baselineNote: BUILD_CALLS_BASELINE_NOTE,
    exceedsCap: inputTokens > limits.inputCap,
    cap: limits.inputCap,
  };
}

export function planUpdateCost(
  tree: SummaryTree,
  items: TreeItem[],
  unplacedIds: string[],
  staleSlugs: string[],
  options: {
    limits?: Partial<TreeLimits>;
    renderItemLine?: ItemLineRenderer;
    estimateTokens?: TokenEstimator;
  } = {},
): TreeCostPlan {
  const limits = resolveLimits(options.limits);
  const renderLine = options.renderItemLine || defaultItemLineRenderer;
  const estimate = options.estimateTokens || defaultTokenEstimator;
  const itemsById = new Map(items.map((it) => [it.id, it]));
  const unplacedTokens = unplacedIds.reduce((sum, id) => {
    const it = itemsById.get(id);
    return sum + (it ? estimate(renderLine(it)) : 0);
  }, 0);
  const treeLinesTokens = tree.categories.reduce(
    (sum, c) => sum + estimate(`${c.slug} ${c.title}: ${c.description}`),
    0,
  );
  const staleTokens = staleSlugs.length * 150;
  const inputTokens = (unplacedIds.length > 0 ? unplacedTokens + treeLinesTokens : 0) + staleTokens;
  const bySlug = new Map(tree.categories.map((c) => [c.slug, c]));
  let maxDepth = 1;
  for (const c of tree.categories) {
    const { depth } = getCategoryDepth(c.slug, bySlug);
    if (depth > maxDepth) maxDepth = depth;
  }
  const plannedCalls = (unplacedIds.length > 0 ? maxDepth : 0) + staleSlugs.length;
  return {
    inputTokens,
    plannedCalls,
    exceedsCap: inputTokens > limits.inputCap,
    cap: limits.inputCap,
  };
}

interface LeafGroupsParse {
  groups: RawGroup[];
  /** Structural, hygiene and membership-cap problems (everything except omitted items). */
  errors: string[];
  /** Expected items the answer left out, in expected order. */
  omitted: string[];
}

function validateLeafGroupsAnswer(
  raw: string,
  expectedIds: Set<string>,
  limits: TreeLimits,
  checkHygiene?: HygieneChecker,
): { ok: true; value: RawGroup[] } | { ok: false; errors: string[] } {
  const parsed = parseLeafGroupsAnswer(raw, expectedIds, limits, checkHygiene);
  const errors = [
    ...parsed.errors,
    ...parsed.omitted.map(
      (id) => `Item "${id}" was left unplaced (must appear in 1 to ${limits.maxMembership} groups).`,
    ),
  ];
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: parsed.groups };
}

/** 12 FR-06: parse a grouping answer, keeping omitted items apart from other problems. */
function parseLeafGroupsAnswer(
  raw: string,
  expectedIds: Set<string>,
  limits: TreeLimits,
  checkHygiene?: HygieneChecker,
  options: { ignoreMinorUnknowns?: boolean } = {},
): LeafGroupsParse {
  let obj: Record<string, unknown>;
  try {
    obj = extractJsonObject(raw) as Record<string, unknown>;
  } catch (e) {
    return { groups: [], errors: [e instanceof Error ? e.message : String(e)], omitted: [] };
  }
  if (!obj || !Array.isArray(obj.groups) || obj.groups.length === 0) {
    return { groups: [], errors: ['Response must contain a non-empty "groups" array.'], omitted: [] };
  }

  const errors: string[] = [];
  const counts = new Map<string, number>();
  const groups: RawGroup[] = [];
  const unknownErrors: string[] = [];

  for (let i = 0; i < obj.groups.length; i++) {
    const g = obj.groups[i] as Record<string, unknown>;
    if (!g || typeof g !== 'object') {
      errors.push(`groups[${i}] must be an object.`);
      continue;
    }
    const title = typeof g.title === 'string' ? g.title.replace(/\s+/g, ' ').trim() : '';
    const description =
      typeof g.description === 'string' ? g.description.replace(/\s+/g, ' ').trim() : '';
    if (!title) errors.push(`groups[${i}] is missing a title.`);
    else if (title.length > limits.maxTitleLength) {
      errors.push(`groups[${i}] title "${title}" exceeds ${limits.maxTitleLength} characters.`);
    }
    if (!description) errors.push(`groups[${i}] is missing a description.`);
    else if (description.length > limits.maxDescriptionLength) {
      errors.push(`groups[${i}] description exceeds ${limits.maxDescriptionLength} characters.`);
    }
    errors.push(...checkTextHygiene(`${title}\n${description}`, `groups[${i}]`, checkHygiene));

    if (!Array.isArray(g.members) || g.members.length === 0) {
      errors.push(`groups[${i}] (${title || 'untitled'}) must have a non-empty members array.`);
      continue;
    }
    const members: string[] = [];
    const seenInGroup = new Set<string>();
    for (const rawId of g.members) {
      const id = String(rawId);
      if (!expectedIds.has(id)) {
        unknownErrors.push(`Unknown member identifier "${id}" in group "${title || i}".`);
        continue;
      }
      if (seenInGroup.has(id)) continue;
      seenInGroup.add(id);
      members.push(id);
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    if (members.length === 0) {
      errors.push(`groups[${i}] (${title || 'untitled'}) has no valid members from the input list.`);
      continue;
    }
    groups.push({
      slug: typeof g.slug === 'string' ? g.slug : undefined,
      title,
      description,
      members,
    });
  }

  const ignoreUnknowns =
    options.ignoreMinorUnknowns &&
    unknownErrors.length > 0 &&
    unknownErrors.length * REPAIRABLE_OMISSION_DIVISOR <= expectedIds.size;
  if (!ignoreUnknowns) {
    errors.push(...unknownErrors);
  }

  const omitted: string[] = [];
  for (const id of expectedIds) {
    const c = counts.get(id) || 0;
    if (c === 0) {
      omitted.push(id);
    } else if (c > limits.maxMembership) {
      errors.push(`Item "${id}" appears in ${c} groups (maximum is ${limits.maxMembership}).`);
    }
  }

  return { groups, errors, omitted };
}

function validatePartitionAnswer(
  raw: string,
  expectedGroupIds: Set<string>,
  arrayKey: 'groups' | 'categories',
  memberKey: 'groups' | 'children',
  limits: TreeLimits,
  checkHygiene?: HygieneChecker,
): { ok: true; value: { slug?: string; title: string; description: string; refs: string[] }[] } | { ok: false; errors: string[] } {
  let obj: Record<string, unknown>;
  try {
    obj = extractJsonObject(raw) as Record<string, unknown>;
  } catch (e) {
    return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
  }
  const rawList = obj?.[arrayKey] ?? obj?.groups ?? obj?.categories;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return { ok: false, errors: [`Response must contain a non-empty "${arrayKey}" array.`] };
  }

  const errors: string[] = [];
  const counts = new Map<string, number>();
  const out: { slug?: string; title: string; description: string; refs: string[] }[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const g = rawList[i] as Record<string, unknown>;
    if (!g || typeof g !== 'object') {
      errors.push(`${arrayKey}[${i}] must be an object.`);
      continue;
    }
    const title = typeof g.title === 'string' ? g.title.replace(/\s+/g, ' ').trim() : '';
    const description =
      typeof g.description === 'string' ? g.description.replace(/\s+/g, ' ').trim() : '';
    if (!title) errors.push(`${arrayKey}[${i}] is missing a title.`);
    else if (title.length > limits.maxTitleLength) {
      errors.push(`${arrayKey}[${i}] title exceeds ${limits.maxTitleLength} characters.`);
    }
    if (!description) errors.push(`${arrayKey}[${i}] is missing a description.`);
    else if (description.length > limits.maxDescriptionLength) {
      errors.push(`${arrayKey}[${i}] description exceeds ${limits.maxDescriptionLength} characters.`);
    }
    errors.push(...checkTextHygiene(`${title}\n${description}`, `${arrayKey}[${i}]`, checkHygiene));

    const refsRaw = g[memberKey] ?? g.groups ?? g.children ?? g.members;
    if (!Array.isArray(refsRaw) || refsRaw.length === 0) {
      errors.push(`${arrayKey}[${i}] (${title || 'untitled'}) must have a non-empty "${memberKey}" array.`);
      continue;
    }
    const refs: string[] = [];
    for (const r of refsRaw) {
      const id = String(r);
      if (!expectedGroupIds.has(id)) {
        errors.push(`Unknown group identifier "${id}" in "${title || i}".`);
        continue;
      }
      refs.push(id);
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    out.push({
      slug: typeof g.slug === 'string' ? g.slug : undefined,
      title,
      description,
      refs,
    });
  }

  for (const id of expectedGroupIds) {
    const c = counts.get(id) || 0;
    if (c === 0) {
      errors.push(`Group "${id}" was omitted from the partition.`);
    } else if (c > 1) {
      errors.push(`Group "${id}" was duplicated across ${c} merged groups (must be a strict partition).`);
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: out };
}

function leafTokensOf(
  members: string[],
  itemsById: Map<string, TreeItem>,
  renderLine: ItemLineRenderer,
  estimate: TokenEstimator,
): number {
  let total = 0;
  for (const id of members) {
    const it = itemsById.get(id);
    if (it) total += estimate(renderLine(it));
  }
  return total;
}

function branchViewTokensOf(
  children: CategoryNode[],
  childrenMap: Map<string, CategoryNode[]>,
  idPrefix: string,
  estimate: TokenEstimator,
): number {
  const lines = children.map((c) =>
    formatCategoryLine(c, childrenMap.get(c.slug) || [], idPrefix, true),
  );
  return lines.length > 0 ? estimate(lines.join('\n')) : 0;
}

/** 12 FR-06: the protected fallback leaf for items the model left unplaced. */
export const FALLBACK_LEAF_SLUG = 'uncategorized';
const FALLBACK_LEAF_TITLE = 'Uncategorized';
const FALLBACK_LEAF_DESCRIPTION =
  'Items the model did not place during the build; review them and move each into a fitting category.';
/** 12 FR-06: a valid draft may omit up to 1/5 of its batch (repaired), and up to 1/10 may stay unplaced. */
const REPAIRABLE_OMISSION_DIVISOR = 5;
const FALLBACK_OMISSION_DIVISOR = 10;

type BatchGrouping =
  | { ok: true; groups: RawGroup[]; fallbackIds: string[] }
  | { ok: false; errors: string[] };

/**
 * 12 FR-06: group one batch. A structurally invalid answer, or one that omits more than 20% of
 * the batch, gets the standard retry once. A valid draft that omits some items keeps its groups and
 * gets one targeted repair call for the omitted items only; what is still omitted after that goes
 * to the fallback leaf when it is at most 10% of the batch, otherwise the batch fails.
 */
async function groupBatch(
  batch: TreeItem[],
  index: number,
  total: number,
  client: ModelClient,
  tracker: CallTracker,
  renderLine: ItemLineRenderer,
  estimate: TokenEstimator,
  limits: TreeLimits,
  options: BuildTreeOptions,
): Promise<BatchGrouping> {
  const expectedIds = new Set(batch.map((it) => it.id));
  const size = batch.length;
  const batchTokens = batch.reduce((sum, it) => sum + estimate(renderLine(it)), 0);
  const minLeafBudget = Math.floor(limits.leafBudget / 4);
  const sizeGuidance: string[] = [];
  if (batchTokens > minLeafBudget) {
    const targetMinGroups = Math.max(1, Math.ceil(batchTokens / limits.leafBudget));
    const targetMaxGroups = Math.max(targetMinGroups, Math.floor(batchTokens / minLeafBudget));
    sizeGuidance.push(
      `- Aim for ${targetMinGroups} to ${targetMaxGroups} broader groups (roughly ${minLeafBudget} to ${limits.leafBudget} tokens each) instead of many tiny groups.`,
    );
  }
  const basePrompt = [
    `TASK: GROUP_BATCH (${index + 1}/${total})`,
    `Group these items into coherent leaf categories.`,
    `Rules:`,
    `- Every item must appear in 1 group by default, and at most ${limits.maxMembership} groups if it genuinely spans subjects.`,
    ...sizeGuidance,
    `- Each title at most ${limits.maxTitleLength} chars; each description at most ${limits.maxDescriptionLength} chars saying what is inside and when to look.`,
    `- Reply with JSON only: {"groups": [{"title": "...", "description": "...", "members": ["id1", ...]}]}`,
    ``,
    batch.map((it) => renderLine(it)).join('\n'),
  ].join('\n');
  const usable = (p: LeafGroupsParse) =>
    p.errors.length === 0 && p.omitted.length * REPAIRABLE_OMISSION_DIVISOR <= size;

  let prompt = basePrompt;
  let draft: LeafGroupsParse | undefined;
  for (let attempt = 0; attempt < 2 && !draft; attempt++) {
    const called = await callOnce(client, prompt, tracker, estimate, options);
    if (!called.ok) return called;
    const parsed = parseLeafGroupsAnswer(called.raw, expectedIds, limits, options.checkHygiene);
    if (usable(parsed)) {
      draft = parsed;
      break;
    }
    const problems = [
      ...parsed.errors,
      ...parsed.omitted.map(
        (id) => `Item "${id}" was left unplaced (must appear in 1 to ${limits.maxMembership} groups).`,
      ),
    ];
    if (attempt === 1) {
      // 12 FR-06: a clean failure names how many items the batch still leaves out.
      const count = parsed.omitted.length > 0
        ? [`${parsed.omitted.length} of ${size} items in this batch are unplaced after the retry.`]
        : [];
      return { ok: false, errors: [...count, ...problems] };
    }
    prompt = retryPrompt(basePrompt, problems);
  }
  if (!draft) return { ok: false, errors: ['Batch grouping produced no usable answer.'] };
  if (draft.omitted.length === 0) return { ok: true, groups: draft.groups, fallbackIds: [] };

  const repaired = await repairOmittedItems(draft, batch, client, tracker, renderLine, estimate, limits, options);
  if (!repaired.ok) return repaired;
  const remaining = repaired.omitted;
  if (remaining.length * FALLBACK_OMISSION_DIVISOR > size) {
    return {
      ok: false,
      errors: [
        `${remaining.length} of ${size} items in this batch are still unplaced after a targeted repair (more than 10%): ${remaining.join(', ')}.`,
      ],
    };
  }
  return { ok: true, groups: repaired.groups, fallbackIds: remaining };
}

/**
 * 12 FR-06: one targeted repair call that places only the omitted items, into the draft's existing
 * groups or into new groups. An unusable answer places nothing; a failed call fails the batch.
 */
async function repairOmittedItems(
  draft: LeafGroupsParse,
  batch: TreeItem[],
  client: ModelClient,
  tracker: CallTracker,
  renderLine: ItemLineRenderer,
  estimate: TokenEstimator,
  limits: TreeLimits,
  options: BuildTreeOptions,
  repairOptions: { allowNewGroups?: boolean } = {},
): Promise<{ ok: true; groups: RawGroup[]; omitted: string[] } | { ok: false; errors: string[] }> {
  const allowNewGroups = repairOptions.allowNewGroups !== false;
  const groups = draft.groups.map((g) => ({ ...g, members: [...g.members] }));
  const omittedSet = new Set(draft.omitted);
  const omittedLines = batch.filter((it) => omittedSet.has(it.id)).map((it) => renderLine(it));
  const prompt = [
    `TASK: PLACE_MISSING`,
    allowNewGroups
      ? `These items were left out of the existing groups. Place each one: into an existing group by its key, or into a new group when none fits.`
      : `These items were left out of the split groups. Place each one into the best-fitting existing group by its key.`,
    ...(allowNewGroups
      ? [`- Each new title at most ${limits.maxTitleLength} chars; each description at most ${limits.maxDescriptionLength} chars.`]
      : []),
    allowNewGroups
      ? `- Reply with JSON only: {"placements": [{"id": "item-id", "group": "G1"}], "new_groups": [{"title": "...", "description": "...", "members": ["item-id", ...]}]}`
      : `- Reply with JSON only: {"placements": [{"id": "item-id", "group": "G1"}]}`,
    ``,
    `Existing groups:`,
    ...groups.map((g, i) => `- G${i + 1} ${g.title}: ${g.description}`),
    ``,
    `Items to place:`,
    ...omittedLines,
  ].join('\n');

  const called = await callOnce(client, prompt, tracker, estimate, options);
  if (!called.ok) return called;

  const placed = new Set<string>();
  let obj: Record<string, unknown> | undefined;
  try {
    obj = extractJsonObject(called.raw) as Record<string, unknown>;
  } catch {
    // An unparseable repair answer places nothing; the remaining items are counted below.
    obj = undefined;
  }
  if (obj && Array.isArray(obj.placements)) {
    for (const p of obj.placements as Record<string, unknown>[]) {
      const id = typeof p?.id === 'string' ? p.id : '';
      const key = typeof p?.group === 'string' ? p.group.trim().toUpperCase() : '';
      const gi = /^G[0-9]+$/.test(key) ? Number(key.slice(1)) - 1 : -1;
      if (!omittedSet.has(id) || placed.has(id) || gi < 0 || gi >= groups.length) continue;
      groups[gi].members.push(id);
      placed.add(id);
    }
  }
  if (allowNewGroups && obj && Array.isArray(obj.new_groups)) {
    for (const ng of obj.new_groups as Record<string, unknown>[]) {
      const title = typeof ng?.title === 'string' ? ng.title.replace(/\s+/g, ' ').trim() : '';
      const description = typeof ng?.description === 'string' ? ng.description.replace(/\s+/g, ' ').trim() : '';
      if (!title || title.length > limits.maxTitleLength) continue;
      if (!description || description.length > limits.maxDescriptionLength) continue;
      if (checkTextHygiene(`${title}\n${description}`, 'new group', options.checkHygiene).length > 0) continue;
      const members = (Array.isArray(ng.members) ? ng.members : [])
        .map(String)
        .filter((id) => omittedSet.has(id) && !placed.has(id));
      if (members.length === 0) continue;
      for (const id of members) placed.add(id);
      groups.push({ title, description, members: [...new Set(members)] });
    }
  }
  return { ok: true, groups, omitted: draft.omitted.filter((id) => !placed.has(id)) };
}

/**
 * Resilient leaf split: mirrors `groupBatch` so a 1-2 item omission or stray unknown ID out of
 * 150+ members is repaired with one targeted `PLACE_MISSING` call instead of aborting the build.
 */
async function splitOversizedLeaf(
  leafTitle: string,
  memberItems: TreeItem[],
  tokens: number,
  otherLeafCounts: Map<string, number>,
  client: ModelClient,
  tracker: CallTracker,
  renderLine: ItemLineRenderer,
  estimate: TokenEstimator,
  limits: TreeLimits,
  options: BuildTreeOptions,
): Promise<BatchGrouping> {
  const expectedIds = new Set(memberItems.map((it) => it.id));
  const size = memberItems.length;
  const memberLines = memberItems.map((it) => renderLine(it)).join('\n');
  const basePrompt = [
    `TASK: SPLIT_LEAF (${leafTitle})`,
    `Split this oversized leaf (~${tokens} tokens, limit ${limits.leafBudget}) into 2 to 4 smaller leaves.`,
    `Every listed item must appear in at least 1 child leaf, and total leaves per item across the tree must stay <= ${limits.maxMembership}.`,
    `Keep each title at most ${limits.maxTitleLength} characters and each description at most ${limits.maxDescriptionLength} characters.`,
    `Reply with JSON only: {"groups": [{"title": "...", "description": "...", "members": ["id1", ...]}]}`,
    ``,
    memberLines,
  ].join('\n');

  const checkSplitConstraints = (parsed: LeafGroupsParse): string[] => {
    const errs = [...parsed.errors];
    if (parsed.groups.length < 2 || parsed.groups.length > 4) {
      errs.push(`Split must produce 2 to 4 leaves (got ${parsed.groups.length}).`);
    }
    for (const m of expectedIds) {
      const inNew = parsed.groups.filter((ng) => ng.members.includes(m)).length;
      const total = (otherLeafCounts.get(m) || 0) + inNew;
      if (total > limits.maxMembership) {
        errs.push(`Item "${m}" would be in ${total} leaves after split (maximum is ${limits.maxMembership}).`);
      }
    }
    return errs;
  };

  let prompt = basePrompt;
  let draft: LeafGroupsParse | undefined;
  for (let attempt = 0; attempt < 2 && !draft; attempt++) {
    const called = await callOnce(client, prompt, tracker, estimate, options);
    if (!called.ok) return called;
    const parsed = parseLeafGroupsAnswer(called.raw, expectedIds, limits, options.checkHygiene, {
      ignoreMinorUnknowns: true,
    });
    const constraintErrors = checkSplitConstraints(parsed);
    if (constraintErrors.length === 0 && parsed.omitted.length * REPAIRABLE_OMISSION_DIVISOR <= size) {
      draft = parsed;
      break;
    }
    const problems = [
      ...constraintErrors,
      ...parsed.omitted.map(
        (id) => `Item "${id}" was left unplaced (must appear in 1 to ${limits.maxMembership} groups).`,
      ),
    ];
    if (attempt === 1) {
      const count = parsed.omitted.length > 0
        ? [`${parsed.omitted.length} of ${size} items in split "${leafTitle}" are unplaced after the retry.`]
        : [];
      return { ok: false, errors: [...count, ...problems] };
    }
    prompt = retryPrompt(basePrompt, problems);
  }
  if (!draft) return { ok: false, errors: [`Splitting leaf "${leafTitle}" produced no usable answer.`] };
  if (draft.omitted.length === 0) return { ok: true, groups: draft.groups, fallbackIds: [] };

  const repaired = await repairOmittedItems(
    draft,
    memberItems,
    client,
    tracker,
    renderLine,
    estimate,
    limits,
    options,
    { allowNewGroups: false },
  );
  if (!repaired.ok) return repaired;
  const remaining = repaired.omitted;
  if (remaining.length * FALLBACK_OMISSION_DIVISOR > size) {
    return {
      ok: false,
      errors: [
        `${remaining.length} of ${size} items in split "${leafTitle}" are still unplaced after a targeted repair (more than 10%): ${remaining.join(', ')}.`,
      ],
    };
  }
  return { ok: true, groups: repaired.groups, fallbackIds: remaining };
}

/**
 * FR-08 / FR-14: Full tree build from generic items.
 */
export async function buildTree(
  items: TreeItem[],
  client: ModelClient,
  options: BuildTreeOptions = {},
): Promise<BuildTreeResult> {
  const limits = resolveLimits(options.limits);
  const renderLine = options.renderItemLine || defaultItemLineRenderer;
  const estimate = options.estimateTokens || defaultTokenEstimator;
  const idPrefix = options.idPrefix || 'cat:';
  const sortedItems = [...items].sort(compareTreeItems);
  const itemsById = new Map(sortedItems.map((it) => [it.id, it]));
  const warnings: string[] = [];

  const tracker: CallTracker = {
    callsMade: 0,
    inputTokens: 0,
    enforceCap: false,
    inputCap: limits.inputCap,
    capExceeded: false,
  };

  if (sortedItems.length === 0) {
    return {
      ok: true,
      tree: {
        formatVersion: SUMMARY_TREE_FORMAT_VERSION,
        client: client.name,
        ...(client.model ? { model: client.model } : {}),
        categories: [],
      },
      errors: [],
      warnings: [],
      callsMade: 0,
      inputTokens: 0,
    };
  }

  // Step 1: Batch items (<= 20,000 tokens and <= maxBatchItems items) and group each batch
  const batches = batchItems(sortedItems, renderLine, estimate, limits.batchBudget, limits.maxBatchItems);
  let leafGroups: { id: string; slug?: string; title: string; description: string; members: string[] }[] = [];
  let groupSeq = 0;
  // 12 FR-06: items the model never placed; they go to the protected fallback leaf at the end.
  const fallbackIds: string[] = [];

  for (let b = 0; b < batches.length; b++) {
    const grouped = await groupBatch(batches[b], b, batches.length, client, tracker, renderLine, estimate, limits, options);
    if (!grouped.ok) {
      return {
        ok: false,
        errors: grouped.errors,
        warnings,
        failedStep: `group-batch-${b + 1}`,
        callsMade: tracker.callsMade,
        inputTokens: tracker.inputTokens,
      };
    }
    for (const g of grouped.groups) {
      groupSeq++;
      leafGroups.push({
        id: `g${groupSeq}`,
        slug: g.slug,
        title: g.title,
        description: g.description,
        members: [...new Set(g.members)],
      });
    }
    fallbackIds.push(...grouped.fallbackIds);
  }

  // Step 2: Merge groups across batches in rounds if >1 batch
  if (batches.length > 1 && leafGroups.length > 1) {
    let round = 0;
    while (true) {
      round++;
      const prevCount = leafGroups.length;
      // Split group metadata into batches <= batchBudget
      const metaBatches: typeof leafGroups[] = [];
      let cur: typeof leafGroups = [];
      let curTokens = 0;
      for (const g of leafGroups) {
        const line = `- ${g.id} ${g.title}: ${g.description}`;
        const t = estimate(line);
        if (cur.length > 0 && curTokens + t > limits.batchBudget) {
          metaBatches.push(cur);
          cur = [g];
          curTokens = t;
        } else {
          cur.push(g);
          curTokens += t;
        }
      }
      if (cur.length > 0) metaBatches.push(cur);

      const nextGroups: typeof leafGroups = [];
      for (let mb = 0; mb < metaBatches.length; mb++) {
        const sub = metaBatches[mb];
        if (sub.length === 1) {
          nextGroups.push(sub[0]);
          continue;
        }
        const expectedGroupIds = new Set(sub.map((g) => g.id));
        const byId = new Map(sub.map((g) => [g.id, g]));
        const metaLines = sub
          .map((g) => `- ${g.id} ${g.title}: ${g.description} (~${leafTokensOf(g.members, itemsById, renderLine, estimate)} tokens)`)
          .join('\n');
        const prompt = [
          `TASK: MERGE_GROUPS (round ${round}, batch ${mb + 1}/${metaBatches.length})`,
          `Merge groups that cover the same subject. Every input group ID must appear in EXACTLY ONE output group (a strict partition).`,
          `Keep each merged group under ~${limits.leafBudget} tokens when possible; keep titles at most ${limits.maxTitleLength} characters and descriptions at most ${limits.maxDescriptionLength} characters.`,
          `Reply with JSON only: {"groups": [{"title": "...", "description": "...", "groups": ["g1", ...]}]}`,
          ``,
          metaLines,
        ].join('\n');

        const res = await callWithRetry(
          client,
          prompt,
          (raw) =>
            validatePartitionAnswer(raw, expectedGroupIds, 'groups', 'groups', limits, options.checkHygiene),
          tracker,
          estimate,
          options,
        );
        if (!res.ok) {
          return {
            ok: false,
            errors: res.errors,
            warnings,
            failedStep: `merge-round-${round}`,
            callsMade: tracker.callsMade,
            inputTokens: tracker.inputTokens,
          };
        }
        for (const merged of res.value) {
          groupSeq++;
          const memberSet = new Set<string>();
          for (const gid of merged.refs) {
            for (const m of byId.get(gid)?.members || []) {
              memberSet.add(m);
            }
          }
          nextGroups.push({
            id: `g${groupSeq}`,
            slug: merged.slug,
            title: merged.title,
            description: merged.description,
            members: [...memberSet].sort(),
          });
        }
      }

      leafGroups = nextGroups;
      // Check if another merge round is needed (metadata still exceeds one batch or multiple metaBatches)
      const totalMetaTokens = leafGroups.reduce(
        (sum, g) => sum + estimate(`- ${g.id} ${g.title}: ${g.description}`),
        0,
      );
      if (metaBatches.length === 1 && totalMetaTokens <= limits.batchBudget) {
        break;
      }
      // FR-08 / CTI-197: if another round is needed and previous round did not reduce group count, stop!
      if (leafGroups.length >= prevCount) {
        return {
          ok: false,
          errors: [
            `Merge round ${round} did not reduce the number of groups (${leafGroups.length}); stopping build instead of repeating.`,
          ],
          warnings,
          failedStep: `merge-round-${round}`,
          callsMade: tracker.callsMade,
          inputTokens: tracker.inputTokens,
        };
      }
    }
  }

  // Step 3: Split oversized leaves (> leafBudget) and merge undersized leaves (< leafBudget / 4), at most 2 passes
  const minLeafBudget = Math.floor(limits.leafBudget / 4);
  for (let pass = 1; pass <= limits.maxSplitMergePasses; pass++) {
    let changedInPass = false;

    // 3a: Split oversized leaves
    const afterSplit: typeof leafGroups = [];
    for (let gi = 0; gi < leafGroups.length; gi++) {
      const g = leafGroups[gi];
      const tokens = leafTokensOf(g.members, itemsById, renderLine, estimate);
      if (tokens <= limits.leafBudget || g.members.length < 2) {
        afterSplit.push(g);
        continue;
      }
      changedInPass = true;
      // Compute how many OTHER leaves each member is already in (for 3-leaf cap check CTI-098)
      const otherLeafCounts = new Map<string, number>();
      for (const m of g.members) {
        let count = 0;
        for (let oi = 0; oi < leafGroups.length; oi++) {
          if (oi !== gi && leafGroups[oi].members.includes(m)) count++;
        }
        otherLeafCounts.set(m, count);
      }

      const memberItems = g.members
        .map((id) => itemsById.get(id))
        .filter((it): it is TreeItem => Boolean(it))
        .sort(compareTreeItems);

      const res = await splitOversizedLeaf(
        g.title,
        memberItems,
        tokens,
        otherLeafCounts,
        client,
        tracker,
        renderLine,
        estimate,
        limits,
        options,
      );
      if (!res.ok) {
        return {
          ok: false,
          errors: res.errors,
          warnings,
          failedStep: `split-leaf-${g.title}`,
          callsMade: tracker.callsMade,
          inputTokens: tracker.inputTokens,
        };
      }
      for (const id of res.fallbackIds) {
        if ((otherLeafCounts.get(id) || 0) === 0 && !fallbackIds.includes(id)) {
          fallbackIds.push(id);
        }
      }
      for (const ng of res.groups) {
        groupSeq++;
        afterSplit.push({
          id: `g${groupSeq}`,
          slug: ng.slug,
          title: ng.title,
          description: ng.description,
          members: [...new Set(ng.members)],
        });
      }
    }
    leafGroups = afterSplit;

    // 3b: Merge undersized leaves (< leafBudget / 4) into closest sibling that won't exceed leafBudget.
    // When multiple undersized leaves can be merged among >= 3 leaves, do one batched partition call
    // first so 10-20 small leaves consolidate in 1 call instead of N-1 sequential calls.
    if (leafGroups.length >= 3) {
      const tokenByLeaf = leafGroups.map((g) => leafTokensOf(g.members, itemsById, renderLine, estimate));
      const mergeableSmallIds = leafGroups
        .filter((g, i) => {
          if (tokenByLeaf[i] >= minLeafBudget) return false;
          return leafGroups.some((cand, ci) => {
            if (ci === i) return false;
            const combined = [...new Set([...cand.members, ...g.members])];
            return leafTokensOf(combined, itemsById, renderLine, estimate) <= limits.leafBudget;
          });
        })
        .map((g) => g.id);

      if (mergeableSmallIds.length >= 2) {
        const expectedGroupIds = new Set(leafGroups.map((g) => g.id));
        const byId = new Map(leafGroups.map((g) => [g.id, g]));
        const smallSet = new Set(mergeableSmallIds);
        const prompt = [
          `TASK: MERGE_SMALL_LEAVES`,
          `Consolidate the undersized leaves (marked [small], under ${minLeafBudget} tokens) with related leaves so each resulting group stays under ${limits.leafBudget} tokens.`,
          `Every input group ID must appear in EXACTLY ONE output group (a strict partition). Keep already well-sized groups as singletons unless they absorb a small leaf.`,
          `Keep each title concise (at most ${limits.maxTitleLength} characters) and each description at most ${limits.maxDescriptionLength} characters.`,
          `Reply with JSON only: {"groups": [{"title": "...", "description": "...", "groups": ["g1", ...]}]}`,
          ``,
          ...leafGroups.map(
            (g, i) =>
              `- ${g.id} ${g.title}: ${g.description} (${smallSet.has(g.id) ? 'small, ' : ''}~${tokenByLeaf[i]} tokens)`,
          ),
        ].join('\n');

        const called = await callOnce(client, prompt, tracker, estimate, options);
        if (called.ok) {
          const parsed = validatePartitionAnswer(
            called.raw,
            expectedGroupIds,
            'groups',
            'groups',
            limits,
            options.checkHygiene,
          );
          if (parsed.ok && parsed.value.length < leafGroups.length) {
            const withinBudget = parsed.value.every((merged) => {
              if (merged.refs.length === 1) return true;
              const combined = [...new Set(merged.refs.flatMap((gid) => byId.get(gid)?.members || []))];
              return leafTokensOf(combined, itemsById, renderLine, estimate) <= limits.leafBudget;
            });
            if (withinBudget) {
              changedInPass = true;
              leafGroups = parsed.value.map((merged) => {
                groupSeq++;
                const memberSet = new Set<string>();
                for (const gid of merged.refs) {
                  for (const m of byId.get(gid)?.members || []) memberSet.add(m);
                }
                return {
                  id: `g${groupSeq}`,
                  slug: merged.slug,
                  title: merged.title,
                  description: merged.description,
                  members: [...memberSet].sort(),
                };
              });
            }
          }
        }
      }
    }

    if (leafGroups.length > 1) {
      let idx = 0;
      while (idx < leafGroups.length) {
        const g = leafGroups[idx];
        const tokens = leafTokensOf(g.members, itemsById, renderLine, estimate);
        if (tokens >= minLeafBudget) {
          idx++;
          continue;
        }
        // Find eligible siblings that would not exceed leafBudget after merge
        const eligible = leafGroups
          .map((cand, ci) => ({ cand, ci }))
          .filter(({ cand, ci }) => {
            if (ci === idx) return false;
            const combined = [...new Set([...cand.members, ...g.members])];
            return leafTokensOf(combined, itemsById, renderLine, estimate) <= limits.leafBudget;
          });
        if (eligible.length === 0) {
          idx++;
          continue;
        }
        const eligibleIds = new Set(eligible.map((e) => e.cand.id));
        const prompt = [
          `TASK: MERGE_SMALL_LEAF (${g.title})`,
          `Choose the closest sibling to absorb small leaf "${g.title}" (${g.description}), and write the updated title and description.`,
          `Keep the title concise (at most ${limits.maxTitleLength} characters; summarize the combined theme instead of listing every topic) and the description at most ${limits.maxDescriptionLength} characters.`,
          `Reply with JSON only: {"target": "<sibling-id>", "title": "...", "description": "..."}`,
          ``,
          `Siblings:`,
          ...eligible.map(({ cand }) => `- ${cand.id} ${cand.title}: ${cand.description}`),
        ].join('\n');

        const res = await callWithRetry(
          client,
          prompt,
          (raw) => {
            try {
              const obj = extractJsonObject(raw) as Record<string, unknown>;
              const target = typeof obj.target === 'string' ? obj.target : '';
              const title = typeof obj.title === 'string' ? obj.title.replace(/\s+/g, ' ').trim() : '';
              const description =
                typeof obj.description === 'string' ? obj.description.replace(/\s+/g, ' ').trim() : '';
              const errs: string[] = [];
              if (!eligibleIds.has(target)) errs.push(`Unknown or ineligible target sibling "${target}".`);
              if (!title) errs.push('Title is required.');
              else if (title.length > limits.maxTitleLength) {
                errs.push(`Title exceeds ${limits.maxTitleLength} characters (${title.length}).`);
              }
              if (!description) errs.push('Description is required.');
              else if (description.length > limits.maxDescriptionLength) {
                errs.push(`Description exceeds ${limits.maxDescriptionLength} characters (${description.length}).`);
              }
              errs.push(...checkTextHygiene(`${title}\n${description}`, 'merged-leaf', options.checkHygiene));
              return errs.length > 0
                ? { ok: false, errors: errs }
                : { ok: true, value: { target, title, description } };
            } catch (e) {
              return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
            }
          },
          tracker,
          estimate,
          options,
        );
        if (!res.ok) {
          return {
            ok: false,
            errors: res.errors,
            warnings,
            failedStep: `merge-small-leaf-${g.title}`,
            callsMade: tracker.callsMade,
            inputTokens: tracker.inputTokens,
          };
        }
        changedInPass = true;
        const targetEntry = eligible.find((e) => e.cand.id === res.value.target)!;
        targetEntry.cand.title = res.value.title;
        targetEntry.cand.description = res.value.description;
        targetEntry.cand.members = [...new Set([...targetEntry.cand.members, ...g.members])].sort();
        leafGroups.splice(idx, 1);
      }
    }

    if (!changedInPass) break;
  }

  // Report any leaves still outside bounds after 2 passes as warnings (FR-08 / CTI-097 / CTI-198)
  for (const g of leafGroups) {
    const tokens = leafTokensOf(g.members, itemsById, renderLine, estimate);
    if (tokens > limits.leafBudget) {
      warnings.push(
        `Leaf "${g.title}" remains over the leaf limit (~${tokens} > ${limits.leafBudget} tokens) after ${limits.maxSplitMergePasses} passes.`,
      );
    } else if (leafGroups.length > 1 && tokens < minLeafBudget) {
      warnings.push(
        `Leaf "${g.title}" remains under a quarter of the leaf limit (~${tokens} < ${minLeafBudget} tokens) after ${limits.maxSplitMergePasses} passes.`,
      );
    }
  }

  // Build CategoryNode list for leaves. 12 FR-06: the fallback slug is reserved first, so a
  // model category with the same name gets a numeric suffix.
  const usedSlugs = new Set<string>(fallbackIds.length > 0 ? [FALLBACK_LEAF_SLUG] : []);
  const categories: CategoryNode[] = leafGroups.map((g) => {
    const slug = allocateUniqueSlug(g.slug || g.title, usedSlugs, limits.maxSlugLength);
    return {
      slug,
      title: g.title,
      description: g.description,
      members: [...new Set(g.members)].sort(),
      fingerprint: computeLeafFingerprint(g.members, itemsById, renderLine),
      origin: 'build',
    };
  });
  if (fallbackIds.length > 0) {
    const members = [...new Set(fallbackIds)].sort();
    categories.push({
      slug: FALLBACK_LEAF_SLUG,
      title: FALLBACK_LEAF_TITLE,
      description: FALLBACK_LEAF_DESCRIPTION,
      members,
      fingerprint: computeLeafFingerprint(members, itemsById, renderLine),
      origin: 'build',
    });
    warnings.push(
      `${members.length} item(s) were auto-placed in the "${FALLBACK_LEAF_SLUG}" category because the model left them unplaced; move them to a fitting category: ${members.join(', ')}.`,
    );
  }

  // Step 4: Group top-level categories into parent levels (up to maxDepth = 3) when rendered lines (with `inside`) exceed treeBudget
  let currentDepth = 1;
  while (currentDepth < limits.maxDepth) {
    const childrenMap = getChildrenMap(categories);
    const topLevel = categories
      .filter((c) => !c.parent)
      .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    const renderedTop = topLevel
      .map((c) => formatCategoryLine(c, childrenMap.get(c.slug) || [], idPrefix, true))
      .join('\n');
    if (estimate(renderedTop) <= limits.treeBudget || topLevel.length <= 1) {
      break;
    }

    const expectedSlugs = new Set(topLevel.map((c) => c.slug));
    const topBySlug = new Map(topLevel.map((c) => [c.slug, c]));
    const prompt = [
      `TASK: GROUP_LEVEL (level ${currentDepth + 1})`,
      `Group these ${topLevel.length} categories into parent categories so top-level lines fit within ${limits.treeBudget} tokens and each parent's child view stays within ${limits.branchViewBudget} tokens.`,
      `Every category slug must appear in EXACTLY ONE parent (strict partition).`,
      `Reply with JSON only: {"categories": [{"title": "...", "description": "...", "children": ["slug1", ...]}]}`,
      ``,
      renderedTop,
    ].join('\n');

    const res = await callWithRetry(
      client,
      prompt,
      (raw) => {
        const base = validatePartitionAnswer(
          raw,
          expectedSlugs,
          'categories',
          'children',
          limits,
          options.checkHygiene,
        );
        if (!base.ok) return base;
        const errs: string[] = [];
        // Check branch view budget <= 500 tokens (CTI-105)
        for (const p of base.value) {
          const childNodes = p.refs
            .map((s) => topBySlug.get(s))
            .filter((c): c is CategoryNode => Boolean(c));
          const viewTokens = branchViewTokensOf(childNodes, childrenMap, idPrefix, estimate);
          if (viewTokens > limits.branchViewBudget && childNodes.length > 1) {
            errs.push(
              `Parent "${p.title}" branch view is ~${viewTokens} tokens (must stay within ${limits.branchViewBudget}).`,
            );
          }
        }
        return errs.length > 0 ? { ok: false, errors: errs } : base;
      },
      tracker,
      estimate,
      options,
    );
    if (!res.ok) {
      return {
        ok: false,
        errors: res.errors,
        warnings,
        failedStep: `group-level-${currentDepth + 1}`,
        callsMade: tracker.callsMade,
        inputTokens: tracker.inputTokens,
      };
    }

    for (const parentSpec of res.value) {
      const parentSlug = allocateUniqueSlug(
        parentSpec.slug || parentSpec.title,
        usedSlugs,
        limits.maxSlugLength,
      );
      const childNodes: CategoryNode[] = [];
      for (const childSlug of parentSpec.refs) {
        const child = topBySlug.get(childSlug);
        if (child) {
          child.parent = parentSlug;
          childNodes.push(child);
        }
      }
      categories.push({
        slug: parentSlug,
        title: parentSpec.title,
        description: parentSpec.description,
        fingerprint: computeBranchFingerprint(childNodes),
        origin: 'build',
      });
    }
    currentDepth++;
  }

  categories.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const tree = refreshFingerprints(
    {
      formatVersion: SUMMARY_TREE_FORMAT_VERSION,
      client: client.name,
      ...(client.model ? { model: client.model } : {}),
      categories,
    },
    sortedItems,
    renderLine,
  );

  // Check average membership warning (CTI-099)
  const { itemLeaves } = normalizeMemberships(tree, limits.maxMembership);
  let totalPlacements = 0;
  for (const leaves of itemLeaves.values()) totalPlacements += leaves.length;
  if (itemLeaves.size > 0) {
    const avg = totalPlacements / itemLeaves.size;
    if (avg > limits.avgMembershipWarn) {
      warnings.push(
        `Average membership is ${avg.toFixed(2)} (above ${limits.avgMembershipWarn}).`,
      );
    }
  }

  const validation = validateTree(tree, sortedItems, {
    limits,
    renderItemLine: renderLine,
    estimateTokens: estimate,
    checkHygiene: options.checkHygiene,
    idPrefix,
  });
  if (!validation.valid) {
    return {
      ok: false,
      errors: validation.errors.map((e) => e.message),
      warnings,
      failedStep: 'validate',
      callsMade: tracker.callsMade,
      inputTokens: tracker.inputTokens,
    };
  }

  return {
    ok: true,
    tree,
    errors: [],
    warnings,
    callsMade: tracker.callsMade,
    inputTokens: tracker.inputTokens,
  };
}

export function checkFullBuildSuggestion(
  tree: SummaryTree,
  items: TreeItem[],
  renderLine: ItemLineRenderer = defaultItemLineRenderer,
  estimate: TokenEstimator = defaultTokenEstimator,
): {
  suggestFullBuild: boolean;
  generalShare: number;
  updateLeafShare: number;
  reasons: string[];
} {
  const itemsById = new Map(items.map((it) => [it.id, it]));
  const childrenMap = getChildrenMap(tree.categories);
  const bySlug = new Map(tree.categories.map((c) => [c.slug, c]));
  const { leafMembers } = normalizeMemberships(tree);

  // Determine which slugs are `general` or descendants of `general`
  const isUnderGeneral = (slug: string): boolean => {
    let cur: CategoryNode | undefined = bySlug.get(slug);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.slug)) {
      if (cur.slug === 'general') return true;
      seen.add(cur.slug);
      cur = cur.parent ? bySlug.get(cur.parent) : undefined;
    }
    return false;
  };

  let totalPlacedTokens = 0;
  let generalTokens = 0;
  let totalLeaves = 0;
  let updateLeaves = 0;

  for (const cat of tree.categories) {
    const isBranch = (childrenMap.get(cat.slug)?.length || 0) > 0;
    if (isBranch) continue;
    totalLeaves++;
    if (cat.origin === 'update') updateLeaves++;
    const members = leafMembers.get(cat.slug) || [];
    const tokens = leafTokensOf(members, itemsById, renderLine, estimate);
    totalPlacedTokens += tokens;
    if (isUnderGeneral(cat.slug)) generalTokens += tokens;
  }

  const generalShare = totalPlacedTokens > 0 ? generalTokens / totalPlacedTokens : 0;
  const updateLeafShare = totalLeaves > 0 ? updateLeaves / totalLeaves : 0;
  const reasons: string[] = [];
  if (generalShare > 0.1) {
    reasons.push(`General holds ${Math.round(generalShare * 100)}% of placed line tokens (above 10%).`);
  }
  if (updateLeafShare > 0.25) {
    reasons.push(`${Math.round(updateLeafShare * 100)}% of leaves were created by updates (above 25%).`);
  }

  return {
    suggestFullBuild: reasons.length > 0,
    generalShare,
    updateLeafShare,
    reasons,
  };
}

/**
 * FR-09 / FR-14: Place new/changed items, remove deleted/inactive items, split/merge, refresh stale descriptions.
 */
export async function placeAndUpdateTree(
  existingTree: SummaryTree,
  allItems: TreeItem[],
  itemIdsToPlace: string[],
  client: ModelClient,
  options: UpdateTreeOptions = {},
): Promise<UpdateTreeResult> {
  const limits = resolveLimits(options.limits);
  const renderLine = options.renderItemLine || defaultItemLineRenderer;
  const estimate = options.estimateTokens || defaultTokenEstimator;
  const idPrefix = options.idPrefix || 'cat:';
  const warnings: string[] = [];

  const sortedItems = [...allItems].sort(compareTreeItems);
  const itemsById = new Map(sortedItems.map((it) => [it.id, it]));

  // Deep-clone categories so failures never mutate caller's tree
  const categories: CategoryNode[] = existingTree.categories.map((c) => ({
    ...c,
    ...(c.members ? { members: [...c.members] } : {}),
  }));
  const usedSlugs = new Set(categories.map((c) => c.slug));
  const tracker: CallTracker = {
    callsMade: 0,
    inputTokens: 0,
    enforceCap: true,
    inputCap: limits.inputCap,
    capExceeded: false,
  };

  // Step 1: Remove items that are no longer active OR are being re-placed (CTI-117, CTI-118)
  const toReplaceSet = new Set(itemIdsToPlace);
  for (const cat of categories) {
    if (cat.members) {
      cat.members = cat.members.filter((m) => itemsById.has(m) && !toReplaceSet.has(m));
    }
  }

  const activeToPlace = itemIdsToPlace.filter((id) => itemsById.has(id)).sort();

  const ensureGeneralLeaf = (): CategoryNode => {
    let gen = categories.find((c) => c.slug === 'general');
    if (!gen) {
      usedSlugs.add('general');
      gen = {
        slug: 'general',
        title: 'General',
        description: 'Entries that did not fit into an existing category.',
        members: [],
        fingerprint: '',
        origin: 'update',
      };
      categories.push(gen);
    }
    return gen;
  };

  // Step 2: Batch descent per level (one call per level per parent — CTI-115)
  if (activeToPlace.length > 0) {
    // Queue of { parentSlug: string | undefined, itemIds: string[] }
    let levelQueue: { parentSlug?: string; itemIds: string[] }[] = [
      { parentSlug: undefined, itemIds: activeToPlace },
    ];
    const placedLeafMap = new Map<string, Set<string>>();

    for (let depth = 1; depth <= limits.maxDepth && levelQueue.length > 0; depth++) {
      const nextQueueMap = new Map<string, Set<string>>();

      for (const batch of levelQueue) {
        const childrenMap = getChildrenMap(categories);
        const candidates = (
          batch.parentSlug
            ? childrenMap.get(batch.parentSlug) || []
            : categories.filter((c) => !c.parent)
        ).sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

        if (candidates.length === 0) {
          const gen = ensureGeneralLeaf();
          for (const id of batch.itemIds) {
            const set = placedLeafMap.get(id) || new Set<string>();
            set.add(gen.slug);
            placedLeafMap.set(id, set);
          }
          continue;
        }

        const candidateSlugs = new Set(candidates.map((c) => c.slug));
        const catLines = candidates
          .map((c) => formatCategoryLine(c, childrenMap.get(c.slug) || [], idPrefix, true))
          .join('\n');
        const itemLines = batch.itemIds
          .map((id) => itemsById.get(id))
          .filter((it): it is TreeItem => Boolean(it))
          .map((it) => renderLine(it))
          .join('\n');

        const prompt = [
          `TASK: PLACE_ITEMS (level ${depth}${batch.parentSlug ? `, parent ${batch.parentSlug}` : ''})`,
          `Choose 1 category slug (up to ${limits.maxMembership} if an item genuinely spans subjects) for each item, or [] / "none" if none fits.`,
          `Reply with JSON only: {"placements": {"<item-id>": ["<slug>", ...]}}`,
          ``,
          `Categories:`,
          catLines,
          ``,
          `Items:`,
          itemLines,
        ].join('\n');

        const expectedItemIds = new Set(batch.itemIds);
        const res = await callWithRetry(
          client,
          prompt,
          (raw) => {
            try {
              const obj = extractJsonObject(raw) as Record<string, unknown>;
              const placements = obj.placements as Record<string, unknown>;
              if (!placements || typeof placements !== 'object' || Array.isArray(placements)) {
                return { ok: false, errors: ['Response must contain a "placements" object.'] };
              }
              const errs: string[] = [];
              const parsed = new Map<string, string[]>();
              for (const id of expectedItemIds) {
                const rawVal = placements[id];
                if (rawVal === undefined) {
                  errs.push(`Missing placement for item "${id}".`);
                  continue;
                }
                let chosen: string[];
                if (rawVal === null || rawVal === 'none') {
                  chosen = [];
                } else if (typeof rawVal === 'string') {
                  chosen = rawVal === 'none' ? [] : [rawVal];
                } else if (Array.isArray(rawVal)) {
                  chosen = rawVal.map(String).filter((s) => s && s !== 'none');
                } else {
                  errs.push(`Invalid placement value for item "${id}".`);
                  continue;
                }
                const unique = [...new Set(chosen)];
                if (unique.length > limits.maxMembership) {
                  errs.push(`Item "${id}" placed in ${unique.length} categories (max ${limits.maxMembership}).`);
                }
                for (const s of unique) {
                  const normalizedSlug = s.startsWith(idPrefix) ? s.slice(idPrefix.length) : s;
                  if (!candidateSlugs.has(normalizedSlug)) {
                    errs.push(`Unknown category "${s}" for item "${id}".`);
                  }
                }
                parsed.set(
                  id,
                  unique.map((s) => (s.startsWith(idPrefix) ? s.slice(idPrefix.length) : s)),
                );
              }
              return errs.length > 0 ? { ok: false, errors: errs } : { ok: true, value: parsed };
            } catch (e) {
              return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
            }
          },
          tracker,
          estimate,
          options,
        );

        if (!res.ok) {
          return {
            ok: false,
            errors: res.errors,
            warnings,
            failedStep: `place-level-${depth}`,
            inputCapExceeded: res.inputCapExceeded,
            callsMade: tracker.callsMade,
            inputTokens: tracker.inputTokens,
          };
        }

        for (const [id, chosenSlugs] of res.value.entries()) {
          if (chosenSlugs.length === 0) {
            const gen = ensureGeneralLeaf();
            const set = placedLeafMap.get(id) || new Set<string>();
            set.add(gen.slug);
            placedLeafMap.set(id, set);
            continue;
          }
          for (const slug of chosenSlugs) {
            const isBranch = (childrenMap.get(slug)?.length || 0) > 0;
            if (isBranch) {
              const nextSet = nextQueueMap.get(slug) || new Set<string>();
              nextSet.add(id);
              nextQueueMap.set(slug, nextSet);
            } else {
              const set = placedLeafMap.get(id) || new Set<string>();
              set.add(slug);
              placedLeafMap.set(id, set);
            }
          }
        }
      }

      levelQueue = [...nextQueueMap.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([parentSlug, set]) => ({ parentSlug, itemIds: [...set].sort() }));
    }

    // Apply placements (respecting maxMembership)
    for (const [id, leafSlugs] of placedLeafMap.entries()) {
      const kept = [...leafSlugs].sort().slice(0, limits.maxMembership);
      for (const slug of kept) {
        const cat = categories.find((c) => c.slug === slug);
        if (cat) {
          cat.members = [...new Set([...(cat.members || []), id])].sort();
        }
      }
    }
  }

  // Step 3: Split oversized leaves (> leafBudget) — CTI-114, CTI-116, CTI-208
  const childrenMapBeforeSplit = getChildrenMap(categories);
  const leavesToCheck = categories.filter(
    (c) => (childrenMapBeforeSplit.get(c.slug)?.length || 0) === 0,
  );
  for (const leaf of leavesToCheck) {
    const members = leaf.members || [];
    const tokens = leafTokensOf(members, itemsById, renderLine, estimate);
    if (tokens <= limits.leafBudget || members.length < 2) continue;

    const otherLeafCounts = new Map<string, number>();
    for (const m of members) {
      let count = 0;
      for (const other of categories) {
        if (other.slug !== leaf.slug && other.members?.includes(m)) count++;
      }
      otherLeafCounts.set(m, count);
    }

    const expectedIds = new Set(members);
    const memberLines = members
      .map((id) => itemsById.get(id))
      .filter((it): it is TreeItem => Boolean(it))
      .sort(compareTreeItems)
      .map((it) => renderLine(it))
      .join('\n');

    const prompt = [
      `TASK: SPLIT_LEAF (${leaf.title})`,
      `Split this oversized leaf (~${tokens} tokens, limit ${limits.leafBudget}) into 2 to 4 smaller leaves.`,
      `Reply with JSON only: {"groups": [{"title": "...", "description": "...", "members": ["id1", ...]}]}`,
      ``,
      memberLines,
    ].join('\n');

    const res = await callWithRetry(
      client,
      prompt,
      (raw) => {
        const base = validateLeafGroupsAnswer(raw, expectedIds, limits, options.checkHygiene);
        if (!base.ok) return base;
        const errs: string[] = [];
        if (base.value.length < 2 || base.value.length > 4) {
          errs.push(`Split must produce 2 to 4 leaves (got ${base.value.length}).`);
        }
        for (const m of expectedIds) {
          const inNew = base.value.filter((ng) => ng.members.includes(m)).length;
          if ((otherLeafCounts.get(m) || 0) + inNew > limits.maxMembership) {
            errs.push(`Item "${m}" would exceed ${limits.maxMembership} leaves.`);
          }
        }
        return errs.length > 0 ? { ok: false, errors: errs } : base;
      },
      tracker,
      estimate,
      options,
    );
    if (!res.ok) {
      return {
        ok: false,
        errors: res.errors,
        warnings,
        failedStep: `split-leaf-${leaf.slug}`,
        inputCapExceeded: res.inputCapExceeded,
        callsMade: tracker.callsMade,
        inputTokens: tracker.inputTokens,
      };
    }

    // Replace leaf with new leaves under the same parent
    const leafIdx = categories.findIndex((c) => c.slug === leaf.slug);
    if (leafIdx >= 0) categories.splice(leafIdx, 1);
    for (const ng of res.value) {
      const slug = allocateUniqueSlug(ng.slug || ng.title, usedSlugs, limits.maxSlugLength);
      categories.push({
        slug,
        title: ng.title,
        description: ng.description,
        ...(leaf.parent ? { parent: leaf.parent } : {}),
        members: [...new Set(ng.members)].sort(),
        fingerprint: computeLeafFingerprint(ng.members, itemsById, renderLine),
        origin: 'update',
      });
    }
  }

  // Step 4: Check branch view sizes (> 500 tokens) and depth limit (CTI-123, CTI-124)
  let depthOverflowSuggested = false;
  const childrenMapNow = getChildrenMap(categories);
  const bySlugNow = new Map(categories.map((c) => [c.slug, c]));

  for (const branch of [...categories]) {
    const children = childrenMapNow.get(branch.slug) || [];
    if (children.length < 2) continue;
    const viewTokens = branchViewTokensOf(children, childrenMapNow, idPrefix, estimate);
    if (viewTokens <= limits.branchViewBudget) continue;

    const { depth } = getCategoryDepth(branch.slug, bySlugNow);
    const maxChildDepth = Math.max(
      ...children.map((c) => {
        const grand = childrenMapNow.get(c.slug) || [];
        return grand.length > 0 ? depth + 2 : depth + 1;
      }),
    );

    const expectedSlugs = new Set(children.map((c) => c.slug));
    const childBySlug = new Map(children.map((c) => [c.slug, c]));
    const childLines = children
      .map((c) => formatCategoryLine(c, childrenMapNow.get(c.slug) || [], idPrefix, true))
      .join('\n');

    if (maxChildDepth < limits.maxDepth) {
      // Can add a sublevel under this branch
      const prompt = [
        `TASK: REGROUP_BRANCH (${branch.title})`,
        `Regroup these subcategories into 2 to 4 intermediate branches under "${branch.title}" so each view stays within ${limits.branchViewBudget} tokens.`,
        `Reply with JSON only: {"categories": [{"title": "...", "description": "...", "children": ["slug1", ...]}]}`,
        ``,
        childLines,
      ].join('\n');

      const res = await callWithRetry(
        client,
        prompt,
        (raw) =>
          validatePartitionAnswer(raw, expectedSlugs, 'categories', 'children', limits, options.checkHygiene),
        tracker,
        estimate,
        options,
      );
      if (!res.ok) {
        return {
          ok: false,
          errors: res.errors,
          warnings,
          failedStep: `regroup-branch-${branch.slug}`,
          inputCapExceeded: res.inputCapExceeded,
          callsMade: tracker.callsMade,
          inputTokens: tracker.inputTokens,
        };
      }
      for (const sub of res.value) {
        const subSlug = allocateUniqueSlug(sub.slug || sub.title, usedSlugs, limits.maxSlugLength);
        const subChildren: CategoryNode[] = [];
        for (const cs of sub.refs) {
          const ch = childBySlug.get(cs);
          if (ch) {
            ch.parent = subSlug;
            subChildren.push(ch);
          }
        }
        categories.push({
          slug: subSlug,
          title: sub.title,
          description: sub.description,
          parent: branch.slug,
          fingerprint: computeBranchFingerprint(subChildren),
          origin: 'update',
        });
      }
    } else if (branch.parent) {
      // Depth limit reached (FR-09 step 3 / CTI-123): split branch into two branches under its own parent
      const prompt = [
        `TASK: SPLIT_BRANCH (${branch.title})`,
        `Split branch "${branch.title}" into 2 sibling branches under its parent "${branch.parent}" so the tree stays within ${limits.maxDepth} levels.`,
        `Reply with JSON only: {"categories": [{"title": "...", "description": "...", "children": ["slug1", ...]}]}`,
        ``,
        childLines,
      ].join('\n');

      const res = await callWithRetry(
        client,
        prompt,
        (raw) =>
          validatePartitionAnswer(raw, expectedSlugs, 'categories', 'children', limits, options.checkHygiene),
        tracker,
        estimate,
        options,
      );
      if (!res.ok) {
        return {
          ok: false,
          errors: res.errors,
          warnings,
          failedStep: `split-branch-${branch.slug}`,
          inputCapExceeded: res.inputCapExceeded,
          callsMade: tracker.callsMade,
          inputTokens: tracker.inputTokens,
        };
      }
      const origParent = branch.parent;
      const bIdx = categories.findIndex((c) => c.slug === branch.slug);
      if (bIdx >= 0) categories.splice(bIdx, 1);
      for (const sub of res.value) {
        const subSlug = allocateUniqueSlug(sub.slug || sub.title, usedSlugs, limits.maxSlugLength);
        const subChildren: CategoryNode[] = [];
        for (const cs of sub.refs) {
          const ch = childBySlug.get(cs);
          if (ch) {
            ch.parent = subSlug;
            subChildren.push(ch);
          }
        }
        categories.push({
          slug: subSlug,
          title: sub.title,
          description: sub.description,
          parent: origParent,
          fingerprint: computeBranchFingerprint(subChildren),
          origin: 'update',
        });
      }
      // Check if parent now exceeds 500 tokens (CTI-124)
      const updatedMap = getChildrenMap(categories);
      const parentChildren = updatedMap.get(origParent) || [];
      const parentViewTokens = branchViewTokensOf(parentChildren, updatedMap, idPrefix, estimate);
      if (parentViewTokens > limits.branchViewBudget) {
        depthOverflowSuggested = true;
        warnings.push(
          `Branch "${origParent}" view is ~${parentViewTokens} tokens (limit ${limits.branchViewBudget}) after depth-limit split; consider running a full build (faber-memory tree build).`,
        );
      }
    } else {
      depthOverflowSuggested = true;
      warnings.push(
        `Top-level branch "${branch.slug}" view is ~${viewTokens} tokens (limit ${limits.branchViewBudget}) at maximum depth; consider running a full build (faber-memory tree build).`,
      );
    }
  }

  // Step 5: Refresh stale descriptions when requested (CTI-126)
  if (options.refreshStale) {
    const tempTree: SummaryTree = {
      formatVersion: SUMMARY_TREE_FORMAT_VERSION,
      categories,
    };
    const staleSlugs = findStaleCategories(tempTree, sortedItems, renderLine);
    const updatedMap = getChildrenMap(categories);
    for (const slug of staleSlugs) {
      const cat = categories.find((c) => c.slug === slug);
      if (!cat) continue;
      const children = updatedMap.get(slug) || [];
      const lines =
        children.length > 0
          ? children.map((c) => `- ${c.title}: ${c.description}`)
          : (cat.members || [])
              .map((id) => itemsById.get(id))
              .filter((it): it is TreeItem => Boolean(it))
              .map((it) => renderLine(it));
      if (lines.length === 0) continue;

      const prompt = [
        `TASK: REFRESH_DESCRIPTION (${cat.title})`,
        `Write an updated one- or two-sentence description (at most ${limits.maxDescriptionLength} characters) for category "${cat.title}" based on its current contents.`,
        `Reply with JSON only: {"description": "..."}`,
        ``,
        ...lines,
      ].join('\n');

      const res = await callWithRetry(
        client,
        prompt,
        (raw) => {
          try {
            const obj = extractJsonObject(raw) as Record<string, unknown>;
            const description =
              typeof obj.description === 'string' ? obj.description.replace(/\s+/g, ' ').trim() : '';
            const errs: string[] = [];
            if (!description) errs.push('description must be non-empty');
            if (description.length > limits.maxDescriptionLength) {
              errs.push(`description exceeds ${limits.maxDescriptionLength} characters`);
            }
            errs.push(...checkTextHygiene(description, 'description', options.checkHygiene));
            return errs.length > 0 ? { ok: false, errors: errs } : { ok: true, value: description };
          } catch (e) {
            return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
          }
        },
        tracker,
        estimate,
        options,
      );
      if (!res.ok) {
        return {
          ok: false,
          errors: res.errors,
          warnings,
          failedStep: `refresh-${slug}`,
          inputCapExceeded: res.inputCapExceeded,
          callsMade: tracker.callsMade,
          inputTokens: tracker.inputTokens,
        };
      }
      cat.description = res.value;
    }
  }

  categories.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const finalTree = refreshFingerprints(
    {
      formatVersion: SUMMARY_TREE_FORMAT_VERSION,
      client: client.name,
      ...(client.model ? { model: client.model } : {}),
      categories,
    },
    sortedItems,
    renderLine,
  );

  const drift = checkFullBuildSuggestion(finalTree, sortedItems, renderLine, estimate);
  if (drift.suggestFullBuild) {
    for (const r of drift.reasons) warnings.push(`${r} Consider running faber-memory tree build.`);
  }

  return {
    ok: true,
    tree: finalTree,
    errors: [],
    warnings,
    suggestFullBuild: drift.suggestFullBuild || depthOverflowSuggested,
    callsMade: tracker.callsMade,
    inputTokens: tracker.inputTokens,
  };
}
