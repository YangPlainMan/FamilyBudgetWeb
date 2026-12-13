import type { TransactionRecord } from './budget'
import { isoDate } from './date'

export interface TransactionDayGroup {
  key: string
  date: TransactionRecord['occurredOn']
  items: TransactionRecord[]
}

export const groupTransactionsByDay = (
  transactions: TransactionRecord[]
): TransactionDayGroup[] => {
  const groups = new Map<string, TransactionRecord[]>()
  for (const transaction of transactions) {
    const key = isoDate(transaction.occurredOn)
    const list = groups.get(key) ?? []
    list.push(transaction)
    groups.set(key, list)
  }

  return [...groups.entries()]
    .sort(([left], [right]) => (left < right ? 1 : -1))
    .map(([key, items]) => ({
      key,
      date: items[0].occurredOn,
      items: items.sort((left, right) =>
        left.occurredAt < right.occurredAt ? 1 : -1
      )
    }))
}

export const transactionTimeLabel = (iso: string) => {
  const date = new Date(iso)
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
}
