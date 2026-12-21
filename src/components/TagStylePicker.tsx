import { COLOR_PRESETS, EMOJI_PRESETS } from '../lib/categoryTemplate'

export default function TagStylePicker({
  emoji,
  color,
  onEmoji,
  onColor
}: {
  emoji: string
  color: string
  onEmoji: (value: string) => void
  onColor: (value: string) => void
}) {
  const emojiOptions = (EMOJI_PRESETS as readonly string[]).includes(emoji)
    ? EMOJI_PRESETS
    : [emoji, ...EMOJI_PRESETS]
  const colorOptions = (COLOR_PRESETS as readonly string[]).includes(color)
    ? COLOR_PRESETS
    : [color, ...COLOR_PRESETS]
  return (
    <span className="style-picker">
      <select
        value={emoji}
        onChange={(event) => onEmoji(event.target.value)}
        aria-label="标签图标"
      >
        {emojiOptions.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <select
        value={color}
        onChange={(event) => onColor(event.target.value)}
        aria-label="标签颜色"
      >
        {colorOptions.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <span
        className="style-swatch"
        style={{ background: color }}
        aria-hidden="true"
      />
    </span>
  )
}
