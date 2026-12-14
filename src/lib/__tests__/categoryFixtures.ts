import type { CategoryRow } from '../data'
import {
  legacyParentName,
  templateParents
} from '../categoryTemplate'

export const makeCategory = (
  input: Partial<CategoryRow> & { id: string; name: string }
): CategoryRow => ({
  household_id: 'h1',
  kind: 'expense',
  icon: null,
  parent_id: null,
  display_name: null,
  color: null,
  sort_order: 0,
  default_collapsed: false,
  archived_at: null,
  ...input
})

export const templateParentId = (slug: string) => `tpl-parent-${slug}`
export const templateLeafId = (slug: string) => `tpl-leaf-${slug}`

/** Deterministic row set mirroring the 0009 migration template. */
export const templateCategoryRows = (
  householdId = 'h1'
): CategoryRow[] =>
  templateParents.flatMap((parent) => {
    const parentId = templateParentId(
      parent.name.replace('__tpl.parent.', '')
    )
    return [
      makeCategory({
        id: parentId,
        household_id: householdId,
        name: parent.name,
        kind: parent.kind,
        icon: parent.icon,
        display_name: parent.displayName,
        color: parent.color,
        sort_order: parent.sortOrder,
        default_collapsed: parent.defaultCollapsed
      }),
      ...parent.leaves.map((leaf) =>
        makeCategory({
          id: templateLeafId(leaf.name.replace('__tpl.leaf.', '')),
          household_id: householdId,
          name: leaf.name,
          kind: leaf.kind,
          icon: leaf.icon,
          display_name: leaf.displayName,
          color: leaf.color,
          sort_order: leaf.sortOrder,
          parent_id: parentId
        })
      )
    ]
  })

export const legacyRows = (
  householdId = 'h1',
  kind: 'expense' | 'income' = 'expense',
  legacyLeaves: { id: string; name: string; displayName: string }[] = []
): CategoryRow[] => {
  const parentId = `legacy-parent-${kind}`
  return [
    makeCategory({
      id: parentId,
      household_id: householdId,
      name: legacyParentName(kind),
      kind,
      icon: '🗂️',
      display_name: '未细分',
      color: '#D9D9CC',
      sort_order: 100000
    }),
    ...legacyLeaves.map((leaf, index) =>
      makeCategory({
        id: leaf.id,
        household_id: householdId,
        name: leaf.name,
        kind,
        display_name: leaf.displayName,
        sort_order: index,
        parent_id: parentId
      })
    )
  ]
}
