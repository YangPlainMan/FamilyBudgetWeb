import type { TransactionRecord, TransactionType } from './budget'

/**
 * Shared transaction aggregation used by Home, month detail, category detail
 * and Stats. Refunds offset expenses; transfers are internal movements and do
 * not belong to either direction.
 */
export const sumByType = (
  transactions: TransactionRecord[],
  type: TransactionType
): number =>
  transactions.reduce(
    (total, transaction) =>
      transaction.type === type ? total + transaction.amountCents : total,
    0
  )

/** Expense-side amount: `expense` positive, `refund` negative. */
export const expenseSideAmount = (transaction: TransactionRecord): number => {
  if (transaction.type === 'expense') return transaction.amountCents
  if (transaction.type === 'refund') return -transaction.amountCents
  return 0
}

/** Net expense total = sum(expense) - sum(refund). */
export const netExpenseCents = (transactions: TransactionRecord[]): number =>
  transactions.reduce(
    (total, transaction) => total + expenseSideAmount(transaction),
    0
  )

export const incomeCents = (transactions: TransactionRecord[]): number =>
  sumByType(transactions, 'income')

export const totalBalances = (transactions: TransactionRecord[]) => ({
  expenseCents: netExpenseCents(transactions),
  incomeCents: incomeCents(transactions)
})
