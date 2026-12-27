import { describe, expect, it, vi } from 'vitest'
import { swapCategoryOrder } from '../data'

const state = vi.hoisted(() => ({
  calls: [] as { fn: string; args: unknown }[],
  error: null as null | { message: string; code?: string }
}))

vi.mock('../supabase', () => ({
  supabase: {
    rpc: async (fn: string, args: unknown) => {
      state.calls.push({ fn, args })
      return { data: null, error: state.error }
    }
  }
}))

describe('swapCategoryOrder', () => {
  it('calls the atomic swap_category_sort_order RPC with both ids', async () => {
    state.calls = []
    state.error = null
    await swapCategoryOrder(
      { id: 'c1', sortOrder: 0 },
      { id: 'c2', sortOrder: 1 }
    )
    expect(state.calls).toEqual([
      {
        fn: 'swap_category_sort_order',
        args: { p_first_id: 'c1', p_second_id: 'c2' }
      }
    ])
  })

  it('propagates RPC errors instead of silently leaving partial writes', async () => {
    state.error = {
      message: '只有家庭所有者/管理员可以调整分类顺序',
      code: '42501'
    }
    await expect(
      swapCategoryOrder({ id: 'c1', sortOrder: 0 }, { id: 'c2', sortOrder: 1 })
    ).rejects.toThrow()
    state.error = null
  })
})
