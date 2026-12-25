// Test copy of Usual. Same database, but its own login (storageKey), so the real account never opens here.
// Sign in with a separate test email: every account only sees its own rows.
window.USUAL_CONFIG = {
  supabaseUrl: "https://zvtxtuoanmjzrqgdugfv.supabase.co",
  supabaseKey: "sb_publishable_dVAIT-9sBPn_7nblSvUgbA_i0jpIVG6",
  storageKey: "usual-staging-auth"
};
