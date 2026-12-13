import { createClient } from '@supabase/supabase-js'

const DEFAULT_URL = 'https://sfmnltmrsqjkzjyanges.supabase.co'
const DEFAULT_KEY =
  'sb_publishable_pgDdHSBH-zfzwsyPafvl9g_AqzJiIwP'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL || DEFAULT_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || DEFAULT_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // Confirmation emails redirect back with tokens in the URL hash.
      // Let the client consume them and establish the session automatically.
      detectSessionInUrl: true,
      flowType: 'implicit'
    }
  }
)
