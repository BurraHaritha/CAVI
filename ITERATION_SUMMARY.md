# Iteration Summary

## Iteration 1 - 2026-12-29 - Connect GitHub and Supabase

### GitHub

- Repo: https://github.com/BurraHaritha/CAVI (branch `main`).
- The local project folder is now a git repo with remote `origin` set to this URL.
- Repo layout changed from `cavi/...` subfolder to a flat layout. The project
  files now sit at the repo root, the same as the local folder.
- Pushed changes:
  - `src/App.jsx`: Key page fix. Model select shows "Connect to load models"
    when no models are loaded. Saves a model only from the known list. Shows
    "Connected. No models found. Pull a model in Ollama first." when Ollama
    has no models.
  - `index.html`: rebuilt from `src` with `npm run build`.
  - `package-lock.json`: added from `npm install`.
  - `SUPABASE_QUERIES.txt`: reference queries for the schema (read-only doc).
  - `SUPABASE_SETUP.sql`: pure SQL setup script for the Supabase SQL Editor.
  - `BACKEND_ARCHITECTURE.txt`: backend design for the schema.
  - `.gitignore`: excludes `node_modules/`, `.freebuff/`, `.cloud-attachments/`,
    `.env`, `*.log`.
  - `ITERATION_SUMMARY.md`: this file.
- GitHub login token: a classic personal access token with the `repo` scope
  and a few extra scopes (`workflow`, `user`, `admin:org`, `project`,
  `write:packages`, `delete:packages`), valid 30 days. It is stored in Git
  Credential Manager on this PC and is not in the repo. Delete it on GitHub
  and create a narrower fine-grained token when you no longer need it.

### Supabase

- Project: `CAVI`, ref `tksabqcvymwxbkefggfd`, region `ap-south-1`,
  status ACTIVE_HEALTHY.
- Project URL: https://tksabqcvymwxbkefggfd.supabase.co
- Publishable key (client-safe, protected by RLS):
  `sb_publishable_MA9u_FcUrCfS-qCh-HVFLw_svV9iUye`
- Service role key and secret key: in the Supabase dashboard under
  Project Settings -> API Keys. Never put them in the browser or the repo.
- `SUPABASE_SETUP.sql` was run on the project through the Supabase Management
  API. Result: HTTP 201, no errors.
- Verified on the project:
  - Tables: `users`, `user_api_keys`, `review_history`, `user_notes`.
  - Columns and types match the schema image. All foreign keys cascade.
  - RLS is enabled on all four tables.
  - Policies: `users_select_own`, `review_history_select_own`,
    `user_notes_select_own`, `user_notes_insert_own`, `user_notes_update_own`,
    `user_notes_delete_own`. `user_api_keys` has no policies (fully locked).
  - Triggers: `trg_review_history_user`, `trg_user_notes_user`,
    `trg_user_notes_updated_at`.
  - Functions: `current_user_id`, `fill_user_id`, `touch_updated_at`,
    `save_note`.
  - Indexes: `idx_review_history_user`, `idx_user_notes_user`.
- Supabase access token: `freebuff-cavi-setup`, scoped to the CAVI project,
  full access, expires in 7 days. It is not in the repo. When it expires,
  create a new token in the Supabase dashboard (Account -> Access Tokens) to
  push SQL again.

- Supabase GitHub integration: connected. The Supabase project CAVI is linked
  to the GitHub repo `BurraHaritha/CAVI`:
  - The Supabase GitHub App is installed on the account, for the CAVI
    repository only.
  - The GitHub OAuth app "Supabase" is authorized for the account.
  - Working directory: `.` (the repo root).
  - Deploy to production: on. Production branch: `main`.
  - Automatic branching (preview branches per pull request) is off. It
    needs the Pro plan.
  - The project home now shows GITHUB BurraHaritha/CAVI.
- The setup SQL was applied directly to the database, not as a migration.
  The project shows "No migrations". Future SQL pushes run the same way.

### Not done yet (next steps)

- The app still saves login, API key, and notebooks in browser localStorage
  (`src/store.js` is unchanged). Wire it to Supabase when you ask for it.
- Edge Functions from `BACKEND_ARCHITECTURE.txt` are not created yet.
