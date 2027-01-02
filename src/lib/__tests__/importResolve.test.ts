import { describe, expect, it } from 'vitest'
import { buildCategoryTree, resolveImportCategory } from '../categoryTree'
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
    parent_id: 'tpl-parent-food',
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

  it('skips archived leaves when allowArchived is false (transaction import)', () => {
    const archived = buildCategoryTree(
      templateCategoryRows().map((row) =>
        row.id === templateLeafId('home-cooking')
          ? { ...row, archived_at: '2026-01-01T00:00:00Z' }
          : row
      )
    )
    // Budget import keeps resolving archived leaves so historical budgets survive.
    expect(
      resolveImportCategory('在家做饭', 'expense', archived)
    ).toMatchObject({
      category: { id: templateLeafId('home-cooking') },
      fallback: false
    })
    const resolution = resolveImportCategory('在家做饭', 'expense', archived, {
      allowArchived: false
    })
    expect(resolution.fallback).toBe(true)
    expect(resolution.category?.id).toBe(templateLeafId('other-expense'))
  })

  it('returns null when the fallback leaf itself is archived', () => {
    const archived = buildCategoryTree(
      templateCategoryRows().map((row) =>
        row.id === templateLeafId('other-expense')
          ? { ...row, archived_at: '2026-01-01T00:00:00Z' }
          : row
      )
    )
    const resolution = resolveImportCategory(
      '不存在的新分类',
      'expense',
      archived
    )
    expect(resolution.fallback).toBe(true)
    expect(resolution.category).toBeNull()
  })

  it('returns null (not a silent null insert) when the fallback leaf is missing', () => {
    const empty = buildCategoryTree([])
    const resolution = resolveImportCategory('任何分类', 'expense', empty)
    expect(resolution.fallback).toBe(true)
    expect(resolution.category).toBeNull()
  })

  it('resolves old 0009 stable names to v2 leaves where unambiguous', () => {
    expect(
      resolveImportCategory('__tpl.leaf.consumables', 'expense', tree)
    ).toMatchObject({
      reason: 'template-alias',
      fallback: false,
      category: { id: templateLeafId('daily-home') }
    })
    expect(
      resolveImportCategory('__tpl.leaf.home-goods', 'expense', tree)
    ).toMatchObject({
      category: { id: templateLeafId('daily-home') }
    })
    expect(
      resolveImportCategory('__tpl.leaf.donation', 'expense', tree)
    ).toMatchObject({
      category: { id: templateLeafId('charity') }
    })
  })

  it('resolves old 0009 display aliases to v2 leaves', () => {
    expect(resolveImportCategory('服饰鞋包', 'expense', tree)).toMatchObject({
      reason: 'template-alias',
      category: { id: templateLeafId('clothing') }
    })
    expect(resolveImportCategory('日用消耗', 'expense', tree)).toMatchObject({
      category: { id: templateLeafId('daily-home') }
    })
    expect(resolveImportCategory('物业维修', 'expense', tree)).toMatchObject({
      category: { id: templateLeafId('property-maintenance') }
    })
    expect(resolveImportCategory('利息税费', 'expense', tree)).toMatchObject({
      category: { id: templateLeafId('finance-fees') }
    })
  })

  it('falls back for old names without a unique v2 successor', () => {
    const internal = resolveImportCategory(
      '__tpl.leaf.other-shopping',
      'expense',
      tree
    )
    expect(internal.fallback).toBe(true)
    expect(internal.category?.id).toBe(templateLeafId('other-expense'))

    const display = resolveImportCategory('其他购物', 'expense', tree)
    expect(display.fallback).toBe(true)
    expect(display.category?.id).toBe(templateLeafId('other-expense'))
  })

  it('does not resolve Object prototype keys as template aliases', () => {
    for (const key of ['__proto__', 'constructor', 'toString']) {
      const resolution = resolveImportCategory(key, 'expense', tree)
      expect(resolution.fallback, key).toBe(true)
      expect(resolution.category?.id, key).toBe(templateLeafId('other-expense'))
    }
  })
})
