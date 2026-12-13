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

export const SpendingPieChart = ({
  items,
  total
}: {
  items: SpendingItem[]
  total: number
}) => {
  const slices = buildSlices(items)
  const sliceTotal = slices.reduce((sum, slice) => sum + slice.cents, 0)
  const radius = 82
  const circumference = 2 * Math.PI * radius
  let offset = 0

  return (
    <div className="pie-wrap">
      <div className="pie-graph">
        <svg viewBox="0 0 220 220">
          <circle
            cx="110"
            cy="110"
            r={radius}
            fill="none"
            stroke="rgba(0,0,0,0.06)"
            strokeWidth="44"
          />
          {slices.map((slice) => {
            const fraction = slice.cents / Math.max(sliceTotal, 1)
            const dash = Math.max(0, fraction * circumference - 2)
            const dashOffset = -offset
            offset += fraction * circumference
            return (
              <circle
                key={slice.name}
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth="44"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 110 110)"
              />
            )
          })}
        </svg>
        <div className="pie-center">
          <span className="muted small">本月支出</span>
          <strong>¥{money(sliceTotal)}</strong>
        </div>
      </div>

      <div className="pie-legend">
        {slices.map((slice) => {
          const percent =
            sliceTotal > 0 ? Math.round((slice.cents / sliceTotal) * 100) : 0
          return (
            <div className="legend-row" key={slice.name}>
              <span
                className="legend-dot"
                style={{ background: slice.color }}
              />
              <span>{slice.label}</span>
              <span className="muted small">{percent}%</span>
              <span className="legend-amount">¥{money(slice.cents)}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
