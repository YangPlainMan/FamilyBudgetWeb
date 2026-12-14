import { describe, expect, it } from 'vitest'
import {
  buildCategoryTree,
  resolveImportCategory
} from '../categoryTree'
import {
  legacyRows,
  makeCategory,
  templateCategoryRows,
  templateLeafId
} from './categoryFixtures'

const tree = buildCategoryTree([
  ...templateCategoryRows(),
  ...legacyRows('h1', 'expense', [
    { id: 'legacy-dining', name: 'Dining', displayName: '吃饭' },
    { id: 'legacy-custom', name: '宠物', displayName: '宠物' }
  ]),
  // A user-created leaf whose display name is also a built-in alias.
  makeCategory({
    id: 'custom-eating',
    name: '__custom.eating',
    display_name: '吃饭',
    parent_id: 'tpl-parent-dining',
    kind: 'expense'
  })
])

describe('import category name resolution', () => {
  it('prefers the stable internal name', () => {
    expect(
      resolveImportCategory('__tpl.leaf.home-cooking', 'expense', tree)
    ).toMatchObject({
      reason: 'internal',
      fallback: false,
      category: { id: templateLeafId('home-cooking') }
    })
  })

  it('resolves template display names', () => {
    expect(resolveImportCategory('在家做饭', 'expense', tree)).toMatchObject({
      reason: 'display',
      category: { id: templateLeafId('home-cooking') }
    })
  })

  it('resolves built-in aliases and exact legacy names', () => {
    expect(resolveImportCategory('Dining', 'expense', tree)).toMatchObject({
      category: { id: 'legacy-dining' }
    })
    expect(resolveImportCategory('餐饮', 'expense', tree)).toMatchObject({
      category: { id: 'legacy-dining' }
    })
    expect(resolveImportCategory('宠物', 'expense', tree)).toMatchObject({
      category: { id: 'legacy-custom' }
    })
  })

  it('does not merge a user-created display name into a built-in row', () => {
    const resolution = resolveImportCategory('吃饭', 'expense', tree)
    expect(resolution.category?.id).toBe('custom-eating')
    expect(resolution.category?.id).not.toBe('legacy-dining')
  })

  it('falls back to 其他支出 / 其他收入 and reports the fallback', () => {
    const expense = resolveImportCategory('不存在的新分类', 'expense', tree)
    expect(expense.fallback).toBe(true)
    expect(expense.category?.id).toBe(templateLeafId('other-expense'))
    expect(expense.category?.display_name).toBe('其他支出')

    const income = resolveImportCategory('不存在的新分类', 'income', tree)
    expect(income.fallback).toBe(true)
    expect(income.category?.id).toBe(templateLeafId('other-income-leaf'))
    expect(income.category?.display_name).toBe('其他收入')
  })

  it('returns null (not a silent null insert) when the fallback leaf is missing', () => {
    const empty = buildCategoryTree([])
    const resolution = resolveImportCategory('任何分类', 'expense', empty)
    expect(resolution.fallback).toBe(true)
    expect(resolution.category).toBeNull()
  })
})
