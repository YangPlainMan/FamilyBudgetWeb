import { useDialogA11y } from '../lib/useDialogA11y'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type TouchEvent
} from 'react'
import CategoryGlyph from './CategoryGlyph'
import { displayName, emojiFor } from '../lib/categories'
import { buildCategoryTree, categoryPath } from '../lib/categoryTree'
import type { BudgetCycleSettings, TransactionRecord } from '../lib/budget'
import type { CategoryRow } from '../lib/data'
import { netExpenseCents, sumByType } from '../lib/aggregate'
import {
  collectTagsInTransactions,
  filterTransactionsByTagIds,
  tagColor,
  tagEmoji
} from '../lib/tags'
import {
  compareDates,
  isoDate,
  money,
  moneyWithSign,
  monthTitle,
  shortDateLabel,
  weekdayLabel,
  type LocalDate
} from '../lib/date'
import {
  groupTransactionsByDay,
  transactionTimeLabel,
  type TransactionDayGroup
} from '../lib/transactions'
import type { TimeRange, TimeRangePreset } from '../lib/timeRange'
import { ChevronLeft, ChevronRight, CloseIcon } from './Icons'
import TagChips from './TagChips'
import TimeRangeControls from './TimeRangeControls'

type DetailType = 'expense' | 'income'

function PaginatedDayGroups({
  groups,
  renderGroup
}: {
  groups: TransactionDayGroup[]
  renderGroup: (group: TransactionDayGroup) => ReactNode
}) {
  const PAGE_SIZE = 25
  const [visible, setVisible] = useState(PAGE_SIZE)
  const shown = groups.slice(0, visible)
  const remaining = groups.length - shown.length
  return (
    <>
      {shown.map(renderGroup)}
      {remaining > 0 && (
        <button
          type="button"
          className="text-button accent load-more-button"
          onClick={() => setVisible((count) => count + PAGE_SIZE)}
        >
          显示更多（剩余 {remaining} 天）
        </button>
      )}
    </>
  )
}

interface MonthTransactionsProps {
  type: DetailType
  preset: TimeRangePreset
  onPresetChange: (preset: TimeRangePreset) => void
  anchor: LocalDate
  rangeAnchor: LocalDate
  range: TimeRange | null
  customStart: string
  customEnd: string
  customError: string | null
  onCustomStartChange: (value: string) => void
  onCustomEndChange: (value: string) => void
  onPrevYear: () => void
  onNextYear: () => void
  canGoNextYear: boolean
  transactions: TransactionRecord[] | null
  categories: CategoryRow[]
  settings: BudgetCycleSettings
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
  preset,
  onPresetChange,
  anchor,
  rangeAnchor,
  range,
  customStart,
  customEnd,
  customError,
  onCustomStartChange,
  onCustomEndChange,
  onPrevYear,
  onNextYear,
  canGoNextYear,
  transactions,
  categories,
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
  const tree = useMemo(() => buildCategoryTree(categories), [categories])
  const items = useMemo(
    () =>
      (transactions ?? []).filter((transaction) =>
        isExpense
          ? transaction.type === 'expense' || transaction.type === 'refund'
          : transaction.type === 'income'
      ),
    [transactions, isExpense]
  )
  const filterTags = useMemo(
    () => (isExpense ? collectTagsInTransactions(items) : []),
    [items, isExpense]
  )
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>(
    {}
  )
  const rangeKey = range ? `${isoDate(range.start)}:${isoDate(range.end)}` : ''

  useEffect(() => {
    setSelectedTagIds([])
    setExpandedMonths({})
  }, [rangeKey, type])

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
  const isMultiMonth = Boolean(range && range.months.length > 1)
  const monthSections = useMemo(() => {
    if (!range || !isMultiMonth) return []
    return [...range.months]
      .reverse()
      .map((month) => {
        const monthItems = filteredItems.filter(
          (transaction) =>
            compareDates(transaction.occurredOn, month.start) >= 0 &&
            compareDates(transaction.occurredOn, month.end) < 0
        )
        return {
          month,
          items: monthItems,
          groups: groupTransactionsByDay(monthItems),
          total: isExpense
            ? netExpenseCents(monthItems)
            : sumByType(monthItems, 'income'),
          count: monthItems.length
        }
      })
      .filter((section) => section.items.length > 0)
  }, [range, isMultiMonth, filteredItems, isExpense])

  const filterActive = selectedTagIds.length > 0
  const toggleTagFilter = (tagId: string) => {
    setSelectedTagIds((current) =>
      current.includes(tagId)
        ? current.filter((id) => id !== tagId)
        : [...current, tagId]
    )
  }
  const toggleMonth = (key: string, current: boolean) => {
    setExpandedMonths((existing) => ({ ...existing, [key]: !current }))
  }
  const touchStart = useRef<{ x: number; y: number } | null>(null)

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (preset !== 'month' || event.touches.length !== 1) {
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
    if (preset !== 'month' || !start || event.changedTouches.length !== 1) {
      return
    }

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

  const renderDayGroup = (group: TransactionDayGroup) => {
    const dayTotal = isExpense
      ? netExpenseCents(group.items)
      : sumByType(group.items, 'income')
    return (
      <div className="day-group" key={group.key}>
        <div className="day-header">
          <span>
            {shortDateLabel(group.date)} {weekdayLabel(group.date)}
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
            const positive = !isExpense || transaction.type === 'refund'
            const row = transaction.categoryId
              ? (tree.byId.get(transaction.categoryId) ?? null)
              : null
            const content = (
              <>
                {row ? (
                  <CategoryGlyph row={row} />
                ) : (
                  <CategoryGlyph emoji={emojiFor(transaction.category)} />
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
                    {transaction.pending ? ' · 待同步' : ''}
                  </span>
                  {isExpense && <TagChips tags={transaction.tags ?? []} />}
                </div>
                <span
                  className={`transaction-amount ${positive ? 'income' : ''}`}
                >
                  {positive ? '+' : '-'}¥{money(transaction.amountCents)}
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
  }

  const periodWord = preset === 'month' ? '这个月' : '这个时间段'

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="收支明细"
      className="modal-page tx-detail"
      aria-busy={loading}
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
        <TimeRangeControls
          preset={preset}
          onChange={onPresetChange}
          yearLabel={preset === 'year' && range ? range.label : null}
          onPrevYear={onPrevYear}
          onNextYear={onNextYear}
          canGoNextYear={canGoNextYear}
          customStart={customStart}
          customEnd={customEnd}
          onCustomStartChange={onCustomStartChange}
          onCustomEndChange={onCustomEndChange}
          customError={customError}
        />

        {range && preset !== 'month' && preset !== 'year' && (
          <p className="muted small tx-detail-range-label">{range.label}</p>
        )}

        {preset === 'month' && (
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
        )}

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

        {!range ? null : loading ? (
          <p className="tx-detail-state" role="status">
            正在加载…
          </p>
        ) : transactions ? (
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

            {isMultiMonth ? (
              monthSections.length === 0 ? (
                <p className="muted empty-state">
                  {items.length > 0 && filterActive
                    ? '没有符合所选标签的流水'
                    : isExpense
                      ? `${periodWord}还没有支出记录`
                      : `${periodWord}还没有收入记录`}
                </p>
              ) : (
                <section className="records detail-records month-sections">
                  {monthSections.map((section, index) => {
                    const key = section.month.key
                    const expanded = expandedMonths[key] ?? index === 0
                    return (
                      <div className="month-section" key={key}>
                        <button
                          type="button"
                          className="month-section-header"
                          aria-expanded={expanded}
                          onClick={() => toggleMonth(key, expanded)}
                        >
                          <span className="month-section-title">
                            {section.month.label}
                          </span>
                          <span className="month-section-meta">
                            <span className={isExpense ? 'expense' : 'income'}>
                              {moneyWithSign(section.total)}
                            </span>
                            <span className="muted small">
                              {section.count} 笔
                            </span>
                          </span>
                          <span
                            className="month-section-chevron"
                            aria-hidden="true"
                          >
                            {expanded ? '▾' : '▸'}
                          </span>
                        </button>
                        {expanded && (
                          <div className="month-section-body">
                            <PaginatedDayGroups
                              key={`${rangeKey}:${section.month.key}`}
                              groups={section.groups}
                              renderGroup={renderDayGroup}
                            />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </section>
              )
            ) : groups.length === 0 ? (
              <p className="muted empty-state">
                {items.length > 0 && filterActive
                  ? '没有符合所选标签的流水'
                  : isExpense
                    ? `${periodWord}还没有支出记录`
                    : `${periodWord}还没有收入记录`}
              </p>
            ) : (
              <section className="records detail-records">
                <PaginatedDayGroups
                  key={`${rangeKey}:${type}`}
                  groups={groups}
                  renderGroup={renderDayGroup}
                />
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
