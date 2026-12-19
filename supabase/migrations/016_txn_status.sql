-- 016_txn_status.sql
-- Add status column to transactions table

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS status text
    NOT NULL DEFAULT 'posted'
    CHECK (status IN ('draft','pending_approval','approved','posted','cancelled'));

CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
