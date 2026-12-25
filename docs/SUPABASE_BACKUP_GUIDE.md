# Supabase Backup Guide — AMA Metal ERP

## Supabase Plan & Native Backup Capabilities

| Feature | Free Plan | Pro Plan ($25/month) |
|---------|-----------|---------------------|
| Native daily backups | ❌ No | ✅ Yes (7-day retention) |
| Point-in-Time Recovery | ❌ No | ✅ Yes (Pro+) |
| Downloadable backup files | ❌ No | ✅ Yes |
| Physical backup restore | ❌ No | ✅ Yes |
| Logical pg_dump | ✅ Yes (via direct connection) | ✅ Yes |

**AMA Metal is currently on the Free plan.** Native Supabase backups are therefore unavailable.

The independent daily backup via GitHub Actions (described below) is the **primary backup system** for AMA Metal ERP.

---

## Independent Backup System (Primary)

AMA Metal uses **GitHub Actions** as the daily backup scheduler. This is:
- Free (GitHub Actions free tier: 2000 minutes/month)
- Reliable (GitHub's infrastructure, not dependent on your computer)
- Automatic (runs at 18:00 UTC = midnight Dhaka time, every day)
- Complete (database schema + data + storage files + application source)

### How the Backup Runs

1. **GitHub Actions cron** triggers at 18:00 UTC (midnight Dhaka)
2. **backup.js script** runs in a GitHub-hosted Ubuntu runner
3. **pg_dump** connects to Supabase's PostgreSQL database
4. **Supabase Storage API** downloads all uploaded files
5. **7-zip** packages and encrypts everything
6. **Artifact upload** stores archive in GitHub for 30 days
7. **Google Drive upload** stores a copy permanently
8. **backup_log** table records the status

### Limitations Compared to Pro Plan

- No PITR (Point-in-Time Recovery) — maximum data loss is ~24 hours
- No physical backup format — logical pg_dump only
- No Supabase-managed restore button — must follow manual steps
- Storage files must be re-uploaded individually (not restored in one click)

---

## How to Take a Manual Supabase Backup

### Method 1: ERP Backup Center (Easiest)

1. Login to ERP as Super Admin
2. Go to **More → Backup Center**
3. Click **এখনই ব্যাকআপ শুরু করুন**
4. Wait for GitHub Actions to complete (5–15 minutes)
5. Download from GitHub Actions → Artifacts

### Method 2: GitHub Actions (Direct)

1. Go to: `https://github.com/auesstha/GI-hot-Dip/actions`
2. Click: **AMA Metal ERP — Daily Full Backup**
3. Click: **Run workflow** → **Run workflow** (green button)
4. Wait for completion
5. Download artifact from the completed run

### Method 3: Local pg_dump (Advanced)

```bash
# Prerequisites: PostgreSQL client installed

# Get your DB URL from Supabase Dashboard → Settings → Database → Connection string
DB_URL="postgresql://postgres:YOUR-PASSWORD@db.YOUR-REF.supabase.co:5432/postgres"

# Full logical backup
pg_dump "$DB_URL" \
  --no-owner --no-acl \
  --schema=public \
  --file="ama_backup_$(date +%Y%m%d).sql"

# Check the output
wc -l ama_backup_*.sql
```

### Method 4: ERP Manual Excel Export

For a human-readable backup (not for database restore):
1. ERP → More → Backup Center → Raw Export tab
2. Click: **সম্পূর্ণ ব্যাকআপ ডাউনলোড** (Excel format)

---

## Downloading a Complete Backup

### From GitHub Actions Artifacts

1. Go to: `https://github.com/auesstha/GI-hot-Dip/actions`
2. Click on a successful backup run
3. Scroll down to **Artifacts**
4. Download: `ama-metal-backup-YYYY-MM-DD.zip`
5. The `.zip` contains the encrypted `.amabackup` file
6. Decrypt with 7-zip and your `BACKUP_ENCRYPTION_KEY`

### From Google Drive

1. Open the shared Google Drive backup folder
2. Find the backup file: `AMA_METAL_FULL_BACKUP_*.amabackup`
3. Download to your computer
4. Decrypt with 7-zip

---

## Storing an Offline Backup

**Recommended monthly procedure:**

1. Download the latest complete backup from GitHub/Google Drive
2. Copy to a USB drive or external hard disk
3. Store the USB in a secure location separate from the factory
4. Keep at least 3 offline copies (at different locations)
5. Record the encryption key separately from the backup files

**What to label your offline backup USB:**
```
AMA Metal ERP Backup
Date: YYYY-MM-DD
Encryption: 7-zip AES-256
Key location: [your password manager name]
```

---

## Restoring into a New Supabase Project

See: `docs/EMERGENCY_RESTORE_GUIDE.md` for the full step-by-step procedure.

Quick summary:
```bash
# 1. Create new Supabase project at supabase.com
# 2. Get new connection URL from Project Settings → Database
# 3. Decrypt backup archive
# 4. Restore:
psql "NEW_DB_URL" -f 01_Database/full_dump.sql
# 5. Upload storage files via Supabase Dashboard
# 6. Update .env.local with new credentials
# 7. npm run deploy
```

---

## Verifying Backup Integrity

After each backup run, verify it was complete:

```bash
# 1. Check backup_log in Supabase Dashboard → Table Editor → backup_log
#    Look for: status = 'complete'

# 2. Check coverage manifest
# Open: 04_Recovery/coverage_manifest.json
# Verify: status = "complete", errors = []

# 3. Test archive can be opened
7z t AMA_METAL_FULL_BACKUP_*.amabackup -p"YOUR-KEY"

# 4. Verify record counts
# Compare 04_Recovery/record_counts.json with current database
```

---

## Verifying Accounting Totals After Restore

```sql
-- Run in Supabase SQL Editor after restore
-- Compare with 04_Recovery/reconciliation.json

SELECT
  'active_transactions'    as metric,
  count(*)::text           as value
FROM transactions
WHERE is_deleted = false

UNION ALL

SELECT 'cash_position', sum(balance)::text
FROM v_cash_position

UNION ALL

SELECT 'total_suppliers', count(*)::text
FROM parties WHERE type = 'supplier'

UNION ALL

SELECT 'total_customers', count(*)::text
FROM parties WHERE type = 'customer';
```

---

## Recovering Documents (Storage Files)

After a restore, re-upload storage files:

```bash
# Method 1: Supabase CLI (batch)
supabase link --project-ref YOUR-NEW-REF

# For each bucket in 02_Storage/:
supabase storage cp --recursive "02_Storage/receipts/" "ss://receipts/"
supabase storage cp --recursive "02_Storage/evidence/" "ss://evidence/"

# Method 2: Supabase Dashboard (manual)
# Go to Storage → Select bucket → Upload files
```

---

## Rotating Credentials After a Security Incident

If the ERP was hacked or credentials were compromised:

```
1. IMMEDIATELY: Supabase Dashboard → Settings → Database → Reset database password
2. IMMEDIATELY: Supabase Dashboard → Settings → API → Rotate JWT secret (logs out all users)
3. IMMEDIATELY: Supabase Dashboard → Settings → API → Rotate service role key
4. GitHub: Revoke the GITHUB_TOKEN PAT and create a new one
5. Google Drive: Revoke service account key and create new one
6. Update ALL GitHub Secrets with new credentials
7. Update .env.local in Cloudflare with new VITE_SUPABASE_PUBLISHABLE_KEY
8. Redeploy: npm run deploy
9. Verify all backups still work with new credentials
```

---

## Daily Backup Status Check (Business Owner)

**Simple daily check (1 minute):**

1. Open ERP on your phone
2. Tap: More → Backup Center
3. Check the **অবস্থা** (Status) tab
4. It should show: **✓ সম্পন্ন** with today's or yesterday's date

**If it shows ✗ ব্যর্থ (Failed):**
1. Go to GitHub → Actions → Find the failed run
2. Check the error log
3. Contact: au.esstha@gmail.com

---

## Upgrade to Supabase Pro (Future Recommendation)

If the business grows and data becomes critical, consider upgrading:

**Supabase Pro benefits for backup:**
- Native daily backups with 7-day retention
- Point-in-Time Recovery (reduces max data loss from 24h to minutes)
- Downloadable backups from Dashboard
- Supabase-managed restore

**Cost:** $25/month

**How to upgrade:** Supabase Dashboard → Organization → Billing → Upgrade

The independent GitHub Actions backup should still be maintained even after upgrading, as it provides additional protection and application-level recovery capability.

---

## ব্যাকআপ সংক্রান্ত গুরুত্বপূর্ণ তথ্য (Bengali)

### প্রতিদিন স্বয়ংক্রিয় ব্যাকআপ
✅ প্রতি রাত ১২টায় সম্পূর্ণ ব্যাকআপ নেওয়া হয়
✅ GitHub-এ ৩০ দিন সংরক্ষিত থাকে
✅ Google Drive-এ দীর্ঘমেয়াদী সংরক্ষণ
✅ AES-256 এনক্রিপশনে সুরক্ষিত

### সর্বোচ্চ ডেটা ক্ষতির আশঙ্কা
⚠ বিনামূল্যে Supabase-এ PITR নেই
⚠ সর্বোচ্চ ২৪ ঘণ্টার ডেটা হারাতে পারেন (শেষ ব্যাকআপের পর থেকে)
⚠ গুরুত্বপূর্ণ কাজের আগে ম্যানুয়াল ব্যাকআপ নিন

### এনক্রিপশন পাসওয়ার্ড
🔑 BACKUP_ENCRYPTION_KEY ছাড়া ব্যাকআপ ফাইল খোলা যাবে না
🔑 এই পাসওয়ার্ড নিরাপদ স্থানে সংরক্ষণ করুন
🔑 শুধু আপনি এবং বিশ্বস্ত ব্যক্তি জানবেন
