-- =============================================================================
-- 027_finance_rpcs.sql
--
-- Finance module RPC functions:
--   fn_get_investor_applicable_rate   — rate for a given investor + week
--   fn_generate_weekly_investor_bills — batch create draft bills for a week
--   fn_approve_investor_bill          — super_admin only approval
--   fn_waive_investor_bill            — super_admin only waiver
--   fn_cancel_investor_bill           — super_admin only cancellation
--   fn_record_investor_payment        — post payment txn + allocate to bills
--   fn_generate_loan_schedule         — create schedule rows for a loan
--   fn_record_loan_installment        — post installment payment txn
--   fn_mark_overdue_installments      — update overdue status
-- =============================================================================

-- =============================================================================
-- 1. fn_get_investor_applicable_rate
--    Returns the rate for a given investor for a given week_start.
--    Checks temporary overrides first, then permanent rate history,
--    then investor default.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_get_investor_applicable_rate(
  p_investor_id uuid,
  p_week_start  date
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT COALESCE(
    -- 1. Temporary override for this exact week
    (SELECT new_rate FROM investor_rate_history
     WHERE investor_id = p_investor_id
       AND change_type = 'temporary'
       AND week_start  = p_week_start
     ORDER BY created_at DESC LIMIT 1),
    -- 2. Most recent permanent rate effective on or before week_start
    (SELECT new_rate FROM investor_rate_history
     WHERE investor_id  = p_investor_id
       AND change_type  = 'permanent'
       AND effective_date <= p_week_start
     ORDER BY effective_date DESC, created_at DESC LIMIT 1),
    -- 3. Investor default
    (SELECT default_rate_per_lakh FROM investors WHERE id = p_investor_id),
    0
  );
$$;

-- =============================================================================
-- 2. fn_generate_weekly_investor_bills
--    Creates draft bills for all active investors for the given week.
--    Idempotent: skips investors that already have a bill for this week.
--    Returns count of bills created.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_generate_weekly_investor_bills(
  p_week_start date,
  p_created_by uuid DEFAULT auth.uid()
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_week_end       date;
  v_closure        factory_closure_log%ROWTYPE;
  v_investor       investors%ROWTYPE;
  v_rate           numeric;
  v_capital        numeric;
  v_calc_amount    numeric;
  v_final_amount   numeric;
  v_bill_no        text;
  v_seq            integer;
  v_count          integer := 0;
BEGIN
  -- Only admin can generate
  IF NOT fn_is_admin(p_created_by) THEN
    RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন সাপ্তাহিক বিল তৈরি করতে পারবেন';
  END IF;

  v_week_end := p_week_start + 6;

  -- Check factory closure for this week
  SELECT * INTO v_closure FROM factory_closure_log
  WHERE week_start = p_week_start LIMIT 1;

  FOR v_investor IN
    SELECT * FROM investors WHERE status = 'active'
  LOOP
    -- Skip if bill already exists
    IF EXISTS (
      SELECT 1 FROM investor_weekly_bills
      WHERE investor_id = v_investor.id AND week_start = p_week_start
    ) THEN
      CONTINUE;
    END IF;

    -- Get capital basis (opening weekly capital for now)
    v_capital := (
      SELECT
        v_investor.opening_capital
        + COALESCE(SUM(CASE WHEN t.entry_type = 'investor_capital_receipt' THEN t.amount_input ELSE 0 END), 0)
        - COALESCE(SUM(CASE WHEN t.entry_type = 'investor_capital_refund'  THEN t.amount_input ELSE 0 END), 0)
      FROM transactions t
      WHERE t.party_id = v_investor.party_id
        AND t.entry_type IN ('investor_capital_receipt','investor_capital_refund')
        AND t.is_deleted = false
        AND (t.status IS NULL OR t.status = 'posted')
        AND t.entry_date < p_week_start
    );

    v_rate := fn_get_investor_applicable_rate(v_investor.id, p_week_start);

    -- If factory fully closed, bill = 0
    IF v_closure.status = 'closed' THEN
      v_calc_amount  := 0;
      v_final_amount := 0;
    ELSE
      v_calc_amount  := ROUND(COALESCE(v_capital, 0) / 100000.0 * v_rate, 2);
      v_final_amount := v_calc_amount;
    END IF;

    -- Generate bill number
    SELECT COALESCE(MAX(CAST(SUBSTRING(bill_no FROM 'INV-BILL-\d{8}-(\d+)') AS integer)), 0) + 1
    INTO v_seq
    FROM investor_weekly_bills
    WHERE bill_no LIKE 'INV-BILL-' || TO_CHAR(p_week_start, 'YYYYMMDD') || '-%';

    v_bill_no := 'INV-BILL-' || TO_CHAR(p_week_start, 'YYYYMMDD') || '-' || LPAD(v_seq::text, 3, '0');

    INSERT INTO investor_weekly_bills (
      bill_no, investor_id, week_start, week_end,
      capital_basis, applicable_rate, calculated_amount,
      adjustment_amount, final_amount,
      factory_closure_id, status, created_by
    ) VALUES (
      v_bill_no, v_investor.id, p_week_start, v_week_end,
      COALESCE(v_capital, 0), v_rate, v_calc_amount,
      0, v_final_amount,
      v_closure.id,
      CASE WHEN v_closure.status = 'closed' THEN 'waived' ELSE 'draft' END,
      p_created_by
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- =============================================================================
-- 3. fn_approve_investor_bill — super_admin only
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_approve_investor_bill(
  p_bill_id uuid,
  p_note    text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_bill investor_weekly_bills%ROWTYPE;
BEGIN
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন বিনিয়োগকারীর বিল অনুমোদন করতে পারবেন';
  END IF;

  SELECT * INTO v_bill FROM investor_weekly_bills WHERE id = p_bill_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'বিল পাওয়া যায়নি'; END IF;

  IF v_bill.status NOT IN ('draft','pending_approval') THEN
    RAISE EXCEPTION 'এই বিল অনুমোদন করা সম্ভব নয় (বর্তমান স্ট্যাটাস: %)', v_bill.status;
  END IF;

  UPDATE investor_weekly_bills
  SET status      = 'approved',
      approved_by = auth.uid(),
      approved_at = now(),
      updated_at  = now()
  WHERE id = p_bill_id;

  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (auth.uid(), 'approve_investor_bill', 'investor_weekly_bills', p_bill_id,
          jsonb_build_object('status','approved'), p_note);
END;
$$;

-- =============================================================================
-- 4. fn_waive_investor_bill — super_admin only
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_waive_investor_bill(
  p_bill_id uuid,
  p_reason  text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন বিল মওকুফ করতে পারবেন';
  END IF;

  IF p_reason IS NULL OR trim(p_reason) = '' THEN
    RAISE EXCEPTION 'মওকুফের কারণ আবশ্যক';
  END IF;

  UPDATE investor_weekly_bills
  SET status       = 'waived',
      waive_reason = p_reason,
      approved_by  = auth.uid(),
      approved_at  = now(),
      updated_at   = now()
  WHERE id = p_bill_id
    AND status IN ('draft','pending_approval','approved');

  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (auth.uid(), 'waive_investor_bill', 'investor_weekly_bills', p_bill_id,
          jsonb_build_object('status','waived','reason', p_reason), p_reason);
END;
$$;

-- =============================================================================
-- 5. fn_record_investor_payment
--    Posts a cashbook txn (investor_return_payment) and allocates across bills.
--    p_allocations: array of {bill_id, amount}
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_record_investor_payment(
  p_investor_id      uuid,
  p_amount           numeric,
  p_payment_account  uuid,
  p_entry_date       date,
  p_description      text,
  p_allocations      jsonb,  -- [{"bill_id":"...", "amount": 1000}, ...]
  p_created_by       uuid DEFAULT auth.uid()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_party_id  uuid;
  v_txn_id    uuid;
  v_txn_no    text;
  v_seq       integer;
  v_alloc     jsonb;
  v_bill_id   uuid;
  v_alloc_amt numeric;
  v_total_alloc numeric := 0;
BEGIN
  IF NOT fn_is_admin(p_created_by) THEN
    RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন পেমেন্ট নথিভুক্ত করতে পারবেন';
  END IF;

  -- Get party_id for this investor
  SELECT party_id INTO v_party_id FROM investors WHERE id = p_investor_id;

  -- Generate txn_no
  SELECT COALESCE(MAX(CAST(SUBSTRING(txn_no FROM 'TXN-\d{8}-(\d+)') AS integer)), 0) + 1
  INTO v_seq
  FROM transactions
  WHERE txn_no LIKE 'TXN-' || TO_CHAR(p_entry_date, 'YYYYMMDD') || '-%';

  v_txn_no := 'TXN-' || TO_CHAR(p_entry_date, 'YYYYMMDD') || '-' || LPAD(v_seq::text, 4, '0');

  -- Insert cashbook transaction
  INSERT INTO transactions (
    txn_no, entry_date, entry_type, party_id,
    amount_input, payment_account_id, description,
    status, created_by
  ) VALUES (
    v_txn_no, p_entry_date, 'investor_return_payment', v_party_id,
    p_amount, p_payment_account, p_description,
    'posted', p_created_by
  ) RETURNING id INTO v_txn_id;

  -- Allocate to bills
  FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
  LOOP
    v_bill_id   := (v_alloc->>'bill_id')::uuid;
    v_alloc_amt := (v_alloc->>'amount')::numeric;
    v_total_alloc := v_total_alloc + v_alloc_amt;

    INSERT INTO investor_bill_payments (bill_id, transaction_id, amount_allocated)
    VALUES (v_bill_id, v_txn_id, v_alloc_amt);

    -- Update bill status
    UPDATE investor_weekly_bills
    SET status = CASE
          WHEN (
            SELECT COALESCE(SUM(amount_allocated), 0)
            FROM investor_bill_payments
            WHERE bill_id = v_bill_id
          ) >= final_amount THEN 'paid'
          ELSE 'partially_paid'
        END,
        updated_at = now()
    WHERE id = v_bill_id;
  END LOOP;

  RETURN v_txn_id;
END;
$$;

-- =============================================================================
-- 6. fn_generate_loan_schedule
--    Creates installment schedule rows for a loan with equal installments.
--    If schedule already exists, raises error (must delete first).
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_generate_loan_schedule(
  p_loan_id    uuid,
  p_created_by uuid DEFAULT auth.uid()
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_loan            loans%ROWTYPE;
  v_opening_prin    numeric;
  v_closing_prin    numeric;
  v_due_date        date;
  v_principal_comp  numeric;
  v_interest_comp   numeric;
  v_total_inst      numeric;
  v_month_interest  numeric;
  i                 integer;
  v_count           integer := 0;
BEGIN
  IF NOT fn_is_admin(p_created_by) THEN
    RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন সময়সূচি তৈরি করতে পারবেন';
  END IF;

  SELECT * INTO v_loan FROM loans WHERE id = p_loan_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ঋণ পাওয়া যায়নি'; END IF;

  IF EXISTS (SELECT 1 FROM loan_schedules WHERE loan_id = p_loan_id) THEN
    RAISE EXCEPTION 'এই ঋণের সময়সূচি ইতিমধ্যে তৈরি আছে। পরিবর্তনের জন্য বিদ্যমান সময়সূচি মুছুন।';
  END IF;

  IF v_loan.total_installments IS NULL OR v_loan.total_installments <= 0 THEN
    RAISE EXCEPTION 'মোট কিস্তির সংখ্যা নির্ধারণ করুন';
  END IF;

  v_opening_prin := COALESCE(v_loan.opening_outstanding, v_loan.principal);
  v_total_inst   := COALESCE(v_loan.installment_amount,
                             v_opening_prin / v_loan.total_installments);

  -- Monthly interest rate
  v_month_interest := v_loan.interest_rate / 100.0;

  FOR i IN 1..v_loan.total_installments LOOP
    -- Compute due date
    IF v_loan.first_installment_date IS NOT NULL THEN
      v_due_date := v_loan.first_installment_date + ((i - 1) * interval '1 month');
    ELSE
      v_due_date := COALESCE(v_loan.start_date, now()::date) + (i * interval '1 month');
    END IF;

    v_interest_comp  := ROUND(v_opening_prin * v_month_interest, 2);
    v_principal_comp := CASE
      WHEN i < v_loan.total_installments THEN v_total_inst - v_interest_comp
      ELSE v_opening_prin  -- final installment clears remaining principal
    END;
    v_closing_prin   := GREATEST(0, v_opening_prin - v_principal_comp);

    INSERT INTO loan_schedules (
      loan_id, installment_no, due_date,
      opening_principal, principal_component, interest_component,
      other_charges, total_installment, closing_principal,
      status, created_by
    ) VALUES (
      p_loan_id, i, v_due_date,
      v_opening_prin, v_principal_comp, v_interest_comp,
      0, v_total_inst, v_closing_prin,
      CASE WHEN v_due_date < now()::date THEN 'overdue' ELSE 'pending' END,
      p_created_by
    );

    v_opening_prin := v_closing_prin;
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- =============================================================================
-- 7. fn_record_loan_installment
--    Records an installment payment: posts txn + creates loan_installment_payment.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_record_loan_installment(
  p_schedule_id      uuid,
  p_amount_paid      numeric,
  p_principal_paid   numeric,
  p_interest_paid    numeric,
  p_other_charges    numeric,
  p_payment_account  uuid,
  p_entry_date       date,
  p_notes            text DEFAULT NULL,
  p_created_by       uuid DEFAULT auth.uid()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_sched   loan_schedules%ROWTYPE;
  v_loan    loans%ROWTYPE;
  v_party   parties%ROWTYPE;
  v_txn_id  uuid;
  v_txn_no  text;
  v_seq     integer;
  v_total_paid numeric;
BEGIN
  IF NOT fn_is_admin(p_created_by) THEN
    RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন কিস্তি নথিভুক্ত করতে পারবেন';
  END IF;

  SELECT * INTO v_sched FROM loan_schedules WHERE id = p_schedule_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'কিস্তি পাওয়া যায়নি'; END IF;

  SELECT * INTO v_loan FROM loans WHERE id = v_sched.loan_id;
  SELECT * INTO v_party FROM parties WHERE id = v_loan.party_id;

  -- Generate txn_no
  SELECT COALESCE(MAX(CAST(SUBSTRING(txn_no FROM 'TXN-\d{8}-(\d+)') AS integer)), 0) + 1
  INTO v_seq
  FROM transactions
  WHERE txn_no LIKE 'TXN-' || TO_CHAR(p_entry_date, 'YYYYMMDD') || '-%';

  v_txn_no := 'TXN-' || TO_CHAR(p_entry_date, 'YYYYMMDD') || '-' || LPAD(v_seq::text, 4, '0');

  INSERT INTO transactions (
    txn_no, entry_date, entry_type, party_id,
    amount_input, payment_account_id,
    reference, description,
    status, created_by
  ) VALUES (
    v_txn_no, p_entry_date, 'loan_installment', v_loan.party_id,
    p_amount_paid, p_payment_account,
    v_loan.reference_id,
    COALESCE(p_notes, 'ঋণ কিস্তি — ' || v_loan.reference_id || ' — কিস্তি #' || v_sched.installment_no),
    'posted', p_created_by
  ) RETURNING id INTO v_txn_id;

  INSERT INTO loan_installment_payments (
    schedule_id, transaction_id, amount_paid,
    principal_paid, interest_paid, other_charges_paid,
    payment_date, notes
  ) VALUES (
    p_schedule_id, v_txn_id, p_amount_paid,
    p_principal_paid, p_interest_paid, p_other_charges,
    p_entry_date, p_notes
  );

  -- Update schedule status
  SELECT COALESCE(SUM(amount_paid), 0) INTO v_total_paid
  FROM loan_installment_payments WHERE schedule_id = p_schedule_id;

  UPDATE loan_schedules
  SET status = CASE
        WHEN v_total_paid >= total_installment THEN 'paid'
        WHEN v_total_paid > 0                  THEN 'partial'
        ELSE status
      END
  WHERE id = p_schedule_id;

  RETURN v_txn_id;
END;
$$;

-- =============================================================================
-- 8. fn_mark_overdue_installments — call daily (or on page load)
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_mark_overdue_installments()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE v_count integer;
BEGIN
  UPDATE loan_schedules
  SET status = 'overdue'
  WHERE status = 'pending'
    AND due_date < now()::date;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- =============================================================================
-- 9. fn_save_investor_bill_adjustment — super_admin edits adjustment on a bill
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_save_investor_bill_adjustment(
  p_bill_id          uuid,
  p_adjustment_amount numeric,
  p_adjustment_reason text,
  p_custom_capital    numeric DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_bill investor_weekly_bills%ROWTYPE;
BEGIN
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন সমন্বয় করতে পারবেন';
  END IF;

  SELECT * INTO v_bill FROM investor_weekly_bills WHERE id = p_bill_id;
  IF v_bill.status NOT IN ('draft','pending_approval') THEN
    RAISE EXCEPTION 'অনুমোদিত বিলে সমন্বয় করা সম্ভব নয়';
  END IF;

  UPDATE investor_weekly_bills
  SET adjustment_amount  = p_adjustment_amount,
      adjustment_reason  = p_adjustment_reason,
      capital_basis      = COALESCE(p_custom_capital, capital_basis),
      final_amount       = calculated_amount + p_adjustment_amount,
      updated_at         = now()
  WHERE id = p_bill_id;
END;
$$;

-- Grant execute to authenticated
GRANT EXECUTE ON FUNCTION fn_get_investor_applicable_rate(uuid, date)              TO authenticated;
GRANT EXECUTE ON FUNCTION fn_generate_weekly_investor_bills(date, uuid)            TO authenticated;
GRANT EXECUTE ON FUNCTION fn_approve_investor_bill(uuid, text)                     TO authenticated;
GRANT EXECUTE ON FUNCTION fn_waive_investor_bill(uuid, text)                       TO authenticated;
GRANT EXECUTE ON FUNCTION fn_record_investor_payment(uuid, numeric, uuid, date, text, jsonb, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION fn_generate_loan_schedule(uuid, uuid)                    TO authenticated;
GRANT EXECUTE ON FUNCTION fn_record_loan_installment(uuid, numeric, numeric, numeric, numeric, uuid, date, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION fn_mark_overdue_installments()                           TO authenticated;
GRANT EXECUTE ON FUNCTION fn_save_investor_bill_adjustment(uuid, numeric, text, numeric) TO authenticated;
