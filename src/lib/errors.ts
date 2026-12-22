const NETWORK_ERROR_PATTERN =
  /failed to fetch|load failed|networkerror|network error|fetch failed|internet connection|offline|timeout|timed out|econnrefused|enotfound/i

const CJK_PATTERN = /[㐀-鿿]/

interface ErrorShape {
  message: string
  code?: string
  name?: string
  status?: number
}

const errorShape = (error: unknown): ErrorShape => {
  if (error instanceof Error) {
    const value = error as Error & { code?: unknown; status?: unknown }
    return {
      message: value.message || '',
      code:
        value.code === undefined || value.code === null
          ? undefined
          : String(value.code),
      name: value.name,
      status: typeof value.status === 'number' ? value.status : undefined
    }
  }
  if (error && typeof error === 'object') {
    const value = error as Record<string, unknown>
    return {
      message: value.message === undefined ? '' : String(value.message),
      code:
        value.code === undefined || value.code === null
          ? undefined
          : String(value.code),
      name: value.name === undefined ? undefined : String(value.name),
      status: typeof value.status === 'number' ? value.status : undefined
    }
  }
  return { message: error === undefined || error === null ? '' : String(error) }
}

/**
 * Turns Supabase/PostgREST/browser errors into concise Chinese messages.
 * Application errors that already carry a Chinese message are preserved.
 */
export const isUniqueViolationError = (error: unknown): boolean => {
  const { message, code } = errorShape(error)
  return code === '23505' || /duplicate key|unique constraint/i.test(message)
}

export const userError = (error: unknown): string => {
  const { message, code, name, status } = errorShape(error)
  const lower = message.toLowerCase()

  if (NETWORK_ERROR_PATTERN.test(message)) {
    return '网络连接失败，请检查网络后重试'
  }
  if (
    code === '40001' ||
    /已在其他设备被修改/.test(message) ||
    /version_conflict/.test(message)
  ) {
    return '这笔流水已在其他设备被修改，请刷新后重试'
  }
  if (
    code === '42501' ||
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('not authorized') ||
    lower.includes('forbidden')
  ) {
    if (/请先登录|not authenticated|jwt/i.test(message)) {
      return '登录已过期，请重新登录'
    }
    return message && CJK_PATTERN.test(message)
      ? message
      : '权限不足，无法执行此操作'
  }
  if (
    lower.includes('jwt expired') ||
    name === 'AuthSessionMissingError' ||
    /invalid claim|refresh token/i.test(message)
  ) {
    return '登录已过期，请重新登录'
  }
  if (lower.includes('invalid login credentials')) {
    return '邮箱或密码不正确'
  }
  if (lower.includes('email not confirmed')) {
    return '邮箱尚未验证，请先点击确认邮件中的链接'
  }
  if (lower.includes('user already registered')) {
    return '该邮箱已注册，请直接登录'
  }
  if (
    /already been registered|already registered|already in use/i.test(message)
  ) {
    return '该邮箱已被注册，请更换其他邮箱'
  }
  if (/unable to validate email|invalid email/i.test(message)) {
    return '邮箱格式不正确'
  }
  if (/same email|should be different/i.test(message)) {
    return '新邮箱不能与当前邮箱相同'
  }
  if (
    /password should be at least|password.*too short|weak password/i.test(
      message
    )
  ) {
    return '新密码不符合要求，请至少输入 8 位'
  }
  if (
    status === 429 ||
    lower.includes('rate limit') ||
    /too many requests|over_email_send_rate_limit/i.test(message)
  ) {
    return '操作过于频繁，请稍后再试'
  }
  if (
    name === 'SyntaxError' ||
    /unexpected token|unexpected end of json/i.test(message)
  ) {
    return '文件内容格式无效，请检查文件是否为有效 JSON'
  }
  if (/duplicate key|unique constraint/i.test(message)) {
    return '数据已存在，请勿重复提交'
  }
  if (
    /violates foreign key constraint|violates check constraint/i.test(message)
  ) {
    return '数据校验失败，请检查填写内容'
  }
  if (name === 'AbortError') return '操作已取消'
  if (!message) return '操作失败，请稍后重试'
  if (CJK_PATTERN.test(message)) return message
  return '操作失败，请稍后重试'
}
