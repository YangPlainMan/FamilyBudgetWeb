import { useDialogA11y } from '../lib/useDialogA11y'
import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import CategoryGlyph from './CategoryGlyph'
import { displayName, emojiFor } from '../lib/categories'
import { buildCategoryTree, categoryPath } from '../lib/categoryTree'
import type { TransactionRecord } from '../lib/budget'
import type { MonthData } from '../lib/data'
import { netExpenseCents, sumByType } from '../lib/aggregate'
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
  weekdayLabel,
  type LocalDate
} from '../lib/date'
import {
  groupTransactionsByDay,
  transactionTimeLabel
} from '../lib/transactions'
import { ChevronLeft, ChevronRight, CloseIcon } from './Icons'
import TagChips from './TagChips'

type DetailType = 'expense' | 'income'

interface MonthTransactionsProps {
  type: DetailType
  anchor: LocalDate
  data: MonthData | null
  loading: boolean
  error: string | null
  memberNames: Record<string, string>
  canGoNext: boolean
  canEditTransaction: (transaction: TransactionRecord) => boolean
  onEditTransaction: (transaction: TransactionRecord) => void
  onPrev: () => void
  onNext: () => void
  onRetry: () => void
  onClose: () => void
}

export default function MonthTransactions({
  type,
  anchor,
  data,
  loading,
  error,
  memberNames,
  canGoNext,
  canEditTransaction,
  onEditTransaction,
  onPrev,
  onNext,
  onRetry,
  onClose
}: MonthTransactionsProps) {
  const dialogRef = useDialogA11y(onClose)
  const isExpense = type === 'expense'
  const tree = useMemo(
    () => buildCategoryTree(data?.categories ?? []),
    [data?.categories]
  )
  const items = useMemo(
    () =>
      (data?.transactions ?? []).filter((transaction) =>
        isExpense
          ? transaction.type === 'expense' || transaction.type === 'refund'
          : transaction.type === 'income'
      ),
    [data, isExpense]
  )
  const filterTags = useMemo(
    () => (isExpense ? collectTagsInTransactions(items) : []),
    [items, isExpense]
  )
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])

  useEffect(() => {
    setSelectedTagIds([])
  }, [anchor.year, anchor.month, anchor.day, type])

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
  // Expense detail is net of refunds so its total matches Home and Stats.
  const total = useMemo(
    () =>
      isExpense
        ? netExpenseCents(filteredItems)
        : sumByType(filteredItems, 'income'),
    [filteredItems, isExpense]
  )
  const groups = useMemo(
    () => groupTransactionsByDay(filteredItems),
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
  const touchStart = useRef<{ x: number; y: number } | null>(null)

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      touchStart.current = null
      return
    }
    touchStart.current = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY
    }
  }

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current
    touchStart.current = null
    if (!start || event.changedTouches.length !== 1) return

    const dx = event.changedTouches[0].clientX - start.x
    const dy = event.changedTouches[0].clientY - start.y
    // Ignore mostly-vertical and short gestures so page scrolling keeps working.
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4) return

    if (dx > 0) {
      onPrev()
    } else {
      onNext()
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="收支明细"
      className="modal-page tx-detail"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="modal-header">
        <span className="modal-title">
          {isExpense ? '支出明细' : '收入明细'}
        </span>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="关闭"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="modal-body">
        <div className="tx-detail-month">
          <button
            type="button"
            className="round-button"
            onClick={onPrev}
            aria-label="上个月"
          >
            <ChevronLeft />
          </button>
          <span className="tx-detail-month-label">{monthTitle(anchor)}</span>
          <button
            type="button"
            className="round-button"
            onClick={onNext}
            disabled={!canGoNext}
            aria-label="下个月"
          >
            <ChevronRight />
          </button>
        </div>

        {error && (
          <div className="alert error tx-detail-error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="text-button accent"
              onClick={onRetry}
            >
              重试
            </button>
          </div>
        )}

        {loading ? (
          <p className="tx-detail-state" role="status">
            正在加载…
          </p>
        ) : data ? (
          <>
            <div className="tx-detail-total-card">
              <span className="tx-detail-total-label">
                {filterActive
                  ? `筛选后${isExpense ? '支出' : '收入'}合计（${
                      filteredItems.length
                    } 笔）`
                  : isExpense
                    ? '支出合计'
                    : '收入合计'}
              </span>
              <strong
                className={`tx-detail-total-amount ${
                  isExpense ? 'expense' : 'income'
                }`}
              >
                {moneyWithSign(total)}
              </strong>
            </div>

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
                    className={`tag-filter-chip ${
                      !filterActive ? 'active' : ''
                    }`}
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
                        className={`tag-filter-chip ${
                          selected ? 'active' : ''
                        }`}
                        aria-pressed={selected}
                        style={
                          selected ? { background: tagColor(tag) } : undefined
                        }
                        onClick={() => toggleTagFilter(tag.id)}
                      >
                        <span aria-hidden="true">{tagEmoji(tag)}</span>{' '}
                        {tag.name}
                      </button>
                    )
                  })}
                </div>
                {filterActive && (
                  <p className="tag-filter-summary" role="status">
                    筛选结果：{filteredItems.length} 笔 ·{' '}
                    {isExpense ? '净支出' : '收入'}合计 {moneyWithSign(total)}
                  </p>
                )}
              </section>
            )}

            {groups.length === 0 ? (
              <p className="muted empty-state">
                {items.length > 0 && filterActive
                  ? '没有符合所选标签的流水'
                  : isExpense
                    ? '这个月还没有支出记录'
                    : '这个月还没有收入记录'}
              </p>
            ) : (
              <section className="records detail-records">
                {groups.map((group) => {
                  const dayTotal = isExpense
                    ? netExpenseCents(group.items)
                    : sumByType(group.items, 'income')
                  return (
                    <div className="day-group" key={group.key}>
                      <div className="day-header">
                        <span>
                          {shortDateLabel(group.date)}{' '}
                          {weekdayLabel(group.date)}
                        </span>
                        <span className="day-totals">
                          <span className={isExpense ? 'expense' : 'income'}>
                            合计 {moneyWithSign(dayTotal)}
                          </span>
                        </span>
                      </div>
                      <div className="day-card">
                        {group.items.map((transaction) => {
                          const recorder = transaction.createdBy
                            ? memberNames[transaction.createdBy]
                            : ''
                          const editable = canEditTransaction(transaction)
                          // Refunds appear in the expense detail with a `+`
                          // sign so the listed rows add up to the net total.
                          const positive =
                            !isExpense || transaction.type === 'refund'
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
                                {isExpense && (
                                  <TagChips tags={transaction.tags ?? []} />
                                )}
                              </div>
                              <span
                                className={`transaction-amount ${
                                  positive ? 'income' : ''
                                }`}
                              >
                                {positive ? '+' : '-'}¥
                                {money(transaction.amountCents)}
                              </span>
                              {editable && (
                                <span className="row-chevron">›</span>
                              )}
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
                            <div
                              className="transaction-row"
                              key={transaction.id}
                            >
                              {content}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </section>
            )}
          </>
        ) : (
          !error && (
            <p className="tx-detail-state" role="status">
              正在加载…
            </p>
          )
        )}
      </div>
    </div>
  )
}
