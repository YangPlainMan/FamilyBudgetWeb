/**
 * Password-recovery marker.
 *
 * With the PKCE flow Supabase redirects back with `?code=...` only — the
 * `type=recovery` hint that exists in the implicit hash is absent. The code
 * verifier lives in this browser's localStorage, so the marker is stored next
 * to it when the reset email is requested; after the code exchange succeeds
 * the app uses it to show the "set new password" screen instead of Home.
 */
export const PASSWORD_RESET_PENDING_KEY = 'familybudget.passwordResetPending'
const MAX_AGE_MS = 30 * 60 * 1000

export const markPasswordResetPending = () => {
  try {
    localStorage.setItem(PASSWORD_RESET_PENDING_KEY, String(Date.now()))
  } catch {
    // Private mode / quota: the URL type=recovery hint still works when present.
  }
}

export const clearPasswordResetPending = () => {
  try {
    localStorage.removeItem(PASSWORD_RESET_PENDING_KEY)
  } catch {
    // Ignore.
  }
}

export const hasRecentPasswordResetPending = (): boolean => {
  try {
    const raw = localStorage.getItem(PASSWORD_RESET_PENDING_KEY)
    if (!raw) return false
    const timestamp = Number(raw)
    return (
      Number.isFinite(timestamp) &&
      timestamp > 0 &&
      Date.now() - timestamp <= MAX_AGE_MS
    )
  } catch {
    return false
  }
}

export interface ImplicitRecoveryTokens {
  accessToken: string
  refreshToken: string
}

/**
 * Reads the implicit recovery callback tokens from the URL hash:
 *   #access_token=...&refresh_token=...&type=recovery
 *
 * Our main Supabase client uses PKCE and auth-js rejects implicit callbacks
 * on a PKCE client ("Not a valid PKCE flow url"), so the App consumes these
 * tokens manually with supabase.auth.setSession().
 */
export const implicitRecoveryTokensFromLocation =
  (): ImplicitRecoveryTokens | null => {
    if (typeof window === 'undefined' || !window.location.hash) return null
    const params = new URLSearchParams(window.location.hash.slice(1))
    if (params.get('type') !== 'recovery') return null
    const accessToken = params.get('access_token')
    const refreshToken = params.get('refresh_token')
    if (!accessToken || !refreshToken) return null
    return { accessToken, refreshToken }
  }
