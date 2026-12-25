import { AuthClient } from '@supabase/auth-js'
import { PostgrestClient } from '@supabase/postgrest-js'
import { RealtimeClient } from '@supabase/realtime-js'
import { createMockSupabase } from './supabaseE2E'

const DEFAULT_URL = 'https://sfmnltmrsqjkzjyanges.supabase.co'
const DEFAULT_KEY = 'sb_publishable_pgDdHSBH-zfzwsyPafvl9g_AqzJiIwP'
const url = import.meta.env.VITE_SUPABASE_URL || DEFAULT_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || DEFAULT_KEY
const isE2EMock = import.meta.env.VITE_E2E_MOCK === '1'

export interface AppAuthOptions {
  persistSession: boolean
  autoRefreshToken: boolean
  detectSessionInUrl: boolean
  flowType: 'pkce' | 'implicit'
}

const trailingSlash = (value: string) =>
  value.endsWith('/') ? value : `${value}/`

const resolveUrls = (supabaseUrl: string) => {
  const baseUrl = new URL(trailingSlash(supabaseUrl))
  const realtimeUrl = new URL('realtime/v1', baseUrl)
  realtimeUrl.protocol = realtimeUrl.protocol.replace('http', 'ws')
  return {
    authUrl: new URL('auth/v1', baseUrl).href,
    restUrl: new URL('rest/v1', baseUrl).href,
    realtimeUrl: realtimeUrl.href,
    // Match supabase-js so existing persisted sessions keep working.
    storageKey: `sb-${baseUrl.hostname.split('.')[0]}-auth-token`
  }
}

const createAuthClient = (
  supabaseUrl: string,
  supabaseKey: string,
  options: AppAuthOptions
) => {
  const urls = resolveUrls(supabaseUrl)
  return new AuthClient({
    url: urls.authUrl,
    headers: {
      Authorization: `Bearer ${supabaseKey}`,
      apikey: supabaseKey
    },
    storageKey: urls.storageKey,
    autoRefreshToken: options.autoRefreshToken,
    persistSession: options.persistSession,
    detectSessionInUrl: options.detectSessionInUrl,
    flowType: options.flowType,
    hasCustomAuthorizationHeader: false
  })
}

/**
 * Minimal Supabase client assembling only the modular clients this app uses:
 * AuthClient, PostgrestClient and RealtimeClient. This avoids bundling the
 * unused storage/functions clients from the `@supabase/supabase-js` umbrella.
 */
export const createSupabaseClient = (
  supabaseUrl: string,
  supabaseKey: string,
  options: { auth: AppAuthOptions }
) => {
  const urls = resolveUrls(supabaseUrl)
  const auth = createAuthClient(supabaseUrl, supabaseKey, options.auth)

  const getSessionToken = async () => {
    const { data } = await auth.getSession()
    return data.session?.access_token ?? null
  }
  const getAccessToken = async () => (await getSessionToken()) ?? supabaseKey

  const withAuth = (fetchImpl: typeof fetch): typeof fetch => {
    return async (input, init) => {
      const token = await getSessionToken()
      const headers = new Headers(init?.headers)
      if (!headers.has('apikey')) headers.set('apikey', supabaseKey)
      if (!headers.has('Authorization')) {
        const bearer = token ?? supabaseKey
        if (bearer) headers.set('Authorization', `Bearer ${bearer}`)
      }
      return fetchImpl(input, { ...init, headers })
    }
  }

  const baseFetch: typeof fetch = (...args) => fetch(...args)
  const authedFetch = withAuth(baseFetch)

  const rest = new PostgrestClient(urls.restUrl, {
    headers: {},
    schema: 'public',
    fetch: baseFetch,
    wrapFetch: (fetchImpl) => withAuth(fetchImpl)
  })

  const realtime = new RealtimeClient(urls.realtimeUrl, {
    headers: {},
    accessToken: getAccessToken,
    fetch: authedFetch,
    params: { apikey: supabaseKey }
  })

  // Mirror supabase-js: keep the Realtime socket's auth token in step with
  // sign-in / token refresh / sign-out.
  let changedAccessToken: string | undefined
  auth.onAuthStateChange((event, session) => {
    const token = session?.access_token
    if (
      (event === 'TOKEN_REFRESHED' ||
        event === 'SIGNED_IN' ||
        event === 'INITIAL_SESSION') &&
      changedAccessToken !== token
    ) {
      changedAccessToken = token
      realtime.setAuth(token ?? null)
    } else if (event === 'SIGNED_OUT') {
      realtime.setAuth()
      changedAccessToken = undefined
    }
  })

  return {
    auth,
    from: (relation: string, opts?: Parameters<PostgrestClient['from']>[1]) =>
      rest.from(relation, opts),
    schema: (schema: string) => rest.schema(schema),
    rpc: (
      fn: string,
      args?: Record<string, unknown>,
      opts?: Parameters<PostgrestClient['rpc']>[2]
    ) => rest.rpc(fn, args, opts),
    channel: (name: string, opts?: Parameters<RealtimeClient['channel']>[1]) =>
      realtime.channel(name, opts),
    getChannels: () => realtime.getChannels(),
    removeChannel: (channel: Parameters<RealtimeClient['removeChannel']>[0]) =>
      realtime.removeChannel(channel),
    removeAllChannels: () => realtime.removeAllChannels()
  }
}

export type AppSupabaseClient = ReturnType<typeof createSupabaseClient>

export const supabase = (isE2EMock
  ? createMockSupabase()
  : createSupabaseClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Confirmation emails redirect back with a short-lived code (PKCE).
        // Let the client exchange it and establish the session.
        detectSessionInUrl: true,
        flowType: 'pkce'
      }
    })) as unknown as AppSupabaseClient

// Password recovery uses the implicit flow for the RESET EMAIL ONLY: the
// emailed link then carries the session tokens in the URL hash
// (#access_token=...&type=recovery), so it can be opened on any device —
// phone from a Mac request or vice versa. PKCE recovery links require the
// code verifier stored in the browser that requested it, and Supabase's
// default free-tier email template cannot be customized to the token_hash
// flow. The main client still consumes the recovery hash and emits
// PASSWORD_RECOVERY (auth-js handles implicit callbacks regardless of flowType).
const recoveryClient = isE2EMock
  ? null
  : createAuthClient(url, key, {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: 'implicit'
    })

export const requestPasswordReset = (email: string, redirectTo: string) =>
  isE2EMock
    ? supabase.auth.resetPasswordForEmail(email, { redirectTo })
    : recoveryClient!.resetPasswordForEmail(email, { redirectTo })
