import { useMemo, useState } from 'react'
import {
  categorySpendingFrom
} from '../lib/data'
import {
  compareDates,
  isoDate,
  money,
  shortDateLabel,
  todayLocal,
  weekdayLabel,
  type LocalDate
} from '../lib/date'
import {
  displayName,
  emojiFor
} from '../lib/categories'
import type { TransactionRecord } from '../lib/budget'
import { SpendingBarChart, SpendingPieChart } from './Charts'
import { CloseIcon, TrashIcon } from './Icons'

interface StatsProps {
  transactions: TransactionRecord[]
  periodStart: LocalDate
  periodEnd: LocalDate
  title: string
  memberNames: Record<string, string>
  canDelete: (transaction: TransactionRecord) => boolean
  onDelete: (id: string) => Promise<void>
  onClose: () => void
}

const sumType = (items: TransactionRecord[], type: 'expense' | 'income') =>
  items
    .filter((item) => item.type === type)
    .reduce((total, item) => total + item.amountCents, 0)

export default function Stats({
  transactions,
  periodStart,
  periodEnd,
  title,
  memberNames,
  canDelete,
  onDelete,
  onClose
}: StatsProps) {
  const [mode, setMode] = useState<'stats' | 'list'>('stats')
  const [chart, setChart] = useState<'bar' | 'pie'>('bar')
  const [busyId, setBusyId] = useState<string | null>(null)

  const items = useMemo(
    () => categorySpendingFrom(transactions),
    [transactions]
  )
  const total = items.reduce((sum, item) => sum + item.cents, 0)
  const expense = sumType(transactions, 'expense')
  const income = sumType(transactions, 'income')

  const groups = useMemo(() => {
    const map = new Map<string, TransactionRecord[]>()
    for (const transaction of transactions) {
      const key = isoDate(transaction.occurredOn)
      const list = map.get(key) ?? []
      list.push(transaction)
      map.set(key, list)
    }
    return [...map.entries()]
      .sort(([left], [right]) => (left < right ? 1 : -1))
      .map(([, list]) => ({
        date: list[0].occurredOn,
        items: [...list].sort((a, b) =>
          a.occurredAt < b.occurredAt ? 1 : -1
        )
      }))
  }, [transactions])

  const remove = async (id: string) => {
    setBusyId(id)
    try {
      await onDelete(id)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="modal-page">
      <div className="modal-header">
        <span className="modal-title">{title}</span>
        <button className="icon-button" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>

      <div className="modal-body">
        <div className="segmented">
          <button
            className={mode === 'stats' ? 'active' : ''}
            onClick={() => setMode('stats')}
          >
            分类统计
          </button>
          <button
            className={mode === 'list' ? 'active' : ''}
            onClick={() => setMode('list')}
          >
            逐笔流水
          </button>
        </div>

        {mode === 'stats' ? (
          items.length === 0 ? (
            <p className="muted empty-state">本月还没有支出记录</p>
          ) : (
            <>
              <div className="stats-total">
                <span>本月支出</span>
                <strong>¥{money(total)}</strong>
              </div>

              <div className="segmented">
                <button
                  className={chart === 'bar' ? 'active' : ''}
                  onClick={() => setChart('bar')}
                >
                  柱状图
                </button>
                <button
                  className={chart === 'pie' ? 'active' : ''}
                  onClick={() => setChart('pie')}
                >
                  饼图
                </button>
              </div>

              {chart === 'bar' ? (
                <SpendingBarChart items={items} total={total} />
              ) : (
                <SpendingPieChart items={items} total={total} />
              )}
            </>
          )
        ) : groups.length === 0 ? (
          <p className="muted empty-state">本月还没有记录</p>
        ) : (
          <>
            <div className="stats-inline">
              <span className="expense">支出 ¥{money(expense)}</span>
              <span className="income">收入 ¥{money(income)}</span>
            </div>
            {groups.map((group) => (
              <div className="day-group" key={isoDate(group.date)}>
                <div className="day-header">
                  <span>
                    {shortDateLabel(group.date)} {weekdayLabel(group.date)}
                  </span>
                </div>
                <div className="day-card">
                  {group.items.map((transaction) => (
                    <div className="transaction-row" key={transaction.id}>
                      <span className="emoji-bubble">
                        {emojiFor(transaction.category)}
                      </span>
                      <div className="transaction-main">
                        <span>{displayName(transaction.category)}</span>
                        <span className="muted small">
                          {new Date(transaction.occurredAt).toLocaleTimeString(
                            'zh-CN',
                            {
                              hour: '2-digit',
                              minute: '2-digit',
                              hour12: false
                            }
                          )}
                          {transaction.createdBy &&
                          memberNames[transaction.createdBy]
                            ? ` · ${memberNames[transaction.createdBy]}`
                            : ''}
                        </span>
                      </div>
                      <span
                        className={`transaction-amount ${
                          transaction.type === 'income' ? 'income' : ''
                        }`}
                      >
                        {transaction.type === 'income' ? '+' : '-'}¥
                        {money(transaction.amountCents)}
                      </span>
                      {canDelete(transaction) && (
                        <button
                          className="delete-button"
                          onClick={() => remove(transaction.id)}
                          disabled={busyId === transaction.id}
                          aria-label="删除"
                        >
                          <TrashIcon />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
