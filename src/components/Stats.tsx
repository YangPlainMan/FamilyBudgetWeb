import { useMemo, useState } from 'react'
import {
  buildCategoryTree,
  categorySpendingByParent
} from '../lib/categoryTree'
import type { CategoryRow } from '../lib/data'
import { netExpenseCents } from '../lib/aggregate'
import { money, moneyWithSign } from '../lib/date'
import type { TransactionRecord } from '../lib/budget'
import { SpendingBarChart, SpendingPieChart } from './Charts'
import { CloseIcon } from './Icons'

interface StatsProps {
  transactions: TransactionRecord[]
  categories: CategoryRow[]
  title: string
  onClose: () => void
}

export default function Stats({
  transactions,
  categories,
  title,
  onClose
}: StatsProps) {
  const [chart, setChart] = useState<'bar' | 'pie'>('bar')
  const tree = useMemo(() => buildCategoryTree(categories), [categories])
  // Chart items are parents; each parent is the net expense rollup of its
  // descendant leaves. Transactions without a taxonomy match fall under 其他.
  const items = useMemo(
    () =>
      categorySpendingByParent(transactions, tree)
        .filter((item) => item.cents > 0)
        .map((item) => ({
          name: item.key,
          label: item.label,
          cents: item.cents,
          emoji: item.emoji,
          color: item.color,
          children: item.children.map((child) => ({
            categoryId: child.categoryId,
            label: child.label,
            cents: child.cents
          }))
        })),
    [transactions, tree]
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
              <>
                <SpendingPieChart items={items} total={total} />
                <div className="stats-child-detail">
                  {items.map((item) => (
                    <div className="stats-child-group" key={item.name}>
                      <div className="stats-child-parent">
                        <span>{item.label}</span>
                        <span>¥{money(item.cents)}</span>
                      </div>
                      {item.children
                        .filter((child) => child.cents !== 0)
                        .map((child) => (
                          <div
                            className="stats-child-row"
                            key={
                              child.categoryId ??
                              `${item.name}:${child.label}`
                            }
                          >
                            <span>{child.label}</span>
                            <span>{moneyWithSign(child.cents)}</span>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
