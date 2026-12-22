import { useState, type FormEvent } from 'react'
import { useDialogA11y } from '../lib/useDialogA11y'
import { userError } from '../lib/errors'
import { supabase } from '../lib/supabase'

interface ChangeEmailPageProps {
  currentEmail: string
  onClose: () => void
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ChangeEmailPage({
  currentEmail,
  onClose
}: ChangeEmailPageProps) {
  const dialogRef = useDialogA11y(onClose)
  const [newEmail, setNewEmail] = useState('')
  const [confirmEmail, setConfirmEmail] = useState('')
  const [pendingEmail, setPendingEmail] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError(null)
    setSuccess(null)
    const trimmed = newEmail.trim()
    const confirmed = confirmEmail.trim()
    if (!trimmed) {
      setError('请输入新邮箱地址')
      return
    }
    if (!EMAIL_PATTERN.test(trimmed)) {
      setError('请输入有效的邮箱地址')
      return
    }
    if (trimmed.toLowerCase() === currentEmail.trim().toLowerCase()) {
      setError('新邮箱不能与当前邮箱相同')
      return
    }
    if (trimmed.toLowerCase() !== confirmed.toLowerCase()) {
      setError('两次输入的新邮箱不一致')
      return
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError('当前处于离线状态，联网后才能修改登录邮箱')
      return
    }
    setBusy(true)
    try {
      const redirectTo = new URL(
        import.meta.env.BASE_URL,
        window.location.origin
      ).toString()
      const { error: updateError } = await supabase.auth.updateUser(
        { email: trimmed },
        { emailRedirectTo: redirectTo }
      )
      if (updateError) throw new Error(userError(updateError))
      setPendingEmail(trimmed)
      setNewEmail('')
      setConfirmEmail('')
      setSuccess(
        '确认邮件已发送到新邮箱。请按邮件提示完成确认（新旧邮箱可能都会收到确认邮件，请一并确认）。确认完成前，登录邮箱保持不变。'
      )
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
      aria-label="修改登录邮箱"
    >
      <div className="modal-header">
        <button type="button" className="text-button accent" onClick={onClose}>
          关闭
        </button>
        <span className="modal-title">修改登录邮箱</span>
        <span className="text-button" aria-hidden="true" />
      </div>
      <div className="modal-body security-settings">
        <p className="muted small">
          修改登录邮箱后，需要点击确认邮件里的链接才会生效。确认完成后，请使用新邮箱登录。
        </p>
        <section className="panel security-panel">
          <div className="security-current">
            <span className="muted small">当前登录邮箱</span>
            <strong>{currentEmail || '未获取到邮箱'}</strong>
          </div>
          {pendingEmail && (
            <div className="security-pending">
              <span className="muted small">待确认新邮箱</span>
              <strong>{pendingEmail}</strong>
            </div>
          )}
          <form
            className="security-form"
            noValidate
            onSubmit={(event) => void submit(event)}
          >
            <label className="security-field">
              <span>新邮箱</span>
              <input
                className="security-input"
                type="email"
                autoComplete="email"
                value={newEmail}
                onChange={(event) => {
                  setNewEmail(event.target.value)
                  setError(null)
                  setSuccess(null)
                }}
                placeholder="name@example.com"
                aria-label="新邮箱"
                required
              />
            </label>
            <label className="security-field">
              <span>确认新邮箱</span>
              <input
                className="security-input"
                type="email"
                autoComplete="email"
                value={confirmEmail}
                onChange={(event) => {
                  setConfirmEmail(event.target.value)
                  setError(null)
                  setSuccess(null)
                }}
                placeholder="再次输入新邮箱"
                aria-label="确认新邮箱"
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
              {busy ? '发送中…' : '发送确认邮件'}
            </button>
          </form>
        </section>
      </div>
    </div>
  )
}
