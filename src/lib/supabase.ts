import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createMockSupabase } from './supabaseE2E'

const DEFAULT_URL = 'https://sfmnltmrsqjkzjyanges.supabase.co'
const DEFAULT_KEY = 'sb_publishable_pgDdHSBH-zfzwsyPafvl9g_AqzJiIwP'
const url = import.meta.env.VITE_SUPABASE_URL || DEFAULT_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || DEFAULT_KEY
const isE2EMock = import.meta.env.VITE_E2E_MOCK === '1'

export const supabase = (
  isE2EMock
    ? createMockSupabase()
    : createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          // Confirmation emails redirect back with a short-lived code (PKCE).
          // Let the client exchange it and establish the session.
          detectSessionInUrl: true,
          flowType: 'pkce'
        }
      })
) as SupabaseClient

// Password recovery uses the implicit flow for the RESET EMAIL ONLY: the
// emailed link then carries the session tokens in the URL hash
// (#access_token=...&type=recovery), so it can be opened on any device —
// phone from a Mac request or vice versa. PKCE recovery links require the
// code verifier stored in the browser that requested them, and Supabase's
// default free-tier email template cannot be customized to the token_hash
// flow. The main client still consumes the recovery hash and emits
// PASSWORD_RECOVERY (auth-js handles implicit callbacks regardless of flowType).
const recoveryClient = isE2EMock
  ? null
  : createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        flowType: 'implicit'
      }
    })

export const requestPasswordReset = (email: string, redirectTo: string) =>
  isE2EMock
    ? supabase.auth.resetPasswordForEmail(email, { redirectTo })
    : recoveryClient!.auth.resetPasswordForEmail(email, { redirectTo })
