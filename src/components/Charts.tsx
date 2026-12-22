import { useState } from 'react'
import CategoryGlyph from './CategoryGlyph'
import { displayName, emojiFor } from '../lib/categories'
import { money, moneyWithSign } from '../lib/date'

export interface SpendingChild {
  categoryId?: string
  label: string
  cents: number
}

export interface SpendingItem {
  name: string
  label?: string
  cents: number
  emoji?: string
  color?: string
  row?: import('../lib/data').CategoryRow | null
  children?: SpendingChild[]
}

const palette = [
  '#2A78D6',
  '#EB6834',
  '#1BAF7A',
  '#EDA100',
  '#E87BA4',
  '#008300',
  '#6250D6',
  '#C2410C',
  '#0E7490',
  '#7C3AED'
]

const otherColor = '#898781'

interface Slice {
  name: string
  label: string
  cents: number
  color: string
}

export const buildSlices = (items: SpendingItem[]): Slice[] =>
  items
    .filter((item) => item.cents > 0)
    .map((item, index) => ({
      name: item.name,
      label: item.label ?? displayName(item.name),
      cents: item.cents,
      color: palette[index % palette.length] ?? otherColor
    }))

export const SpendingBarChart = ({
  items,
  total
}: {
  items: SpendingItem[]
  total: number
}) => (
  <div className="bar-chart">
    {items.map((item) => {
      const ratio = total > 0 ? Math.min(1, item.cents / total) : 0
      return (
        <div className="bar-group" key={item.name}>
          <div className="bar-row">
            {item.row ? (
              <CategoryGlyph row={item.row} />
            ) : (
              <span
                className="emoji-bubble"
                style={item.color ? { background: item.color } : undefined}
              >
                {item.emoji ?? emojiFor(item.name)}
              </span>
            )}
            <span className="bar-label">
              {item.label ?? displayName(item.name)}
            </span>
            <div className="bar-track">
              <div className="bar-fill" style={{ width: `${ratio * 100}%` }} />
            </div>
            <span className="bar-amount">¥{money(item.cents)}</span>
          </div>
          {item.children && item.children.length > 0 && (
            <div className="bar-children">
              {item.children
                .filter((child) => child.cents !== 0)
                .map((child) => (
                  <div
                    className="bar-child"
                    key={child.categoryId ?? `${item.name}:${child.label}`}
                  >
                    <span>{child.label}</span>
                    <span>{moneyWithSign(child.cents)}</span>
                  </div>
                ))}
            </div>
          )}
        </div>
      )
    })}
  </div>
)

const SIZE = 240
const CENTER = SIZE / 2
const OUTER = 100
const INNER = 56
const POP = 9

const polar = (radius: number, angleDegrees: number) => {
  const angle = (angleDegrees * Math.PI) / 180
  return {
    x: CENTER + radius * Math.cos(angle),
    y: CENTER + radius * Math.sin(angle)
  }
}

const donutPath = (start: number, end: number) => {
  const largeArc = end - start > 180 ? 1 : 0
  const outerStart = polar(OUTER, start)
  const outerEnd = polar(OUTER, end)
  const innerEnd = polar(INNER, end)
  const innerStart = polar(INNER, start)

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${OUTER} ${OUTER} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${INNER} ${INNER} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y}`,
    'Z'
  ].join(' ')
}

const percentLabel = (cents: number, total: number) => {
  if (total <= 0) return '0%'
  const value = (cents / total) * 100
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(1)}%`
}

export const SpendingPieChart = ({
  items,
  total
}: {
  items: SpendingItem[]
  total: number
}) => {
  const [selected, setSelected] = useState<string | null>(null)
  const slices = buildSlices(items)
  const sliceTotal = slices.reduce((sum, slice) => sum + slice.cents, 0)

  let angle = -90
  const geometry = slices.map((slice) => {
    const sweep = (slice.cents / Math.max(sliceTotal, 1)) * 360
    const gap = slices.length > 1 ? 0.7 : 0
    const start = angle + gap
    const end = angle + sweep - gap
    const mid = angle + sweep / 2
    angle += sweep
    return {
      ...slice,
      start,
      end: Math.max(end, start + 0.2),
      mid,
      path: donutPath(start, Math.max(end, start + 0.2))
    }
  })

  const selectedSlice = geometry.find((slice) => slice.name === selected)

  return (
    <div className="pie-wrap">
      <p className="muted small pie-hint">点按扇形查看分类、金额和占比</p>
      <div className="pie-layout">
        <div className="pie-graph">
          <svg
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            onClick={() => setSelected(null)}
            role="group"
            aria-label="分类支出饼图"
          >
            <circle
              cx={CENTER}
              cy={CENTER}
              r={(OUTER + INNER) / 2}
              fill="none"
              stroke="rgba(0,0,0,0.05)"
              strokeWidth={OUTER - INNER}
            />
            {geometry.map((slice) => {
              const isSelected = selected === slice.name
              const midRadians = (slice.mid * Math.PI) / 180
              const dx = isSelected ? Math.cos(midRadians) * POP : 0
              const dy = isSelected ? Math.sin(midRadians) * POP : 0
              return (
                <path
                  key={slice.name}
                  d={slice.path}
                  fill={slice.color}
                  stroke="#ffffff"
                  strokeWidth="2"
                  tabIndex={0}
                  role="button"
                  aria-label={`${slice.label}，${percentLabel(
                    slice.cents,
                    sliceTotal
                  )}，${money(slice.cents)} 元`}
                  aria-pressed={isSelected}
                  style={{
                    cursor: 'pointer',
                    transition: 'transform 160ms ease',
                    transformOrigin: `${CENTER}px ${CENTER}px`,
                    transform: isSelected
                      ? `translate(${dx}px, ${dy}px) scale(1.02)`
                      : 'translate(0, 0) scale(1)'
                  }}
                  onClick={(event) => {
                    event.stopPropagation()
                    setSelected(isSelected ? null : slice.name)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setSelected(isSelected ? null : slice.name)
                    }
                  }}
                />
              )
            })}
          </svg>

          <div className="pie-center">
            <span className="muted small">支出合计</span>
            <strong>¥{money(total)}</strong>
          </div>
        </div>

        <div className="pie-side" aria-live="polite">
          {selectedSlice && (
            <div className="pie-detail-card">
              <div className="pie-detail-head">
                <span
                  className="pie-detail-color"
                  style={{ background: selectedSlice.color }}
                  aria-hidden="true"
                />
                <span className="pie-detail-label">{selectedSlice.label}</span>
              </div>
              <strong className="pie-detail-amount">
                ¥{money(selectedSlice.cents)}
              </strong>
              <span className="pie-detail-meta">
                占总支出 {percentLabel(selectedSlice.cents, sliceTotal)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export interface MonthlyTrendItem {
  key: string
  label: string
  cents: number
}

export const MonthlyTrendChart = ({
  items,
  onSelectMonth
}: {
  items: MonthlyTrendItem[]
  onSelectMonth?: (key: string) => void
}) => {
  const max = Math.max(1, ...items.map((item) => Math.max(0, item.cents)))
  const years = new Set(items.map((item) => item.key.slice(0, 4)))
  const multiYear = years.size > 1
  return (
    <div className="monthly-trend" role="list" aria-label="月度趋势">
      {items.map((item) => {
        const ratio = Math.max(0, item.cents) / max
        const shortLabel = multiYear
          ? `${item.key.slice(2, 4)}/${item.key.slice(5)}`
          : `${Number(item.key.slice(5))}月`
        return (
          <button
            type="button"
            className="monthly-trend-row"
            key={item.key}
            role="listitem"
            onClick={() => onSelectMonth?.(item.key)}
          >
            <span className="monthly-trend-label">{shortLabel}</span>
            <span className="monthly-trend-track">
              <span
                className={`monthly-trend-fill ${item.cents < 0 ? 'negative' : ''}`}
                style={{ width: `${ratio * 100}%` }}
              />
            </span>
            <span className="monthly-trend-amount">
              {moneyWithSign(item.cents)}
            </span>
          </button>
        )
      })}
    </div>
  )
}
