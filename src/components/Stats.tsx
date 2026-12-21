import { useDialogA11y } from '../lib/useDialogA11y'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildCategoryTree,
  categorySpendingByParent
} from '../lib/categoryTree'
import {
  loadTransactionsRange,
  type CategoryRow,
  type Household
} from '../lib/data'
import type { BudgetCycleSettings, TransactionRecord } from '../lib/budget'
import { netExpenseCents } from '../lib/aggregate'
import { readRangeCache, writeRangeCache } from '../lib/cache'
import { userError } from '../lib/errors'
import { tagColor, tagEmoji, tagSpendingStats } from '../lib/tags'
import type { TagRow } from '../lib/tags'
import { annualPeriod, monthlyPeriod } from '../lib/budget'
import {
  compareDates,
  daysInMonth,
  isoDate,
  makeDate,
  money,
  moneyWithSign,
  todayLocal,
  type LocalDate
} from '../lib/date'
import {
  buildTimeRange,
  defaultCustomKeys,
  type TimeRangePreset
} from '../lib/timeRange'
import { MonthlyTrendChart, SpendingBarChart, SpendingPieChart } from './Charts'
import TimeRangeControls from './TimeRangeControls'
import { CloseIcon } from './Icons'

interface StatsProps {
  household: Household
  userId: string
  anchor: LocalDate
  settings: BudgetCycleSettings
  initialTransactions: TransactionRecord[]
  categories: CategoryRow[]
  tags: TagRow[]
  onClose: () => void
}

export default function Stats({
  household,
  userId,
  anchor,
  settings,
  initialTransactions,
  categories,
  tags,
  onClose
}: StatsProps) {
  const dialogRef = useDialogA11y(onClose)
  const [preset, setPreset] = useState<TimeRangePreset>('month')
  const [monthAnchor, setMonthAnchor] = useState(anchor)
  const [rangeAnchor, setRangeAnchor] = useState(anchor)
  const initialCustom = defaultCustomKeys(anchor, settings)
  const [customStart, setCustomStart] = useState(initialCustom.customStart)
  const [customEnd, setCustomEnd] = useState(initialCustom.customEnd)
  const [mode, setMode] = useState<'category' | 'tag'>('category')
  const [chart, setChart] = useState<'bar' | 'pie'>('bar')
  const [transactions, setTransactions] =
    useState<TransactionRecord[]>(initialTransactions)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const cacheRef = useRef(new Map<string, TransactionRecord[]>())
  const tree = useMemo(() => buildCategoryTree(categories), [categories])

  const rangeResult = useMemo(
    () =>
      buildTimeRange({
        preset,
        anchor: monthAnchor,
        rangeAnchor,
        customStart,
        customEnd,
        settings
      }),
    [preset, monthAnchor, rangeAnchor, customStart, customEnd, settings]
  )
  const range = rangeResult.ok ? rangeResult.range : null
  const customError = rangeResult.ok ? null : rangeResult.error

  const initialMonthStart = monthlyPeriod(anchor, settings)
  const rangeKey = range ? `${isoDate(range.start)}:${isoDate(range.end)}` : ''

  useEffect(() => {
    if (!range) return
    const startIso = isoDate(range.start)
    const endIso = isoDate(range.end)
    const isInitialMonth =
      range.preset === 'month' &&
      compareDates(range.start, initialMonthStart.start) === 0
    if (isInitialMonth) {
      cacheRef.current.set(rangeKey, initialTransactions)
      writeRangeCache(
        userId,
        household.id,
        startIso,
        endIso,
        initialTransactions
      )
      setTransactions(initialTransactions)
      setLoading(false)
      setLoadError(null)
      return
    }
    const memoryCached = cacheRef.current.get(rangeKey)
    const cached =
      memoryCached ?? readRangeCache(userId, household.id, startIso, endIso)
    if (cached) {
      cacheRef.current.set(rangeKey, cached)
      setTransactions(cached)
      setLoading(false)
      setLoadError(null)
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return
      }
    } else {
      setLoading(true)
      setLoadError(null)
    }
    let cancelled = false
    loadTransactionsRange(household.id, range.start, range.end, tags)
      .then((rows) => {
        if (cancelled) return
        cacheRef.current.set(rangeKey, rows)
        writeRangeCache(userId, household.id, startIso, endIso, rows)
        setTransactions(rows)
        setLoading(false)
        setLoadError(null)
      })
      .catch((err) => {
        if (cancelled) return
        setLoading(false)
        if (!cached) setLoadError(userError(err))
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey, retryTick])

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
  const isMultiMonth = Boolean(range && range.months.length > 1)
  const trendItems = useMemo(() => {
    if (!range || range.months.length <= 1) return []
    return range.months.map((month) => ({
      key: month.key,
      label: month.label,
      cents: netExpenseCents(
        transactions.filter(
          (transaction) =>
            compareDates(transaction.occurredOn, month.start) >= 0 &&
            compareDates(transaction.occurredOn, month.end) < 0
        )
      )
    }))
  }, [range, transactions])

  const currentYearStart = annualPeriod(todayLocal(), settings).start
  const nextYearAnchor = () =>
    makeDate(
      rangeAnchor.year + 1,
      rangeAnchor.month,
      Math.min(
        rangeAnchor.day,
        daysInMonth(rangeAnchor.year + 1, rangeAnchor.month)
      )
    )
  const prevYearAnchor = () =>
    makeDate(
      rangeAnchor.year - 1,
      rangeAnchor.month,
      Math.min(
        rangeAnchor.day,
        daysInMonth(rangeAnchor.year - 1, rangeAnchor.month)
      )
    )
  const canGoNextYear =
    compareDates(
      annualPeriod(nextYearAnchor(), settings).start,
      currentYearStart
    ) <= 0

  const goToMonth = (key: string) => {
    if (!range) return
    const month = range.months.find((item) => item.key === key)
    if (!month) return
    setMonthAnchor(month.start)
    setPreset('month')
  }

  const title = `${range ? range.label : '分类统计'}分类统计`
  const periodWord = preset === 'month' ? '这个月' : '这个时间段'

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="分类统计"
      aria-busy={loading}
    >
      <div className="modal-header">
        <span className="modal-title">{title}</span>
        <button className="icon-button" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>

      <div className="modal-body">
        <TimeRangeControls
          preset={preset}
          onChange={setPreset}
          yearLabel={preset === 'year' && range ? range.label : null}
          onPrevYear={() => setRangeAnchor(prevYearAnchor())}
          onNextYear={() => {
            if (canGoNextYear) setRangeAnchor(nextYearAnchor())
          }}
          canGoNextYear={canGoNextYear}
          customStart={customStart}
          customEnd={customEnd}
          onCustomStartChange={setCustomStart}
          onCustomEndChange={setCustomEnd}
          customError={customError}
        />

        <div className="segmented stats-mode">
          <button
            type="button"
            className={mode === 'category' ? 'active' : ''}
            aria-pressed={mode === 'category'}
            onClick={() => setMode('category')}
          >
            分类
          </button>
          <button
            type="button"
            className={mode === 'tag' ? 'active' : ''}
            aria-pressed={mode === 'tag'}
            onClick={() => setMode('tag')}
          >
            标签
          </button>
        </div>

        {!range ? null : loading ? (
          <p className="muted empty-state" role="status">
            正在加载…
          </p>
        ) : loadError ? (
          <div className="alert error" role="alert">
            <span>{loadError}</span>{' '}
            <button
              type="button"
              className="text-button accent"
              onClick={() => setRetryTick((value) => value + 1)}
            >
              重试
            </button>
          </div>
        ) : mode === 'category' ? (
          items.length === 0 ? (
            <p className="muted empty-state">{periodWord}还没有支出记录</p>
          ) : (
            <>
              <div className="stats-total">
                <span>支出合计</span>
                <strong>{moneyWithSign(total)}</strong>
              </div>

              {isMultiMonth && (
                <section className="panel trend-panel" aria-label="月度趋势">
                  <h2 className="section-title">月度趋势</h2>
                  <p className="muted small">
                    每月净支出（支出 − 退款），点按月份查看该月统计。
                  </p>
                  <MonthlyTrendChart
                    items={trendItems}
                    onSelectMonth={goToMonth}
                  />
                </section>
              )}

              <div className="segmented">
                <button
                  type="button"
                  className={chart === 'bar' ? 'active' : ''}
                  aria-pressed={chart === 'bar'}
                  onClick={() => setChart('bar')}
                >
                  柱状图
                </button>
                <button
                  type="button"
                  className={chart === 'pie' ? 'active' : ''}
                  aria-pressed={chart === 'pie'}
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
          <p className="muted empty-state">
            {periodWord}还没有带标签的支出记录
          </p>
        ) : (
          <>
            <p className="muted small stats-tag-note">
              按标签净支出（支出 −
              退款，不含收入/转账）排序。一笔流水可同时带多个标签，
              各标签金额可能重叠，标签合计可能大于{periodWord}总支出。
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
