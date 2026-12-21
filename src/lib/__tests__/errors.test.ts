import { describe, expect, it } from 'vitest'
import { userError } from '../errors'

describe('userError', () => {
  it('maps network failures to a friendly Chinese message', () => {
    expect(userError(new TypeError('Failed to fetch'))).toBe(
      '网络连接失败，请检查网络后重试'
    )
    expect(userError(new Error('网络连接失败，请检查网络后重试'))).toBe(
      '网络连接失败，请检查网络后重试'
    )
  })

  it('maps permission and session errors', () => {
    expect(
      userError({
        code: '42501',
        message: 'new row violates row-level security policy'
      })
    ).toBe('权限不足，无法执行此操作')
    expect(userError({ code: '42501', message: '没有权限修改这笔流水' })).toBe(
      '没有权限修改这笔流水'
    )
    expect(userError(new Error('JWT expired'))).toBe('登录已过期，请重新登录')
  })

  it('maps version conflicts and auth/schema errors', () => {
    expect(userError({ code: '40001', message: 'conflict' })).toBe(
      '这笔流水已在其他设备被修改，请刷新后重试'
    )
    expect(userError(new Error('Invalid login credentials'))).toBe(
      '邮箱或密码不正确'
    )
    expect(userError(new SyntaxError('Unexpected token < in JSON'))).toBe(
      '文件内容格式无效，请检查文件是否为有效 JSON'
    )
    expect(
      userError(new Error('duplicate key value violates unique constraint'))
    ).toBe('数据已存在，请勿重复提交')
  })

  it('keeps existing Chinese application messages and hides raw English', () => {
    expect(userError(new Error('结束日期不能早于开始日期'))).toBe(
      '结束日期不能早于开始日期'
    )
    expect(userError(new Error('some internal english failure'))).toBe(
      '操作失败，请稍后重试'
    )
  })
})
