import { useDialogA11y } from '../lib/useDialogA11y'
import { useMemo, useState } from 'react'
import {
  buildCategoryTree,
  categorySpendingByParent
} from '../lib/categoryTree'
import type { CategoryRow } from '../lib/data'
import { netExpenseCents } from '../lib/aggregate'
import { tagColor, tagEmoji, tagSpendingStats } from '../lib/tags'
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
  const dialogRef = useDialogA11y(onClose)
  const [mode, setMode] = useState<'category' | 'tag'>('category')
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
          row: item.categoryId
            ? (tree.byId.get(item.categoryId) ?? null)
            : null,
          children: item.children.map((child) => ({
            categoryId: child.categoryId,
            label: child.label,
            cents: child.cents
          }))
        })),
    [transactions, tree]
  )
  // Same net definition as Home and the expense detail: expense - refund.
  const total = useMemo(() => netExpenseCents(transactions), [transactions])
  const tagStats = useMemo(() => tagSpendingStats(transactions), [transactions])

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="分类统计"
    >
      <div className="modal-header">
        <span className="modal-title">{title}</span>
        <button className="icon-button" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>

      <div className="modal-body">
        <div className="segmented stats-mode">
          <button
            className={mode === 'category' ? 'active' : ''}
            onClick={() => setMode('category')}
          >
            分类
          </button>
          <button
            className={mode === 'tag' ? 'active' : ''}
            onClick={() => setMode('tag')}
          >
            标签
          </button>
        </div>

        {mode === 'category' ? (
          items.length === 0 ? (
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
          )
        ) : tagStats.length === 0 ? (
          <p className="muted empty-state">这个月还没有带标签的支出记录</p>
        ) : (
          <>
            <p className="muted small stats-tag-note">
              按标签净支出（支出 −
              退款，不含收入/转账）排序。一笔流水可同时带多个标签，
              各标签金额可能重叠，标签合计可能大于当月总支出。
            </p>
            <section className="panel tag-stats-list" aria-label="标签统计">
              {tagStats.map((stat) => (
                <div className="tag-stat-row" key={stat.tag.id}>
                  <span
                    className="emoji-bubble"
                    style={{ background: tagColor(stat.tag) }}
                  >
                    {tagEmoji(stat.tag)}
                  </span>
                  <div className="tag-stat-main">
                    <span>
                      {stat.tag.name}
                      {stat.tag.archived_at ? '（已归档）' : ''}
                    </span>
                    <span className="muted small">{stat.count} 笔</span>
                  </div>
                  <strong
                    className={`tag-stat-amount ${
                      stat.netExpenseCents < 0 ? 'income' : ''
                    }`}
                  >
                    {moneyWithSign(stat.netExpenseCents)}
                  </strong>
                </div>
              ))}
            </section>
          </>
        )}
      </div>
    </div>
  )
}
