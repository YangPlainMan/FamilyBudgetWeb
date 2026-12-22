import type { CategoryRow } from '../lib/data'
import { categoryIcon } from '../lib/categoryTree'
import { templateLeaves, templateParents } from '../lib/categoryTemplate'
import { CATEGORY_GLYPHS } from './categoryGlyphData'

const PARENT_PREFIX = '__tpl.parent.'
const LEAF_PREFIX = '__tpl.leaf.'

// Default icons from the shared template. If a household customizes a
// template category to a different emoji, we honour that customization and
// fall back to the emoji instead of forcing the built-in glyph.
const defaultTemplateIcons = new Map(
  [...templateParents, ...templateLeaves].map((item) => [item.name, item.icon])
)

const templateSlug = (name: string): string => {
  if (name.startsWith(PARENT_PREFIX)) return name.slice(PARENT_PREFIX.length)
  if (name.startsWith(LEAF_PREFIX)) return name.slice(LEAF_PREFIX.length)
  return ''
}

interface CategoryGlyphProps {
  row?: CategoryRow | null
  emoji?: string
  large?: boolean
  inline?: boolean
  className?: string
}

/**
 * Render the cohesive warm rounded-line icon set for template categories
 * inside a soft pastel tile. Custom/legacy categories (or template rows whose
 * emoji was customized) fall back to the emoji icon stored in the category row.
 */
export default function CategoryGlyph({
  row,
  emoji,
  large = false,
  inline = false,
  className
}: CategoryGlyphProps) {
  const rawEmoji = row ? categoryIcon(row) : emoji || '🏷️'
  const background = row?.color || '#F3C6C2'
  const slug = row ? templateSlug(row.name) : ''
  const glyph = slug ? CATEGORY_GLYPHS[slug] : undefined
  const defaultIcon = row ? defaultTemplateIcons.get(row.name) : undefined
  const useGlyph =
    Boolean(glyph?.strokes.length) &&
    (!row?.icon || (defaultIcon !== undefined && row.icon === defaultIcon))

  const content =
    useGlyph && glyph ? (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {glyph.fills?.map((d, index) => (
          <path
            key={`fill-${index}`}
            d={d}
            fill="currentColor"
            stroke="none"
            opacity="0.14"
          />
        ))}
        {glyph.strokes.map((d, index) => (
          <path key={`stroke-${index}`} d={d} />
        ))}
      </svg>
    ) : (
      rawEmoji
    )

  if (inline) {
    return (
      <span
        className={`category-glyph-inline${className ? ` ${className}` : ''}`}
        style={{ background: row?.color || undefined }}
        aria-hidden="true"
      >
        {content}
      </span>
    )
  }

  return (
    <span
      className={`emoji-bubble category-glyph${large ? ' large' : ''}${
        className ? ` ${className}` : ''
      }`}
      style={{ background }}
      aria-hidden="true"
    >
      {content}
    </span>
  )
}
