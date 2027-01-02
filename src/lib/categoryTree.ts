import { canonicalId, type CategoryKind } from './categories'
import type { CategoryRow } from './data'
import type { TransactionRecord } from './budget'
import {
  fallbackLeafName,
  isLegacyInternalName,
  isSystemInternalName,
  legacyParentName,
  legacyTemplateLeafAliases
} from './categoryTemplate'

/**
 * Pure, database-independent helpers for the two-level category taxonomy.
 *
 * The only supported shape is: root parent -> leaf child. A category with a
 * parent may not itself be a parent; a row whose parent does not exist, belongs
 * to another household, or has a different kind is rejected instead of being
 * silently repaired. Archived rows stay in the tree so historical data can
 * still be displayed.
 */
export interface CategoryTree {
  rows: CategoryRow[]
  byId: Map<string, CategoryRow>
  childrenByParent: Map<string, CategoryRow[]>
  roots: CategoryRow[]
  parents: CategoryRow[]
  leaves: CategoryRow[]
  activeParents: CategoryRow[]
  activeLeaves: CategoryRow[]
  activeTemplateLeaves: CategoryRow[]
  legacyParents: CategoryRow[]
  paths: Map<string, string>
}

export const categoryDisplayName = (row: CategoryRow): string =>
  (row.display_name ?? '').trim() || row.name

export const categoryIcon = (row: CategoryRow): string => row.icon || '🏷️'

export const categoryColor = (row: CategoryRow): string =>
  row.color || '#E8E8D8'

export const isArchivedCategory = (row: CategoryRow): boolean =>
  Boolean(row.archived_at)

/**
 * Collapsed-by-default groups are opt-in UI sections (currently 其他生活).
 * Cached rows written before 0010 have no field, so a missing value is false.
 */
export const isDefaultCollapsedCategory = (
  row: CategoryRow | null | undefined
): boolean => row?.default_collapsed === true

export const isParentCategory = (row: CategoryRow): boolean => !row.parent_id

export const isLegacyParent = (row: CategoryRow): boolean =>
  row.name === legacyParentName(row.kind) || isLegacyInternalName(row.name)

export const isSystemCategory = (row: CategoryRow): boolean =>
  isSystemInternalName(row.name)

export const isLegacyLeaf = (tree: CategoryTree, row: CategoryRow): boolean => {
  if (!row.parent_id) return false
  const parent = tree.byId.get(row.parent_id)
  return Boolean(parent && isLegacyParent(parent))
}

const compareRows = (left: CategoryRow, right: CategoryRow): number => {
  if (left.sort_order !== right.sort_order) {
    return left.sort_order - right.sort_order
  }
  const leftName = categoryDisplayName(left)
  const rightName = categoryDisplayName(right)
  return leftName.localeCompare(rightName, 'zh-CN')
}

const mapFor = (rows: CategoryRow[]): Map<string, CategoryRow> =>
  new Map(rows.map((row) => [row.id, row]))

export const buildCategoryTree = (rows: CategoryRow[]): CategoryTree => {
  const byId = mapFor(rows)
  const childrenByParent = new Map<string, CategoryRow[]>()

  for (const row of rows) {
    if (!row.parent_id) continue
    const parent = byId.get(row.parent_id)
    if (!parent) {
      throw new Error(`分类父级不存在：${categoryDisplayName(row)}`)
    }
    if (parent.household_id !== row.household_id) {
      throw new Error(`分类「${categoryDisplayName(row)}」的父级属于其他家庭`)
    }
    if (parent.kind !== row.kind) {
      throw new Error(`分类「${categoryDisplayName(row)}」的父级类型不一致`)
    }
    if (parent.parent_id) {
      throw new Error('分类最多支持两级')
    }
    const list = childrenByParent.get(parent.id) ?? []
    list.push(row)
    childrenByParent.set(parent.id, list)
  }

  for (const [parentId, children] of childrenByParent) {
    childrenByParent.set(parentId, [...children].sort(compareRows))
  }

  const roots = rows.filter((row) => !row.parent_id).sort(compareRows)
  const leaves = rows.filter((row) => Boolean(row.parent_id)).sort(compareRows)
  const activeParents = roots.filter((row) => !isArchivedCategory(row))
  const activeLeaves = leaves.filter((row) => !isArchivedCategory(row))
  const legacyParents = roots.filter(isLegacyParent)
  const legacyParentIds = new Set(legacyParents.map((parent) => parent.id))
  const activeTemplateLeaves = activeLeaves.filter(
    (row) =>
      !legacyParentIds.has(row.parent_id as string) &&
      !isLegacyInternalName(row.name) &&
      !isSystemCategory(row)
  )

  const paths = new Map<string, string>()
  for (const row of roots) {
    paths.set(row.id, categoryDisplayName(row))
  }
  for (const row of leaves) {
    const parent = byId.get(row.parent_id as string)
    paths.set(
      row.id,
      parent
        ? `${categoryDisplayName(parent)} › ${categoryDisplayName(row)}`
        : categoryDisplayName(row)
    )
  }

  return {
    rows,
    byId,
    childrenByParent,
    roots,
    parents: roots,
    leaves,
    activeParents,
    activeLeaves,
    activeTemplateLeaves,
    legacyParents,
    paths
  }
}

export const categoryFor = (
  tree: CategoryTree,
  id: string | null | undefined
): CategoryRow | null => (id ? (tree.byId.get(id) ?? null) : null)

export const categoryPath = (
  tree: CategoryTree,
  rowOrId: CategoryRow | string | null | undefined
): string => {
  if (!rowOrId) return ''
  if (typeof rowOrId === 'string') {
    return tree.paths.get(rowOrId) ?? rowOrId
  }
  return tree.paths.get(rowOrId.id) ?? categoryDisplayName(rowOrId)
}

export const childrenOf = (
  tree: CategoryTree,
  parentId: string,
  options: { includeArchived?: boolean } = {}
): CategoryRow[] => {
  const children = tree.childrenByParent.get(parentId) ?? []
  return options.includeArchived
    ? children
    : children.filter((row) => !isArchivedCategory(row))
}

/** Selectable transaction/budget categories: active non-legacy leaves. */
export const selectableLeaves = (
  tree: CategoryTree,
  kind: CategoryKind
): CategoryRow[] => tree.activeTemplateLeaves.filter((row) => row.kind === kind)

/**
 * Resolve the category shown when opening the add/edit form.
 *
 * New transactions intentionally start with no category selected: picking the
 * first leaf in the picker order silently filed entries under an arbitrary
 * category (previously 宠物). The user must choose explicitly (or save an
 * edit that already has a resolvable category).
 */
export const initialCategorySelection = (
  tree: CategoryTree,
  initial?: {
    categoryId?: string | null
    category?: string
    type?: TransactionRecord['type']
  }
): string => {
  if (!initial) return ''
  if (initial.categoryId && tree.byId.has(initial.categoryId)) {
    return initial.categoryId
  }
  const canonical = (initial.category ?? '').trim()
  if (!canonical) return ''
  const kind: CategoryKind = initial.type === 'income' ? 'income' : 'expense'
  const match = tree.rows.find(
    (row) =>
      Boolean(row.parent_id) &&
      row.kind === kind &&
      (row.name === canonical || (row.display_name ?? '').trim() === canonical)
  )
  if (match) return match.id
  return (
    tree.leaves.find((row) => row.kind === kind && row.name === canonical)
      ?.id ?? ''
  )
}

/** Legacy leaves grouped under their read-only 未细分 parent. */
export const legacyLeaves = (
  tree: CategoryTree,
  kind: CategoryKind,
  options: { includeArchived?: boolean } = {}
): CategoryRow[] => {
  const parents = tree.legacyParents.filter((parent) => parent.kind === kind)
  const parentIds = new Set(parents.map((parent) => parent.id))
  return tree.leaves
    .filter(
      (row) =>
        row.kind === kind &&
        Boolean(row.parent_id) &&
        parentIds.has(row.parent_id as string) &&
        (options.includeArchived || !isArchivedCategory(row))
    )
    .sort(compareRows)
}

export const legacyParentFor = (
  tree: CategoryTree,
  kind: CategoryKind
): CategoryRow | null =>
  tree.legacyParents.find((parent) => parent.kind === kind) ?? null

/** Active parents with their selectable leaves, ordered for the picker. */
export interface CategoryGroup {
  parent: CategoryRow
  leaves: CategoryRow[]
}

export interface CategoryGroupDataOptions {
  /** Leaf category id -> positive budget amount in cents. */
  budgetAmounts?: ReadonlyMap<string, number>
  /** Leaf category id -> net expense (expense - refund) in cents. */
  netSpend?: ReadonlyMap<string, number>
}

/**
 * A collapsed group is shown only when at least one of its leaves has a
 * positive budget or non-zero net spend. Used by Home/Stats visibility rules.
 */
export const categoryGroupHasData = (
  group: CategoryGroup,
  options: CategoryGroupDataOptions = {}
): boolean =>
  group.leaves.some((leaf) => {
    const budget = options.budgetAmounts?.get(leaf.id) ?? 0
    const spend = options.netSpend?.get(leaf.id) ?? 0
    return budget > 0 || spend !== 0
  })

export const selectableGroups = (
  tree: CategoryTree,
  kind: CategoryKind
): CategoryGroup[] =>
  tree.activeParents
    .filter((parent) => parent.kind === kind && !isLegacyParent(parent))
    .map((parent) => ({
      parent,
      leaves: childrenOf(tree, parent.id).filter(
        (row) =>
          row.kind === kind &&
          !isLegacyInternalName(row.name) &&
          !isSystemCategory(row)
      )
    }))
    .filter((group) => group.leaves.length > 0)

export interface ImportCategoryResolution {
  category: CategoryRow | null
  /** Which lookup step produced the result. */
  reason:
    'internal' | 'display' | 'template-alias' | 'alias' | 'legacy' | 'fallback'
  /** The requested name could not be matched and fell back to 其他/其他收入. */
  fallback: boolean
}

/**
 * Import/legacy name resolution. Runtime writes always use a UUID; this is
 * only for archives/CSVs that only carry a category name.
 *
 * Order: exact stable internal name -> exact display name -> old 0009
 * template alias -> built-in/legacy alias -> exact legacy name ->
 * 其他/其他收入 fallback. Only leaves are candidates, so a parent display name
 * can never be selected.
 */
export const resolveImportCategory = (
  stored: string,
  kind: CategoryKind,
  tree: CategoryTree,
  opts?: { allowArchived?: boolean }
): ImportCategoryResolution => {
  const allowArchived = opts?.allowArchived !== false
  const value = stored.trim()
  const leaves = tree.leaves.filter(
    (row) =>
      row.kind === kind &&
      !isSystemCategory(row) &&
      (allowArchived || !isArchivedCategory(row))
  )

  if (value) {
    const internal = leaves.find((row) => row.name === value)
    if (internal) {
      return { category: internal, reason: 'internal', fallback: false }
    }

    // Template/custom display names must win over built-in aliases so a
    // user-created label is never silently merged into a built-in category.
    const display = leaves.find(
      (row) =>
        !isLegacyLeaf(tree, row) && (row.display_name ?? '').trim() === value
    )
    if (display) {
      return { category: display, reason: 'display', fallback: false }
    }

    const templateTarget = Object.hasOwn(legacyTemplateLeafAliases, value)
      ? legacyTemplateLeafAliases[value]
      : undefined
    if (templateTarget) {
      const migrated = leaves.find(
        (row) => row.kind === kind && row.name === templateTarget
      )
      if (migrated) {
        return {
          category: migrated,
          reason: 'template-alias',
          fallback: false
        }
      }
    }

    const canonical = canonicalId(value)
    const alias = leaves.find((row) => row.name === canonical)
    if (alias) {
      return { category: alias, reason: 'alias', fallback: false }
    }

    const legacy = tree.leaves.find(
      (row) =>
        row.kind === kind &&
        row.name === value &&
        (allowArchived || !isArchivedCategory(row)) &&
        (isLegacyInternalName(row.name) || isSystemCategory(row))
    )
    if (legacy) {
      return { category: legacy, reason: 'legacy', fallback: false }
    }
  }

  // Fallback must be an active leaf: an archived 其他支出/其他收入 cannot be
  // written by the transaction RPCs (0026), so returning it would only make
  // the whole import fail server-side. Missing → null → clear early error.
  const fallback =
    tree.rows.find(
      (row) =>
        row.name === fallbackLeafName(kind) &&
        row.kind === kind &&
        Boolean(row.parent_id) &&
        !isArchivedCategory(row)
    ) ?? null
  return {
    category: fallback,
    reason: 'fallback',
    fallback: true
  }
}

export interface CategorySpendingChild {
  categoryId: string
  label: string
  cents: number
}

export interface CategorySpendingParent {
  /** Stable key used by charts. */
  key: string
  categoryId: string | null
  label: string
  emoji: string
  color: string
  cents: number
  legacy: boolean
  children: CategorySpendingChild[]
}

const matchLegacyCategory = (
  tree: CategoryTree,
  transaction: TransactionRecord
): CategoryRow | null => {
  if (transaction.categoryId) {
    const direct = tree.byId.get(transaction.categoryId)
    if (direct) return direct
  }
  const canonical = canonicalId(transaction.category)
  return (
    tree.rows.find((row) => row.name === canonical) ??
    tree.rows.find((row) => row.name === transaction.category) ??
    tree.rows.find(
      (row) => (row.display_name ?? '').trim() === transaction.category.trim()
    ) ??
    null
  )
}

/**
 * Stats rollup: chart items are parents, each parent is the net expense of its
 * descendant leaves (expense positive, refund negative). Income and transfer
 * rows are ignored; legacy leaves roll up under 未细分.
 */
export const categorySpendingByParent = (
  transactions: TransactionRecord[],
  tree: CategoryTree
): CategorySpendingParent[] => {
  const byLeaf = new Map<string, { row: CategoryRow | null; cents: number }>()

  for (const transaction of transactions) {
    if (transaction.type !== 'expense' && transaction.type !== 'refund') {
      continue
    }
    const signed =
      transaction.type === 'refund'
        ? -transaction.amountCents
        : transaction.amountCents
    const row = matchLegacyCategory(tree, transaction)
    const key = row?.id ?? `__unknown__:${transaction.category}`
    const existing = byLeaf.get(key)
    if (existing) {
      existing.cents += signed
    } else {
      byLeaf.set(key, { row, cents: signed })
    }
  }

  const groups = new Map<string, CategorySpendingParent>()
  for (const { row, cents } of byLeaf.values()) {
    let parent: CategoryRow | null = null
    let leaf: CategoryRow | null = row
    if (row) {
      if (row.parent_id) {
        parent = tree.byId.get(row.parent_id) ?? null
      } else {
        // Unexpected parent-level transaction: treat it as its own group so no
        // money disappears from the chart.
        parent = row
        leaf = null
      }
    }

    const key = parent?.id ?? '__unknown__'
    const group =
      groups.get(key) ??
      ({
        key,
        categoryId: parent?.id ?? null,
        label: parent ? categoryDisplayName(parent) : '其他',
        emoji: parent ? categoryIcon(parent) : '🏷️',
        color: parent ? categoryColor(parent) : '#D9D9CC',
        cents: 0,
        legacy: parent ? isLegacyParent(parent) : false,
        children: []
      } satisfies CategorySpendingParent)

    group.cents += cents
    group.children.push({
      categoryId: leaf?.id ?? key,
      label: leaf ? categoryDisplayName(leaf) : group.label,
      cents
    })
    groups.set(key, group)
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      children: group.children.sort((left, right) => right.cents - left.cents)
    }))
    .sort((left, right) => {
      if (left.legacy !== right.legacy) return left.legacy ? 1 : -1
      if (left.cents !== right.cents) return right.cents - left.cents
      return left.label.localeCompare(right.label, 'zh-CN')
    })
}
