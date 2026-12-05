import {
  CategoryNode,
  CategoryViewResult,
  compareTreeItems,
  defaultItemLineRenderer,
  defaultTokenEstimator,
  RenderCategoryViewOptions,
  RenderTreeOptions,
  RenderTreeResult,
  resolveLimits,
  SummaryTree,
  TreeItem,
} from './types.js';
import { getCategoryPath, getChildrenMap, normalizeMemberships } from './validate.js';

export function formatCategoryLine(
  cat: CategoryNode,
  visibleChildren: CategoryNode[],
  idPrefix: string,
  includeInside: boolean,
): string {
  const base = `- \`${idPrefix}${cat.slug}\` ${cat.title}: ${cat.description}`;
  if (!includeInside || visibleChildren.length === 0) {
    return base;
  }
  const inside = visibleChildren
    .map((c) => `\`${idPrefix}${c.slug}\` ${c.title}`)
    .join(', ');
  return `${base} (inside: ${inside})`;
}

/**
 * Computes which categories have at least one renderable item anywhere below them.
 */
function computeVisibility(
  tree: SummaryTree,
  itemsById: Map<string, TreeItem>,
  leafMembers: Map<string, string[]>,
): {
  visibleSlugs: Set<string>;
  childrenMap: Map<string, CategoryNode[]>;
  unrenderableMembers: { category: string; itemId: string }[];
  hiddenCategories: string[];
} {
  const childrenMap = getChildrenMap(tree.categories);
  const bySlug = new Map(tree.categories.map((c) => [c.slug, c]));
  const unrenderableMembers: { category: string; itemId: string }[] = [];
  const leafHasRenderable = new Map<string, boolean>();

  for (const cat of tree.categories) {
    const children = childrenMap.get(cat.slug) || [];
    if (children.length === 0) {
      const members = leafMembers.get(cat.slug) || [];
      let count = 0;
      for (const m of members) {
        if (itemsById.has(m)) {
          count++;
        } else {
          unrenderableMembers.push({ category: cat.slug, itemId: m });
        }
      }
      leafHasRenderable.set(cat.slug, count > 0);
    }
  }

  const visibleSlugs = new Set<string>();
  const memo = new Map<string, boolean>();

  function isVisible(slug: string, stack = new Set<string>()): boolean {
    if (memo.has(slug)) return memo.get(slug)!;
    if (stack.has(slug)) return false;
    stack.add(slug);
    const children = childrenMap.get(slug) || [];
    let vis = false;
    if (children.length === 0) {
      vis = leafHasRenderable.get(slug) === true;
    } else {
      for (const child of children) {
        if (isVisible(child.slug, stack)) vis = true;
      }
    }
    memo.set(slug, vis);
    if (vis) visibleSlugs.add(slug);
    return vis;
  }

  for (const cat of bySlug.values()) {
    isVisible(cat.slug);
  }

  const hiddenCategories = tree.categories
    .filter((c) => !visibleSlugs.has(c.slug))
    .map((c) => c.slug)
    .sort();

  return { visibleSlugs, childrenMap, unrenderableMembers, hiddenCategories };
}

function assembleSectionText(
  categoriesLines: string[],
  alwaysOpenBlocks: { slug: string; title: string; lines: string[] }[],
  unplacedLines: string[],
): string {
  const parts: string[] = [];
  if (categoriesLines.length > 0) {
    parts.push(`### Categories\n\n${categoriesLines.join('\n')}`);
  }
  for (const block of alwaysOpenBlocks) {
    if (block.lines.length > 0) {
      parts.push(`#### ${block.title}\n\n${block.lines.join('\n')}`);
    }
  }
  if (unplacedLines.length > 0) {
    parts.push(unplacedLines.join('\n'));
  }
  return parts.join('\n\n');
}

/**
 * Deterministic, zero-model rendering of a tree section under a token budget (FR-04).
 * Drop order when over budget:
 * 1. Always-open blocks from the last
 * 2. `inside` parts from the last top-level category line
 * 3. Unplaced lines from the last
 * 4. Top-level category lines from the last
 */
export function renderTreeSection(
  tree: SummaryTree,
  items: TreeItem[],
  options: RenderTreeOptions,
): RenderTreeResult {
  const limits = resolveLimits(options.limits);
  const renderLine = options.renderItemLine || defaultItemLineRenderer;
  const estimate = options.estimateTokens || defaultTokenEstimator;
  const { idPrefix, budget } = options;

  const sortedItems = [...items].sort(compareTreeItems);
  const itemsById = new Map(sortedItems.map((it) => [it.id, it]));
  const { itemLeaves, leafMembers } = normalizeMemberships(tree, limits.maxMembership);
  const { visibleSlugs, childrenMap, unrenderableMembers, hiddenCategories } = computeVisibility(
    tree,
    itemsById,
    leafMembers,
  );

  const visibleChildrenOf = (slug: string): CategoryNode[] =>
    (childrenMap.get(slug) || []).filter((c) => visibleSlugs.has(c.slug));

  const topLevel = tree.categories
    .filter((c) => !c.parent && visibleSlugs.has(c.slug))
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

  // Build mutable state for drop passes
  const catState = topLevel.map((cat) => {
    const visChildren = visibleChildrenOf(cat.slug);
    return {
      cat,
      visChildren,
      includeInside: visChildren.length > 0,
      kept: true,
    };
  });

  // Always-open categories in identifier order
  const alwaysOpenState = tree.categories
    .filter((c) => c.alwaysOpen && visibleSlugs.has(c.slug))
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map((cat) => {
      const visChildren = visibleChildrenOf(cat.slug);
      let lines: string[];
      if (visChildren.length > 0) {
        lines = visChildren.map((child) =>
          formatCategoryLine(child, visibleChildrenOf(child.slug), idPrefix, true),
        );
      } else {
        const memberIds = leafMembers.get(cat.slug) || [];
        const memberItems = memberIds
          .map((id) => itemsById.get(id))
          .filter((it): it is TreeItem => Boolean(it))
          .sort(compareTreeItems);
        lines = memberItems.map((it) => renderLine(it));
      }
      return { slug: cat.slug, title: cat.title, lines, kept: true };
    })
    .filter((b) => b.lines.length > 0);

  // Unplaced items: active items in 0 visible leaves
  const unplacedItems = sortedItems.filter((it) => {
    const leaves = itemLeaves.get(it.id) || [];
    return !leaves.some((slug) => visibleSlugs.has(slug));
  });
  const unplacedState = unplacedItems.map((it) => ({
    id: it.id,
    line: renderLine(it),
    kept: true,
  }));

  const dropped = {
    alwaysOpen: [] as string[],
    insideParts: [] as string[],
    unplaced: [] as string[],
    categories: [] as string[],
  };

  const currentLines = () => {
    const categoriesLines = catState
      .filter((s) => s.kept)
      .map((s) => formatCategoryLine(s.cat, s.visChildren, idPrefix, s.includeInside));
    const alwaysOpenBlocks = alwaysOpenState
      .filter((b) => b.kept)
      .map((b) => ({ slug: b.slug, title: b.title, lines: b.lines }));
    const unplacedLines = unplacedState.filter((u) => u.kept).map((u) => u.line);
    const text = assembleSectionText(categoriesLines, alwaysOpenBlocks, unplacedLines);
    const tokens = text ? estimate(text) : 0;
    return { categoriesLines, alwaysOpenBlocks, unplacedLines, text, tokens };
  };

  // Pass 1: drop always-open blocks from the last
  for (let i = alwaysOpenState.length - 1; i >= 0; i--) {
    if (currentLines().tokens <= budget) break;
    alwaysOpenState[i].kept = false;
    dropped.alwaysOpen.push(alwaysOpenState[i].slug);
  }

  // Pass 2: drop `inside` parts from the last category line
  for (let i = catState.length - 1; i >= 0; i--) {
    if (currentLines().tokens <= budget) break;
    if (catState[i].includeInside) {
      catState[i].includeInside = false;
      dropped.insideParts.push(catState[i].cat.slug);
    }
  }

  // Pass 3: drop unplaced lines from the last
  for (let i = unplacedState.length - 1; i >= 0; i--) {
    if (currentLines().tokens <= budget) break;
    unplacedState[i].kept = false;
    dropped.unplaced.push(unplacedState[i].id);
  }

  // Pass 4: drop category lines from the last
  for (let i = catState.length - 1; i >= 0; i--) {
    if (currentLines().tokens <= budget) break;
    catState[i].kept = false;
    dropped.categories.push(catState[i].cat.slug);
  }

  const final = currentLines();
  const anyDropped =
    dropped.alwaysOpen.length > 0 ||
    dropped.insideParts.length > 0 ||
    dropped.unplaced.length > 0 ||
    dropped.categories.length > 0;

  return {
    categoriesLines: final.categoriesLines,
    alwaysOpenBlocks: final.alwaysOpenBlocks,
    unplacedLines: final.unplacedLines,
    text: final.text,
    estimatedTokens: final.tokens,
    dropped,
    anyDropped,
    shownCategorySlugs: catState.filter((s) => s.kept).map((s) => s.cat.slug),
    shownUnplacedIds: unplacedState.filter((u) => u.kept).map((u) => u.id),
    unrenderableMembers,
    hiddenCategories,
  };
}

/**
 * Renders a single category view for `memory_get` (FR-05).
 * Returns null if the category does not exist or has no renderable content.
 */
export function renderCategoryView(
  tree: SummaryTree,
  slug: string,
  items: TreeItem[],
  options: RenderCategoryViewOptions,
): CategoryViewResult | null {
  const renderLine = options.renderItemLine || defaultItemLineRenderer;
  const { idPrefix } = options;
  const bySlug = new Map(tree.categories.map((c) => [c.slug, c]));
  const cat = bySlug.get(slug);
  if (!cat) return null;

  const sortedItems = [...items].sort(compareTreeItems);
  const itemsById = new Map(sortedItems.map((it) => [it.id, it]));
  const { leafMembers } = normalizeMemberships(tree);
  const { visibleSlugs, childrenMap } = computeVisibility(tree, itemsById, leafMembers);

  const visibleChildrenOf = (s: string): CategoryNode[] =>
    (childrenMap.get(s) || []).filter((c) => visibleSlugs.has(c.slug));

  const pathTitles = getCategoryPath(slug, bySlug);
  const allChildren = childrenMap.get(slug) || [];
  const isBranch = allChildren.length > 0;

  let lines: string[];
  if (isBranch) {
    const visChildren = visibleChildrenOf(slug);
    lines = visChildren.map((child) =>
      formatCategoryLine(child, visibleChildrenOf(child.slug), idPrefix, true),
    );
  } else {
    const memberIds = leafMembers.get(slug) || [];
    const memberItems = memberIds
      .map((id) => itemsById.get(id))
      .filter((it): it is TreeItem => Boolean(it))
      .sort(compareTreeItems);
    lines = memberItems.map((it) => renderLine(it));
  }

  const header = `${pathTitles.join(' > ')}\n${cat.description}`;
  const text = lines.length > 0 ? `${header}\n\n${lines.join('\n')}` : header;

  return {
    id: `${idPrefix}${cat.slug}`,
    slug: cat.slug,
    title: cat.title,
    path: pathTitles,
    description: cat.description,
    kind: isBranch ? 'branch' : 'leaf',
    lines,
    text,
  };
}
