import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { templateLeaves, templateParents } from '../categoryTemplate'

const sql = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/0009_category_tree.sql'),
  'utf8'
)

interface SqlTemplateRow {
  name: string
  second: string
  displayName: string
  color: string
  sortOrder: number
}

const parseRows = (): SqlTemplateRow[] => {
  const rows: SqlTemplateRow[] = []
  const pattern =
    /\('(__tpl\.(?:parent|leaf)\.[^']+)',\s*'([^']*)',\s*'([^']*)',\s*'([^']+)',\s*'(#[0-9A-Fa-f]{6})',\s*(\d+)\)/g
  for (const match of sql.matchAll(pattern)) {
    rows.push({
      name: match[1],
      second: match[2],
      displayName: match[4],
      color: match[5],
      sortOrder: Number(match[6])
    })
  }
  return rows
}

describe('0009 migration template parity', () => {
  const allRows = parseRows()
  const rows = [...new Map(allRows.map((row) => [row.name, row])).values()]
  const parents = new Map(templateParents.map((row) => [row.name, row]))
  const leaves = new Map(templateLeaves.map((row) => [row.name, row]))
  const parentNames = new Set(
    templateParents.map((row) => row.name)
  )
  const leafParents = new Map<string, string>()
  for (const parent of templateParents) {
    for (const leaf of parent.leaves) leafParents.set(leaf.name, parent.name)
  }

  it('contains every parent and leaf from the TypeScript template', () => {
    const names = new Set(rows.map((row) => row.name))
    for (const parent of templateParents) {
      expect(names.has(parent.name), parent.name).toBe(true)
    }
    for (const leaf of templateLeaves) {
      expect(names.has(leaf.name), leaf.name).toBe(true)
    }
  })

  it('matches display names, colors, kind/parent links and sort order', () => {
    for (const row of rows) {
      const parent = parents.get(row.name)
      if (parent) {
        expect(row.second, `${row.name} kind`).toBe(parent.kind)
        expect(row.displayName, row.name).toBe(parent.displayName)
        expect(row.color, row.name).toBe(parent.color)
        expect(row.sortOrder, row.name).toBe(parent.sortOrder)
        continue
      }

      const leaf = leaves.get(row.name)
      expect(leaf, `unknown template row ${row.name}`).toBeTruthy()
      if (!leaf) continue
      expect(row.second, `${row.name} parent`).toBe(leafParents.get(row.name))
      expect(row.displayName, row.name).toBe(leaf.displayName)
      expect(row.color, row.name).toBe(leaf.color)
      expect(row.sortOrder, row.name).toBe(leaf.sortOrder)
    }
  })

  it('gates legacy reparenting and never absorbs __custom roots', () => {
    expect(sql).toContain("left(c.name, 6) = '__tpl.'")
    expect(sql).toContain("left(c.name, 9) = '__system.'")
    expect(sql).toContain("left(c.name, 9) <> '__custom.'")
    expect(sql).toContain("left(new.name, 6) = '__tpl.'")
  })

  it('lists each row exactly twice (migration + RPC) with no stray names', () => {
    const counts = new Map<string, number>()
    for (const row of allRows) {
      counts.set(row.name, (counts.get(row.name) ?? 0) + 1)
    }
    expect(allRows.length).toBe(
      (templateParents.length + templateLeaves.length) * 2
    )
    for (const [name, count] of counts) {
      expect(count, name).toBe(2)
    }
    expect(
      [...counts.keys()].every(
        (name) => parentNames.has(name) || leafParents.has(name)
      )
    ).toBe(true)
  })
})
