-- ============================================================
-- 017_tasks.sql
-- Task management system: tasks + push_subscriptions tables,
-- RLS, triggers (updated_at, recurrence spawn, push notify).
-- ============================================================

-- Enable pg_net for HTTP calls from triggers (enabled by default on Supabase)
create extension if not exists pg_net schema extensions;

-- ── push_subscriptions ────────────────────────────────────────────
create table push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  endpoint    text not null,
  p256dh      text not null,
  auth_key    text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  unique(user_id, endpoint)
);

-- ── tasks ─────────────────────────────────────────────────────────
create table tasks (
  id              uuid primary key default gen_random_uuid(),
  title           text not null,
  description     text,
  task_type       text not null default 'general'
                  check (task_type in ('general','shop_visit','follow_up','payment_collection','reminder')),
  priority        text not null default 'normal'
                  check (priority in ('low','normal','high','urgent')),
  status          text not null default 'pending'
                  check (status in ('pending','in_progress','done','cancelled')),
  due_date        date not null,
  due_time        time,
  assigned_to     uuid not null references profiles(id) on delete cascade,
  created_by      uuid not null references profiles(id) on delete cascade,
  party_id        uuid references parties(id) on delete set null,
  recurrence      text not null default 'none'
                  check (recurrence in ('none','daily','weekly','monthly')),
  recurrence_end  date,
  parent_task_id  uuid references tasks(id) on delete set null,
  completed_at    timestamptz,
  cancelled_at    timestamptz,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_tasks_assigned_to on tasks(assigned_to);
create index idx_tasks_due_date    on tasks(due_date);
create index idx_tasks_status      on tasks(status);
create index idx_tasks_created_by  on tasks(created_by);

-- ── updated_at trigger ────────────────────────────────────────────
create or replace function fn_tasks_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger tg_tasks_updated_at
  before update on tasks
  for each row execute procedure fn_tasks_updated_at();

-- ── Recurrence spawn trigger ──────────────────────────────────────
-- When a task is marked done and has recurrence, auto-create the next one.
create or replace function fn_spawn_next_task()
returns trigger language plpgsql security definer as $$
declare
  next_date date;
begin
  if new.status = 'done' and old.status <> 'done' and new.recurrence <> 'none' then
    next_date := case new.recurrence
      when 'daily'   then new.due_date + interval '1 day'
      when 'weekly'  then new.due_date + interval '7 days'
      when 'monthly' then new.due_date + interval '1 month'
    end;

    -- Respect recurrence_end
    if new.recurrence_end is null or next_date <= new.recurrence_end then
      insert into tasks (
        title, description, task_type, priority, due_date, due_time,
        assigned_to, created_by, party_id,
        recurrence, recurrence_end, parent_task_id
      ) values (
        new.title, new.description, new.task_type, new.priority, next_date, new.due_time,
        new.assigned_to, new.created_by, new.party_id,
        new.recurrence, new.recurrence_end, new.id
      );
    end if;
  end if;
  return new;
end;
$$;

create trigger tg_tasks_recurrence
  after update on tasks
  for each row execute procedure fn_spawn_next_task();

-- ── Push notification trigger ─────────────────────────────────────
-- Calls the Edge Function via pg_net on task insert or status change.
-- Requires app.tasks_notify_url and app.tasks_service_key to be set
-- via: ALTER DATABASE postgres SET "app.tasks_notify_url" = '...';
--      ALTER DATABASE postgres SET "app.tasks_service_key" = '...';
create or replace function fn_notify_task_change()
returns trigger language plpgsql security definer as $$
declare
  notify_url  text;
  service_key text;
begin
  begin
    notify_url  := current_setting('app.tasks_notify_url');
    service_key := current_setting('app.tasks_service_key');
  exception when others then
    return new; -- settings not configured yet, skip silently
  end;

  if (tg_op = 'INSERT') or (tg_op = 'UPDATE' and old.status <> new.status) then
    perform extensions.http_post(
      url     := notify_url,
      headers := jsonb_build_object(
        'Content-Type',  'application/json',
        'Authorization', 'Bearer ' || service_key
      ),
      body    := jsonb_build_object(
        'task_id',    new.id,
        'event',      case tg_op when 'INSERT' then 'assigned' else 'status_changed' end,
        'user_id',    new.assigned_to,
        'old_status', case tg_op when 'UPDATE' then old.status else null end,
        'new_status', new.status
      )::text
    );
  end if;
  return new;
exception when others then
  return new; -- never block task writes due to notification failure
end;
$$;

create trigger tg_tasks_notify
  after insert or update on tasks
  for each row execute procedure fn_notify_task_change();

-- ── RLS ───────────────────────────────────────────────────────────
alter table tasks               enable row level security;
alter table push_subscriptions  enable row level security;

-- push_subscriptions: each user manages their own rows
create policy "push_sub_select" on push_subscriptions for select
  using (auth.uid() = user_id);
create policy "push_sub_insert" on push_subscriptions for insert
  with check (auth.uid() = user_id);
create policy "push_sub_delete" on push_subscriptions for delete
  using (auth.uid() = user_id);

-- tasks SELECT: own tasks OR admin
create policy "tasks_select" on tasks for select
  using (
    fn_is_active(auth.uid()) and (
      assigned_to = auth.uid()
      or created_by = auth.uid()
      or exists (select 1 from profiles where id = auth.uid() and role in ('super_admin','admin'))
    )
  );

-- tasks INSERT: active users; non-admin can only assign to self
create policy "tasks_insert" on tasks for insert
  with check (
    fn_is_active(auth.uid()) and (
      assigned_to = auth.uid()
      or exists (select 1 from profiles where id = auth.uid() and role in ('super_admin','admin'))
    )
  );

-- tasks UPDATE: own tasks OR admin
create policy "tasks_update" on tasks for update
  using (
    fn_is_active(auth.uid()) and (
      assigned_to = auth.uid()
      or created_by = auth.uid()
      or exists (select 1 from profiles where id = auth.uid() and role in ('super_admin','admin'))
    )
  );

-- tasks DELETE: admin only
create policy "tasks_delete" on tasks for delete
  using (
    exists (select 1 from profiles where id = auth.uid() and role in ('super_admin','admin'))
  );

-- ── Grants ────────────────────────────────────────────────────────
grant select, insert, update, delete on public.tasks              to authenticated, service_role;
grant select, insert, delete         on public.push_subscriptions to authenticated, service_role;
