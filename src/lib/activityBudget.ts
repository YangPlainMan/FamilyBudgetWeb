import { compareDates, parseLocalDate, type LocalDate } from './date'
import type { TransactionRecord } from './budget'

export interface Activity {
  id: string
  household_id: string
  name: string
  budgetCents: number
  tagId: string
  startDate: LocalDate
  endDate: LocalDate
  includeInDailyBudget: boolean
  archivedAt: string | null
  spentCents: number
  createdBy?: string | null
  createdAt?: string
}

export interface ActivityInput {
  name: string
  budgetCents: number
  tagId: string
  startDate: LocalDate
  endDate: LocalDate
  includeInDailyBudget: boolean
}

export interface ActivityProgress {
  spentCents: number
  remainingCents: number
  ratio: number
  overspentCents: number
}

export const mapActivityRow = (row: any, spentCents = 0): Activity => ({
  id: row.id,
  household_id: row.household_id,
  name: row.name,
  budgetCents: Number(row.budget_cents ?? 0),
  tagId: row.tag_id,
  startDate: parseLocalDate(row.start_date),
  endDate: parseLocalDate(row.end_date),
  includeInDailyBudget: row.include_in_daily_budget === true,
  archivedAt: row.archived_at ?? null,
  spentCents: Number(spentCents ?? 0),
  createdBy: row.created_by ?? null,
  createdAt: row.created_at
})

export const isInActivity = (
  activity: Activity,
  transaction: TransactionRecord
): boolean =>
  transaction.tags.some((tag) => tag.id === activity.tagId) &&
  compareDates(transaction.occurredOn, activity.startDate) >= 0 &&
  compareDates(transaction.occurredOn, activity.endDate) <= 0

/**
 * Daily monthly/annual budgets ignore transactions that belong to an
 * independent activity (includeInDailyBudget = false). Actual spending stats
 * still keep the original transaction list.
 */
export const excludeActivityTransactions = (
  transactions: TransactionRecord[],
  activities: Activity[]
): TransactionRecord[] => {
  const independent = activities.filter(
    (activity) => !activity.includeInDailyBudget
  )
  if (independent.length === 0) return transactions
  return transactions.filter(
    (transaction) =>
      (transaction.type !== 'expense' && transaction.type !== 'refund') ||
      !independent.some((activity) => isInActivity(activity, transaction))
  )
}

export const activityProgress = (activity: Activity): ActivityProgress => {
  const spentCents = Math.max(0, activity.spentCents)
  const remainingCents = activity.budgetCents - spentCents
  const ratio =
    activity.budgetCents > 0
      ? Math.min(1, Math.max(0, spentCents / activity.budgetCents))
      : 0
  return {
    spentCents,
    remainingCents,
    ratio,
    overspentCents: Math.max(0, spentCents - activity.budgetCents)
  }
}
