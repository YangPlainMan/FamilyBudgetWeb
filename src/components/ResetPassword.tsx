import { useState } from 'react'
import { userError } from '../lib/errors'
import PasswordInput from './PasswordInput'
import { supabase } from '../lib/supabase'

interface ResetPasswordProps {
  email: string
  onDone: () => void
  onCancel: () => void | Promise<void>
}

export default function ResetPassword({
  email,
  onDone,
  onCancel
}: ResetPasswordProps) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (password.length < 8) {
      setError('新密码至少 8 位')
      return
    }
    if (password !== confirm) {
      setError('两次输入的密码不一致')
      return
    }
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password
      })
      if (updateError) throw updateError
      setMessage('密码已更新，正在进入账本…')
      onDone()
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-mark">¥</div>
        <h1>设置新密码</h1>
        <p className="login-subtitle">{email || '已通过重置链接验证身份'}</p>

        <form onSubmit={submit} className="login-form">
          <label>
            新密码
            <PasswordInput
              value={password}
              onChange={setPassword}
              ariaLabel="新密码"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>
          <label>
            确认新密码
            <PasswordInput
              value={confirm}
              onChange={setConfirm}
              ariaLabel="确认新密码"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>
          <p className="muted small">
            密码至少 8
            位，建议混合字母和数字；可点击密码框右侧的小眼睛查看明文。
          </p>

          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}
          {message && (
            <div className="alert success" role="status">
              {message}
            </div>
          )}

          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? '请稍候…' : '保存新密码'}
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => void onCancel()}
          >
            返回登录
          </button>
        </form>
      </div>
    </div>
  )
}
