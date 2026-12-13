import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Login() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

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

  const redirectTo = new URL(import.meta.env.BASE_URL, window.location.origin).toString()

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)

    try {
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
      setError(err instanceof Error ? err.message : String(err))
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

        <div className="segmented">
          <button
            type="button"
            className={mode === 'signin' ? 'active' : ''}
            onClick={() => setMode('signin')}
          >
            登录
          </button>
          <button
            type="button"
            className={mode === 'signup' ? 'active' : ''}
            onClick={() => setMode('signup')}
          >
            注册
          </button>
        </div>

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
          <label>
            密码
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              minLength={6}
              required
            />
          </label>

          {error && <div className="alert error">{error}</div>}
          {message && <div className="alert success">{message}</div>}

          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? '请稍候…' : mode === 'signin' ? '登录' : '创建账户'}
          </button>
        </form>

        <p className="login-foot">
          数据保存在 Supabase 云端，登录后可在手机和电脑同时使用。
        </p>
      </div>
    </div>
  )
}
