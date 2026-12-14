import { describe, expect, it } from 'vitest'
import {
  expenseSideAmount,
  incomeCents,
  netExpenseCents,
  sumByType,
  totalBalances
} from '../aggregate'
import {
  buildCategoryTree,
  categorySpendingByParent
} from '../categoryTree'
import { makeCategory } from './categoryFixtures'
import { date, makeTransaction } from './fixtures'

const transactions = [
  makeTransaction({
    type: 'expense',
    amountCents: 3000,
    category: 'Dining',
    occurredOn: date(2026, 12, 1)
  }),
  makeTransaction({
    type: 'refund',
    amountCents: 1000,
    category: '吃饭',
    occurredOn: date(2026, 12, 1)
  }),
  makeTransaction({
    type: 'expense',
    amountCents: 2000,
    category: 'Fruit',
    occurredOn: date(2026, 12, 2)
  }),
  makeTransaction({
    type: 'refund',
    amountCents: 500,
    category: 'Fruit',
    occurredOn: date(2026, 12, 2)
  }),
  makeTransaction({
    type: 'income',
    amountCents: 5000,
    category: 'Salary',
    occurredOn: date(2026, 12, 3)
  }),
  makeTransaction({
    type: 'transfer',
    amountCents: 4000,
    category: 'Others',
    occurredOn: date(2026, 12, 4)
  })
]

describe('shared aggregation', () => {
  it('computes net expense and income with the same definitions everywhere', () => {
    expect(sumByType(transactions, 'expense')).toBe(5000)
    expect(sumByType(transactions, 'income')).toBe(5000)
    expect(sumByType(transactions, 'transfer')).toBe(4000)
    expect(netExpenseCents(transactions)).toBe(3500)
    expect(incomeCents(transactions)).toBe(5000)
    expect(totalBalances(transactions)).toEqual({
      expenseCents: 3500,
      incomeCents: 5000
    })
  })

  it('signed expense-side rows match expense minus refund', () => {
    const signed = transactions.reduce(
      (total, transaction) => total + expenseSideAmount(transaction),
      0
    )
    expect(signed).toBe(3500)
    expect(expenseSideAmount(transactions[0])).toBe(3000)
    expect(expenseSideAmount(transactions[1])).toBe(-1000)
    expect(expenseSideAmount(transactions[4])).toBe(0)
    expect(expenseSideAmount(transactions[5])).toBe(0)
  })

  it('day totals add up to the month total', () => {
    const byDay = new Map<number, typeof transactions>()
    for (const transaction of transactions) {
      const items = byDay.get(transaction.occurredOn.day) ?? []
      items.push(transaction)
      byDay.set(transaction.occurredOn.day, items)
    }
    const dayGroups = [...byDay.values()]
    expect(
      dayGroups.reduce((total, items) => total + netExpenseCents(items), 0)
    ).toBe(netExpenseCents(transactions))
    expect(
      dayGroups.reduce((total, items) => total + sumByType(items, 'income'), 0)
    ).toBe(incomeCents(transactions))
  })

  it('Stats parent rollups are consistent with the net total', () => {
    const tree = buildCategoryTree([
      makeCategory({
        id: 'p-dining',
        name: '__tpl.parent.dining',
        display_name: '餐饮'
      }),
      makeCategory({
        id: 'l-dining',
        name: 'Dining',
        display_name: '吃饭',
        parent_id: 'p-dining'
      }),
      makeCategory({
        id: 'p-fruit',
        name: '__tpl.parent.fruit',
        display_name: '水果'
      }),
      makeCategory({
        id: 'l-fruit',
        name: 'Fruit',
        display_name: '水果',
        parent_id: 'p-fruit'
      })
    ])
    const items = categorySpendingByParent(transactions, tree)
    const chartTotal = items.reduce((total, item) => total + item.cents, 0)
    expect(chartTotal).toBe(3500)
    // Dining parent net 2000, Fruit parent net 1500.
    expect(
      items.map(({ label, cents }) => ({ label, cents }))
    ).toEqual([
      { label: '餐饮', cents: 2000 },
      { label: '水果', cents: 1500 }
    ])
  })
})
