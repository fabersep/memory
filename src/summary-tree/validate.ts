import * as crypto from 'node:crypto';
import {
  CategoryNode,
  defaultItemLineRenderer,
  defaultTokenEstimator,
  HygieneChecker,
  ItemLineRenderer,
  resolveLimits,
  SUMMARY_TREE_FORMAT_VERSION,
  SummaryTree,
  TokenEstimator,
  TreeItem,
  TreeLimits,
  ValidationIssue,
  ValidationResult,
} from './types.js';

export const CATEGORY_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,59}$/;

export function computeLeafFingerprint(
  members: string[],
  itemsById: Map<string, TreeItem>,
  renderLine: ItemLineRenderer = defaultItemLineRenderer,
): string {
  const sorted = [...new Set(members)].sort();
  const payload = sorted
    .map((id) => {
      const item = itemsById.get(id);
      return item ? `${id}\t${renderLine(item)}` : `${id}\t<missing>`;
    })
    .join('\n');
  return crypto.createHash('sha256').update(`leaf\n${payload}`, 'utf8').digest('hex').slice(0, 16);
}

export function computeBranchFingerprint(children: CategoryNode[]): string {
  const sorted = [...children].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const payload = sorted.map((c) => `${c.slug}\t${c.title}\t${c.description}`).join('\n');
  return crypto.createHash('sha256').update(`branch\n${payload}`, 'utf8').digest('hex').slice(0, 16);
}

export function getChildrenMap(categories: CategoryNode[]): Map<string, CategoryNode[]> {
  const map = new Map<string, CategoryNode[]>();
  for (const cat of categories) {
    if (cat.parent) {
      const list = map.get(cat.parent) || [];
      list.push(cat);
      map.set(cat.parent, list);
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  }
  return map;
}

export function isBranchCategory(cat: CategoryNode, childrenMap: Map<string, CategoryNode[]>): boolean {
  return (childrenMap.get(cat.slug)?.length || 0) > 0;
}

export function refreshFingerprints(
  tree: SummaryTree,
  items: TreeItem[],
  renderLine: ItemLineRenderer = defaultItemLineRenderer,
): SummaryTree {
  const itemsById = new Map(items.map((it) => [it.id, it]));
  const childrenMap = getChildrenMap(tree.categories);
  const categories = tree.categories.map((cat) => {
    const children = childrenMap.get(cat.slug) || [];
    const fingerprint =
      children.length > 0
        ? computeBranchFingerprint(children)
        : computeLeafFingerprint(cat.members || [], itemsById, renderLine);
    return { ...cat, fingerprint };
  });
  return { ...tree, categories };
}

export function findStaleCategories(
  tree: SummaryTree,
  items: TreeItem[],
  renderLine: ItemLineRenderer = defaultItemLineRenderer,
): string[] {
  const itemsById = new Map(items.map((it) => [it.id, it]));
  const childrenMap = getChildrenMap(tree.categories);
  const stale: string[] = [];
  for (const cat of tree.categories) {
    const children = childrenMap.get(cat.slug) || [];
    const expected =
      children.length > 0
        ? computeBranchFingerprint(children)
        : computeLeafFingerprint(cat.members || [], itemsById, renderLine);
    if (cat.fingerprint !== expected) {
      stale.push(cat.slug);
    }
  }
  stale.sort();
  return stale;
}

/**
 * Enforces the first-3-leaves-in-identifier-order rule (FR-03 / CTI-029 / CTI-030).
 * Returns a map from itemId -> allowed leaf slugs (at most maxMembership),
 * and a map from leafSlug -> effective member itemIds.
 */
/**
 * 12 FR-06: full-build proposal gate. Returns the expected item ids that no leaf of the tree holds
 * (in the given order). Only full builds must place every item; general validation still allows
 * items added after a tree was committed.
 */
export function findMissingBuildItems(tree: SummaryTree, expectedIds: string[]): string[] {
  const { itemLeaves } = normalizeMemberships(tree, Number.MAX_SAFE_INTEGER);
  return expectedIds.filter((id) => !itemLeaves.has(id));
}

export function normalizeMemberships(
  tree: SummaryTree,
  maxMembership = 3,
): {
  itemLeaves: Map<string, string[]>;
  leafMembers: Map<string, string[]>;
  overCapItems: Map<string, string[]>;
} {
  const childrenMap = getChildrenMap(tree.categories);
  const leaves = tree.categories
    .filter((c) => !isBranchCategory(c, childrenMap))
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

  const rawItemLeaves = new Map<string, string[]>();
  for (const leaf of leaves) {
    const seenInLeaf = new Set<string>();
    for (const memberId of leaf.members || []) {
      if (seenInLeaf.has(memberId)) continue;
      seenInLeaf.add(memberId);
      const list = rawItemLeaves.get(memberId) || [];
      list.push(leaf.slug);
      rawItemLeaves.set(memberId, list);
    }
  }

  const itemLeaves = new Map<string, string[]>();
  const overCapItems = new Map<string, string[]>();
  const leafMembers = new Map<string, string[]>();
  for (const leaf of leaves) {
    leafMembers.set(leaf.slug, []);
  }

  for (const [itemId, slugs] of rawItemLeaves.entries()) {
    const kept = slugs.slice(0, maxMembership);
    itemLeaves.set(itemId, kept);
    if (slugs.length > maxMembership) {
      overCapItems.set(itemId, slugs);
    }
    for (const slug of kept) {
      leafMembers.get(slug)!.push(itemId);
    }
  }

  return { itemLeaves, leafMembers, overCapItems };
}

export function getCategoryDepth(
  slug: string,
  bySlug: Map<string, CategoryNode>,
  maxHops = 16,
): { depth: number; cycle: boolean } {
  let depth = 1;
  let current = bySlug.get(slug);
  const visited = new Set<string>([slug]);
  while (current?.parent) {
    if (visited.has(current.parent)) {
      return { depth, cycle: true };
    }
    visited.add(current.parent);
    const parent = bySlug.get(current.parent);
    if (!parent) break;
    depth++;
    if (depth > maxHops) return { depth, cycle: true };
    current = parent;
  }
  return { depth, cycle: false };
}

export function getCategoryPath(slug: string, bySlug: Map<string, CategoryNode>): string[] {
  const titles: string[] = [];
  const visited = new Set<string>();
  let current = bySlug.get(slug);
  while (current && !visited.has(current.slug)) {
    visited.add(current.slug);
    titles.unshift(current.title);
    current = current.parent ? bySlug.get(current.parent) : undefined;
  }
  return titles;
}

export interface ValidateTreeOptions {
  limits?: Partial<TreeLimits>;
  renderItemLine?: ItemLineRenderer;
  estimateTokens?: TokenEstimator;
  checkHygiene?: HygieneChecker;
  idPrefix?: string;
}

export function validateTree(
  rawTree: unknown,
  items?: TreeItem[],
  options: ValidateTreeOptions = {},
): ValidationResult {
  const limits = resolveLimits(options.limits);
  const renderLine = options.renderItemLine || defaultItemLineRenderer;
  const estimate = options.estimateTokens || defaultTokenEstimator;
  const idPrefix = options.idPrefix || 'cat:';
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!rawTree || typeof rawTree !== 'object' || Array.isArray(rawTree)) {
    errors.push({
      severity: 'error',
      code: 'invalid_format',
      message: 'Tree file must be a JSON object.',
    });
    return { valid: false, errors, warnings };
  }

  const obj = rawTree as Record<string, unknown>;
  if (typeof obj.formatVersion !== 'number' || !Number.isInteger(obj.formatVersion)) {
    errors.push({
      severity: 'error',
      code: 'invalid_format',
      message: 'Tree file is missing integer formatVersion.',
    });
    return { valid: false, errors, warnings };
  }
  if (obj.formatVersion !== SUMMARY_TREE_FORMAT_VERSION) {
    errors.push({
      severity: 'error',
      code: 'unknown_version',
      message: `Tree file uses formatVersion ${obj.formatVersion}, which needs a newer version (supported: ${SUMMARY_TREE_FORMAT_VERSION}).`,
    });
    return { valid: false, errors, warnings, unknownVersion: true };
  }
  if (!Array.isArray(obj.categories)) {
    errors.push({
      severity: 'error',
      code: 'invalid_format',
      message: 'Tree file is missing a categories array.',
    });
    return { valid: false, errors, warnings };
  }

  const categories = obj.categories as CategoryNode[];
  const bySlug = new Map<string, CategoryNode>();

  for (let i = 0; i < categories.length; i++) {
    const cat = categories[i] as unknown as Record<string, unknown>;
    if (!cat || typeof cat !== 'object' || Array.isArray(cat)) {
      errors.push({
        severity: 'error',
        code: 'invalid_category',
        message: `Category at index ${i} must be an object.`,
      });
      continue;
    }
    const slug = typeof cat.slug === 'string' ? cat.slug : '';
    if (!slug || !CATEGORY_SLUG_REGEX.test(slug) || slug.length > limits.maxSlugLength) {
      errors.push({
        severity: 'error',
        code: 'invalid_slug',
        category: slug || `#${i}`,
        message: `Invalid category slug "${slug}": must be lower-case letters, digits and hyphens, at most ${limits.maxSlugLength} characters.`,
      });
    } else if (bySlug.has(slug)) {
      errors.push({
        severity: 'error',
        code: 'duplicate_slug',
        category: slug,
        message: `Duplicate category identifier "${slug}".`,
      });
    } else {
      bySlug.set(slug, cat as unknown as CategoryNode);
    }

    const title = typeof cat.title === 'string' ? cat.title.trim() : '';
    if (!title) {
      errors.push({
        severity: 'error',
        code: 'missing_title',
        category: slug || `#${i}`,
        message: `Category "${slug || `#${i}`}" is missing a title.`,
      });
    } else if (title.length > limits.maxTitleLength) {
      errors.push({
        severity: 'error',
        code: 'title_too_long',
        category: slug,
        message: `Category "${slug}" title exceeds ${limits.maxTitleLength} characters (${title.length}).`,
      });
    }

    const desc = typeof cat.description === 'string' ? cat.description.trim() : '';
    if (!desc) {
      errors.push({
        severity: 'error',
        code: 'missing_description',
        category: slug || `#${i}`,
        message: `Category "${slug || `#${i}`}" is missing a description.`,
      });
    } else if (desc.length > limits.maxDescriptionLength) {
      errors.push({
        severity: 'error',
        code: 'description_too_long',
        category: slug,
        message: `Category "${slug}" description exceeds ${limits.maxDescriptionLength} characters (${desc.length}).`,
      });
    }

    if (cat.members !== undefined && !Array.isArray(cat.members)) {
      errors.push({
        severity: 'error',
        code: 'invalid_members',
        category: slug,
        message: `Category "${slug}" members must be an array of identifiers.`,
      });
    }

    if (options.checkHygiene && (title || desc)) {
      const findings = options.checkHygiene(`${title}\n${desc}`);
      for (const f of findings) {
        errors.push({
          severity: 'error',
          code: 'hygiene',
          category: slug,
          message: `Hygiene error in category "${slug}": ${f.message}${f.redactedSnippet ? ` (${f.redactedSnippet})` : ''}`,
        });
      }
    }
  }

  // Parent references, cycles, depth, branch-with-members
  const childrenMap = new Map<string, CategoryNode[]>();
  for (const cat of bySlug.values()) {
    if (cat.parent) {
      if (!bySlug.has(cat.parent)) {
        errors.push({
          severity: 'error',
          code: 'unknown_parent',
          category: cat.slug,
          message: `Category "${cat.slug}" references unknown parent "${cat.parent}".`,
        });
      } else {
        const list = childrenMap.get(cat.parent) || [];
        list.push(cat);
        childrenMap.set(cat.parent, list);
      }
    }
  }

  const reportedCycle = new Set<string>();
  for (const cat of bySlug.values()) {
    const { depth, cycle } = getCategoryDepth(cat.slug, bySlug);
    if (cycle) {
      if (!reportedCycle.has(cat.slug)) {
        reportedCycle.add(cat.slug);
        errors.push({
          severity: 'error',
          code: 'parent_cycle',
          category: cat.slug,
          message: `Parent cycle detected involving category "${cat.slug}".`,
        });
      }
    } else if (depth > limits.maxDepth) {
      errors.push({
        severity: 'error',
        code: 'max_depth_exceeded',
        category: cat.slug,
        message: `Category "${cat.slug}" is at depth ${depth}, exceeding the maximum of ${limits.maxDepth} levels.`,
      });
    }

    const hasChildren = (childrenMap.get(cat.slug)?.length || 0) > 0;
    const hasMembers = Array.isArray(cat.members) && cat.members.length > 0;
    if (hasChildren && hasMembers) {
      errors.push({
        severity: 'error',
        code: 'branch_with_members',
        category: cat.slug,
        message: `Branch category "${cat.slug}" has both subcategories and members.`,
      });
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings };
  }

  const tree = rawTree as SummaryTree;
  const { itemLeaves, leafMembers, overCapItems } = normalizeMemberships(tree, limits.maxMembership);

  // Over 3 leaves rule -> warning (first 3 in identifier order are used)
  for (const [itemId, slugs] of overCapItems.entries()) {
    warnings.push({
      severity: 'warning',
      code: 'over_max_membership',
      itemId,
      message: `Entry "${itemId}" is listed in ${slugs.length} leaves (${slugs.join(', ')}); only the first ${limits.maxMembership} in identifier order are used.`,
    });
  }

  if (items) {
    const itemsById = new Map(items.map((it) => [it.id, it]));
    let totalPlacements = 0;
    const placedItems = new Set<string>();

    for (const cat of tree.categories) {
      const children = childrenMap.get(cat.slug) || [];
      if (children.length > 0) {
        // Check branch view token budget
        const viewLines = children.map((child) => {
          const grandChildren = childrenMap.get(child.slug) || [];
          const inside =
            grandChildren.length > 0
              ? ` (inside: ${grandChildren.map((g) => `\`${idPrefix}${g.slug}\` ${g.title}`).join(', ')})`
              : '';
          return `- \`${idPrefix}${child.slug}\` ${child.title}: ${child.description}${inside}`;
        });
        const viewTokens = estimate(viewLines.join('\n'));
        if (viewTokens > limits.branchViewBudget) {
          warnings.push({
            severity: 'warning',
            code: 'oversized_branch',
            category: cat.slug,
            message: `Branch "${cat.slug}" view is ~${viewTokens} tokens (limit ${limits.branchViewBudget}).`,
          });
        }
      } else {
        const members = leafMembers.get(cat.slug) || [];
        let leafTokens = 0;
        let renderableCount = 0;
        for (const m of members) {
          const item = itemsById.get(m);
          if (!item) {
            warnings.push({
              severity: 'warning',
              code: 'missing_member',
              category: cat.slug,
              itemId: m,
              message: `Category "${cat.slug}" lists member "${m}" which is not an active listed entry.`,
            });
            continue;
          }
          renderableCount++;
          placedItems.add(m);
          totalPlacements++;
          leafTokens += estimate(renderLine(item));
        }
        if (renderableCount === 0) {
          warnings.push({
            severity: 'warning',
            code: 'empty_category',
            category: cat.slug,
            message: `Category "${cat.slug}" has no renderable members and will be hidden.`,
          });
        } else if (leafTokens > limits.leafBudget) {
          warnings.push({
            severity: 'warning',
            code: 'oversized_leaf',
            category: cat.slug,
            message: `Leaf "${cat.slug}" is ~${leafTokens} tokens (limit ${limits.leafBudget}).`,
          });
        }
      }
    }

    if (placedItems.size > 0) {
      const avg = totalPlacements / placedItems.size;
      if (avg > limits.avgMembershipWarn) {
        warnings.push({
          severity: 'warning',
          code: 'high_avg_membership',
          message: `Average leaf membership is ${avg.toFixed(2)} (above ${limits.avgMembershipWarn}).`,
        });
      }
    }

    const stale = findStaleCategories(tree, items, renderLine);
    for (const slug of stale) {
      warnings.push({
        severity: 'warning',
        code: 'stale_category',
        category: slug,
        message: `Category "${slug}" is stale (its members or subcategories changed since its description was written).`,
      });
    }
  }

  return { valid: true, errors, warnings };
}
