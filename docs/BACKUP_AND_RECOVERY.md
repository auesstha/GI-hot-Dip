# AMA Metal ERP — Backup & Recovery System

## Overview

AMA Metal ERP runs a **complete automated full backup every day at midnight Bangladesh time (12:00 AM, Asia/Dhaka = 18:00 UTC)** using GitHub Actions. The backup runs on GitHub's servers — no local computer or user session is required.

---

## Architecture

```
GitHub Actions (cron: 0 18 * * *)
        │
        ├── pg_dump ──────────────────► 01_Database/schema.sql + data.sql + full_dump.sql
        ├── Supabase Storage API ─────► 02_Storage/<bucket>/<files>
        ├── Application files ────────► 03_Application/migrations, functions, config
        ├── Coverage manifest ────────► 04_Recovery/coverage_manifest.json
        │
        ├── Encrypt (7z AES-256) ─────► AMA_METAL_FULL_BACKUP_YYYY-MM-DD_HH-mm.amabackup
        │
        ├── Upload ───────────────────► GitHub Actions Artifact (30-day retention)
        ├── Upload ───────────────────► Google Drive (long-term retention)
        └── Update ───────────────────► Supabase backup_log table
```

---

## Daily Backup Contents

| Component | Contents | Method |
|-----------|----------|--------|
| Database Schema | All tables, views, functions, triggers, RLS policies, indexes, constraints, types | `pg_dump --schema-only` |
| Database Data | All rows in all tables — including soft-deleted, archived, and audit records | `pg_dump --data-only` |
| Combined SQL | Single file for quick restore | `pg_dump` |
| Storage Files | All bucket objects: photos, receipts, invoices, PDFs | Supabase Storage API |
| Migrations | All 038+ SQL migration files | File copy |
| Edge Functions | Supabase Edge Function source code | File copy |
| Coverage Manifest | Table list with row counts, bucket inventory, checksums | Generated |
| Reconciliation | Cash position, transaction totals, party counts | Supabase API |

---

## GitHub Actions Setup (One-Time)

### 1. Required Secrets

Go to: **GitHub → Your Repository → Settings → Secrets and variables → Actions**

Add these secrets:

| Secret Name | Where to Find | Required |
|-------------|--------------|----------|
| `SUPABASE_DB_URL` | Supabase Dashboard → Project Settings → Database → Connection string (URI format) | ✅ Required |
| `SUPABASE_URL` | Supabase Dashboard → Project Settings → API → Project URL | ✅ Required |
| `SUPABASE_SERVICE_KEY` | Supabase Dashboard → Project Settings → API → `service_role` key | ✅ Required |
| `BACKUP_ENCRYPTION_KEY` | A strong passphrase you choose (save it in a password manager) | ✅ Required |
| `GITHUB_TOKEN` | GitHub PAT with `workflow` scope (for manual trigger from UI) | Recommended |
| `GDRIVE_CREDENTIALS` | Google service account JSON, base64-encoded | Optional |
| `GDRIVE_BACKUP_FOLDER_ID` | Google Drive folder ID for backup storage | Optional |

### 2. Get Supabase DB URL

```
Format: postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres

Steps:
1. Go to Supabase Dashboard → Your Project → Settings → Database
2. Copy "Connection string" → "URI" format
3. Replace [YOUR-PASSWORD] with your database password
```

### 3. Set Encryption Key

Create a strong passphrase (minimum 20 characters). Example:
```
AmaMetalGI-2024-FactoryBackup!
```
Save this in a password manager. You need it to open backup archives.

### 4. Google Drive Setup (Optional but Recommended)

```
1. Go to Google Cloud Console → IAM & Admin → Service Accounts
2. Create a service account: ama-metal-backup@your-project.iam.gserviceaccount.com
3. Create a JSON key → Download it
4. Base64 encode it: base64 -w 0 service-account.json
5. Add as GDRIVE_CREDENTIALS secret

6. Create a Google Drive folder for backups
7. Share it with the service account email (Editor access)
8. Copy the folder ID from the URL and add as GDRIVE_BACKUP_FOLDER_ID
```

### 5. GitHub PAT (for UI-triggered backups)

```
1. GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens
2. Create token for repository auesstha/GI-hot-Dip
3. Permissions: Actions → Read and Write (workflow)
4. Add token as GITHUB_TOKEN secret in repository secrets
```

---

## Running a Manual Backup

### From the ERP UI
1. Login as Super Admin
2. Go to: **More → Backup Center** (`/admin/backup-center`)
3. Click: **এখনই ব্যাকআপ শুরু করুন**
4. Watch status in Backup History tab

### From GitHub
1. Go to: GitHub → Actions → "AMA Metal ERP — Daily Full Backup"
2. Click: "Run workflow" → Select `main` branch → Run

### From Command Line (Local)
```bash
# Set environment variables first
export SUPABASE_DB_URL="postgresql://postgres:PASSWORD@db.REF.supabase.co:5432/postgres"
export SUPABASE_URL="https://REF.supabase.co"
export SUPABASE_SERVICE_KEY="eyJ..."
export BACKUP_ENCRYPTION_KEY="your-passphrase"

# Run backup
node scripts/backup.js
```

---

## Backup Retention Policy

| Type | Retention |
|------|-----------|
| GitHub Actions artifacts (daily) | 30 days |
| Google Drive (all backups) | Long-term / configurable |
| Pre-deployment backups | 90 days minimum |
| Pre-migration backups | 90 days minimum |
| Protected manual backups | Never auto-deleted |

---

## Backup Destinations

1. **GitHub Actions Artifacts** — Automatically retained for 30 days. Access via GitHub Actions UI.
2. **Google Drive** — Persistent cloud storage. Private folder with service account access.
3. **Manual Download** — Super Admin can download the full backup from the ERP Backup Center UI.

---

## Verifying a Backup

After each backup, the system creates `04_Recovery/coverage_manifest.json` with:
- List of all tables and their row counts
- Storage bucket inventory
- SHA-256 checksum of the archive
- Reconciliation snapshot (cash balances, transaction counts)

To verify a backup is complete:
```bash
# Check the manifest
cat 04_Recovery/coverage_manifest.json | python3 -m json.tool

# Verify archive checksum
sha256sum AMA_METAL_FULL_BACKUP_*.amabackup
```

---

## What Is NOT Backed Up

| Component | Reason | Recovery Method |
|-----------|--------|----------------|
| Active Supabase auth sessions | Security — compromised sessions should never be restored | Users re-login after recovery |
| Supabase infrastructure config | Supabase-managed, cannot pg_dump | Manually recreate project settings |
| PITR (Point-in-Time Recovery) | Not available on Supabase Free plan | Upgrade to Pro plan for PITR |

---

## Recovery Time Estimates

| Scenario | Estimated Recovery Time |
|----------|------------------------|
| Restore database to new Supabase project | 15–30 minutes |
| Restore storage files | 5–20 minutes (depends on file count) |
| Deploy application | 5–10 minutes |
| Full system recovery | 30–60 minutes total |

---

## Monitoring

- **UI**: Super Admin → Backup Center → Status tab shows last backup status
- **GitHub**: Actions tab shows each workflow run with logs
- **Database**: `backup_log` table stores all backup history with status and coverage data

---

## বাংলায় সংক্ষিপ্ত নির্দেশনা (Bengali Summary)

### প্রতিদিনের ব্যাকআপ
প্রতিদিন রাত ১২টায় (ঢাকা সময়) GitHub-এ স্বয়ংক্রিয়ভাবে সম্পূর্ণ ব্যাকআপ নেওয়া হয়।

### ব্যাকআপ অবস্থা দেখতে
ERP → আরও → Backup Center → অবস্থা ট্যাব

### ম্যানুয়াল ব্যাকআপ নিতে
ERP → আরও → Backup Center → "এখনই ব্যাকআপ শুরু করুন"

### ব্যাকআপ ডাউনলোড করতে
GitHub → Actions → সর্বশেষ সফল ব্যাকআপ → Artifacts → ডাউনলোড করুন

### পাসওয়ার্ড মনে রাখুন
BACKUP_ENCRYPTION_KEY ছাড়া ব্যাকআপ ফাইল খোলা যাবে না।
এটি নিরাপদ স্থানে সংরক্ষণ করুন।
