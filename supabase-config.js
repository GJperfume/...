/* Public Supabase browser configuration. The publishable key is safe to expose. */
if(window.supabase){
  window.GJ_SUPABASE = window.supabase.createClient(
    'https://fgckrxlldcniusndriei.supabase.co',
    'sb_publishable_55ekgkrjXtO9kmxerEW31w_fCmN6WJs'
  );
}
