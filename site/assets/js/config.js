/* Which backend the site talks to.
   'local'    = demo data in each visitor's browser (no server). Logins: aishath@example.com / demo1234, admin / cleanforce.
   'supabase' = the live database. Fill in the project URL and the public anon key (Supabase > Project settings > API).
   The anon key is safe to ship: row level security in supabase/migrations decides what each visitor can read or write. */
window.CF_CONFIG = {
  backend: 'local',
  emailCodes: true, // sign in with an emailed code (needs a mail sender in live mode)
  supabaseUrl: '',
  supabaseAnonKey: ''
};
