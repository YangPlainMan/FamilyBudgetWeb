import type { TagRow } from '../lib/data'
import { tagColor, tagEmoji } from '../lib/tags'

interface TagChipsProps {
  tags: TagRow[]
  /** Compact rows (Home) show at most this many chips plus "+N". */
  limit?: number
  compact?: boolean
}

/**
 * Compact tag chips. Home passes limit=2 so a row never overflows 390px;
 * detail rows show all chips and wrap inside the transaction main column.
 */
export default function TagChips({ tags, limit, compact }: TagChipsProps) {
  if (!tags || tags.length === 0) return null
  const visible =
    typeof limit === 'number' && limit >= 0 ? tags.slice(0, limit) : tags
  const extra = tags.length - visible.length

  return (
    <span className={`tag-chips ${compact ? 'compact' : ''}`}>
      {visible.map((tag) => (
        <span
          key={tag.id}
          className={`tag-chip ${tag.archived_at ? 'archived' : ''}`}
          style={{ background: tagColor(tag) }}
          title={`${tagEmoji(tag)} ${tag.name}${
            tag.archived_at ? '（已归档）' : ''
          }`}
        >
          <span className="tag-chip-emoji" aria-hidden="true">
            {tagEmoji(tag)}
          </span>
          <span className="tag-chip-name">{tag.name}</span>
        </span>
      ))}
      {extra > 0 && (
        <span className="tag-chip-more" title={`另有 ${extra} 个标签`}>
          +{extra}
        </span>
      )}
    </span>
  )
}
