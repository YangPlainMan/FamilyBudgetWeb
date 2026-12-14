import { describe, expect, it } from 'vitest'
import {
  isBudgetConfigured,
  project,
  projectWithSpending,
  spendingIndex,
  type Budget,
  type BudgetPeriod
} from '../budget'
import { date, makeTransaction } from './fixtures'

const period: BudgetPeriod = {
  kind: 'monthly',
  start: date(2026, 12, 1),
  end: date(2027, 1, 1)
}

const totalBudget: Budget = {
  id: 'total',
  scope: 'monthlyTotal',
  period,
  amountCents: 10_000
}

const diningBudget: Budget = {
  id: 'dining',
  scope: 'monthlyCategory',
  period,
  category: 'Dining',
  amountCents: 5_000
}

const transactions = [
  makeTransaction({
    type: 'expense',
    amountCents: 3_000,
    category: 'Dining',
    occurredOn: date(2026, 12, 5)
  }),
  makeTransaction({
    type: 'refund',
    amountCents: 1_000,
    category: '吃饭',
    occurredOn: date(2026, 12, 6)
  }),
  makeTransaction({
    type: 'expense',
    amountCents: 2_000,
    category: 'Fruit',
    occurredOn: date(2026, 12, 7)
  }),
  makeTransaction({
    type: 'income',
    amountCents: 5_000,
    category: 'Salary',
    occurredOn: date(2026, 12, 8)
  }),
  makeTransaction({
    type: 'transfer',
    amountCents: 4_000,
    category: 'Others',
    occurredOn: date(2026, 12, 9)
  }),
  makeTransaction({
    type: 'expense',
    amountCents: 9_999,
    category: 'Dining',
    occurredOn: date(2027, 1, 1)
  })
]

describe('project net refund semantics', () => {
  it('nests refunds into the total expense-side spent amount', () => {
    const projection = project(totalBudget, transactions)
    // 3000 - 1000 + 2000; income, transfer and out-of-period rows excluded.
    expect(projection.spentCents).toBe(4_000)
    expect(projection.remainingCents).toBe(6_000)
    expect(projection.status).toBe('healthy')
  })

  it('nets refunds inside a category and matches aliases', () => {
    const projection = project(diningBudget, transactions)
    // Dining 3000 - refund 1000 (stored as 吃饭); the out-of-period row is ignored.
    expect(projection.spentCents).toBe(2_000)
    expect(projection.remainingCents).toBe(3_000)
  })

  it('excludes transfer and income from category projections', () => {
    const otherBudget: Budget = {
      ...diningBudget,
      id: 'other',
      category: 'Others'
    }
    expect(project(otherBudget, transactions).spentCents).toBe(0)
  })

  it('pre-indexed projections are identical to the one-shot project()', () => {
    const index = spendingIndex(transactions, period)
    expect(index.totalCents).toBe(4_000)
    expect(index.byCategory.get('Dining')).toBe(2_000)
    expect(index.byCategory.get('Fruit')).toBe(2_000)
    expect(index.byCategory.has('Salary')).toBe(false)
    expect(index.byCategory.has('Others')).toBe(false)

    expect(projectWithSpending(totalBudget, index)).toEqual(
      project(totalBudget, transactions)
    )
    expect(projectWithSpending(diningBudget, index)).toEqual(
      project(diningBudget, transactions)
    )
  })

  it('allows a refund-only category to go negative', () => {
    const refundOnly = [
      makeTransaction({
        type: 'refund',
        amountCents: 500,
        category: 'Dining',
        occurredOn: date(2026, 12, 10)
      })
    ]
    const projection = project(diningBudget, refundOnly)
    expect(projection.spentCents).toBe(-500)
    expect(projection.remainingCents).toBe(5_500)
  })

  it('treats a zero budget with no rollover as unconfigured', () => {
    expect(isBudgetConfigured({ amountCents: 0 })).toBe(false)
    expect(isBudgetConfigured({ amountCents: 0 }, null)).toBe(false)
    expect(
      isBudgetConfigured(
        { amountCents: 0 },
        { monthlyAvailableCents: 0, annualBudgetCents: 0 }
      )
    ).toBe(false)
  })

  it('keeps configured budgets and rollover-only budgets configured', () => {
    expect(isBudgetConfigured({ amountCents: 5_000 })).toBe(true)
    expect(
      isBudgetConfigured(
        { amountCents: 0 },
        { monthlyAvailableCents: 0, annualBudgetCents: 36_000 }
      )
    ).toBe(true)
    expect(
      isBudgetConfigured(
        { amountCents: 0 },
        { monthlyAvailableCents: 1_000, annualBudgetCents: 0 }
      )
    ).toBe(true)
  })
})
