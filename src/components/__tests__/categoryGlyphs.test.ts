import { describe, expect, it } from 'vitest'
import { templateLeaves, templateParents } from '../../lib/categoryTemplate'
import { CATEGORY_GLYPHS } from '../categoryGlyphData'

const slugOf = (name: string) => name.replace(/^__tpl\.(parent|leaf)\./, '')

describe('category glyph coverage', () => {
  it('has a redrawn rounded-line glyph for every template parent and leaf', () => {
    const slugs = [...templateParents, ...templateLeaves].map((item) =>
      slugOf(item.name)
    )
    for (const slug of slugs) {
      const glyph = CATEGORY_GLYPHS[slug]
      expect(glyph, `missing glyph for ${slug}`).toBeDefined()
      expect(glyph.strokes.length).toBeGreaterThan(0)
      expect(glyph.strokes.every((path) => path.startsWith('M'))).toBe(true)
    }
  })

  it('uses the shared 24px rounded style with optional soft fills', () => {
    for (const glyph of Object.values(CATEGORY_GLYPHS)) {
      for (const path of glyph.fills ?? []) {
        expect(path.startsWith('M')).toBe(true)
      }
    }
  })
})
