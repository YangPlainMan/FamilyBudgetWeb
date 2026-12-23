import { useEffect, useState } from 'react'
import { userError } from '../lib/errors'
import PasswordInput from './PasswordInput'
import { requestPasswordReset, supabase } from '../lib/supabase'
import {
  clearPasswordResetPending,
  markPasswordResetPending
} from '../lib/authRecovery'

type Mode = 'signin' | 'signup' | 'forgot'

interface LoginProps {
  initialError?: string | null
}

export default function Login({ initialError }: LoginProps) {
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(initialError ?? null)

  useEffect(() => {
    if (initialError) setError(initialError)
  }, [initialError])

  useEffect(() => {
    const rawHash = window.location.hash.startsWith('#')
      ? window.location.hash.slice(1)
      : ''
    const hashParams = new URLSearchParams(rawHash)
    const hashError =
      hashParams.get('error_description') || hashParams.get('error')
    if (hashError) {
      setError(decodeURIComponent(hashError.replace(/\+/g, ' ')))
    }
  }, [])

  const redirectTo = new URL(
    import.meta.env.BASE_URL,
    window.location.origin
  ).toString()
  const privacyHref = `${import.meta.env.BASE_URL}privacy.html`

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)

    try {
      if (mode === 'forgot') {
        const { error: resetError } = await requestPasswordReset(
          email.trim(),
          redirectTo
        )
        if (resetError) throw resetError
        markPasswordResetPending()
        setMessage(
          '如果该邮箱已注册，重置密码邮件会在几分钟内送达。请点击邮件里的链接设置新密码（可以在手机或电脑任意浏览器打开，链接 1 小时内有效）。'
        )
        return
      }
      clearPasswordResetPending()
      if (mode === 'signin') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        })
        if (signInError) throw signInError
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: redirectTo
          }
        })
        if (signUpError) throw signUpError
        if (!data.session) {
          setMessage(
            '注册成功，请到邮箱点击确认链接；点击后会自动回到本页面并登录。'
          )
          setMode('signin')
        }
      }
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
        <h1>FamilyBudget</h1>
        <p className="login-subtitle">家庭预算记账 · 云端同步 · 无需安装</p>

        {mode !== 'forgot' && (
          <div className="segmented" role="tablist" aria-label="登录或注册">
            <button
              type="button"
              className={mode === 'signin' ? 'active' : ''}
              aria-pressed={mode === 'signin'}
              onClick={() => setMode('signin')}
            >
              登录
            </button>
            <button
              type="button"
              className={mode === 'signup' ? 'active' : ''}
              aria-pressed={mode === 'signup'}
              onClick={() => setMode('signup')}
            >
              注册
            </button>
          </div>
        )}

        {mode === 'forgot' && (
          <p className="login-subtitle">
            输入注册邮箱，我们会发送重置密码链接。
          </p>
        )}

        <form onSubmit={submit} className="login-form">
          <label>
            邮箱
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </label>
          {mode !== 'forgot' && (
            <label>
              密码
              <PasswordInput
                value={password}
                onChange={setPassword}
                ariaLabel="密码"
                autoComplete={
                  mode === 'signin' ? 'current-password' : 'new-password'
                }
                minLength={mode === 'signup' ? 8 : undefined}
                required
              />
            </label>
          )}
          {mode === 'signup' && (
            <p className="muted small">密码至少 8 位，建议混合字母和数字。</p>
          )}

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
            {busy
              ? '请稍候…'
              : mode === 'signin'
                ? '登录'
                : mode === 'signup'
                  ? '创建账户'
                  : '发送重置邮件'}
          </button>
        </form>

        {mode === 'forgot' ? (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setMode('signin')
              setError(null)
              setMessage(null)
            }}
          >
            返回登录
          </button>
        ) : (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setMode('forgot')
              setError(null)
              setMessage(null)
            }}
          >
            忘记密码？
          </button>
        )}

        <p className="login-foot">
          数据保存在 Supabase 云端，登录后可在手机和电脑同时使用。
          <br />
          <a href={privacyHref}>隐私与数据说明</a>
        </p>
      </div>
    </div>
  )
}
