import { useDialogA11y } from '../lib/useDialogA11y'
import { useEffect, useMemo, useState } from 'react'
import CategoryGlyph from './CategoryGlyph'
import { canonicalId, displayName, emojiFor } from '../lib/categories'
import {
  isBudgetConfigured,
  projectWithSpending,
  spendingIndex,
  type Budget,
  type TransactionRecord
} from '../lib/budget'
import {
  buildCategoryTree,
  categoryDisplayName,
  categoryPath
} from '../lib/categoryTree'
import type { CategoryRollover, CategoryRow } from '../lib/data'
import { netExpenseCents } from '../lib/aggregate'
import {
  collectTagsInTransactions,
  filterTransactionsByTagIds,
  tagColor,
  tagEmoji
} from '../lib/tags'
import {
  money,
  moneyWithSign,
  monthTitle,
  shortDateLabel,
  weekdayLabel
} from '../lib/date'
import {
  groupTransactionsByDay,
  transactionTimeLabel
} from '../lib/transactions'
import { CloseIcon } from './Icons'
import TagChips from './TagChips'

interface CategoryDetailProps {
  budget: Budget
  transactions: TransactionRecord[]
  categories: CategoryRow[]
  memberNames: Record<string, string>
  rollover?: CategoryRollover | null
  canEditTransaction: (transaction: TransactionRecord) => boolean
  onEditTransaction: (transaction: TransactionRecord) => void
  onClose: () => void
}

export default function CategoryDetail({
  budget,
  transactions,
  categories,
  memberNames,
  rollover,
  canEditTransaction,
  onEditTransaction,
  onClose
}: CategoryDetailProps) {
  const dialogRef = useDialogA11y(onClose)
  const tree = useMemo(() => buildCategoryTree(categories), [categories])
  const categoryName = budget.category ?? ''
  const categoryRow =
    (budget.categoryId ? tree.byId.get(budget.categoryId) : null) ??
    tree.rows.find((row) => row.name === canonicalId(categoryName)) ??
    null
  const categoryKey = budget.categoryId ?? canonicalId(categoryName)
  const items = useMemo(
    () =>
      transactions.filter(
        (transaction) =>
          (transaction.type === 'expense' || transaction.type === 'refund') &&
          (budget.categoryId
            ? transaction.categoryId === budget.categoryId
            : canonicalId(transaction.category) === categoryKey)
      ),
    [transactions, budget.categoryId, categoryKey]
  )
  const filterTags = useMemo(() => collectTagsInTransactions(items), [items])
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])

  useEffect(() => {
    setSelectedTagIds([])
  }, [
    categoryKey,
    budget.period.start.year,
    budget.period.start.month,
    budget.period.start.day
  ])

  useEffect(() => {
    setSelectedTagIds((current) => {
      const valid = new Set(filterTags.map((tag) => tag.id))
      const next = current.filter((id) => valid.has(id))
      return next.length === current.length ? current : next
    })
  }, [filterTags])

  const filteredItems = useMemo(
    () => filterTransactionsByTagIds(items, selectedTagIds),
    [items, selectedTagIds]
  )
  const filteredTotal = useMemo(
    () => netExpenseCents(filteredItems),
    [filteredItems]
  )
  const filterActive = selectedTagIds.length > 0
  const toggleTagFilter = (tagId: string) => {
    setSelectedTagIds((current) =>
      current.includes(tagId)
        ? current.filter((id) => id !== tagId)
        : [...current, tagId]
    )
  }
  const groups = useMemo(
    () => groupTransactionsByDay(filteredItems),
    [filteredItems]
  )
  const GROUPS_PAGE_SIZE = 25
  const [visibleGroups, setVisibleGroups] = useState(GROUPS_PAGE_SIZE)
  const groupsKey = `${categoryKey}:${budget.period.start.year}-${budget.period.start.month}-${budget.period.start.day}:${selectedTagIds.join(',')}`
  useEffect(() => {
    setVisibleGroups(GROUPS_PAGE_SIZE)
  }, [groupsKey])
  const shownGroups = groups.slice(0, visibleGroups)
  const remainingGroups = groups.length - shownGroups.length
  const monthlyAvailable = Math.max(
    0,
    rollover?.monthlyAvailableCents ?? budget.amountCents
  )
  const spending = useMemo(
    () => spendingIndex(transactions, budget.period),
    [transactions, budget.period]
  )
  const projection = useMemo(
    () =>
      projectWithSpending(
        { ...budget, amountCents: monthlyAvailable },
        spending
      ),
    [budget, monthlyAvailable, spending]
  )
  const ratio =
    monthlyAvailable > 0
      ? Math.min(1, projection.spentCents / monthlyAvailable)
      : 0
  const configured = isBudgetConfigured(budget, rollover)
  const over = configured && projection.overspentCents > 0
  const carryover = rollover?.carryoverCents ?? 0
  const annualBudget = rollover?.annualBudgetCents ?? budget.amountCents * 12
  const annualRemaining =
    rollover?.annualRemainingCents ?? annualBudget - projection.spentCents

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="分类明细"
    >
      <div className="modal-header">
        <span className="modal-title">分类明细</span>
        <button className="icon-button" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>

      <div className="modal-body">
        <section className="panel detail-summary-panel">
          <div className="detail-summary-head">
            {categoryRow ? (
              <CategoryGlyph row={categoryRow} large />
            ) : (
              <CategoryGlyph emoji={emojiFor(categoryName)} large />
            )}
            <div className="detail-summary-title">
              <h2>
                {categoryRow
                  ? categoryPath(tree, categoryRow)
                  : displayName(categoryName)}
              </h2>
              <p className="muted small">
                {monthTitle(budget.period.start)} · {items.length} 笔
              </p>
            </div>
            <strong className={`detail-spent ${over ? 'negative' : ''}`}>
              {moneyWithSign(projection.spentCents)}
            </strong>
          </div>
          {configured ? (
            <>
              <div className="progress-track">
                <div
                  className={`progress-fill status-${projection.status}`}
                  style={{ width: `${ratio * 100}%` }}
                />
              </div>
              <div className="budget-meta">
                <span>本月可用 ¥{money(monthlyAvailable)}</span>
                <span>
                  {over
                    ? `本月超 ¥${money(projection.overspentCents)}`
                    : `本月剩 ¥${money(projection.remainingCents)}`}
                </span>
              </div>
              <div className="detail-budget-breakdown">
                <div className="detail-budget-item">
                  <span>本月基准预算</span>
                  <strong>¥{money(budget.amountCents)}</strong>
                </div>
                {typeof rollover?.lastMonthBalanceCents === 'number' &&
                  rollover.lastMonthBalanceCents !== 0 && (
                    <div className="detail-budget-item">
                      <span>
                        {rollover.lastMonthBalanceCents >= 0
                          ? '上月结余'
                          : '上月超支'}
                      </span>
                      <strong
                        className={
                          rollover.lastMonthBalanceCents < 0
                            ? 'negative'
                            : 'positive'
                        }
                      >
                        {rollover.lastMonthBalanceCents >= 0 ? '+' : '-'}¥
                        {money(Math.abs(rollover.lastMonthBalanceCents))}
                      </strong>
                    </div>
                  )}
                {rollover && rollover.monthsElapsed > 1 && carryover !== 0 && (
                  <div className="detail-budget-item">
                    <span>{carryover >= 0 ? '累计结转' : '累计超支'}</span>
                    <strong className={carryover < 0 ? 'negative' : 'positive'}>
                      {carryover >= 0 ? '+' : '-'}¥{money(Math.abs(carryover))}
                    </strong>
                  </div>
                )}
                <div className="detail-budget-item">
                  <span>本月可用</span>
                  <strong>¥{money(monthlyAvailable)}</strong>
                </div>
                <div className="detail-budget-item">
                  <span>本月已花</span>
                  <strong>{moneyWithSign(projection.spentCents)}</strong>
                </div>
                <div className="detail-budget-item">
                  <span>{over ? '本月超支' : '本月剩余'}</span>
                  <strong className={over ? 'negative' : ''}>
                    {over
                      ? `-¥${money(projection.overspentCents)}`
                      : `¥${money(projection.remainingCents)}`}
                  </strong>
                </div>
                <div className="detail-budget-item">
                  <span>年度预算</span>
                  <strong>¥{money(annualBudget)}</strong>
                </div>
                <div className="detail-budget-item">
                  <span>年度已花</span>
                  <strong>
                    {moneyWithSign(
                      rollover?.annualSpentCents ?? projection.spentCents
                    )}
                  </strong>
                </div>
                <div className="detail-budget-item">
                  <span>{annualRemaining >= 0 ? '年度剩余' : '年度超支'}</span>
                  <strong className={annualRemaining < 0 ? 'negative' : ''}>
                    {annualRemaining >= 0
                      ? `¥${money(annualRemaining)}`
                      : `-¥${money(-annualRemaining)}`}
                  </strong>
                </div>
              </div>
            </>
          ) : (
            <div className="budget-meta">
              <span>未设置预算</span>
              <span>仅显示本月支出</span>
            </div>
          )}
        </section>

        {filterTags.length > 0 && (
          <section className="tag-filter panel" aria-label="按标签筛选">
            <div className="tag-filter-head">
              <span className="picker-heading">按标签筛选</span>
              {filterActive && (
                <button
                  type="button"
                  className="text-button accent tag-filter-clear"
                  onClick={() => setSelectedTagIds([])}
                >
                  清除筛选
                </button>
              )}
            </div>
            <div className="tag-filter-chips">
              <button
                type="button"
                className={`tag-filter-chip ${!filterActive ? 'active' : ''}`}
                aria-pressed={!filterActive}
                onClick={() => setSelectedTagIds([])}
              >
                全部
              </button>
              {filterTags.map((tag) => {
                const selected = selectedTagIds.includes(tag.id)
                return (
                  <button
                    key={tag.id}
                    type="button"
                    className={`tag-filter-chip ${selected ? 'active' : ''}`}
                    aria-pressed={selected}
                    style={selected ? { background: tagColor(tag) } : undefined}
                    onClick={() => toggleTagFilter(tag.id)}
                  >
                    <span aria-hidden="true">{tagEmoji(tag)}</span> {tag.name}
                  </button>
                )
              })}
            </div>
            {filterActive && (
              <p className="tag-filter-summary" role="status">
                筛选结果：{filteredItems.length} 笔 · 净支出合计{' '}
                {moneyWithSign(filteredTotal)}
              </p>
            )}
          </section>
        )}

        {groups.length === 0 ? (
          <p className="muted empty-state">
            {items.length > 0 && filterActive
              ? '没有符合所选标签的流水'
              : '这个分类本月还没有花销记录'}
          </p>
        ) : (
          <section className="records detail-records">
            <h2 className="section-title">消费明细</h2>
            {shownGroups.map((group) => {
              const dayNet = netExpenseCents(group.items)
              return (
                <div className="day-group" key={group.key}>
                  <div className="day-header">
                    <span>
                      {shortDateLabel(group.date)} {weekdayLabel(group.date)}
                    </span>
                    <span className="day-totals">
                      <span className="expense">
                        合计 {moneyWithSign(dayNet)}
                      </span>
                    </span>
                  </div>
                  <div className="day-card">
                    {group.items.map((transaction) => {
                      const refund = transaction.type === 'refund'
                      const recorder = transaction.createdBy
                        ? memberNames[transaction.createdBy]
                        : ''
                      const editable = canEditTransaction(transaction)
                      const row = transaction.categoryId
                        ? (tree.byId.get(transaction.categoryId) ?? null)
                        : null
                      const content = (
                        <>
                          {row ? (
                            <CategoryGlyph row={row} />
                          ) : (
                            <CategoryGlyph
                              emoji={emojiFor(transaction.category)}
                            />
                          )}
                          <div className="transaction-main">
                            <span>
                              {transaction.note ||
                                (row
                                  ? categoryPath(tree, row)
                                  : displayName(transaction.category))}
                            </span>
                            <span className="muted small">
                              {transactionTimeLabel(transaction.occurredAt)}
                              {recorder ? ` · ${recorder}` : ''}
                            </span>
                            <TagChips tags={transaction.tags ?? []} />
                          </div>
                          <span
                            className={`transaction-amount ${
                              refund ? 'income' : ''
                            }`}
                          >
                            {refund ? '+' : '-'}¥
                            {money(transaction.amountCents)}
                          </span>
                          {editable && <span className="row-chevron">›</span>}
                        </>
                      )

                      return editable ? (
                        <button
                          type="button"
                          className="transaction-row editable"
                          key={transaction.id}
                          onClick={() => onEditTransaction(transaction)}
                        >
                          {content}
                        </button>
                      ) : (
                        <div className="transaction-row" key={transaction.id}>
                          {content}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
            {remainingGroups > 0 && (
              <button
                type="button"
                className="text-button accent load-more-button"
                onClick={() =>
                  setVisibleGroups((count) => count + GROUPS_PAGE_SIZE)
                }
              >
                显示更多（剩余 {remainingGroups} 天）
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
