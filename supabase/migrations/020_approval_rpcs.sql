-- 020_approval_rpcs.sql
-- Approval workflow RPCs (all SECURITY DEFINER)

-- 1. submit_for_approval
CREATE OR REPLACE FUNCTION submit_for_approval(p_txn_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_created_by uuid;
  v_status     text;
BEGIN
  SELECT created_by, status
    INTO v_created_by, v_status
    FROM transactions
   WHERE id = p_txn_id AND is_deleted = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found: %', p_txn_id;
  END IF;

  IF v_created_by <> auth.uid() THEN
    RAISE EXCEPTION 'Only the creator can submit a transaction for approval';
  END IF;

  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'Transaction must be in draft status to submit for approval (current: %)', v_status;
  END IF;

  UPDATE transactions
     SET status     = 'pending_approval',
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  INSERT INTO transaction_approvals (transaction_id, submitted_by)
  VALUES (p_txn_id, auth.uid());
END;
$$;

-- 2. approve_transaction
CREATE OR REPLACE FUNCTION approve_transaction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_status text;
BEGIN
  IF NOT fn_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only admins can approve transactions';
  END IF;

  SELECT status INTO v_status
    FROM transactions
   WHERE id = p_txn_id AND is_deleted = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found: %', p_txn_id;
  END IF;

  IF v_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'Transaction cannot be approved from status: %', v_status;
  END IF;

  UPDATE transactions
     SET status     = 'posted',
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  INSERT INTO transaction_approvals (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
  VALUES (p_txn_id, auth.uid(), auth.uid(), now(), 'approve', p_note);
END;
$$;

-- 3. reject_transaction
CREATE OR REPLACE FUNCTION reject_transaction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_status text;
BEGIN
  IF NOT fn_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only admins can reject transactions';
  END IF;

  SELECT status INTO v_status
    FROM transactions
   WHERE id = p_txn_id AND is_deleted = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found: %', p_txn_id;
  END IF;

  IF v_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'Transaction cannot be rejected from status: %', v_status;
  END IF;

  UPDATE transactions
     SET status     = 'cancelled',
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  INSERT INTO transaction_approvals (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
  VALUES (p_txn_id, auth.uid(), auth.uid(), now(), 'reject', p_note);
END;
$$;
