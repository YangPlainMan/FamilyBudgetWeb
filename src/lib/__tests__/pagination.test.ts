import { describe, expect, it } from 'vitest'
import { fetchAllPages } from '../pagination'

describe('fetchAllPages', () => {
  it('reads all pages until a short page is returned', async () => {
    const source = Array.from({ length: 2500 }, (_, index) => index)
    const calls: [number, number][] = []
    const rows = await fetchAllPages<number>(async (from, to) => {
      calls.push([from, to])
      return { data: source.slice(from, to + 1), error: null }
    }, 1000)
    expect(rows).toHaveLength(2500)
    expect(rows[0]).toBe(0)
    expect(rows[2499]).toBe(2499)
    expect(calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999]
    ])
  })

  it('does one extra request when total is an exact multiple', async () => {
    const calls: [number, number][] = []
    const rows = await fetchAllPages<number>(async (from, to) => {
      calls.push([from, to])
      const data = Array.from({ length: 1000 }, (_, i) => from + i).filter(
        (value) => value < 2000
      )
      return { data, error: null }
    }, 1000)
    expect(rows).toHaveLength(2000)
    expect(calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999]
    ])
  })

  it('throws a friendly error when a page request fails', async () => {
    await expect(
      fetchAllPages<number>(async () => ({
        data: null,
        error: { message: 'permission denied' }
      }))
    ).rejects.toThrow('权限不足，无法执行此操作')
  })
})
