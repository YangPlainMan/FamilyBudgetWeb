import { beforeEach, describe, expect, it, vi } from 'vitest'

type Options = Record<string, any>
type Listener = (event: string, session: any) => void

const state = vi.hoisted(() => ({
  authInstances: [] as any[],
  postgrestInstances: [] as any[],
  realtimeInstances: [] as any[],
  session: null as null | { access_token: string }
}))

vi.mock('@supabase/auth-js', () => {
  class AuthClient {
    options: Options
    listeners: Listener[] = []
    resetPasswordForEmail = vi.fn(async () => ({ data: null, error: null }))
    constructor(options: Options) {
      this.options = options
      state.authInstances.push(this)
    }
    getSession = vi.fn(async () => ({
      data: { session: state.session },
      error: null
    }))
    onAuthStateChange = vi.fn((listener: Listener) => {
      this.listeners.push(listener)
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
  }
  return { AuthClient }
})

vi.mock('@supabase/postgrest-js', () => {
  class PostgrestClient {
    options: Options
    from = vi.fn((relation: string, opts?: unknown) => ({
      kind: 'from',
      relation,
      opts
    }))
    schema = vi.fn((schema: string) => ({ kind: 'schema', schema }))
    rpc = vi.fn((fn: string, args?: unknown, opts?: unknown) => ({
      kind: 'rpc',
      fn,
      args,
      opts
    }))
    constructor(url: string, options: Options) {
      this.options = { url, ...options }
      state.postgrestInstances.push(this)
    }
  }
  return { PostgrestClient }
})

vi.mock('@supabase/realtime-js', () => {
  class RealtimeClient {
    options: Options
    setAuthCalls: unknown[][] = []
    channelCalls: unknown[][] = []
    removeChannelCalls: unknown[][] = []
    removeAllChannelsCalls = 0
    constructor(url: string, options: Options) {
      this.options = { url, ...options }
      state.realtimeInstances.push(this)
    }
    setAuth = vi.fn((...args: unknown[]) => {
      this.setAuthCalls.push(args)
      return Promise.resolve()
    })
    channel = vi.fn((...args: unknown[]) => {
      this.channelCalls.push(args)
      return { kind: 'channel', name: args[0] }
    })
    getChannels = vi.fn(() => [])
    removeChannel = vi.fn((channel: unknown) => {
      this.removeChannelCalls.push([channel])
      return Promise.resolve('ok')
    })
    removeAllChannels = vi.fn(() => {
      this.removeAllChannelsCalls += 1
      return Promise.resolve('ok')
    })
  }
  return { RealtimeClient }
})

import { createSupabaseClient, requestPasswordReset } from '../supabase'

const makeClient = () =>
  createSupabaseClient('https://demo.supabase.co', 'sb_publishable_test_key', {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce'
    }
  })

describe('modular Supabase client wiring', () => {
  beforeEach(() => {
    state.session = null
  })

  it('builds auth, postgrest and realtime clients with compatible URLs and storage key', () => {
    const client = makeClient()
    const auth = state.authInstances.at(-1)
    const rest = state.postgrestInstances.at(-1)
    const realtime = state.realtimeInstances.at(-1)

    expect(client.auth).toBe(auth)
    expect(auth.options).toMatchObject({
      url: 'https://demo.supabase.co/auth/v1',
      headers: {
        Authorization: 'Bearer sb_publishable_test_key',
        apikey: 'sb_publishable_test_key'
      },
      storageKey: 'sb-demo-auth-token',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
      hasCustomAuthorizationHeader: false
    })
    expect(rest.options).toMatchObject({
      url: 'https://demo.supabase.co/rest/v1',
      schema: 'public'
    })
    expect(typeof rest.options.wrapFetch).toBe('function')
    expect(typeof rest.options.fetch).toBe('function')
    expect(realtime.options).toMatchObject({
      url: 'wss://demo.supabase.co/realtime/v1',
      params: { apikey: 'sb_publishable_test_key' }
    })
    expect(typeof realtime.options.accessToken).toBe('function')
    expect(typeof realtime.options.fetch).toBe('function')
  })

  it('adds apikey and bearer session token to PostgREST fetches, falling back to the publishable key', async () => {
    makeClient()
    const rest = state.postgrestInstances.at(-1)
    const underlyingFetch = vi.fn(async (input: any, init: any) => ({
      input,
      init
    }))
    const wrapped = rest.options.wrapFetch(underlyingFetch)

    state.session = { access_token: 'user-jwt' }
    await wrapped('https://demo.supabase.co/rest/v1/categories', {
      headers: { 'X-Test': '1' }
    })
    const headersWithSession = underlyingFetch.mock.calls[0][1]
      .headers as Headers
    expect(headersWithSession.get('apikey')).toBe('sb_publishable_test_key')
    expect(headersWithSession.get('Authorization')).toBe('Bearer user-jwt')
    expect(headersWithSession.get('X-Test')).toBe('1')

    state.session = null
    await wrapped('https://demo.supabase.co/rest/v1/categories')
    const headersWithoutSession = underlyingFetch.mock.calls[1][1]
      .headers as Headers
    expect(headersWithoutSession.get('Authorization')).toBe(
      'Bearer sb_publishable_test_key'
    )
  })

  it('preserves caller-provided auth headers on wrapped fetches', async () => {
    makeClient()
    const rest = state.postgrestInstances.at(-1)
    const underlyingFetch = vi.fn(async (_input: any, _init: any) => ({
      ok: true
    }))
    const wrapped = rest.options.wrapFetch(underlyingFetch)
    state.session = { access_token: 'user-jwt' }
    await wrapped('https://demo.supabase.co/rest/v1/x', {
      headers: { Authorization: 'Bearer custom', apikey: 'custom-key' }
    })
    const headers = underlyingFetch.mock.calls[0][1].headers as Headers
    expect(headers.get('Authorization')).toBe('Bearer custom')
    expect(headers.get('apikey')).toBe('custom-key')
  })

  it('exposes realtime accessToken fallback and forwards auth state changes to setAuth', async () => {
    makeClient()
    const auth = state.authInstances.at(-1)
    const realtime = state.realtimeInstances.at(-1)
    const listener = auth.listeners.at(-1)!

    state.session = { access_token: 'jwt-1' }
    await expect(realtime.options.accessToken()).resolves.toBe('jwt-1')
    state.session = null
    await expect(realtime.options.accessToken()).resolves.toBe(
      'sb_publishable_test_key'
    )

    listener('INITIAL_SESSION', { access_token: 'jwt-1' })
    expect(realtime.setAuthCalls).toEqual([['jwt-1']])

    // Same token on refresh is ignored.
    listener('TOKEN_REFRESHED', { access_token: 'jwt-1' })
    expect(realtime.setAuthCalls).toHaveLength(1)

    listener('TOKEN_REFRESHED', { access_token: 'jwt-2' })
    expect(realtime.setAuthCalls.at(-1)).toEqual(['jwt-2'])

    listener('SIGNED_OUT', null)
    expect(realtime.setAuthCalls.at(-1)).toEqual([])
  })

  it('delegates from/rpc/channel/removeChannel to the modular clients', async () => {
    const client = makeClient()
    const rest = state.postgrestInstances.at(-1)
    const realtime = state.realtimeInstances.at(-1)

    client.from('categories')
    client.schema('public')
    client.rpc('create_transaction_with_tags', { p_note: 'x' })
    const channel = client.channel('household-h1')
    await client.removeChannel(channel)
    client.removeAllChannels()

    expect(rest.from).toHaveBeenCalledWith('categories', undefined)
    expect(rest.schema).toHaveBeenCalledWith('public')
    expect(rest.rpc).toHaveBeenCalledWith(
      'create_transaction_with_tags',
      { p_note: 'x' },
      undefined
    )
    expect(realtime.channel).toHaveBeenCalledWith('household-h1', undefined)
    expect(realtime.removeChannel).toHaveBeenCalledWith(channel)
    expect(realtime.removeAllChannels).toHaveBeenCalledTimes(1)
  })

  it('uses a separate implicit-flow auth client for password reset emails', async () => {
    await requestPasswordReset('user@example.com', 'https://app.example/reset')
    const recovery = state.authInstances
      .filter((instance) => instance.options.flowType === 'implicit')
      .at(-1)
    expect(recovery.options).toMatchObject({
      flowType: 'implicit',
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    })
    expect(recovery.resetPasswordForEmail).toHaveBeenCalledWith(
      'user@example.com',
      { redirectTo: 'https://app.example/reset' }
    )
  })
})
