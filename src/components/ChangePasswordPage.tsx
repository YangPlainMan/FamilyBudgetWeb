import { useState, type FormEvent } from 'react'
import { useDialogA11y } from '../lib/useDialogA11y'
import { userError } from '../lib/errors'
import PasswordInput from './PasswordInput'
import { requestPasswordReset, supabase } from '../lib/supabase'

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
      const redirectTo = new URL(
        import.meta.env.BASE_URL,
        window.location.origin
      ).toString()
      const { error: resetError } = await requestPasswordReset(
        activeEmail,
        redirectTo
      )
      if (resetError) throw new Error(userError(resetError))
      setCurrentPassword('')
      setSuccess(
        `确认邮件已发送到 ${activeEmail}。请打开邮件并点击其中的链接设置新密码（链接 1 小时内有效，可在手机或电脑任意浏览器打开）。`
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
          为了保护账号安全，请先输入当前密码验证身份。验证通过后，我们会向当前登录邮箱发送确认链接；打开邮件点击链接后即可设置新密码（链接
          1 小时内有效）。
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
              <PasswordInput
                className="security-input"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(value) => {
                  setCurrentPassword(value)
                  setError(null)
                  setSuccess(null)
                }}
                placeholder="输入当前密码"
                ariaLabel="当前密码"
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
            <p className="muted small">
              点击邮件里的链接后会打开「设置新密码」页面，输入并确认新密码后才会正式生效；修改前当前密码仍然有效。
            </p>
          </form>
        </section>
      </div>
    </div>
  )
}
