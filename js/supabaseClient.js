const SUPABASE_URL = 'https://wuxkswgchxpleetfzpfr.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_RXAH5M8iuXjNbsZcdwBlgw_uPyGhuFp';

export const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);