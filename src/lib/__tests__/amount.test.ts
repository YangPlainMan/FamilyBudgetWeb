import { describe, expect, it } from 'vitest'
import { centsFromInput, MAX_AMOUNT_CENTS } from '../date'

describe('centsFromInput bounds', () => {
  it('parses normal and comma-grouped amounts exactly', () => {
    expect(centsFromInput('12')).toBe(1200)
    expect(centsFromInput('12.5')).toBe(1250)
    expect(centsFromInput('12.34')).toBe(1234)
    expect(centsFromInput('1,234.56')).toBe(123456)
    expect(centsFromInput('0.1')).toBe(10)
    expect(centsFromInput('007')).toBe(700)
  })

  it('accepts the documented maximum and rejects above it', () => {
    expect(centsFromInput('9999999.99')).toBe(MAX_AMOUNT_CENTS)
    expect(centsFromInput('10000000')).toBeNull()
    expect(centsFromInput('99999999999999999999')).toBeNull()
    expect(centsFromInput('1e309')).toBeNull()
    expect(centsFromInput('1e3')).toBeNull()
  })

  it('rejects invalid shapes instead of rounding silently', () => {
    expect(centsFromInput('')).toBeNull()
    expect(centsFromInput('-1')).toBeNull()
    expect(centsFromInput('12.345')).toBeNull()
    expect(centsFromInput('.5')).toBeNull()
    expect(centsFromInput('abc')).toBeNull()
    expect(centsFromInput('NaN')).toBeNull()
    expect(centsFromInput('Infinity')).toBeNull()
    expect(centsFromInput('12..3')).toBeNull()
  })
})
