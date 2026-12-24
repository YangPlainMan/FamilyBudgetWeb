import { describe, expect, it } from 'vitest'
import {
  annualPeriod,
  defaultSettings,
  monthlyPeriod,
  type Budget,
  type BudgetPeriodSnapshot,
  type BudgetPlan,
  type TransactionRecord
} from '../budget'
import { computeRollovers } from '../data'
import { date, makeTransaction } from './fixtures'

const settings = defaultSettings
const yearPeriod = annualPeriod(date(2026, 12, 15), settings)
const monthPeriod = monthlyPeriod(date(2026, 12, 15), settings)

const NEW_ID = '11111111-1111-4111-8111-111111111111'
const LEGACY_ID = '22222222-2222-4222-8222-222222222222'

const budgets: Budget[] = [
  {
    id: 'budget-new',
    scope: 'monthlyCategory',
    period: monthPeriod,
    category: '在家做饭',
    categoryId: NEW_ID,
    amountCents: 100_000
  },
  {
    id: 'budget-legacy',
    scope: 'monthlyCategory',
    period: monthPeriod,
    category: 'Dining',
    categoryId: LEGACY_ID,
    amountCents: 50_000
  }
]
const monthly: BudgetPeriodSnapshot = { period: monthPeriod, budgets }

const plans: BudgetPlan[] = [
  {
    id: 'plan-new',
    scope: 'monthlyCategory',
    category: '在家做饭',
    categoryId: NEW_ID,
    amountCents: 100_000,
    effectiveFrom: date(2026, 3, 1),
    active: true
  },
  {
    id: 'plan-legacy',
    scope: 'monthlyCategory',
    category: 'Dining',
    categoryId: LEGACY_ID,
    amountCents: 50_000,
    effectiveFrom: date(2026, 1, 1),
    active: true
  }
]

const transactions: TransactionRecord[] = [
  makeTransaction({
    type: 'expense',
    amountCents: 10_000,
    category: '在家做饭',
    categoryId: NEW_ID,
    occurredOn: date(2026, 4, 10)
  }),
  makeTransaction({
    type: 'refund',
    amountCents: 2_000,
    category: '在家做饭',
    categoryId: NEW_ID,
    occurredOn: date(2026, 5, 10)
  }),
  makeTransaction({
    type: 'expense',
    amountCents: 5_000,
    category: 'Dining',
    categoryId: LEGACY_ID,
    occurredOn: date(2026, 2, 10)
  }),
  // Same display name as the new leaf, but a different UUID: it must not merge.
  makeTransaction({
    type: 'expense',
    amountCents: 1_000,
    category: '在家做饭',
    categoryId: LEGACY_ID,
    occurredOn: date(2026, 2, 11)
  })
]

describe('rollovers keyed by category UUID', () => {
  it('keeps a new leaf and a legacy leaf separate even when names collide', () => {
    const rollovers = computeRollovers(
      monthly,
      plans,
      transactions,
      settings,
      yearPeriod
    )
    expect(Object.keys(rollovers).sort()).toEqual([NEW_ID, LEGACY_ID].sort())

    const newLeaf = rollovers[NEW_ID]
    // New leaf starts in March: 9 elapsed months; net spent 8000.
    expect(newLeaf.monthsElapsed).toBe(9)
    expect(newLeaf.carryoverCents).toBe(9 * 100_000 - 8_000)
    // March start leaves 10 budget months in the calendar year.
    expect(newLeaf.annualBudgetCents).toBe(10 * 100_000)

    const legacyLeaf = rollovers[LEGACY_ID]
    // Legacy leaf keeps its January plan: 11 elapsed months; net spent 6000.
    expect(legacyLeaf.monthsElapsed).toBe(11)
    expect(legacyLeaf.carryoverCents).toBe(11 * 50_000 - 6_000)
    expect(legacyLeaf.annualBudgetCents).toBe(12 * 50_000)
  })

  it('reports the previous month balance separately from cumulative carryover', () => {
    const snapshot: BudgetPeriodSnapshot = {
      period: monthPeriod,
      budgets: [
        {
          id: 'budget-monthly',
          scope: 'monthlyCategory',
          period: monthPeriod,
          category: '在家做饭',
          categoryId: NEW_ID,
          amountCents: 100_000
        }
      ]
    }
    const monthlyPlans: BudgetPlan[] = [
      {
        id: 'plan-monthly',
        scope: 'monthlyCategory',
        category: '在家做饭',
        categoryId: NEW_ID,
        amountCents: 100_000,
        effectiveFrom: date(2026, 10, 1),
        active: true
      }
    ]
    const monthlyTransactions = [
      makeTransaction({
        type: 'expense',
        amountCents: 30_000,
        category: '在家做饭',
        categoryId: NEW_ID,
        occurredOn: date(2026, 10, 5)
      }),
      makeTransaction({
        type: 'expense',
        amountCents: 40_000,
        category: '在家做饭',
        categoryId: NEW_ID,
        occurredOn: date(2026, 11, 5)
      })
    ]
    const rollover = computeRollovers(
      snapshot,
      monthlyPlans,
      monthlyTransactions,
      settings,
      yearPeriod
    )[NEW_ID]
    expect(rollover.carryoverCents).toBe(130_000)
    expect(rollover.lastMonthBalanceCents).toBe(60_000)
  })

  it('disables monthly carryover while keeping annual statistics when rollover is off', () => {
    const snapshot: BudgetPeriodSnapshot = {
      period: monthPeriod,
      budgets: [
        {
          id: 'budget-monthly',
          scope: 'monthlyCategory',
          period: monthPeriod,
          category: '在家做饭',
          categoryId: NEW_ID,
          amountCents: 100_000
        }
      ]
    }
    const monthlyPlans: BudgetPlan[] = [
      {
        id: 'plan-monthly',
        scope: 'monthlyCategory',
        category: '在家做饭',
        categoryId: NEW_ID,
        amountCents: 100_000,
        effectiveFrom: date(2026, 10, 1),
        active: true
      }
    ]
    const monthlyTransactions = [
      makeTransaction({
        type: 'expense',
        amountCents: 40_000,
        category: '在家做饭',
        categoryId: NEW_ID,
        occurredOn: date(2026, 11, 5)
      })
    ]
    const rollover = computeRollovers(
      snapshot,
      monthlyPlans,
      monthlyTransactions,
      settings,
      yearPeriod,
      { rolloverEnabled: false }
    )[NEW_ID]
    expect(rollover.carryoverCents).toBe(0)
    expect(rollover.monthlyAvailableCents).toBe(100_000)
    expect(rollover.lastMonthBalanceCents).toBeNull()
    expect(rollover.annualSpentCents).toBe(40_000)
  })
})
