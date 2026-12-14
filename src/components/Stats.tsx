import { useMemo, useState } from 'react'
import { categorySpendingFrom } from '../lib/data'
import { netExpenseCents } from '../lib/aggregate'
import { moneyWithSign } from '../lib/date'
import type { TransactionRecord } from '../lib/budget'
import { SpendingBarChart, SpendingPieChart } from './Charts'
import { CloseIcon } from './Icons'

interface StatsProps {
  transactions: TransactionRecord[]
  title: string
  onClose: () => void
}

export default function Stats({ transactions, title, onClose }: StatsProps) {
  const [chart, setChart] = useState<'bar' | 'pie'>('bar')
  const items = useMemo(
    () => categorySpendingFrom(transactions),
    [transactions]
  )
  // Same net definition as Home and the expense detail: expense - refund.
  const total = useMemo(
    () => netExpenseCents(transactions),
    [transactions]
  )

  return (
    <div className="modal-page">
      <div className="modal-header">
        <span className="modal-title">{title}</span>
        <button className="icon-button" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>

      <div className="modal-body">
        {items.length === 0 ? (
          <p className="muted empty-state">这个月还没有支出记录</p>
        ) : (
          <>
            <div className="stats-total">
              <span>支出合计</span>
              <strong>{moneyWithSign(total)}</strong>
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
        )}
      </div>
    </div>
  )
}
