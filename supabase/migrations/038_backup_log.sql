-- Migration 038: Backup Log & Scheduled Backup Infrastructure
-- Tracks every backup run: scheduled, manual, pre-deploy, pre-migrate
-- Provides coverage manifests, record counts, destination status, and retention management.

-- ── Backup log table ─────────────────────────────────────────────────────────

create table if not exists backup_log (
  id                     uuid primary key default gen_random_uuid(),
  started_at             timestamptz not null default now(),
  completed_at           timestamptz,
  status                 text not null default 'running'
                           check (status in ('running','complete','incomplete','failed','verified')),
  trigger_type           text not null
                           check (trigger_type in ('scheduled','manual','pre_deploy','pre_migrate','pre_restore')),
  triggered_by           uuid references profiles(id) on delete set null,
  archive_filename       text,
  archive_size_bytes     bigint,
  -- JSON array of {type, label, url, status, uploaded_at}
  destinations           jsonb not null default '[]'::jsonb,
  -- {tables:[{name,rows}], buckets:[{name,objects,size_bytes}], functions:[...]}
  coverage_manifest      jsonb,
  -- {table_name: row_count} snapshot at backup time
  record_counts          jsonb,
  storage_objects_count  integer default 0,
  storage_size_bytes     bigint default 0,
  schema_version         text,
  app_version            text,
  git_commit             text,
  checksum_sha256        text,
  error_message          text,
  -- [{component, reason, recovery_procedure}]
  missing_components     jsonb not null default '[]'::jsonb,
  -- {database: bool, storage: bool, auth: bool, app: bool, checksums: bool}
  verification_results   jsonb,
  -- Accounting snapshot for reconciliation
  reconciliation_snapshot jsonb,
  retention_days         integer not null default 30,
  protected              boolean not null default false,
  notes                  text,
  created_at             timestamptz not null default now()
);

-- RLS: only super_admin can read/write backup_log
alter table backup_log enable row level security;

create policy "backup_log_superadmin_all"
  on backup_log for all
  using (
    exists (
      select 1 from profiles
      where id = auth.uid() and role = 'super_admin'
    )
  );

-- Service role bypass for GitHub Actions / Edge Functions writing backup status
-- (service role bypasses RLS by default in Supabase)

-- ── Backup retention settings ─────────────────────────────────────────────────

create table if not exists backup_settings (
  id                        uuid primary key default gen_random_uuid(),
  daily_retention_days      integer not null default 30,
  weekly_retention_weeks    integer not null default 12,
  monthly_retention_months  integer not null default 12,
  pre_deploy_retention_days integer not null default 90,
  schedule_utc_hour         integer not null default 18,  -- 18:00 UTC = 00:00 Dhaka
  schedule_utc_minute       integer not null default 0,
  notify_email              text,
  gdrive_backup_folder_id   text,
  encryption_enabled        boolean not null default true,
  updated_by                uuid references profiles(id),
  updated_at                timestamptz not null default now()
);

alter table backup_settings enable row level security;

create policy "backup_settings_superadmin_all"
  on backup_settings for all
  using (
    exists (
      select 1 from profiles
      where id = auth.uid() and role = 'super_admin'
    )
  );

-- Insert default settings
insert into backup_settings (
  daily_retention_days, weekly_retention_weeks, monthly_retention_months,
  pre_deploy_retention_days, schedule_utc_hour, schedule_utc_minute
) values (30, 12, 12, 90, 18, 0)
on conflict do nothing;

-- ── Grants ───────────────────────────────────────────────────────────────────

grant select, insert, update, delete on backup_log      to authenticated;
grant select, insert, update, delete on backup_settings to authenticated;
-- Service role gets all via Supabase defaults
