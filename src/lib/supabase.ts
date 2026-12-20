import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createMockSupabase } from './supabaseE2E'

const DEFAULT_URL = 'https://sfmnltmrsqjkzjyanges.supabase.co'
const DEFAULT_KEY = 'sb_publishable_pgDdHSBH-zfzwsyPafvl9g_AqzJiIwP'

export const supabase = (
  import.meta.env.VITE_E2E_MOCK === '1'
    ? createMockSupabase()
    : createClient(
        import.meta.env.VITE_SUPABASE_URL || DEFAULT_URL,
        import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || DEFAULT_KEY,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            // Confirmation / recovery emails redirect back with a short-lived code
            // (PKCE). Let the client exchange it and establish the session.
            detectSessionInUrl: true,
            flowType: 'pkce'
          }
        }
      )
) as SupabaseClient
