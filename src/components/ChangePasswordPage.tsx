import { useState, type FormEvent } from 'react'
import { useDialogA11y } from '../lib/useDialogA11y'
import { userError } from '../lib/errors'
import { supabase } from '../lib/supabase'

interface ChangePasswordPageProps {
  email: string
  onClose: () => void
}

export default function ChangePasswordPage({
  email,
  onClose
}: ChangePasswordPageProps) {
  const dialogRef = useDialogA11y(onClose)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError(null)
    setSuccess(null)
    if (!currentPassword) {
      setError('请输入当前密码')
      return
    }
    if (newPassword.length < 8) {
      setError('新密码至少 8 位')
      return
    }
    if (newPassword === currentPassword) {
      setError('新密码不能与当前密码相同')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致')
      return
    }
    const activeEmail = email.trim()
    if (!activeEmail) {
      setError('无法获取当前登录邮箱，请重新登录后再试')
      return
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError('当前处于离线状态，联网后才能修改密码')
      return
    }
    setBusy(true)
    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: activeEmail,
        password: currentPassword
      })
      if (verifyError) {
        const message = userError(verifyError)
        if (
          message === '邮箱或密码不正确' ||
          /invalid login credentials/i.test(verifyError.message ?? '')
        ) {
          throw new Error('当前密码不正确，请重新输入')
        }
        throw new Error(message)
      }
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword
      })
      if (updateError) throw new Error(userError(updateError))
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setSuccess('密码已修改。下次登录请使用新密码。')
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="修改密码"
    >
      <div className="modal-header">
        <button type="button" className="text-button accent" onClick={onClose}>
          关闭
        </button>
        <span className="modal-title">修改密码</span>
        <span className="text-button" aria-hidden="true" />
      </div>
      <div className="modal-body security-settings">
        <p className="muted small">
          为了保护账号安全，需要先输入当前密码验证身份。新密码至少 8
          位，建议混合字母和数字。
        </p>
        <section className="panel security-panel">
          <div className="security-current">
            <span className="muted small">当前登录邮箱</span>
            <strong>{email || '未获取到邮箱'}</strong>
          </div>
          <form
            className="security-form"
            noValidate
            onSubmit={(event) => void submit(event)}
          >
            <label className="security-field">
              <span>当前密码</span>
              <input
                className="security-input"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => {
                  setCurrentPassword(event.target.value)
                  setError(null)
                  setSuccess(null)
                }}
                placeholder="输入当前密码"
                aria-label="当前密码"
                required
              />
            </label>
            <label className="security-field">
              <span>新密码</span>
              <input
                className="security-input"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={newPassword}
                onChange={(event) => {
                  setNewPassword(event.target.value)
                  setError(null)
                  setSuccess(null)
                }}
                placeholder="至少 8 位"
                aria-label="新密码"
                required
              />
            </label>
            <label className="security-field">
              <span>确认新密码</span>
              <input
                className="security-input"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value)
                  setError(null)
                  setSuccess(null)
                }}
                placeholder="再次输入新密码"
                aria-label="确认新密码"
                required
              />
            </label>
            {error && (
              <div className="alert error" role="alert">
                {error}
              </div>
            )}
            {success && (
              <div className="alert success" role="status">
                {success}
              </div>
            )}
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? '保存中…' : '保存新密码'}
            </button>
          </form>
        </section>
      </div>
    </div>
  )
}
