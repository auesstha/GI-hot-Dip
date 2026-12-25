#!/usr/bin/env node
/**
 * AMA Metal ERP — Full System Backup Script
 *
 * Runs in GitHub Actions (server-side, scheduled daily at 18:00 UTC = 00:00 Dhaka).
 * Also runnable locally: node scripts/backup.js
 *
 * What this script backs up:
 *   01_Database/   — pg_dump schema + data SQL files (all public schema objects)
 *   02_Storage/    — All Supabase Storage bucket objects (actual files)
 *   03_Application/ — package.json, lock file, migration files, config
 *   04_Recovery/   — coverage manifest, record counts, reconciliation snapshot
 *
 * Outputs:
 *   - Encrypted .7z archive: AMA_METAL_FULL_BACKUP_YYYY-MM-DD_HH-mm.amabackup
 *   - Unencrypted SQL dump for quick restore reference
 *   - Sets GitHub Actions outputs: archive_path, sql_path, backup_date, etc.
 *   - Uploads archive to Google Drive (if credentials provided)
 *   - Updates backup_log in Supabase
 *
 * Required environment variables (GitHub Secrets):
 *   SUPABASE_DB_URL         — postgresql://postgres:PASSWORD@db.REF.supabase.co:5432/postgres
 *   SUPABASE_URL            — https://REF.supabase.co
 *   SUPABASE_SERVICE_KEY    — service_role JWT
 *   BACKUP_ENCRYPTION_KEY   — passphrase for 7-zip AES-256 encryption
 *
 * Optional:
 *   GDRIVE_CREDENTIALS      — Google service account JSON (base64 encoded)
 *   GDRIVE_BACKUP_FOLDER_ID — Google Drive folder ID for uploads
 *   BACKUP_LOG_ID           — UUID of the backup_log row to update
 */

import { execSync, spawnSync } from 'node:child_process'
import { createHash }          from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync, readFileSync,
         readdirSync, statSync, unlinkSync }  from 'node:fs'
import { join, basename }      from 'node:path'
import { createClient }        from '@supabase/supabase-js'

// ── Config ────────────────────────────────────────────────────────────────────

const NOW       = new Date()
const DHAKA_STR = NOW.toLocaleString('sv-SE', { timeZone: 'Asia/Dhaka' }).replace(' ', 'T').replace(/:/g, '-').slice(0, 16)
const DATE_STR  = NOW.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
const FILENAME  = `AMA_METAL_FULL_BACKUP_${DHAKA_STR}.amabackup`
const WORK_DIR  = `/tmp/ama_backup_${Date.now()}`
const ARCHIVE   = `${WORK_DIR}/../${FILENAME}`

const SUPABASE_DB_URL       = process.env.SUPABASE_DB_URL       || ''
const SUPABASE_URL          = process.env.SUPABASE_URL          || ''
const SUPABASE_SERVICE_KEY  = process.env.SUPABASE_SERVICE_KEY  || ''
const BACKUP_ENCRYPTION_KEY = process.env.BACKUP_ENCRYPTION_KEY || ''
const BACKUP_LOG_ID         = process.env.BACKUP_LOG_ID         || ''
const APP_VERSION           = process.env.APP_VERSION           || 'unknown'
const GIT_COMMIT            = process.env.GIT_COMMIT            || 'unknown'
const TRIGGER_TYPE          = process.env.TRIGGER_TYPE          || 'manual'

// All known business tables (auto-discovery supplements this list)
const KNOWN_TABLES = [
  'profiles','permissions','audit_log','parties','products','materials',
  'expense_items','payment_accounts','cost_centers','transactions',
  'production_log','bhatti_log','workers','salary_history',
  'attendance_weekly','attendance_monthly','outside_labour_bills',
  'trips','bhatti_fire_log','loans','assets','books_closed',
  'physical_stock_counts','backup_log','backup_settings',
  'task_definitions','task_assignments','consumption_standards',
  'evidence_files','market_orders','txn_approvals','txn_status',
]

// GitHub Actions output helper
function setOutput(name, value) {
  const str = String(value ?? '')
  if (process.env.GITHUB_OUTPUT) {
    const fs = await import('node:fs')
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${str}\n`)
  }
  console.log(`  ⟹ ${name}: ${str}`)
}

// SHA-256 of a file
function sha256File(path) {
  const hash = createHash('sha256')
  hash.update(readFileSync(path))
  return hash.digest('hex')
}

// Run shell command, return stdout
function run(cmd, opts = {}) {
  const result = spawnSync('bash', ['-c', cmd], {
    encoding: 'utf8',
    env: { ...process.env, PGPASSWORD: extractPgPassword(SUPABASE_DB_URL) },
    maxBuffer: 100 * 1024 * 1024,
    ...opts,
  })
  if (result.status !== 0) {
    throw new Error(`Command failed: ${cmd}\n${result.stderr}`)
  }
  return result.stdout?.trim() || ''
}

function extractPgPassword(url) {
  try {
    return new URL(url).password || ''
  } catch { return '' }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log('\n╔══════════════════════════════════════════════════════╗')
  console.log('║   AMA METAL ERP — FULL SYSTEM BACKUP                ║')
  console.log('╚══════════════════════════════════════════════════════╝')
  console.log(`  Date (Dhaka): ${DHAKA_STR}`)
  console.log(`  Archive:      ${FILENAME}`)
  console.log(`  Trigger:      ${TRIGGER_TYPE}`)
  console.log(`  App version:  ${APP_VERSION}`)
  console.log(`  Git commit:   ${GIT_COMMIT}`)
  console.log()

  // Validate prerequisites
  if (!SUPABASE_DB_URL)      throw new Error('SUPABASE_DB_URL is required')
  if (!SUPABASE_URL)         throw new Error('SUPABASE_URL is required')
  if (!SUPABASE_SERVICE_KEY) throw new Error('SUPABASE_SERVICE_KEY is required')
  if (!BACKUP_ENCRYPTION_KEY) {
    console.warn('⚠  BACKUP_ENCRYPTION_KEY not set — archive will NOT be encrypted')
  }

  // Create Supabase client (service role)
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
    auth: { persistSession: false }
  })

  // Create working directory structure
  const dirs = {
    root:    WORK_DIR,
    db:      `${WORK_DIR}/01_Database`,
    storage: `${WORK_DIR}/02_Storage`,
    app:     `${WORK_DIR}/03_Application`,
    recovery:`${WORK_DIR}/04_Recovery`,
  }
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true })

  const errors   = []
  const warnings = []
  const manifest = {
    generated_at:   NOW.toISOString(),
    dhaka_time:     DHAKA_STR,
    app_version:    APP_VERSION,
    git_commit:     GIT_COMMIT,
    trigger_type:   TRIGGER_TYPE,
    supabase_url:   SUPABASE_URL,
    tables:         [],
    buckets:        [],
    missing:        [],
  }

  // ── 1. Database dump ────────────────────────────────────────────────────────
  console.log('\n── 1. Database backup ─────────────────────────────────')

  // 1a. Schema dump (DDL only: tables, views, functions, triggers, RLS, types)
  const schemaFile = `${dirs.db}/schema.sql`
  try {
    run(`pg_dump "${SUPABASE_DB_URL}" \
      --no-owner --no-acl \
      --schema=public \
      --schema-only \
      --file="${schemaFile}"`)
    console.log('  ✓ Schema dumped:', schemaFile)
  } catch (e) {
    errors.push(`Schema dump failed: ${e.message}`)
    console.error('  ✗ Schema dump failed:', e.message)
  }

  // 1b. Data dump (INSERT statements, all public tables including soft-deleted rows)
  const dataFile = `${dirs.db}/data.sql`
  try {
    run(`pg_dump "${SUPABASE_DB_URL}" \
      --no-owner --no-acl \
      --schema=public \
      --data-only \
      --column-inserts \
      --file="${dataFile}"`)
    console.log('  ✓ Data dumped:', dataFile)
  } catch (e) {
    errors.push(`Data dump failed: ${e.message}`)
    console.error('  ✗ Data dump failed:', e.message)
  }

  // 1c. Full dump (combined, most portable)
  const fullDumpFile = `${dirs.db}/full_dump.sql`
  try {
    run(`pg_dump "${SUPABASE_DB_URL}" \
      --no-owner --no-acl \
      --schema=public \
      --file="${fullDumpFile}"`)
    console.log('  ✓ Full dump created:', fullDumpFile)
    // Set output for GitHub Actions artifact
    if (process.env.GITHUB_OUTPUT) {
      const { appendFileSync } = await import('node:fs')
      appendFileSync(process.env.GITHUB_OUTPUT, `sql_path=${fullDumpFile}\n`)
    }
  } catch (e) {
    errors.push(`Full dump failed: ${e.message}`)
    console.error('  ✗ Full dump failed:', e.message)
  }

  // 1d. Discover and count all tables via information_schema
  console.log('\n  Discovering tables...')
  const recordCounts = {}
  let totalRecords = 0
  try {
    const { data: tableList } = await supabase
      .from('information_schema.tables')
      .select('table_name')
      .eq('table_schema', 'public')
      .eq('table_type', 'BASE TABLE')

    // Also query pg_tables via RPC if the above fails (RLS might block it)
    const tables = tableList?.map(r => r.table_name) || KNOWN_TABLES

    for (const tbl of tables) {
      try {
        const { count } = await supabase.from(tbl).select('*', { count: 'exact', head: true })
        recordCounts[tbl] = count ?? 0
        totalRecords += count ?? 0
        manifest.tables.push({ name: tbl, rows: count ?? 0 })
        console.log(`  ✓ ${tbl}: ${count ?? 0} rows`)
      } catch {
        recordCounts[tbl] = -1
        warnings.push(`Could not count rows in ${tbl}`)
      }
    }
  } catch (e) {
    warnings.push(`Table discovery: ${e.message}`)
    // Fall back to known tables
    for (const tbl of KNOWN_TABLES) {
      try {
        const { count } = await supabase.from(tbl).select('*', { count: 'exact', head: true })
        recordCounts[tbl] = count ?? 0
        totalRecords += count ?? 0
        manifest.tables.push({ name: tbl, rows: count ?? 0 })
      } catch { recordCounts[tbl] = -1 }
    }
  }

  // ── 2. Supabase Storage backup ──────────────────────────────────────────────
  console.log('\n── 2. Storage backup ──────────────────────────────────')
  let storageObjectCount = 0
  let storageSizeBytes = 0

  try {
    const { data: buckets, error: bucketsErr } = await supabase.storage.listBuckets()
    if (bucketsErr) throw bucketsErr

    for (const bucket of (buckets || [])) {
      console.log(`  Bucket: ${bucket.name}`)
      const bucketDir = `${dirs.storage}/${bucket.name}`
      mkdirSync(bucketDir, { recursive: true })

      let bucketObjects = 0
      let bucketSize = 0

      // List all objects in bucket (recursive via path prefixes)
      const allObjects = []
      const listFolder = async (prefix = '') => {
        const { data: items } = await supabase.storage.from(bucket.name).list(prefix, {
          limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' }
        })
        for (const item of (items || [])) {
          if (item.id === null) {
            // folder
            await listFolder(prefix ? `${prefix}/${item.name}` : item.name)
          } else {
            allObjects.push({ path: prefix ? `${prefix}/${item.name}` : item.name, ...item })
          }
        }
      }
      await listFolder()

      for (const obj of allObjects) {
        try {
          const { data: fileData } = await supabase.storage.from(bucket.name).download(obj.path)
          if (!fileData) { warnings.push(`Storage: empty file ${bucket.name}/${obj.path}`); continue }

          const localPath = `${bucketDir}/${obj.path.replace(/\//g, '__')}`
          const arrayBuf = await fileData.arrayBuffer()
          writeFileSync(localPath, Buffer.from(arrayBuf))

          const size = statSync(localPath).size
          bucketObjects++
          bucketSize += size
          storageObjectCount++
          storageSizeBytes += size
        } catch (e) {
          warnings.push(`Storage download failed: ${bucket.name}/${obj.path}: ${e.message}`)
        }
      }

      manifest.buckets.push({
        name: bucket.name,
        objects: bucketObjects,
        size_bytes: bucketSize,
        public: bucket.public,
      })
      console.log(`  ✓ ${bucket.name}: ${bucketObjects} objects, ${(bucketSize/1024/1024).toFixed(1)} MB`)
    }
  } catch (e) {
    errors.push(`Storage backup failed: ${e.message}`)
    console.error('  ✗ Storage backup failed:', e.message)
  }

  // ── 3. Application backup ───────────────────────────────────────────────────
  console.log('\n── 3. Application backup ──────────────────────────────')
  try {
    // Copy key application files
    const appFiles = [
      'package.json', 'package-lock.json', 'vite.config.ts',
      'tsconfig.json', 'tailwind.config.ts', 'wrangler.jsonc',
      '.env.example', 'CLAUDE.md',
    ]
    for (const f of appFiles) {
      if (existsSync(f)) {
        writeFileSync(`${dirs.app}/${f}`, readFileSync(f))
        console.log(`  ✓ ${f}`)
      }
    }

    // Copy all migration files
    const migrDir = `${dirs.app}/migrations`
    mkdirSync(migrDir)
    if (existsSync('supabase/migrations')) {
      for (const mf of readdirSync('supabase/migrations')) {
        writeFileSync(`${migrDir}/${mf}`, readFileSync(`supabase/migrations/${mf}`))
      }
      console.log(`  ✓ ${readdirSync('supabase/migrations').length} migration files`)
    }

    // Copy Edge Functions
    const fnDir = `${dirs.app}/functions`
    mkdirSync(fnDir)
    if (existsSync('supabase/functions')) {
      run(`cp -r supabase/functions/. "${fnDir}/"`)
      console.log('  ✓ Edge Functions')
    }

    // Copy backup scripts themselves
    if (existsSync('scripts')) {
      run(`cp -r scripts/. "${dirs.app}/scripts/"`)
      mkdirSync(`${dirs.app}/scripts`, { recursive: true })
    }
  } catch (e) {
    errors.push(`Application backup failed: ${e.message}`)
    console.error('  ✗ Application backup failed:', e.message)
  }

  // ── 4. Recovery files ───────────────────────────────────────────────────────
  console.log('\n── 4. Recovery metadata ───────────────────────────────')

  // Reconciliation snapshot: key accounting totals
  const reconciliation = {}
  try {
    // Cash position
    const { data: cashPos } = await supabase.from('v_cash_position').select('*')
    reconciliation.cash_position = cashPos

    // Total transactions (not deleted)
    const { count: txnCount } = await supabase.from('transactions')
      .select('*', { count: 'exact', head: true }).eq('is_deleted', false)
    reconciliation.active_transactions = txnCount

    // Soft-deleted (preserved in backup)
    const { count: delCount } = await supabase.from('transactions')
      .select('*', { count: 'exact', head: true }).eq('is_deleted', true)
    reconciliation.soft_deleted_transactions = delCount

    // Party counts
    const { count: suppCount } = await supabase.from('parties')
      .select('*', { count: 'exact', head: true }).eq('type', 'supplier')
    const { count: custCount } = await supabase.from('parties')
      .select('*', { count: 'exact', head: true }).eq('type', 'customer')
    reconciliation.suppliers = suppCount
    reconciliation.customers = custCount

    // Production
    const { count: prodCount } = await supabase.from('production_log')
      .select('*', { count: 'exact', head: true })
    reconciliation.production_entries = prodCount

    console.log('  ✓ Reconciliation snapshot created')
  } catch (e) {
    warnings.push(`Reconciliation snapshot partial: ${e.message}`)
  }

  // Write coverage manifest
  manifest.total_records = totalRecords
  manifest.storage_objects = storageObjectCount
  manifest.storage_size_bytes = storageSizeBytes
  manifest.errors = errors
  manifest.warnings = warnings
  manifest.status = errors.length === 0 ? 'complete' : 'incomplete'

  writeFileSync(`${dirs.recovery}/coverage_manifest.json`,
    JSON.stringify(manifest, null, 2))
  writeFileSync(`${dirs.recovery}/record_counts.json`,
    JSON.stringify(recordCounts, null, 2))
  writeFileSync(`${dirs.recovery}/reconciliation.json`,
    JSON.stringify(reconciliation, null, 2))

  // Write restore instructions
  writeFileSync(`${dirs.recovery}/RESTORE_INSTRUCTIONS.md`,
    generateRestoreInstructions(APP_VERSION, GIT_COMMIT, SUPABASE_URL))

  console.log('  ✓ Coverage manifest written')
  console.log(`  ✓ Total records: ${totalRecords.toLocaleString()}`)
  console.log(`  ✓ Storage objects: ${storageObjectCount}`)

  // ── 5. Create encrypted archive ─────────────────────────────────────────────
  console.log('\n── 5. Creating encrypted archive ──────────────────────')

  let archivePath = ''
  let archiveSize = 0
  let archiveChecksum = ''

  try {
    if (BACKUP_ENCRYPTION_KEY) {
      // 7-zip with AES-256 encryption
      run(`7z a -t7z -m0=lzma2 -mx=5 \
        "-p${BACKUP_ENCRYPTION_KEY}" -mhe=on \
        "${ARCHIVE}" "${WORK_DIR}/*"`)
    } else {
      // No encryption — still compress
      run(`7z a -t7z -m0=lzma2 -mx=5 "${ARCHIVE}" "${WORK_DIR}/*"`)
      warnings.push('Archive is NOT encrypted — set BACKUP_ENCRYPTION_KEY secret')
    }

    archivePath = ARCHIVE
    archiveSize = statSync(ARCHIVE).size
    archiveChecksum = sha256File(ARCHIVE)

    console.log(`  ✓ Archive: ${FILENAME}`)
    console.log(`  ✓ Size: ${(archiveSize / 1024 / 1024).toFixed(1)} MB`)
    console.log(`  ✓ SHA-256: ${archiveChecksum}`)
  } catch (e) {
    errors.push(`Archive creation failed: ${e.message}`)
    console.error('  ✗ Archive creation failed:', e.message)
  }

  // ── 6. Upload to Google Drive ────────────────────────────────────────────────
  console.log('\n── 6. Google Drive upload ─────────────────────────────')
  let driveUrl = null
  const destinations = []

  destinations.push({ type: 'github_artifact', label: 'GitHub Actions Artifact', status: 'pending' })

  if (process.env.GDRIVE_CREDENTIALS && process.env.GDRIVE_BACKUP_FOLDER_ID && archivePath) {
    try {
      driveUrl = await uploadToGoogleDrive(archivePath, FILENAME,
        process.env.GDRIVE_CREDENTIALS, process.env.GDRIVE_BACKUP_FOLDER_ID)
      destinations.push({ type: 'google_drive', label: 'Google Drive', url: driveUrl, status: 'uploaded' })
      console.log('  ✓ Uploaded to Google Drive:', driveUrl)
    } catch (e) {
      warnings.push(`Google Drive upload failed: ${e.message}`)
      destinations.push({ type: 'google_drive', label: 'Google Drive', status: 'failed', error: e.message })
      console.error('  ✗ Google Drive upload failed:', e.message)
    }
  } else {
    console.log('  ℹ Google Drive not configured (optional)')
    destinations.push({ type: 'google_drive', label: 'Google Drive', status: 'not_configured' })
  }

  // ── 7. Update backup_log ─────────────────────────────────────────────────────
  console.log('\n── 7. Updating backup log ─────────────────────────────')

  if (BACKUP_LOG_ID) {
    try {
      const { error } = await supabase.from('backup_log').update({
        status:                   errors.length === 0 ? 'complete' : 'incomplete',
        completed_at:             NOW.toISOString(),
        archive_filename:         FILENAME,
        archive_size_bytes:       archiveSize || null,
        destinations:             destinations,
        coverage_manifest:        manifest,
        record_counts:            recordCounts,
        storage_objects_count:    storageObjectCount,
        storage_size_bytes:       storageSizeBytes,
        checksum_sha256:          archiveChecksum || null,
        error_message:            errors.length > 0 ? errors.join('; ') : null,
        missing_components:       warnings.map(w => ({ component: w, reason: 'see warning', recovery_procedure: 'check logs' })),
        reconciliation_snapshot:  reconciliation,
      }).eq('id', BACKUP_LOG_ID)

      if (error) console.error('  ✗ backup_log update failed:', error.message)
      else console.log('  ✓ backup_log updated')
    } catch (e) {
      console.error('  ✗ backup_log update error:', e.message)
    }
  }

  // ── 8. Set GitHub Actions outputs ────────────────────────────────────────────
  if (process.env.GITHUB_OUTPUT) {
    const { appendFileSync } = await import('node:fs')
    appendFileSync(process.env.GITHUB_OUTPUT, [
      `archive_path=${archivePath}`,
      `archive_filename=${FILENAME}`,
      `archive_size=${archiveSize}`,
      `archive_checksum=${archiveChecksum}`,
      `backup_date=${DATE_STR}`,
      `total_records=${totalRecords}`,
      `storage_objects=${storageObjectCount}`,
      `status=${errors.length === 0 ? 'complete' : 'incomplete'}`,
    ].join('\n') + '\n')
  }

  // ── Summary ───────────────────────────────────────────────────────────────────
  console.log('\n╔══════════════════════════════════════════════════════╗')
  console.log(`║  ${errors.length === 0 ? '✅ BACKUP COMPLETE' : '⚠  BACKUP INCOMPLETE'}`.padEnd(55) + '║')
  console.log('╚══════════════════════════════════════════════════════╝')
  console.log(`  Records backed up: ${totalRecords.toLocaleString()}`)
  console.log(`  Storage objects:   ${storageObjectCount}`)
  console.log(`  Archive:           ${FILENAME}`)
  console.log(`  Archive size:      ${(archiveSize / 1024 / 1024).toFixed(1)} MB`)
  if (warnings.length > 0) {
    console.log('\n  ⚠ Warnings:')
    warnings.forEach(w => console.log(`    - ${w}`))
  }
  if (errors.length > 0) {
    console.log('\n  ✗ Errors:')
    errors.forEach(e => console.log(`    - ${e}`))
    process.exit(1)
  }
}

// ── Google Drive upload ────────────────────────────────────────────────────────

async function uploadToGoogleDrive(filePath, filename, credentialsBase64, folderId) {
  // Decode service account credentials
  const credentials = JSON.parse(Buffer.from(credentialsBase64, 'base64').toString('utf8'))

  // Get access token using JWT
  const token = await getGoogleAccessToken(credentials)

  const fileContent = readFileSync(filePath)
  const fileSize = fileContent.length

  // Use resumable upload for large files
  const metadataResponse = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Upload-Content-Type': 'application/octet-stream',
      'X-Upload-Content-Length': String(fileSize),
    },
    body: JSON.stringify({
      name: filename,
      parents: [folderId],
      description: `AMA Metal ERP backup — ${new Date().toISOString()}`,
    }),
  })

  if (!metadataResponse.ok) {
    throw new Error(`Drive metadata failed: ${await metadataResponse.text()}`)
  }

  const uploadUrl = metadataResponse.headers.get('location')
  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(fileSize),
    },
    body: fileContent,
  })

  if (!uploadResponse.ok) {
    throw new Error(`Drive upload failed: ${await uploadResponse.text()}`)
  }

  const fileData = await uploadResponse.json()
  return `https://drive.google.com/file/d/${fileData.id}/view`
}

async function getGoogleAccessToken(credentials) {
  const { private_key, client_email } = credentials
  const now = Math.floor(Date.now() / 1000)

  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({
    iss: client_email,
    scope: 'https://www.googleapis.com/auth/drive.file',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  })).toString('base64url')

  // Sign with RSA-SHA256
  const { createSign } = await import('node:crypto')
  const sign = createSign('RSA-SHA256')
  sign.update(`${header}.${payload}`)
  const signature = sign.sign(private_key, 'base64url')
  const jwt = `${header}.${payload}.${signature}`

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  })

  const data = await response.json()
  if (!data.access_token) throw new Error(`Token error: ${JSON.stringify(data)}`)
  return data.access_token
}

// ── Restore instructions template ─────────────────────────────────────────────

function generateRestoreInstructions(appVersion, gitCommit, supabaseUrl) {
  return `# AMA Metal ERP — Restore Instructions

Generated: ${new Date().toISOString()}
App Version: ${appVersion}
Git Commit: ${gitCommit}
Source Project: ${supabaseUrl}

## Quick Recovery Steps

### 1. Restore Database (New Supabase Project)
\`\`\`bash
# Create new Supabase project at supabase.com
# Get connection string from Project Settings → Database

# Restore schema first
psql "NEW_DB_URL" < 01_Database/schema.sql

# Restore data
psql "NEW_DB_URL" < 01_Database/data.sql

# OR use combined dump
psql "NEW_DB_URL" < 01_Database/full_dump.sql
\`\`\`

### 2. Restore Storage Files
\`\`\`bash
# Upload each file back to new Supabase project Storage
# Use Supabase CLI: supabase storage cp <local> <bucket>/<path>
\`\`\`

### 3. Deploy Application
\`\`\`bash
git checkout ${gitCommit}
npm install
# Update .env.local with new Supabase credentials
npm run deploy
\`\`\`

### 4. Verify Recovery
1. Login as Super Admin
2. Check Dashboard totals match reconciliation.json
3. Verify record counts match record_counts.json

## Detailed Guide
See docs/EMERGENCY_RESTORE_GUIDE.md in the application repository.
`
}

// ── Entry point ───────────────────────────────────────────────────────────────

main().catch(err => {
  console.error('\n❌ BACKUP FAILED:', err.message)
  console.error(err.stack)
  process.exit(1)
})
