-- 018_txn_approvals.sql
-- Transaction approval workflow table

CREATE TABLE IF NOT EXISTS transaction_approvals (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  submitted_by   uuid NOT NULL REFERENCES profiles(id),
  reviewed_by    uuid REFERENCES profiles(id),
  submitted_at   timestamptz NOT NULL DEFAULT now(),
  reviewed_at    timestamptz,
  action         text CHECK (action IN ('approve', 'reject')),
  note           text
);

CREATE INDEX IF NOT EXISTS idx_txn_approvals_transaction_id ON transaction_approvals(transaction_id);
CREATE INDEX IF NOT EXISTS idx_txn_approvals_submitted_by   ON transaction_approvals(submitted_by);

ALTER TABLE transaction_approvals ENABLE ROW LEVEL SECURITY;

-- SELECT: all active users
CREATE POLICY "txn_approvals_select"
  ON transaction_approvals
  FOR SELECT
  TO authenticated
  USING (fn_is_active(auth.uid()));

-- INSERT: active users, submitted_by must be themselves
CREATE POLICY "txn_approvals_insert"
  ON transaction_approvals
  FOR INSERT
  TO authenticated
  WITH CHECK (
    fn_is_active(auth.uid())
    AND submitted_by = auth.uid()
  );

-- UPDATE: admins only
CREATE POLICY "txn_approvals_update"
  ON transaction_approvals
  FOR UPDATE
  TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));
