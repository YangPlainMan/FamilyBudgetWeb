import type { TimeRangePreset } from '../lib/timeRange'
import { ChevronLeft, ChevronRight } from './Icons'

const PRESETS: { value: TimeRangePreset; label: string }[] = [
  { value: 'month', label: '本月' },
  { value: 'last3', label: '最近三个月' },
  { value: 'year', label: '本年' },
  { value: 'custom', label: '自定义' }
]

interface TimeRangeControlsProps {
  preset: TimeRangePreset
  onChange: (preset: TimeRangePreset) => void
  yearLabel?: string | null
  onPrevYear?: () => void
  onNextYear?: () => void
  canGoNextYear?: boolean
  customStart?: string
  customEnd?: string
  onCustomStartChange?: (value: string) => void
  onCustomEndChange?: (value: string) => void
  customError?: string | null
}

export default function TimeRangeControls({
  preset,
  onChange,
  yearLabel,
  onPrevYear,
  onNextYear,
  canGoNextYear = true,
  customStart = '',
  customEnd = '',
  onCustomStartChange,
  onCustomEndChange,
  customError
}: TimeRangeControlsProps) {
  return (
    <div className="time-range-controls">
      <div
        className="segmented time-range-tabs"
        role="group"
        aria-label="时间范围"
      >
        {PRESETS.map((item) => (
          <button
            key={item.value}
            type="button"
            className={preset === item.value ? 'active' : ''}
            aria-pressed={preset === item.value}
            onClick={() => onChange(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {preset === 'year' && onPrevYear && onNextYear && (
        <div className="time-range-year">
          <button
            type="button"
            className="round-button"
            onClick={onPrevYear}
            aria-label="上一年"
          >
            <ChevronLeft />
          </button>
          <strong className="time-range-year-label">{yearLabel}</strong>
          <button
            type="button"
            className="round-button"
            onClick={onNextYear}
            disabled={!canGoNextYear}
            aria-label="下一年"
          >
            <ChevronRight />
          </button>
        </div>
      )}

      {preset === 'custom' && (
        <div className="time-range-custom">
          <label>
            开始月份
            <input
              type="month"
              aria-label="开始月份"
              value={customStart}
              onChange={(event) => onCustomStartChange?.(event.target.value)}
            />
          </label>
          <span className="muted">至</span>
          <label>
            结束月份
            <input
              type="month"
              aria-label="结束月份"
              value={customEnd}
              onChange={(event) => onCustomEndChange?.(event.target.value)}
            />
          </label>
        </div>
      )}

      {preset === 'custom' && customError && (
        <div className="alert error" role="alert">
          {customError}
        </div>
      )}
    </div>
  )
}
