-- =============================================================================
-- 007_tasks.sql
-- Smart Task Management — Phase 1 & 2
-- Creates tasks table (+ ADD IF NOT EXISTS for upgrade) and related tables
-- Safe to run on fresh DB or existing DB with the old tasks table
-- =============================================================================

-- ── 1. tasks table ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tasks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title           text NOT NULL,
  description     text,
  task_type       text NOT NULL DEFAULT 'general_instruction',
  priority        text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status          text NOT NULL DEFAULT 'assigned',
  due_date        date NOT NULL,
  due_time        time,
  deadline        date,
  assigned_to     uuid NOT NULL REFERENCES profiles(id),
  assigned_by     uuid REFERENCES profiles(id),
  created_by      uuid NOT NULL REFERENCES profiles(id),
  party_id        uuid REFERENCES parties(id),
  recurrence      text NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','daily','weekly','monthly')),
  recurrence_end  date,
  notes           text,
  market_area     text,
  contact_person  text,
  contact_number  text,
  address         text,
  expected_result text,
  collection_target  numeric DEFAULT 0,
  requires_evidence  boolean DEFAULT false,
  checklist          jsonb DEFAULT '[]'::jsonb,
  party_snapshot     jsonb,
  acknowledged_at    timestamptz,
  submitted_at       timestamptz,
  completed_at       timestamptz,
  cancelled_at       timestamptz,
  created_at         timestamptz DEFAULT now(),
  updated_at         timestamptz DEFAULT now()
);

-- Add new columns if upgrading existing table (safe on fresh DB too)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assigned_by        uuid REFERENCES profiles(id);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS deadline            date;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS market_area         text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS contact_person      text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS contact_number      text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS address             text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS expected_result     text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS collection_target   numeric DEFAULT 0;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS requires_evidence   boolean DEFAULT false;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS checklist           jsonb DEFAULT '[]'::jsonb;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS party_snapshot      jsonb;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS acknowledged_at     timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS submitted_at        timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS updated_at          timestamptz DEFAULT now();

-- Drop old constraints and recreate with expanded values
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_task_type_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_task_type_check CHECK (task_type IN (
  -- New types
  'general_instruction','payment_collection','outstanding_followup',
  'market_visit','customer_visit','new_customer_visit','sales_followup',
  'order_collection','delivery_followup','supplier_followup',
  'gi_production','bhatti_production','customer_complaint','quality_complaint',
  'office_work','reminder','custom',
  -- Legacy types kept for backward compatibility
  'general','shop_visit','follow_up'
));

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_status_check CHECK (status IN (
  -- New statuses
  'assigned','acknowledged','in_progress','submitted','completed',
  'follow_up_required','overdue','unable_to_complete','reopened','cancelled',
  -- Legacy statuses kept for backward compatibility
  'pending','done'
));

-- Auto-update updated_at
CREATE OR REPLACE TRIGGER trg_tasks_updated_at
  BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 2. task_results ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS task_results (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id         uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  submitted_by    uuid NOT NULL REFERENCES profiles(id),

  visit_result    text CHECK (visit_result IN (
    'visited','customer_unavailable','shop_closed','payment_collected',
    'partial_payment','payment_promised','payment_refused','order_received',
    'customer_interested','customer_not_interested','complaint_received',
    'follow_up_required','unable_to_complete'
  )),

  -- Collection
  amount_collected  numeric DEFAULT 0,
  payment_method    text CHECK (payment_method IN ('cash','bank_transfer','cheque','mobile_banking') OR payment_method IS NULL),
  payment_reference text,
  next_payment_date date,
  customer_note     text,

  -- Visit report
  visit_notes       text,
  next_followup_date date,

  -- Order from task
  order_kg          numeric DEFAULT 0,
  order_pieces      integer DEFAULT 0,

  -- New customer lead data
  lead_shop_name     text,
  lead_owner_name    text,
  lead_phone         text,
  lead_market_area   text,
  lead_address       text,
  lead_product_interest text,
  lead_demand_kg     numeric,
  lead_credit_request boolean DEFAULT false,
  lead_interest_level text CHECK (lead_interest_level IN ('high','medium','low') OR lead_interest_level IS NULL),
  competitor_info    text,

  -- Evidence
  photo_url          text,

  -- Meta
  created_at    timestamptz DEFAULT now(),
  reviewed_by   uuid REFERENCES profiles(id),
  reviewed_at   timestamptz,
  review_note   text,
  is_approved   boolean
);

-- ── 3. task_status_history ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS task_status_history (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id     uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  old_status  text,
  new_status  text NOT NULL,
  changed_by  uuid NOT NULL REFERENCES profiles(id),
  note        text,
  created_at  timestamptz DEFAULT now()
);

-- ── 4. customer_leads ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS customer_leads (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id          uuid REFERENCES tasks(id),
  task_result_id   uuid REFERENCES task_results(id),

  shop_name        text NOT NULL,
  owner_name       text,
  phone            text,
  market_area      text,
  address          text,
  product_interest text,
  demand_kg        numeric,
  credit_request   boolean DEFAULT false,
  interest_level   text CHECK (interest_level IN ('high','medium','low') OR interest_level IS NULL),
  competitor_info  text,
  visit_notes      text,

  status           text NOT NULL DEFAULT 'lead' CHECK (status IN ('lead','approved','rejected','converted')),
  converted_party_id uuid REFERENCES parties(id),
  rejection_reason text,

  created_by       uuid NOT NULL REFERENCES profiles(id),
  approved_by      uuid REFERENCES profiles(id),
  created_at       timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now()
);

CREATE OR REPLACE TRIGGER trg_customer_leads_updated_at
  BEFORE UPDATE ON customer_leads
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 5. notifications ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  task_id     uuid REFERENCES tasks(id) ON DELETE CASCADE,

  type        text NOT NULL,
  title       text NOT NULL,
  body        text,
  url         text,

  is_read     boolean NOT NULL DEFAULT false,
  created_at  timestamptz DEFAULT now()
);

-- ── 6. Indexes ────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_to      ON tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date         ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_status           ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_party_id         ON tasks(party_id);
CREATE INDEX IF NOT EXISTS idx_task_results_task      ON task_results(task_id);
CREATE INDEX IF NOT EXISTS idx_task_status_hist_task  ON task_status_history(task_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user     ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_customer_leads_status  ON customer_leads(status);

-- ── 7. RLS ────────────────────────────────────────────────────────────────────
ALTER TABLE tasks              ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_results       ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_leads     ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications      ENABLE ROW LEVEL SECURITY;

-- Drop existing policies to recreate cleanly
DROP POLICY IF EXISTS tasks_select   ON tasks;
DROP POLICY IF EXISTS tasks_insert   ON tasks;
DROP POLICY IF EXISTS tasks_update   ON tasks;
DROP POLICY IF EXISTS tasks_delete   ON tasks;

-- tasks: staff see their own; admin see all
CREATE POLICY tasks_select ON tasks FOR SELECT TO authenticated
  USING (
    fn_is_active(auth.uid()) AND (
      fn_is_admin(auth.uid()) OR
      assigned_to = auth.uid() OR
      created_by  = auth.uid()
    )
  );

CREATE POLICY tasks_insert ON tasks FOR INSERT TO authenticated
  WITH CHECK (
    fn_is_active(auth.uid()) AND
    created_by = auth.uid()
  );

-- Staff can update status/acknowledged_at/submitted_at on their tasks
-- Admins can update anything
CREATE POLICY tasks_update ON tasks FOR UPDATE TO authenticated
  USING (
    fn_is_active(auth.uid()) AND (
      fn_is_admin(auth.uid()) OR
      assigned_to = auth.uid()
    )
  )
  WITH CHECK (
    fn_is_active(auth.uid()) AND (
      fn_is_admin(auth.uid()) OR
      assigned_to = auth.uid()
    )
  );

CREATE POLICY tasks_delete ON tasks FOR DELETE TO authenticated
  USING (fn_is_admin(auth.uid()));

-- task_results
DROP POLICY IF EXISTS task_results_select ON task_results;
DROP POLICY IF EXISTS task_results_insert ON task_results;
DROP POLICY IF EXISTS task_results_update ON task_results;

CREATE POLICY task_results_select ON task_results FOR SELECT TO authenticated
  USING (
    fn_is_active(auth.uid()) AND (
      fn_is_admin(auth.uid()) OR
      submitted_by = auth.uid() OR
      EXISTS (SELECT 1 FROM tasks t WHERE t.id = task_id AND t.assigned_to = auth.uid())
    )
  );

CREATE POLICY task_results_insert ON task_results FOR INSERT TO authenticated
  WITH CHECK (
    fn_is_active(auth.uid()) AND
    submitted_by = auth.uid()
  );

CREATE POLICY task_results_update ON task_results FOR UPDATE TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- task_status_history: anyone active can read; insert via app logic
DROP POLICY IF EXISTS task_sh_select ON task_status_history;
DROP POLICY IF EXISTS task_sh_insert ON task_status_history;

CREATE POLICY task_sh_select ON task_status_history FOR SELECT TO authenticated
  USING (
    fn_is_active(auth.uid()) AND (
      fn_is_admin(auth.uid()) OR
      EXISTS (SELECT 1 FROM tasks t WHERE t.id = task_id AND (t.assigned_to = auth.uid() OR t.created_by = auth.uid()))
    )
  );

CREATE POLICY task_sh_insert ON task_status_history FOR INSERT TO authenticated
  WITH CHECK (fn_is_active(auth.uid()) AND changed_by = auth.uid());

-- customer_leads
DROP POLICY IF EXISTS leads_select ON customer_leads;
DROP POLICY IF EXISTS leads_insert ON customer_leads;
DROP POLICY IF EXISTS leads_update ON customer_leads;

CREATE POLICY leads_select ON customer_leads FOR SELECT TO authenticated
  USING (fn_is_active(auth.uid()) AND (fn_is_admin(auth.uid()) OR created_by = auth.uid()));

CREATE POLICY leads_insert ON customer_leads FOR INSERT TO authenticated
  WITH CHECK (fn_is_active(auth.uid()) AND created_by = auth.uid());

CREATE POLICY leads_update ON customer_leads FOR UPDATE TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- notifications: each user sees their own
DROP POLICY IF EXISTS notif_select ON notifications;
DROP POLICY IF EXISTS notif_insert ON notifications;
DROP POLICY IF EXISTS notif_update ON notifications;

CREATE POLICY notif_select ON notifications FOR SELECT TO authenticated
  USING (fn_is_active(auth.uid()) AND user_id = auth.uid());

CREATE POLICY notif_insert ON notifications FOR INSERT TO authenticated
  WITH CHECK (fn_is_active(auth.uid()));

CREATE POLICY notif_update ON notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- ── 8. Grants ─────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE, DELETE ON tasks              TO authenticated;
GRANT SELECT, INSERT, UPDATE         ON task_results       TO authenticated;
GRANT SELECT, INSERT                 ON task_status_history TO authenticated;
GRANT SELECT, INSERT, UPDATE         ON customer_leads     TO authenticated;
GRANT SELECT, INSERT, UPDATE         ON notifications      TO authenticated;
