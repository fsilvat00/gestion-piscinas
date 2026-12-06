export const SUPABASE_URL = 'https://wuxkswgchxpleetfzpfr.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_RXAH5M8iuXjNbsZcdwBlgw_uPyGhuFp';

export const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export const supabaseRegistro = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
    }
});