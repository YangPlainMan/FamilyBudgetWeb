import { describe, expect, it } from 'vitest'
import {
  canonicalId,
  categoryOptions,
  colorFor,
  definitionFor,
  displayName,
  emojiFor,
  type CategorySourceRow
} from '../categories'

describe('category canonical lookups', () => {
  it('maps built-in ids and display names case-insensitively', () => {
    expect(canonicalId('Dining')).toBe('Dining')
    expect(canonicalId('dining')).toBe('Dining')
    expect(canonicalId('Refund')).toBe('Refund')
    expect(canonicalId('refund')).toBe('Refund')
  })

  it('maps Chinese aliases identically to the previous linear lookup', () => {
    expect(canonicalId('吃饭')).toBe('Dining')
    expect(canonicalId('退款')).toBe('Refund')
    expect(canonicalId('外出吃饭')).toBe('Dining')
    expect(canonicalId('Wine')).toBe('Beverage')
  })

  it('preserves custom and unknown category strings', () => {
    expect(canonicalId('宠物')).toBe('宠物')
    expect(canonicalId(' 宠物 ')).toBe('宠物')
    expect(canonicalId('')).toBe('')
    expect(canonicalId('   ')).toBe('   ')
  })

  it('returns definitions, display names, emoji and colors', () => {
    expect(definitionFor('dining')?.id).toBe('Dining')
    expect(displayName('吃饭')).toBe('吃饭')
    expect(displayName('宠物')).toBe('宠物')
    expect(emojiFor('dining')).toBe('🍚')
    expect(emojiFor('宠物')).toBe('🏷️')
    expect(colorFor('Dining')).toBe('#F3C6C2')
    expect(colorFor('宠物')).toBe('#E8E8D8')
  })

  it('builds options from built-ins plus custom categories of the same kind', () => {
    const custom: CategorySourceRow[] = [
      { name: '宠物', kind: 'expense', icon: '🐾' },
      { name: 'Dining', kind: 'expense', icon: null },
      { name: '外快', kind: 'income', icon: null }
    ]
    const expense = categoryOptions(custom, 'expense')
    const income = categoryOptions(custom, 'income')

    expect(expense.some((option) => option.id === 'Dining')).toBe(true)
    expect(expense.filter((option) => option.id === 'Dining')).toHaveLength(1)
    expect(expense.find((option) => option.id === '宠物')).toMatchObject({
      displayName: '宠物',
      emoji: '🐾',
      kind: 'expense'
    })
    expect(income.some((option) => option.id === '宠物')).toBe(false)
    expect(income.find((option) => option.id === '外快')).toMatchObject({
      kind: 'income',
      sortOrder: 1000
    })
  })
})
