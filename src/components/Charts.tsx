import { useState } from 'react'
import {
  displayName,
  emojiFor,
  canonicalId
} from '../lib/categories'
import { money } from '../lib/date'

export interface SpendingItem {
  name: string
  cents: number
}

const paletteOrder = [
  'Housing',
  'Dining',
  'Daily Use',
  'Traffic',
  'Clothing',
  'Snack',
  'Recreation'
]

const palette = [
  '#2A78D6',
  '#EB6834',
  '#1BAF7A',
  '#EDA100',
  '#E87BA4',
  '#008300',
  '#6250D6'
]

const otherColor = '#898781'

interface Slice {
  name: string
  label: string
  cents: number
  color: string
}

export const buildSlices = (items: SpendingItem[]): Slice[] => {
  const slices: Slice[] = []
  for (let index = 0; index < paletteOrder.length; index += 1) {
    const id = paletteOrder[index]
    const item = items.find((entry) => canonicalId(entry.name) === id)
    if (!item || item.cents <= 0) continue
    slices.push({
      name: id,
      label: displayName(id),
      cents: item.cents,
      color: palette[index]
    })
  }

  const otherCents = items
    .filter((item) => !paletteOrder.includes(canonicalId(item.name)))
    .reduce((total, item) => total + Math.max(0, item.cents), 0)

  if (otherCents > 0) {
    slices.push({
      name: 'other',
      label: '其他',
      cents: otherCents,
      color: otherColor
    })
  }

  return slices
}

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
        <div className="bar-row" key={item.name}>
          <span className="emoji-bubble">
            {emojiFor(item.name)}
          </span>
          <span className="bar-label">{displayName(item.name)}</span>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${ratio * 100}%` }} />
          </div>
          <span className="bar-amount">¥{money(item.cents)}</span>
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
      <p className="muted small pie-hint">点按扇形查看分类、占比和金额</p>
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

        <div className="pie-center" aria-live="polite">
          {selectedSlice ? (
            <>
              <span className="pie-selected-title">
                {selectedSlice.label}
              </span>
              <span className="pie-selected-meta">
                {percentLabel(selectedSlice.cents, sliceTotal)}
              </span>
              <span className="pie-selected-meta">
                ¥{money(selectedSlice.cents)}
              </span>
            </>
          ) : (
            <>
              <span className="muted small">本月支出</span>
              <strong>¥{money(sliceTotal)}</strong>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
