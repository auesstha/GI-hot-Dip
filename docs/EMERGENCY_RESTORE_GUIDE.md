# AMA Metal ERP — Emergency Restore Guide

This guide works even when:
- The original application is unavailable
- The original Supabase project is deleted
- The original hosting environment is compromised
- Existing credentials are compromised

---

## Before You Start

You need:
1. The backup archive file: `AMA_METAL_FULL_BACKUP_YYYY-MM-DD_HH-mm.amabackup`
2. The `BACKUP_ENCRYPTION_KEY` passphrase (from your password manager)
3. A computer with internet access

---

## Step 1 — Decrypt and Extract the Backup Archive

```bash
# Install 7-zip if needed
# Ubuntu/Debian: sudo apt-get install p7zip-full
# macOS:         brew install p7zip
# Windows:       Download from https://www.7-zip.org/

# Extract archive (will prompt for password)
7z x AMA_METAL_FULL_BACKUP_2024-01-01_00-00.amabackup

# Or with password on command line:
7z x AMA_METAL_FULL_BACKUP_2024-01-01_00-00.amabackup -p"YOUR-ENCRYPTION-KEY"
```

You should see:
```
01_Database/
  schema.sql       — All table definitions, views, functions, triggers, RLS
  data.sql         — All business data (INSERT statements)
  full_dump.sql    — Combined schema + data
02_Storage/
  <bucket-name>/   — All uploaded files (photos, receipts, invoices)
03_Application/
  package.json
  migrations/      — All database migrations
  functions/       — Supabase Edge Functions
04_Recovery/
  coverage_manifest.json
  record_counts.json
  reconciliation.json
  RESTORE_INSTRUCTIONS.md
```

---

## Step 2 — Create a New Supabase Project

1. Go to **supabase.com** → Sign in
2. Click **New Project**
3. Choose your organization
4. Project name: `ama-gi-recovery` (temporary)
5. Database password: Create a strong new password, **save it immediately**
6. Region: Southeast Asia (Singapore) for best Bangladesh performance
7. Wait for the project to provision (~2 minutes)

---

## Step 3 — Get New Database Connection String

1. Go to: Supabase Dashboard → Your new project → **Settings** → **Database**
2. Copy the **Connection string** → **URI** format
3. It looks like: `postgresql://postgres:PASSWORD@db.NEWREF.supabase.co:5432/postgres`

---

## Step 4 — Restore Database Schema

```bash
# Install PostgreSQL client tools if needed:
# Ubuntu: sudo apt-get install postgresql-client
# macOS:  brew install postgresql

# Set your new database URL
NEW_DB_URL="postgresql://postgres:YOUR-NEW-PASSWORD@db.YOUR-NEW-REF.supabase.co:5432/postgres"

# Step 4a: Restore schema (creates all tables, views, functions, triggers, RLS)
psql "$NEW_DB_URL" -f 01_Database/schema.sql

# Step 4b: Restore all business data
psql "$NEW_DB_URL" -f 01_Database/data.sql

# --- OR use the combined dump (simpler) ---
psql "$NEW_DB_URL" -f 01_Database/full_dump.sql

# Verify: count transactions
psql "$NEW_DB_URL" -c "SELECT count(*) FROM transactions;"
```

Expected: should match `record_counts.json` → `transactions` count.

---

## Step 5 — Restore Storage Files

```bash
# Install Supabase CLI
npm install -g supabase

# Login to Supabase
supabase login

# Link to new project (get project ref from Dashboard URL)
supabase link --project-ref YOUR-NEW-REF

# For each storage bucket directory found in 02_Storage/:
# Create the bucket first (if not created by schema restore)
supabase storage create-bucket receipts --public=false
supabase storage create-bucket evidence --public=false
# ... etc.

# Upload files back
# Note: file naming convention in backup uses __ as path separator
# Rename files back to original paths before uploading, or upload manually

# Alternatively, upload via Supabase Dashboard → Storage
```

---

## Step 6 — Recover Application Source

```bash
# Option A: Get the exact app version from Git
# The backup records the git commit in coverage_manifest.json
GIT_COMMIT=$(cat 04_Recovery/coverage_manifest.json | python3 -c "import sys,json; print(json.load(sys.stdin)['git_commit'])")

git clone https://github.com/auesstha/GI-hot-Dip.git ama-gi-recovered
cd ama-gi-recovered
git checkout $GIT_COMMIT

# Option B: Use latest main
git clone https://github.com/auesstha/GI-hot-Dip.git ama-gi-recovered
cd ama-gi-recovered
```

---

## Step 7 — Configure New Credentials

```bash
# In the recovered application directory:
cp .env.example .env.local

# Edit .env.local with new Supabase credentials:
# VITE_SUPABASE_URL=https://YOUR-NEW-REF.supabase.co
# VITE_SUPABASE_PUBLISHABLE_KEY=eyJ... (from new project Settings → API → anon key)
```

---

## Step 8 — Deploy the Application

```bash
# Install dependencies
npm install

# Build and deploy to Cloudflare
npm run deploy

# This will give you a new Cloudflare URL
# Or use: npm run preview to test locally first
```

---

## Step 9 — Set Super Admin Access

After restore, the original Super Admin email `au.esstha@gmail.com` should exist in the `profiles` table (restored from backup). However, the Supabase Auth user needs to be recreated:

1. Go to: Supabase Dashboard → new project → **Authentication** → **Users**
2. Click **Add user** → **Create new user**
3. Email: `au.esstha@gmail.com`
4. Password: Create a new strong password
5. Mark as confirmed
6. The user UUID may differ — update `profiles` table:

```sql
-- In Supabase SQL editor:
-- Find the new auth user ID
SELECT id FROM auth.users WHERE email = 'au.esstha@gmail.com';

-- Update profiles table if the UUID changed
UPDATE profiles SET id = '<new-auth-uuid>'
WHERE email = 'au.esstha@gmail.com';
```

---

## Step 10 — Verify Recovery

```bash
# Compare key counts with backup reconciliation snapshot
psql "$NEW_DB_URL" << 'SQL'
SELECT
  (SELECT count(*) FROM transactions WHERE is_deleted = false) as active_transactions,
  (SELECT count(*) FROM transactions WHERE is_deleted = true)  as deleted_transactions,
  (SELECT count(*) FROM parties WHERE type = 'supplier')       as suppliers,
  (SELECT count(*) FROM parties WHERE type = 'customer')       as customers,
  (SELECT count(*) FROM production_log)                        as production_entries,
  (SELECT count(*) FROM workers)                               as workers;
SQL
```

Compare these numbers to `04_Recovery/reconciliation.json`.

**If numbers match** → Recovery is complete.
**If numbers don't match** → Check error messages from schema/data restore and re-run failed steps.

---

## Step 11 — Rotate All Credentials

After a security incident (hacking), rotate ALL credentials:

```bash
# 1. Supabase: Rotate database password
# Dashboard → Settings → Database → Reset database password

# 2. Supabase: Rotate service role key  
# Dashboard → Settings → API → Reset keys

# 3. GitHub: Rotate PAT
# GitHub → Settings → Developer settings → Personal access tokens → Revoke and recreate

# 4. Google Drive: Revoke service account key
# Google Cloud Console → IAM → Service Accounts → Manage keys → Delete old key

# 5. Update all GitHub Secrets with new credentials

# 6. Update .env.local with new credentials and redeploy
```

---

## Step 12 — Revoke Old Sessions

After recovery, force all users to re-login:

```sql
-- In Supabase SQL editor (new project):
-- Supabase automatically issues new JWTs with new JWT secret
-- All old tokens are invalid in a new project

-- If recovering same project (not a new one):
-- Go to Auth → Settings → JWT Secret → Rotate JWT secret
-- This invalidates all existing sessions
```

---

## Checklist

- [ ] Archive decrypted successfully
- [ ] Schema restored (no errors)
- [ ] Data restored (no errors)
- [ ] Transaction count matches reconciliation.json
- [ ] Party count matches
- [ ] Production count matches
- [ ] Storage files uploaded
- [ ] Application deployed
- [ ] Super Admin can login
- [ ] Dashboard loads correctly
- [ ] Cash position matches reconciliation
- [ ] All credentials rotated (if security incident)
- [ ] New daily backups configured

---

## Common Errors

### "FATAL: role does not exist"
```bash
# pg_dump uses --no-owner, so this is normal. Add --role flag:
psql "$NEW_DB_URL" -f schema.sql --no-owner
```

### "ERROR: schema public already exists"
```bash
# Safe to ignore — the schema already exists in the new project
psql "$NEW_DB_URL" -f schema.sql 2>&1 | grep -v "already exists"
```

### "ERROR: relation already exists"
```bash
# Apply schema migrations in order instead of restoring schema.sql:
for f in 03_Application/migrations/*.sql; do
  echo "Applying $f..."
  psql "$NEW_DB_URL" -f "$f" 2>&1 | tail -1
done
```

### Storage files not uploading
Use the Supabase Dashboard → Storage → Manual upload for critical files.
Check 04_Recovery/coverage_manifest.json for the full file list.

---

## Getting Help

- Supabase documentation: https://supabase.com/docs
- Supabase CLI reference: https://supabase.com/docs/reference/cli
- GitHub Actions documentation: https://docs.github.com/actions
- Contact: au.esstha@gmail.com
