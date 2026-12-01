# Clean Force website

Booking website, customer portal and staff admin for Clean Force, a cleaning company in Malé, Hulhumalé and Vilimalé (Maldives). Live at https://cleanforcemv.com.

- `CLAUDE.md`: layout, commands, the rules that are easy to break, setting up a new computer
- `NOTES.md`: status, what the client still has to confirm, and what changed (newest first)
- `DEPLOY.md`: the live setup on Supabase and Vercel

The site is plain HTML, CSS and JavaScript in `site/` (pages are built from `tools/pages/` by `tools/build.py`). The database (schema, row level security and functions) is in `supabase/`. Secrets are never kept in this repository.
