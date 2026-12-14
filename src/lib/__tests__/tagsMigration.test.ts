import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/0011_transaction_tags.sql'),
  'utf8'
)

const sliceBetween = (startMarker: string, endMarker: string): string => {
  const start = sql.indexOf(startMarker)
  const end = sql.indexOf(endMarker, start)
  if (start < 0 || end < 0) {
    throw new Error(`missing SQL markers: ${startMarker} / ${endMarker}`)
  }
  return sql.slice(start, end)
}

describe('0011 transaction tags migration guards', () => {
  it('allows FK cascade deletes while keeping direct delete permission checks', () => {
    const guard = sliceBetween(
      'create or replace function public.transaction_tags_guard()',
      'drop trigger if exists transaction_tags_guard'
    )
    const deleteBranch = guard.slice(
      guard.indexOf("if tg_op = 'DELETE'"),
      guard.indexOf('-- INSERT: lock the transaction row')
    )
    expect(deleteBranch).toContain("if tg_op = 'DELETE' then")
    expect(deleteBranch).toContain('select * into tx')
    // Parent already deleted by ON DELETE CASCADE: allow the child delete.
    expect(deleteBranch).toMatch(
      /if not found then[\s\S]*?return old;[\s\S]*?end if;/
    )
    expect(deleteBranch).not.toContain('流水不存在')
    // Direct link deletes still enforce the transaction edit permission.
    expect(deleteBranch).toContain('public.is_household_admin(tx.household_id)')
    expect(deleteBranch).toContain('tx.created_by = auth.uid()')
  })

  it('forces created_by to auth.uid() for client tag inserts', () => {
    const guard = sliceBetween(
      'create or replace function public.tags_guard()',
      'drop trigger if exists tags_guard'
    )
    expect(guard).toContain('new.created_by := auth.uid();')
    expect(guard).toContain('new.created_by := old.created_by;')
    expect(guard).toMatch(
      /if tg_op = 'INSERT' then\s*new\.created_by := auth\.uid\(\);/
    )
  })

  it('preflight checks the documented 0009/0010 category columns and RPC', () => {
    const preflight = sliceBetween(
      '-- 1. Preflight:',
      '-- 2. Tables'
    )
    for (const column of [
      'parent_id',
      'display_name',
      'color',
      'sort_order',
      'default_collapsed',
      'archived_at'
    ]) {
      expect(preflight, column).toContain(`attname = '${column}'`)
    }
    expect(preflight).toContain(
      "to_regprocedure('public.is_household_admin(uuid)')"
    )
    expect(preflight).toContain(
      "to_regprocedure('public.seed_default_categories(uuid)')"
    )
  })

  it('stays additive and does not write financial tables', () => {
    expect(sql).toMatch(/^begin;/m)
    expect(sql).toMatch(/^commit;/m)
    expect(sql).not.toMatch(/\bdrop\s+table\b/i)
    expect(sql).not.toMatch(/\btruncate\b/i)
    expect(sql).not.toMatch(/disable\s+row\s+level\s+security/i)
    expect(sql).not.toMatch(/\b(insert\s+into|update|delete\s+from)\s+public\.(transactions|budget_plans|budget_instances|budget_periods)\b/i)
    expect(sql).toContain('tags_household_name_ci_idx')
    expect(sql).toContain('transaction_tags_guard')
  })
})
