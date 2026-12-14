-- ============================================================
-- 008_payroll_views.sql
-- Payroll, outside labour, trip, bhatti owner views
-- ============================================================

-- Drop first to avoid column-rename restrictions
drop view if exists v_bhatti_owner_ledger cascade;
drop view if exists v_driver_ledger cascade;
drop view if exists v_outside_labour_ledger cascade;
drop view if exists v_monthly_payroll cascade;
drop view if exists v_weekly_payroll cascade;
drop view if exists v_worker_ledger cascade;

-- ============================================================
-- FIX v_worker_ledger — add balance column
-- balance > 0 = worker should receive (we owe them)
-- ============================================================
create view v_worker_ledger as
select
  w.id          as worker_id,
  p.name        as worker_name,
  w.pay_type,
  w.status      as worker_status,
  -- total bill from attendance
  coalesce((
    select sum(
      (aw.days_worked + aw.friday_extra_days)
        * (sh.salary / sh.paid_days_per_week)
        + aw.bonus
    )
    from attendance_weekly aw
    join lateral (
      select salary, paid_days_per_week
      from salary_history sh2
      where sh2.worker_id = aw.worker_id
        and sh2.effective_from <= aw.week_end
      order by sh2.effective_from desc
      limit 1
    ) sh on true
    where aw.worker_id = w.id
  ), 0)
  +
  coalesce((
    select sum(
      am.bonus
      + sh_m.salary
      - am.absent_days * (sh_m.salary / (sh_m.work_days_per_week * 52.0 / 12.0))
    )
    from attendance_monthly am
    join lateral (
      select salary, work_days_per_week
      from salary_history sh2
      where sh2.worker_id = am.worker_id
        and sh2.effective_from <= (am.month + interval '1 month - 1 day')::date
      order by sh2.effective_from desc
      limit 1
    ) sh_m on true
    where am.worker_id = w.id
  ), 0)                             as total_bill,
  -- total paid (wage_payment, bonus, donation)
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and t.is_deleted = false
  ), 0)                             as total_paid,
  -- total advance
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type = 'worker_advance'
      and t.is_deleted = false
  ), 0)                             as total_advance,
  -- balance = bill - paid - advance  (>0 = worker gets, <0 = overpaid/advance excess)
  (
    coalesce((
      select sum((aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week) + aw.bonus)
      from attendance_weekly aw
      join lateral (select salary, paid_days_per_week from salary_history sh2
        where sh2.worker_id = aw.worker_id and sh2.effective_from <= aw.week_end
        order by sh2.effective_from desc limit 1) sh on true
      where aw.worker_id = w.id
    ), 0)
    +
    coalesce((
      select sum(sh_m.salary - am.absent_days * (sh_m.salary / (sh_m.work_days_per_week * 52.0 / 12.0)) + am.bonus)
      from attendance_monthly am
      join lateral (select salary, work_days_per_week from salary_history sh2
        where sh2.worker_id = am.worker_id
          and sh2.effective_from <= (am.month + interval '1 month - 1 day')::date
        order by sh2.effective_from desc limit 1) sh_m on true
      where am.worker_id = w.id
    ), 0)
  )
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
        and t.is_deleted = false
    ), 0)
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type = 'worker_advance' and t.is_deleted = false
    ), 0)                           as balance
from workers w
join parties p on p.id = w.party_id;


-- ============================================================
-- WEEKLY PAYROLL
-- per attendance row: bill, cash paid that week, advance that week, balance
-- ============================================================
create view v_weekly_payroll as
select
  aw.worker_id,
  p.name                                                        as worker_name,
  aw.week_start,
  aw.week_end,
  sh.salary / sh.paid_days_per_week                            as daily_rate,
  aw.days_worked,
  aw.friday_extra_days,
  aw.bonus,
  -- bill this week
  (aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week)
    + aw.bonus                                                  as bill,
  -- cash payments made in this week window
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and t.entry_date between aw.week_start and aw.week_end
      and t.is_deleted = false
  ), 0)                                                         as cash_paid,
  -- advance given in this week window
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type = 'worker_advance'
      and t.entry_date between aw.week_start and aw.week_end
      and t.is_deleted = false
  ), 0)                                                         as advance,
  -- balance for this week (bill - paid - advance)
  ( (aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week) + aw.bonus )
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t
      where t.party_id = p.id
        and t.entry_type in ('wage_payment','worker_bonus','worker_donation','worker_advance')
        and t.entry_date between aw.week_start and aw.week_end
        and t.is_deleted = false
    ), 0)                                                       as balance
from attendance_weekly aw
join workers  w on w.id = aw.worker_id
join parties  p on p.id = w.party_id
-- latest salary effective on or before week_end
join lateral (
  select salary, paid_days_per_week
  from salary_history sh2
  where sh2.worker_id = aw.worker_id
    and sh2.effective_from <= aw.week_end
  order by sh2.effective_from desc
  limit 1
) sh on true;


-- ============================================================
-- MONTHLY PAYROLL
-- per attendance_monthly row: salary, absent_deduct, bonus, bill, paid, balance
-- ============================================================
create view v_monthly_payroll as
select
  am.worker_id,
  p.name                                                                    as worker_name,
  am.month,
  sh.salary,
  -- daily rate = salary ÷ (work_days_per_week × 52/12)
  -- 6 days/week → 26 working days/month; 5 days/week → 21.67 days/month
  am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0))    as absent_deduct,
  am.bonus,
  -- bill = salary − absent_deduct + bonus
  sh.salary - am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0)) + am.bonus as bill,
  -- cash payments in calendar month
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and date_trunc('month', t.entry_date) = am.month
      and t.is_deleted = false
  ), 0)                                                                     as cash_paid,
  -- balance = bill - cash_paid - advance_this_month
  ( sh.salary - am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0)) + am.bonus )
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t
      where t.party_id = p.id
        and t.entry_type in ('wage_payment','worker_bonus','worker_donation','worker_advance')
        and date_trunc('month', t.entry_date) = am.month
        and t.is_deleted = false
    ), 0)                                                                   as balance
from attendance_monthly am
join workers  w on w.id = am.worker_id
join parties  p on p.id = w.party_id
-- latest salary effective on or before last day of month
join lateral (
  select salary, work_days_per_week
  from salary_history sh2
  where sh2.worker_id = am.worker_id
    and sh2.effective_from <= (am.month + interval '1 month' - interval '1 day')::date
  order by sh2.effective_from desc
  limit 1
) sh on true;


-- ============================================================
-- OUTSIDE LABOUR LEDGER
-- per outside_labour party: bills vs payments
-- ============================================================
create view v_outside_labour_ledger as
select
  p.id          as party_id,
  p.name        as party_name,
  p.phone,
  p.status,
  coalesce(bills.total_bill, 0)  as total_bill,
  coalesce(pays.total_paid, 0)   as total_paid,
  coalesce(bills.total_bill, 0) - coalesce(pays.total_paid, 0) as balance
from parties p
left join (
  select
    party_id,
    sum(case when lump_sum > 0 then lump_sum else days * rate end) as total_bill
  from outside_labour_bills
  group by party_id
) bills on bills.party_id = p.id
left join (
  select
    party_id,
    sum(coalesce(amount_input,
      greatest(coalesce(qty_in_kg,0),coalesce(qty_out_kg,0),0) * coalesce(rate,0)
    ) - coalesce(discount,0)) as total_paid
  from transactions
  where entry_type in ('outside_labour_payment', 'outside_labour_advance')
    and is_deleted = false
  group by party_id
) pays on pays.party_id = p.id
where p.type = 'outside_labour';


-- ============================================================
-- DRIVER LEDGER
-- per driver party: trip fares vs payments
-- ============================================================
create view v_driver_ledger as
select
  p.id          as party_id,
  p.name        as party_name,
  p.phone,
  p.status,
  coalesce(fare.total_fare, 0)   as total_fare,
  coalesce(pays.total_paid, 0)   as total_paid,
  coalesce(fare.total_fare, 0) - coalesce(pays.total_paid, 0) as balance
from parties p
left join (
  select driver_id as party_id,
    sum(trip_count * fare_per_trip) as total_fare
  from trips
  group by driver_id
) fare on fare.party_id = p.id
left join (
  select
    party_id,
    sum(coalesce(amount_input,
      greatest(coalesce(qty_in_kg,0),coalesce(qty_out_kg,0),0) * coalesce(rate,0)
    ) - coalesce(discount,0)) as total_paid
  from transactions
  where entry_type in ('other_payment', 'job_work_payment', 'wage_payment', 'outside_labour_payment')
    and is_deleted = false
  group by party_id
) pays on pays.party_id = p.id
where p.type = 'driver';


-- ============================================================
-- BHATTI OWNER LEDGER
-- per bhatti_owner party: sent/returned stock + bill vs payments
-- ============================================================
create view v_bhatti_owner_ledger as
select
  p.id                                          as party_id,
  p.name                                        as party_name,
  coalesce(sum(bl.sent_kg),          0)         as total_sent_kg,
  coalesce(sum(
    case when bl.status = 'closed'
      then 0
      else bl.sent_kg - bl.returned_kg
    end
  ), 0)                                         as total_at_bhatti_kg,
  coalesce(sum(bl.returned_kg),      0)         as total_returned_kg,
  -- loss = total sent to closed lots minus returned (open lots not counted as loss yet)
  coalesce(sum(
    case when bl.status = 'closed'
      then bl.sent_kg - bl.returned_kg
      else 0
    end
  ), 0)                                         as total_loss_kg,
  -- bill = sum(sent_kg × rate_per_kg) for rows with a confirmed rate
  coalesce(sum(bl.sent_kg * coalesce(bl.rate_per_kg, 0)), 0) as total_bill,
  -- paid = all job_work_payment / outside_labour_payment / advance to this party
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type in (
        'job_work_payment', 'outside_labour_payment', 'outside_labour_advance'
      )
      and t.is_deleted = false
  ), 0)                                         as total_paid,
  coalesce(sum(bl.sent_kg * coalesce(bl.rate_per_kg, 0)), 0)
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t
      where t.party_id = p.id
        and t.entry_type in (
          'job_work_payment', 'outside_labour_payment', 'outside_labour_advance'
        )
        and t.is_deleted = false
    ), 0)                                       as balance
from parties p
left join bhatti_log bl on bl.bhatti_owner_id = p.id
where p.type = 'bhatti_owner'
group by p.id, p.name;
