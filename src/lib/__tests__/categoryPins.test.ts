import { describe, expect, it } from 'vitest'
import { buildCategoryTree } from '../categoryTree'
import { MAX_PINS, pinsKey, prunePins, togglePin } from '../categoryPins'
import {
  legacyRows,
  makeCategory,
  templateCategoryRows
} from './categoryFixtures'

const tree = buildCategoryTree([
  ...templateCategoryRows(),
  ...legacyRows('h1', 'expense', [
    { id: 'legacy-dining', name: 'Dining', displayName: '吃饭' }
  ])
])

const leafIds = tree.activeTemplateLeaves
  .filter((row) => row.kind === 'expense')
  .map((row) => row.id)
const parentId = tree.roots.find(
  (row) => row.kind === 'expense' && row.parent_id === null
)!.id
const archivedLeaf = makeCategory({
  id: 'archived-leaf',
  name: '__tpl.leaf.archived',
  parent_id: parentId,
  archived_at: '2026-12-01T00:00:00Z'
})
const treeWithArchived = buildCategoryTree([
  ...templateCategoryRows(),
  archivedLeaf
])

describe('device-local pins', () => {
  it('uses a per-user/per-household key', () => {
    expect(pinsKey('user-1', 'home-1')).toBe(
      'familybudget.categoryPins.v1.user-1.home-1'
    )
  })

  it('prunes missing, parent, legacy and archived ids and removes duplicates', () => {
    const pruned = prunePins(
      [
        leafIds[0],
        leafIds[0],
        'missing',
        parentId,
        'legacy-dining',
        'archived-leaf',
        leafIds[1]
      ],
      buildCategoryTree([
        ...templateCategoryRows(),
        ...legacyRows('h1', 'expense', [
          { id: 'legacy-dining', name: 'Dining', displayName: '吃饭' }
        ]),
        archivedLeaf
      ])
    )
    expect(pruned).toEqual([leafIds[0], leafIds[1]])
  })

  it('toggles in order, caps at 8 and rejects non-pinnable rows', () => {
    let pins: string[] = []
    for (let index = 0; index < MAX_PINS; index += 1) {
      const result = togglePin(pins, leafIds[index], tree)
      expect(result.changed).toBe(true)
      pins = result.pins
    }
    expect(pins).toEqual(leafIds.slice(0, MAX_PINS))

    const overflow = togglePin(pins, leafIds[MAX_PINS], tree)
    expect(overflow.changed).toBe(false)
    expect(overflow.reason).toBe('limit')

    const removed = togglePin(pins, leafIds[2], tree)
    expect(removed.changed).toBe(true)
    expect(removed.pins).toEqual(
      leafIds.slice(0, MAX_PINS).filter((id) => id !== leafIds[2])
    )

    expect(togglePin(pins, parentId, tree)).toMatchObject({
      changed: false,
      reason: 'not-found'
    })
    expect(togglePin(pins, 'legacy-dining', tree)).toMatchObject({
      changed: false,
      reason: 'not-found'
    })
    expect(togglePin(pins, 'archived-leaf', treeWithArchived)).toMatchObject({
      changed: false,
      reason: 'not-found'
    })
  })
})
