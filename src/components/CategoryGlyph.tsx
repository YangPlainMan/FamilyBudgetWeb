import type { CategoryRow } from '../lib/data'
import { categoryIcon } from '../lib/categoryTree'
import { templateLeaves, templateParents } from '../lib/categoryTemplate'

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

const GLYPHS: Record<string, string[]> = {
  // ---------- expense parents ----------
  food: [
    'M4 11h16a8 8 0 0 1-16 0Z',
    'M8.5 7.5c0-1 1-1.3 1-2.3',
    'M14.5 7.5c0-1 1-1.3 1-2.3'
  ],
  attire: [
    'M8.5 4 4.5 7l2 3.8 2-1V20h7V9.8l2 1 2-3.8L15.5 4 13.7 6h-3.4L8.5 4Z'
  ],
  'daily-life': [
    'M5 8h14l-1.2 11a1.6 1.6 0 0 1-1.6 1.4H7.8A1.6 1.6 0 0 1 6.2 19L5 8Z',
    'M9 8V6.5a3 3 0 0 1 6 0V8'
  ],
  housing: ['M3.5 11.5 12 4l8.5 7.5', 'M5.5 10v9.5h13V10', 'M10 19.5v-5h4v5'],
  transport: [
    'M4.5 16v-4l1.8-4.2A1.5 1.5 0 0 1 7.7 7h8.6a1.5 1.5 0 0 1 1.4.8L19.5 12v4',
    'M3.5 16h17v2.5h-2V17h-13v1.5h-2V16Z',
    'M6.5 13h1.5M16 13h1.5'
  ],
  leisure: [
    'M7 8.5h10a4 4 0 0 1 3.8 5.2l-.6 2a2 2 0 0 1-3.4.8L15 14.5H9l-1.8 2a2 2 0 0 1-3.4-.8l-.6-2A4 4 0 0 1 7 8.5Z',
    'M8 11v3M6.5 12.5h3',
    'M15.5 12h.01M17.5 13.5h.01'
  ],
  social: [
    'M4 10h16v10H4V10Z',
    'M3.5 6.5h17V10h-17V6.5Z',
    'M12 6.5V20',
    'M12 6.5C10.5 3.5 7 3.5 7 5.5s3 1 5 1ZM12 6.5c1.5-3 5-3 5-1s-3 1-5 1Z'
  ],
  wellness: [
    'M12 20s-7.2-4.4-7.2-9.7A4 4 0 0 1 12 7.6a4 4 0 0 1 7.2 2.7C19.2 15.6 12 20 12 20Z',
    'M7.5 12h2l1.3-2.2 2.2 4.4 1.3-2.2h2.2'
  ],
  learning: [
    'M12 6.5C10 4.8 7.5 4.5 4.5 5v13c3-.5 5.5-.2 7.5 1.5 2-1.7 4.5-2 7.5-1.5V5c-3-.5-5.5-.2-7.5 1.5Z',
    'M12 6.5v13'
  ],
  subscriptions: [
    'M20 12a8 8 0 1 1-2.3-5.6',
    'M20 4v5h-5',
    'M10.5 9.2l4.3 2.8-4.3 2.8V9.2Z'
  ],
  other: ['M6 12h.02M12 12h.02M18 12h.02'],
  'other-life': [
    'M12 3.5l1.8 4.2 4.2 1.8-4.2 1.8L12 15.5l-1.8-4.2L6 9.5l4.2-1.8L12 3.5Z',
    'M18 14l.9 2.1L21 17l-2.1.9L18 20l-.9-2.1L15 17l2.1-.9L18 14Z'
  ],

  // ---------- expense leaves ----------
  'home-cooking': [
    'M5 9h14v5.5a4.5 4.5 0 0 1-4.5 4.5h-5A4.5 4.5 0 0 1 5 14.5V9Z',
    'M3 11h2M19 11h2',
    'M9.5 6.5c0-1 .8-1.3.8-2.2M13.7 6.5c0-1 .8-1.3.8-2.2'
  ],
  fruit: [
    'M12 7.5c3.3 0 5.5 2.2 5.5 5.3 0 3.2-2.2 5.7-5.5 5.7s-5.5-2.5-5.5-5.7C6.5 9.7 8.7 7.5 12 7.5Z',
    'M12 7.5c.2-1.8 1.2-3.1 3-3.8'
  ],
  snacks: [
    'M7 9h10l-1 9a2 2 0 0 1-2 1.7h-4A2 2 0 0 1 8 18L7 9Z',
    'M9 9V7a3 3 0 0 1 6 0v2',
    'M10 13h.01M14 14h.01M12 16h.01'
  ],
  'eating-out': [
    'M7.5 3v6a2 2 0 0 0 4 0V3M9.5 11v10',
    'M16.5 3c-1.3 1.7-1.8 3.4-1.8 5.2 0 1 .6 1.8 1.8 1.8V21'
  ],
  drinks: [
    'M6.5 8h11l-1.2 10.3a2 2 0 0 1-2 1.7H9.7a2 2 0 0 1-2-1.7L6.5 8Z',
    'M8.5 5.5 12 8M12 8l1.2-3'
  ],
  alcohol: ['M7 4h10l-1 7a4 4 0 0 1-8 0L7 4Z', 'M12 15v5M8 20h8'],
  'daily-home': [
    'M10 3h4v3h-4V3Z',
    'M8 8.5h8V19a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V8.5Z',
    'M12 12v5'
  ],
  clothing: [
    'M8.5 4 4.5 7l2 3.8 2-1V20h7V9.8l2 1 2-3.8L15.5 4 13.7 6h-3.4L8.5 4Z'
  ],
  'bags-accessories': ['M7 8h10l1.2 11H5.8L7 8Z', 'M9 8V6a3 3 0 0 1 6 0v2'],
  digital: [
    'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3Z',
    'M10.5 17.5h3'
  ],
  'beauty-hair': [
    'M7 10a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5ZM7 19a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5Z',
    'M9 7.5l10 9M9 16.5l10-9'
  ],
  'rent-mortgage': [
    'M14.5 4a5 5 0 1 0-4.7 6.7L4 16.5V20h3.5v-2.5H10v-2.5h2.2A5 5 0 0 0 14.5 4Z',
    'M14.5 7.5h.01'
  ],
  'utilities-property': [
    'M9 18h6M10 21h4',
    'M8.5 14.5a5.5 5.5 0 1 1 7 0c-.9.8-1.5 1.8-1.5 3.5h-4c0-1.7-.6-2.7-1.5-3.5Z'
  ],
  'property-maintenance': [
    'M14.5 5.5a3.5 3.5 0 0 0-4.6 4.5L4 16v3h3l5.9-5.9a3.5 3.5 0 0 0 4.5-4.6l-2 2-2-2 2-2Z'
  ],
  'furniture-appliances': [
    'M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3',
    'M4 11h16v7H4v-7Z',
    'M7 18v2M17 18v2'
  ],
  housekeeping: ['M14 4l6 6', 'M4 20l7-7', 'M9 9l6 6', 'M11 7l6 6'],
  checkup: ['M8 3h8v4H8V3Z', 'M9 7h6v4a3 3 0 0 1-6 0V7Z', 'M12 14v4M10 18h4'],
  communications: [
    'M4 9.5a11.5 11.5 0 0 1 16 0',
    'M7 13a7.5 7.5 0 0 1 10 0',
    'M10 16.4a3.2 3.2 0 0 1 4 0',
    'M12 20h.01'
  ],
  commute: [
    'M6 4h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
    'M4 10h16',
    'M8 20l2-3M16 20l-2-3',
    'M8 14h.01M16 14h.01'
  ],
  'long-distance': ['M4 13l16-8-6.5 15-2.5-5.5L4 13Z', 'M11 14.5 20 5'],
  'games-media': [
    'M4.5 14v-2a7.5 7.5 0 0 1 15 0v2',
    'M4.5 14H7v5H5.5a1 1 0 0 1-1-1v-4Z',
    'M19.5 14H17v5h1.5a1 1 0 0 0 1-1v-4Z'
  ],
  'leisure-activities': [
    'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z'
  ],
  lodging: [
    'M3 18v-8M3 14h18v4',
    'M7 13a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z',
    'M11 14v-3h10v3'
  ],
  attractions: [
    'M4 7h16v3.5a1.5 1.5 0 0 0 0 3V17H4v-3.5a1.5 1.5 0 0 0 0-3V7Z',
    'M14 7v10'
  ],
  hosting: [
    'M4 17h16M5 17a7 7 0 0 1 14 0',
    'M12 7V5.5',
    'M9.5 10.5A3.5 3.5 0 0 1 13 8.2'
  ],
  'holiday-gifts': [
    'M4 10h16v10H4V10Z',
    'M3.5 6.5h17V10h-17V6.5Z',
    'M12 6.5V20',
    'M12 6.5C10.5 3.5 7 3.5 7 5.5s3 1 5 1ZM12 6.5c1.5-3 5-3 5-1s-3 1-5 1Z'
  ],
  'cash-gifts': [
    'M6 3.5h12a1.5 1.5 0 0 1 1.5 1.5v15L12 16.5 4.5 20V5A1.5 1.5 0 0 1 6 3.5Z',
    'M12 8.5v5M9.5 10.5h5'
  ],
  clinic: [
    'M6 4v4a4 4 0 0 0 8 0V4',
    'M10 12v3a4 4 0 0 0 8 0v-1',
    'M18 9.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z'
  ],
  'medical-insurance': [
    'M12 3.5 5 6v5.5c0 4.5 7 9 7 9s7-4.5 7-9V6l-7-2.5Z',
    'M12 9v6M9 12h6'
  ],
  hospital: [
    'M5 20V5.5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1V20',
    'M3.5 20h17',
    'M9.5 20v-4.5h5V20',
    'M12 7v5M9.5 9.5h5'
  ],
  fitness: [
    'M6.5 9v6M3.5 10v4M17.5 9v6M20.5 10v4',
    'M6.5 12h11',
    'M9 7.5v9M15 7.5v9'
  ],
  books: [
    'M5 4.5h9a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3V4.5Z',
    'M7 4.5v13a2 2 0 0 0 2 2h8',
    'M9 8.5h5'
  ],
  training: [
    'M2.5 9 12 4.5 21.5 9 12 13.5 2.5 9Z',
    'M6 11v4.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V11',
    'M21.5 9v5'
  ],
  'video-music': [
    'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z',
    'M10 8.7 15.2 12 10 15.3V8.7Z'
  ],
  software: [
    'M4 6h16v10H4V6Z',
    'M2.5 19h19',
    'M9.5 9.5 7.5 11.5l2 2M14.5 9.5l2 2-2 2'
  ],
  'other-subscription': [
    'M5 10a4 4 0 0 1 4-4h10M16 3l3 3-3 3',
    'M19 14a4 4 0 0 1-4 4H5M8 21l-3-3 3-3'
  ],
  'other-expense': ['M4 4h7l9 9-7 7-9-9V4Z', 'M8 8h.01'],
  pet: [
    'M12 12.5c2.4 0 4.3 1.9 4.3 4 0 1.4-1.1 2.2-2.4 2.2-.8 0-1.4-.5-1.9-.5s-1.1.5-1.9.5c-1.3 0-2.4-.8-2.4-2.2 0-2.1 1.9-4 4.3-4Z',
    'M7 8a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM17 8a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM10 5.5a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8ZM14 5.5a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8Z'
  ],
  parenting: [
    'M10 8h4v11a2 2 0 0 1-2 2 2 2 0 0 1-2-2V8Z',
    'M10 8V5a2 2 0 0 1 4 0v3',
    'M10 4h4M11 12h2M11 15h2'
  ],
  'finance-fees': ['M3.5 6h17v12h-17V6Z', 'M3.5 10h17', 'M7 14h3.5'],
  charity: [
    'M12 12s-4-2.4-4-5a2.6 2.6 0 0 1 4-1.8A2.6 2.6 0 0 1 16 7c0 2.6-4 5-4 5Z',
    'M4 14c1.5 2.5 4 5 8 5s6.5-2.5 8-5'
  ],

  // ---------- income parents ----------
  work: ['M4 8h16v11H4V8Z', 'M9 8V5.5h6V8', 'M4 12.5h16'],
  investment: ['M4 17l5.5-5.5 3.5 3.5L20 8', 'M14.5 8H20v5.5'],
  'gift-income': [
    'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z',
    'M4 7.5l8 6 8-6'
  ],
  'other-income': [
    'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z',
    'M12 8.5v7M8.5 12h7'
  ],

  // ---------- income leaves ----------
  salary: [
    'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z',
    'M9.5 8.5 12 12l2.5-3.5M12 12v4.5M9.5 13h5'
  ],
  bonus: [
    'M12 3.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
    'M9.5 13 8 21l4-2.2L16 21l-1.5-8'
  ],
  'investment-return': ['M4 17l5.5-5.5 3.5 3.5L20 8', 'M14.5 8H20v5.5'],
  'red-packet': [
    'M6 3.5h12a1.5 1.5 0 0 1 1.5 1.5v15L12 16.5 4.5 20V5A1.5 1.5 0 0 1 6 3.5Z',
    'M12 8.5v5M9.5 10.5h5'
  ],
  'gift-money': [
    'M4 10h16v10H4V10Z',
    'M3.5 6.5h17V10h-17V6.5Z',
    'M12 6.5V20',
    'M12 6.5C10.5 3.5 7 3.5 7 5.5s3 1 5 1ZM12 6.5c1.5-3 5-3 5-1s-3 1-5 1Z'
  ],
  refund: ['M4 4v6h6', 'M5.6 15.5a8 8 0 1 0 1.6-8.9L4 10'],
  'other-income-leaf': [
    'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z',
    'M12 8.5v7M8.5 12h7'
  ]
}

interface CategoryGlyphProps {
  row?: CategoryRow | null
  emoji?: string
  large?: boolean
  inline?: boolean
  className?: string
}

/**
 * Render the cohesive warm line-icon set for template categories inside a
 * soft pastel tile. Custom/legacy categories (or template rows whose emoji
 * was customized) fall back to the emoji icon stored in the category row.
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
  const paths = slug ? GLYPHS[slug] : undefined
  const defaultIcon = row ? defaultTemplateIcons.get(row.name) : undefined
  const useGlyph =
    Boolean(paths) &&
    (!row?.icon || (defaultIcon !== undefined && row.icon === defaultIcon))

  const content =
    useGlyph && paths ? (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {paths.map((d) => (
          <path d={d} key={d} />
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
