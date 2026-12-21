import { describe, expect, it } from 'vitest'
import {
  buildCategoryTree,
  categoryGroupHasData,
  categoryPath,
  initialCategorySelection,
  isDefaultCollapsedCategory,
  legacyLeaves,
  selectableGroups,
  selectableLeaves,
  categorySpendingByParent
} from '../categoryTree'
import { templateLeaves, templateParents } from '../categoryTemplate'
import { date, makeTransaction } from './fixtures'
import {
  legacyRows,
  makeCategory,
  templateCategoryRows,
  templateLeafId
} from './categoryFixtures'

const parent = makeCategory({
  id: 'p-dining',
  name: '__tpl.parent.dining',
  display_name: '食品烟酒'
})
const leaf = makeCategory({
  id: 'l-home',
  name: '__tpl.leaf.home-cooking',
  display_name: '在家做饭',
  parent_id: 'p-dining',
  sort_order: 0
})

describe('category tree', () => {
  it('builds roots, children, paths and active leaves', () => {
    const archived = makeCategory({
      id: 'l-old',
      name: '__tpl.leaf.old',
      display_name: '旧分类',
      parent_id: 'p-dining',
      sort_order: 1,
      archived_at: '2026-12-01T00:00:00Z'
    })
    const tree = buildCategoryTree([parent, leaf, archived])

    expect(tree.roots.map((row) => row.id)).toEqual(['p-dining'])
    expect(tree.childrenByParent.get('p-dining')?.map((row) => row.id)).toEqual(
      ['l-home', 'l-old']
    )
    expect(categoryPath(tree, leaf)).toBe('食品烟酒 › 在家做饭')
    expect(selectableLeaves(tree, 'expense').map((row) => row.id)).toEqual([
      'l-home'
    ])
    expect(tree.activeLeaves.map((row) => row.id)).toEqual(['l-home'])
    expect(tree.activeTemplateLeaves.map((row) => row.id)).toEqual(['l-home'])
  })

  it('groups legacy leaves under 未细分 and keeps them out of the picker', () => {
    const rows = [
      ...legacyRows('h1', 'expense', [
        { id: 'legacy-dining', name: 'Dining', displayName: '吃饭' }
      ]),
      ...templateCategoryRows()
    ]
    const tree = buildCategoryTree(rows)
    const legacy = legacyLeaves(tree, 'expense')

    expect(legacy.map((row) => row.id)).toEqual(['legacy-dining'])
    expect(tree.legacyParents.map((row) => row.display_name)).toEqual([
      '未细分'
    ])
    expect(
      selectableLeaves(tree, 'expense').some(
        (row) => row.id === 'legacy-dining'
      )
    ).toBe(false)
    expect(
      tree.activeTemplateLeaves.some((row) => row.id === 'legacy-dining')
    ).toBe(false)
  })

  it('rejects depth 3, cross-household and cross-kind parents', () => {
    const child = makeCategory({
      id: 'child',
      name: 'child',
      parent_id: 'p-dining'
    })
    const grandchild = makeCategory({
      id: 'grandchild',
      name: 'grandchild',
      parent_id: 'child'
    })
    expect(() => buildCategoryTree([parent, child, grandchild])).toThrow(
      '分类最多支持两级'
    )

    const otherHousehold = makeCategory({
      id: 'other-parent',
      name: 'other',
      household_id: 'h2'
    })
    expect(() =>
      buildCategoryTree([
        otherHousehold,
        makeCategory({ id: 'x', name: 'x', parent_id: 'other-parent' })
      ])
    ).toThrow('父级属于其他家庭')

    expect(() =>
      buildCategoryTree([
        parent,
        makeCategory({
          id: 'income-child',
          name: 'income-child',
          kind: 'income',
          parent_id: 'p-dining'
        })
      ])
    ).toThrow('父级类型不一致')
  })

  it('rejects a missing parent instead of silently dropping the row', () => {
    expect(() =>
      buildCategoryTree([
        makeCategory({ id: 'orphan', name: 'orphan', parent_id: 'missing' })
      ])
    ).toThrow('分类父级不存在')
  })
})

describe('template integrity', () => {
  it('has two valid levels, unique stable names and at least one leaf per parent', () => {
    const allNames = [
      ...templateParents.map((item) => item.name),
      ...templateLeaves.map((item) => item.name)
    ]
    expect(new Set(allNames).size).toBe(allNames.length)
    expect(
      templateParents.every(
        (item) =>
          item.leaves.length > 0 &&
          (item.kind === 'expense' || item.kind === 'income') &&
          item.name.startsWith('__tpl.parent.')
      )
    ).toBe(true)
    expect(
      templateLeaves.every(
        (item) =>
          (item.kind === 'expense' || item.kind === 'income') &&
          item.name.startsWith('__tpl.leaf.')
      )
    ).toBe(true)
    expect(new Set(templateLeaves.map((item) => item.name)).size).toBe(
      templateLeaves.length
    )
  })
})

describe('collapsed-by-default groups', () => {
  const tree = buildCategoryTree(templateCategoryRows())
  const groups = selectableGroups(tree, 'expense')
  const otherLife = groups.find(
    (group) => group.parent.display_name === '其他用品及服务'
  )
  const dining = groups.find(
    (group) => group.parent.display_name === '食品烟酒'
  )

  it('exposes 其他用品及服务 as a collapsed picker group and others as open', () => {
    expect(otherLife).toBeTruthy()
    expect(isDefaultCollapsedCategory(otherLife?.parent)).toBe(true)
    expect(isDefaultCollapsedCategory(dining?.parent)).toBe(false)
  })

  it('treats a missing default_collapsed field as false for old caches', () => {
    const legacyRow = makeCategory({
      id: 'old',
      name: '__tpl.parent.old',
      display_name: '旧'
    })
    delete (legacyRow as { default_collapsed?: boolean }).default_collapsed
    expect(isDefaultCollapsedCategory(legacyRow)).toBe(false)
  })

  it('shows a collapsed group only with a positive budget or non-zero spend', () => {
    if (!otherLife || !dining) throw new Error('missing groups')
    const pet = otherLife.leaves.find((leaf) => leaf.display_name === '宠物')
    const home = dining.leaves.find((leaf) => leaf.display_name === '在家做饭')
    if (!pet || !home) throw new Error('missing leaves')

    expect(categoryGroupHasData(otherLife)).toBe(false)
    expect(
      categoryGroupHasData(otherLife, {
        budgetAmounts: new Map([[pet.id, 100]])
      })
    ).toBe(true)
    expect(
      categoryGroupHasData(otherLife, {
        netSpend: new Map([[pet.id, -50]])
      })
    ).toBe(true)
    expect(
      categoryGroupHasData(otherLife, {
        budgetAmounts: new Map([[pet.id, 0]]),
        netSpend: new Map([[pet.id, 0]])
      })
    ).toBe(false)
    expect(
      categoryGroupHasData(dining, {
        budgetAmounts: new Map([[home.id, 1]])
      })
    ).toBe(true)
  })
})

describe('parent spending rollup', () => {
  const rows = [
    ...templateCategoryRows(),
    ...legacyRows('h1', 'expense', [
      { id: 'legacy-dining', name: 'Dining', displayName: '吃饭' }
    ])
  ]
  const tree = buildCategoryTree(rows)
  const homeId = templateLeafId('home-cooking')
  const drinksId = templateLeafId('drinks')

  it('sums descendants as expense minus refund and excludes income/transfer', () => {
    const items = categorySpendingByParent(
      [
        makeTransaction({
          type: 'expense',
          amountCents: 3000,
          category: '在家做饭',
          categoryId: homeId,
          occurredOn: date(2026, 12, 1)
        }),
        makeTransaction({
          type: 'refund',
          amountCents: 1000,
          category: '在家做饭',
          categoryId: homeId,
          occurredOn: date(2026, 12, 2)
        }),
        makeTransaction({
          type: 'expense',
          amountCents: 2000,
          category: '饮品',
          categoryId: drinksId,
          occurredOn: date(2026, 12, 3)
        }),
        makeTransaction({
          type: 'income',
          amountCents: 9999,
          category: '在家做饭',
          categoryId: homeId,
          occurredOn: date(2026, 12, 4)
        }),
        makeTransaction({
          type: 'transfer',
          amountCents: 8888,
          category: '在家做饭',
          categoryId: homeId,
          occurredOn: date(2026, 12, 5)
        })
      ],
      tree
    )
    const dining = items.find((item) => item.label === '食品烟酒')
    expect(dining?.cents).toBe(4000)
    const home = dining?.children.find((child) => child.categoryId === homeId)
    expect(home?.cents).toBe(2000)
  })

  it('rolls legacy leaves under 未细分 and sorts it last', () => {
    const items = categorySpendingByParent(
      [
        makeTransaction({
          type: 'expense',
          amountCents: 700,
          category: '吃饭',
          categoryId: 'legacy-dining',
          occurredOn: date(2026, 12, 6)
        })
      ],
      tree
    )
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      label: '未细分',
      cents: 700,
      legacy: true
    })
  })

  it('does not silently select a category for a new transaction', () => {
    const templateTree = buildCategoryTree(templateCategoryRows())
    expect(selectableLeaves(templateTree, 'expense').length).toBeGreaterThan(0)
    expect(initialCategorySelection(templateTree)).toBe('')
  })

  it('resolves edit selections by id or name and never falls back to the first leaf', () => {
    const templateTree = buildCategoryTree(templateCategoryRows())
    const pet = templateTree.rows.find((row) => row.display_name === '宠物')
    expect(pet).toBeTruthy()
    expect(
      initialCategorySelection(templateTree, {
        categoryId: pet!.id,
        category: '宠物',
        type: 'expense'
      })
    ).toBe(pet!.id)
    expect(
      initialCategorySelection(templateTree, {
        category: '宠物',
        type: 'expense'
      })
    ).toBe(pet!.id)
    expect(
      initialCategorySelection(templateTree, {
        category: '不存在的分类',
        type: 'expense'
      })
    ).toBe('')
  })
})
