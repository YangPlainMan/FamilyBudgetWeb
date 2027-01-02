import {
  addMonths,
  compareDates,
  daysInMonth,
  isoDate,
  makeDate,
  type LocalDate
} from './date'
import { canonicalId } from './categories'
import type { TagRow } from './tags'

export type BudgetPeriodKind = 'monthly' | 'annual'
export type BudgetScope = 'monthlyTotal' | 'monthlyCategory' | 'annualTotal'
export type TransactionType = 'expense' | 'income' | 'transfer' | 'refund'

/** Type selector shared by the add and edit transaction forms. */
export const transactionTypeOptions: {
  value: TransactionType
  label: string
}[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'refund', label: '退款' },
  { value: 'transfer', label: '转账' }
]
export type BudgetStatus =
  'unconfigured' | 'healthy' | 'warning' | 'exhausted' | 'overspent'

export interface BudgetPeriod {
  kind: BudgetPeriodKind
  start: LocalDate
  end: LocalDate
}

export interface BudgetCycleSettings {
  monthlyStartDay: number
  annualStartMonth: number
  annualStartDay: number
}

export interface Budget {
  id: string
  scope: BudgetScope
  period: BudgetPeriod
  /** Display/legacy name. Runtime identity is `categoryId`. */
  category?: string | null
  /** Category UUID; preferred over `category` whenever present. */
  categoryId?: string | null
  amountCents: number
  sourcePlanID?: string | null
}

export interface BudgetPlan {
  id: string
  scope: BudgetScope
  /** Display/legacy name. Runtime identity is `categoryId`. */
  category?: string | null
  categoryId?: string | null
  amountCents: number
  effectiveFrom: LocalDate
  active: boolean
}

export interface BudgetPeriodSnapshot {
  period: BudgetPeriod
  budgets: Budget[]
}

export interface TransactionRecord {
  id: string
  occurredAt: string
  occurredOn: LocalDate
  type: TransactionType
  amountCents: number
  category: string
  categoryId?: string | null
  createdBy?: string | null
  note: string
  account: string
  currency: string
  source: string
  createdAt: string
  /** Optimistic-lock revision; bumped on every server-side update. */
  version?: number
  /** True for an optimistic row saved offline and waiting for outbox sync. */
  pending?: boolean
  /** Household-shared cross-cutting tags; always an array (may be empty). */
  tags: TagRow[]
}

/** Shared shape written by the add/edit transaction form. */
export interface TransactionInput {
  type: TransactionType
  amountCents: number
  categoryId: string
  note: string
  occurredOn: LocalDate
  /** Selected tag ids (max 5). Undefined on updates keeps existing tags. */
  tagIds?: string[]
}

export interface BudgetProjection {
  budget: Budget
  spentCents: number
  remainingCents: number
  availableRatio: number
  overspentCents: number
  status: BudgetStatus
}

export const defaultSettings: BudgetCycleSettings = {
  monthlyStartDay: 1,
  annualStartMonth: 1,
  annualStartDay: 1
}

const startDate = (
  year: number,
  month: number,
  desiredDay: number
): LocalDate => makeDate(year, month, desiredDay)

export const monthlyPeriod = (
  date: LocalDate,
  settings: BudgetCycleSettings
): BudgetPeriod => {
  const effectiveStartDay = Math.min(
    settings.monthlyStartDay,
    daysInMonth(date.year, date.month)
  )

  let cycleYear = date.year
  let cycleMonth = date.month
  if (date.day < effectiveStartDay) {
    cycleMonth -= 1
    if (cycleMonth === 0) {
      cycleMonth = 12
      cycleYear -= 1
    }
  }

  const start = startDate(cycleYear, cycleMonth, settings.monthlyStartDay)
  let endYear = start.year
  let endMonth = start.month + 1
  if (endMonth === 13) {
    endMonth = 1
    endYear += 1
  }
  const end = startDate(endYear, endMonth, settings.monthlyStartDay)

  return { kind: 'monthly', start, end }
}

export const annualPeriod = (
  date: LocalDate,
  settings: BudgetCycleSettings
): BudgetPeriod => {
  const effectiveStartDay = Math.min(
    settings.annualStartDay,
    daysInMonth(date.year, settings.annualStartMonth)
  )
  const candidate = makeDate(
    date.year,
    settings.annualStartMonth,
    effectiveStartDay
  )

  let start = candidate
  if (compareDates(date, candidate) < 0) {
    const previousYear = date.year - 1
    start = makeDate(
      previousYear,
      settings.annualStartMonth,
      Math.min(
        settings.annualStartDay,
        daysInMonth(previousYear, settings.annualStartMonth)
      )
    )
  }

  const nextYear = start.year + 1
  const end = makeDate(
    nextYear,
    settings.annualStartMonth,
    Math.min(
      settings.annualStartDay,
      daysInMonth(nextYear, settings.annualStartMonth)
    )
  )

  return { kind: 'annual', start, end }
}

export const containsDate = (period: BudgetPeriod, date: LocalDate) =>
  compareDates(date, period.start) >= 0 && compareDates(date, period.end) < 0

export const previousMonthlyPeriod = (
  period: BudgetPeriod,
  settings: BudgetCycleSettings
): BudgetPeriod => {
  const previous = addMonths(period.start, -1)
  return monthlyPeriod(previous, settings)
}

export const nextMonthlyPeriod = (
  period: BudgetPeriod,
  settings: BudgetCycleSettings
): BudgetPeriod => monthlyPeriod(period.end, settings)

export const validateBudget = (budget: Budget) => {
  if (budget.amountCents < 0) throw new Error('预算金额不能为负')
  if (
    budget.scope === 'monthlyCategory' &&
    !budget.categoryId &&
    !budget.category
  ) {
    throw new Error('分类预算必须填写分类')
  }
  if (
    budget.scope !== 'monthlyCategory' &&
    (budget.categoryId || budget.category)
  ) {
    throw new Error('总预算不能填写分类')
  }
}

/**
 * Validates the billing-cycle inputs before a save request. Returns a visible
 * error message, or null when the settings are safe to persist.
 */
export const validateCycleSettings = (
  settings: BudgetCycleSettings
): string | null => {
  const { monthlyStartDay, annualStartMonth, annualStartDay } = settings

  if (
    !Number.isInteger(monthlyStartDay) ||
    monthlyStartDay < 1 ||
    monthlyStartDay > 31
  ) {
    return '每月起始日需为 1–31 的整数'
  }
  if (
    !Number.isInteger(annualStartMonth) ||
    annualStartMonth < 1 ||
    annualStartMonth > 12
  ) {
    return '年度起始月需为 1–12 的整数'
  }
  if (
    !Number.isInteger(annualStartDay) ||
    annualStartDay < 1 ||
    annualStartDay > 31
  ) {
    return '年度起始日需为 1–31 的整数'
  }
  // Use a leap year so 2/29 is accepted; annualPeriod clamps it per year.
  if (annualStartDay > daysInMonth(2024, annualStartMonth)) {
    return `年度起始日 ${annualStartDay} 在 ${annualStartMonth} 月不存在`
  }
  return null
}

export const validateCategoryBudgets = (
  monthlyTotalCents: number,
  categoryBudgets: Budget[]
) => {
  if (categoryBudgets.length === 0) return
  const period = categoryBudgets[0].period
  for (const budget of categoryBudgets) {
    validateBudget(budget)
    if (budget.scope !== 'monthlyCategory') {
      throw new Error('分类预算类型错误')
    }
    if (
      isoDate(budget.period.start) !== isoDate(period.start) ||
      isoDate(budget.period.end) !== isoDate(period.end)
    ) {
      throw new Error('分类预算必须与月度总预算同周期')
    }
  }
  const sum = categoryBudgets.reduce(
    (total, budget) => total + budget.amountCents,
    0
  )
  if (sum > monthlyTotalCents) {
    throw new Error('分类预算总和不能超过月度总预算')
  }
}

const selectedPlans = (
  plans: BudgetPlan[],
  scope: BudgetScope,
  periodStart: LocalDate
): Map<string, BudgetPlan> => {
  const result = new Map<string, BudgetPlan>()

  for (const plan of plans) {
    if (!plan.active || plan.scope !== scope) continue
    if (compareDates(plan.effectiveFrom, periodStart) > 0) continue

    const key =
      plan.scope === 'monthlyCategory'
        ? categoryKey(plan.categoryId, plan.category)
        : '__total__'
    const existing = result.get(key)
    if (
      !existing ||
      compareDates(plan.effectiveFrom, existing.effectiveFrom) > 0
    ) {
      result.set(key, plan)
    }
  }

  return result
}

const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`

/**
 * Runtime category identity is the UUID. The canonical-name fallback only
 * exists for legacy archives/tests that predate category ids.
 */
export const categoryKey = (
  categoryId?: string | null,
  category?: string | null
): string => categoryId ?? canonicalId(category ?? '')

export const materializeMonthly = (
  anchor: LocalDate,
  plans: BudgetPlan[],
  settings: BudgetCycleSettings
): BudgetPeriodSnapshot => {
  const period = monthlyPeriod(anchor, settings)
  const totalPlans = selectedPlans(plans, 'monthlyTotal', period.start)
  const categoryPlans = selectedPlans(plans, 'monthlyCategory', period.start)

  const totalPlan = totalPlans.get('__total__')
  if (!totalPlan && categoryPlans.size > 0) {
    throw new Error('缺少月度总预算，不能只设置分类预算')
  }

  const budgets: Budget[] = []
  if (totalPlan) {
    budgets.push({
      id: uuid(),
      scope: 'monthlyTotal',
      period,
      amountCents: totalPlan.amountCents,
      sourcePlanID: totalPlan.id
    })
  }

  const categoryBudgets = [...categoryPlans.values()]
    .sort((left, right) =>
      (left.category ?? '').localeCompare(right.category ?? '')
    )
    .map((plan) => ({
      id: uuid(),
      scope: 'monthlyCategory' as const,
      period,
      category: plan.category,
      categoryId: plan.categoryId,
      amountCents: plan.amountCents,
      sourcePlanID: plan.id
    }))

  if (totalPlan) {
    validateCategoryBudgets(totalPlan.amountCents, categoryBudgets)
  }
  budgets.push(...categoryBudgets)

  return { period, budgets }
}

export const materializeAnnual = (
  anchor: LocalDate,
  plans: BudgetPlan[],
  settings: BudgetCycleSettings
): BudgetPeriodSnapshot => {
  const period = annualPeriod(anchor, settings)
  const selected = selectedPlans(plans, 'annualTotal', period.start)
  const plan = selected.get('__total__')

  if (!plan) return { period, budgets: [] }

  return {
    period,
    budgets: [
      {
        id: uuid(),
        scope: 'annualTotal',
        period,
        amountCents: plan.amountCents,
        sourcePlanID: plan.id
      }
    ]
  }
}

/**
 * Net expense-side spending (expense positive, refund negative) indexed by
 * canonical category. Build once per period, then project every category
 * budget without rescanning the transaction list.
 */
export interface SpendingIndex {
  totalCents: number
  byCategory: Map<string, number>
}

export const spendingIndex = (
  transactions: TransactionRecord[],
  period?: BudgetPeriod
): SpendingIndex => {
  let totalCents = 0
  const byCategory = new Map<string, number>()

  for (const transaction of transactions) {
    if (period && !containsDate(period, transaction.occurredOn)) continue
    if (transaction.type !== 'expense' && transaction.type !== 'refund')
      continue
    const signed =
      transaction.type === 'refund'
        ? -transaction.amountCents
        : transaction.amountCents
    totalCents += signed
    const key = categoryKey(transaction.categoryId, transaction.category)
    byCategory.set(key, (byCategory.get(key) ?? 0) + signed)
  }

  return { totalCents, byCategory }
}

const projectionForSpent = (
  budget: Budget,
  spent: number
): BudgetProjection => {
  const remaining = budget.amountCents - spent
  const over = Math.max(0, spent - budget.amountCents)
  let status: BudgetStatus

  if (budget.amountCents <= 0) {
    status = 'unconfigured'
  } else if (spent > budget.amountCents) {
    status = 'overspent'
  } else if (spent === budget.amountCents) {
    status = 'exhausted'
  } else {
    status = remaining / budget.amountCents <= 0.2 ? 'warning' : 'healthy'
  }

  return {
    budget,
    spentCents: spent,
    remainingCents: remaining,
    availableRatio:
      budget.amountCents > 0
        ? Math.max(0, Math.min(1, remaining / budget.amountCents))
        : 0,
    overspentCents: over,
    status
  }
}

/**
 * Projects a budget from an index already scoped to that budget's period.
 * Total budgets use all expense-side rows; category budgets use their net.
 */
export const projectWithSpending = (
  budget: Budget,
  index: SpendingIndex
): BudgetProjection => {
  const spent =
    budget.scope === 'monthlyCategory'
      ? (index.byCategory.get(
          categoryKey(budget.categoryId, budget.category)
        ) ?? 0)
      : index.totalCents
  return projectionForSpent(budget, spent)
}

export const project = (
  budget: Budget,
  transactions: TransactionRecord[]
): BudgetProjection =>
  projectWithSpending(budget, spendingIndex(transactions, budget.period))

/**
 * True when a category/leaf actually has a budget configured. A zero base
 * budget with no rollover (e.g. a spend-only leaf in a collapsed group) must
 * display as "unconfigured", not as an over-budget of its spending.
 */
export const isBudgetConfigured = (
  budget: Pick<Budget, 'amountCents'>,
  rollover?: {
    monthlyAvailableCents?: number
    annualBudgetCents?: number
  } | null
) =>
  budget.amountCents > 0 ||
  (rollover?.monthlyAvailableCents ?? 0) > 0 ||
  (rollover?.annualBudgetCents ?? 0) > 0

export const monthlyTotal = (snapshot: BudgetPeriodSnapshot | null) =>
  snapshot?.budgets.find((budget) => budget.scope === 'monthlyTotal') ?? null

export const annualTotal = (snapshot: BudgetPeriodSnapshot | null) =>
  snapshot?.budgets.find((budget) => budget.scope === 'annualTotal') ?? null

export const categoryBudgets = (snapshot: BudgetPeriodSnapshot | null) =>
  snapshot?.budgets.filter((budget) => budget.scope === 'monthlyCategory') ?? []
