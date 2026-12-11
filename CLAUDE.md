# CLAUDE.md — AMA METAL GI Wire Factory App

## Git Rules (ALWAYS enforce before every push)
- Run `git config user.email` → must return `au.esstha@gmail.com`
- Run `git remote -v` → must show `https://auesstha@github.com/auesstha/GI-hot-Dip.git`
- Never use `--global` for any git config change
- GitHub account: **auesstha** only

---

## Project Overview
Multi-user mobile-first PWA for AMA METAL (GI wire factory, Bangladesh).  
Replaces a Google Sheets accounting & production system.  
UI: Bengali. Currency: BDT (৳). Weight: KG. Week: Saturday–Friday.

**Stack:** React + Vite + TypeScript, Tailwind CSS, react-router, vite-plugin-pwa,  
@supabase/supabase-js, Supabase (Postgres + Auth + Storage + Realtime), Cloudflare Pages.

**Core rule:** ALL calculations live in Supabase SQL views/functions — never in the frontend.  
**Online-only:** No offline entry. No local queueing.

---

## Database Schema

### `profiles`
```
id              uuid PK FK → auth.users.id
email           text UNIQUE NOT NULL
full_name       text
role            text CHECK IN ('super_admin','admin','staff')
status          text CHECK IN ('pending','active','inactive','deleted') DEFAULT 'pending'
created_at      timestamptz DEFAULT now()
updated_at      timestamptz DEFAULT now()
```
**Rules:** Exactly one `super_admin` (au.esstha@gmail.com). Enforced by trigger:
- INSERT/UPDATE blocked if role='super_admin' and one already exists
- UPDATE/DELETE blocked on the super_admin row

---

### `permissions`
```
id              uuid PK DEFAULT gen_random_uuid()
user_id         uuid FK → profiles.id ON DELETE CASCADE
module          text NOT NULL  -- see module list below
can_view        bool DEFAULT false
can_create      bool DEFAULT false
can_edit        bool DEFAULT false
can_delete      bool DEFAULT false
can_backdate    bool DEFAULT false
can_export      bool DEFAULT false
updated_by      uuid FK → profiles.id
updated_at      timestamptz DEFAULT now()
UNIQUE(user_id, module)
```
**Modules:** cashbook, production, stock, suppliers, customers, workers_payroll,
outside_labour, trips, bhatti, loans, assets, reports, master_data

---

### `audit_log`
```
id              uuid PK DEFAULT gen_random_uuid()
performed_by    uuid FK → profiles.id
action          text NOT NULL  -- e.g. 'approve_user','update_permission','soft_delete_txn','rate_updated'
target_table    text
target_id       uuid
old_value       jsonb
new_value       jsonb
note            text
created_at      timestamptz DEFAULT now()
```

---

### `parties`
```
id              uuid PK DEFAULT gen_random_uuid()
name            text UNIQUE NOT NULL  -- case-insensitive unique enforced by index
phone           text
address         text
type            text CHECK IN ('supplier','customer','worker','outside_labour',
                               'bhatti_owner','driver','lender','investor',
                               'borrower','internal')
opening_due     numeric DEFAULT 0
credit_limit    numeric DEFAULT 0  -- customers only
status          text CHECK IN ('active','inactive') DEFAULT 'active'
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
```

---

### `products`
```
id              uuid PK DEFAULT gen_random_uuid()
code            text UNIQUE NOT NULL
name            text NOT NULL
type            text CHECK IN ('black_wire','black_wire_pora','gi_wire','jhar_wire','scrap')
size            text
unit            text DEFAULT 'KG'
opening_qty     numeric DEFAULT 0
opening_rate    numeric DEFAULT 0
coating_kg_per_1000  numeric DEFAULT 0  -- zinc/lead absorbed; 40 for GI, 0 for Jhar
status          text CHECK IN ('active','inactive') DEFAULT 'active'
created_at      timestamptz DEFAULT now()
```

---

### `materials`
```
id              uuid PK DEFAULT gen_random_uuid()
name            text UNIQUE NOT NULL
unit            text DEFAULT 'KG'
category        text CHECK IN ('raw','packaging')
opening_qty     numeric DEFAULT 0
opening_rate    numeric DEFAULT 0
status          text CHECK IN ('active','inactive') DEFAULT 'active'
created_at      timestamptz DEFAULT now()
```

---

### `expense_items`
```
id              uuid PK DEFAULT gen_random_uuid()
name            text UNIQUE NOT NULL
pl_group        text NOT NULL  -- 'repairs_spares','utilities_rent','food','local_transport',
                               --  'truck','wages_expense','office_other','finance'
status          text CHECK IN ('active','inactive') DEFAULT 'active'
created_at      timestamptz DEFAULT now()
```

---

### `payment_accounts`
```
id              uuid PK DEFAULT gen_random_uuid()
name            text UNIQUE NOT NULL  -- 'Cash in Hand','Bank - Main','Bank - Other'
type            text CHECK IN ('cash','bank')
status          text CHECK IN ('active','inactive') DEFAULT 'active'
```

---

### `cost_centers`
```
id              uuid PK DEFAULT gen_random_uuid()
name            text UNIQUE NOT NULL  -- 'GI PRODUCTION','BHATTI','ADMIN'
status          text CHECK IN ('active','inactive') DEFAULT 'active'
```

---

### `transactions` (Cashbook — the central table)
```
id              uuid PK DEFAULT gen_random_uuid()
txn_no          text UNIQUE NOT NULL  -- auto: TXN-YYYYMMDD-NNNN
entry_date      date NOT NULL  -- business date (used in all reports)
entry_type      text NOT NULL  -- see full list below
party_id        uuid FK → parties.id
product_id      uuid FK → products.id
material_id     uuid FK → materials.id
expense_item_id uuid FK → expense_items.id
qty_in_kg       numeric DEFAULT 0
qty_out_kg      numeric DEFAULT 0
rate            numeric  -- nullable → RATE PENDING when null + qty_out > 0
amount_input    numeric  -- if given, overrides qty×rate
discount        numeric DEFAULT 0
payment_account_id  uuid FK → payment_accounts.id  -- null = credit/non-cash
reference       text     -- invoice/batch/loan/asset ID
description     text
photo_url       text     -- Supabase Storage
cost_center_id  uuid FK → cost_centers.id
bundle_count    integer DEFAULT 0
rate_status     text CHECK IN ('confirmed','pending') DEFAULT 'confirmed'
is_deleted      bool DEFAULT false
deleted_by      uuid FK → profiles.id
deleted_at      timestamptz
created_by      uuid FK → profiles.id NOT NULL
created_at      timestamptz DEFAULT now()
updated_by      uuid FK → profiles.id
updated_at      timestamptz DEFAULT now()
```

**Entry types:**
- Receipt: sale, customer_collection, customer_advance, other_receipt, other_income, opening_balance, loan_received
- Payment: purchase, purchase_payment, supplier_advance, wage_payment, worker_advance, worker_bonus, worker_donation, outside_labour_advance, outside_labour_payment, expense, maintenance_expense, other_expense, loan_installment, other_payment, job_work_payment, sales_return
- Non-cash: purchase_discount, sales_discount, worker_advance_adjustment, material_issue, job_work_issue, job_work_return

---

### `production_log`
```
id              uuid PK DEFAULT gen_random_uuid()
entry_date      date NOT NULL
product_id      uuid FK → products.id  -- must be gi_wire or jhar_wire
source_product_id  uuid FK → products.id  -- BW used; default same-size BW
output_kg       numeric NOT NULL
lead_kg         numeric DEFAULT 0  -- Jhar only
note            text
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
updated_by      uuid FK → profiles.id
updated_at      timestamptz DEFAULT now()
```

---

### `bhatti_log` (outside bhatti)
```
id              uuid PK DEFAULT gen_random_uuid()
send_date       date NOT NULL
bhatti_owner_id uuid FK → parties.id
product_id      uuid FK → products.id  -- BW size
sent_kg         numeric NOT NULL
return_date     date
returned_kg     numeric DEFAULT 0
rate_per_kg     numeric
note            text
status          text CHECK IN ('open','partial','closed') DEFAULT 'open'
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
```

---

### `workers`
```
id              uuid PK DEFAULT gen_random_uuid()
party_id        uuid FK → parties.id  -- party record for ledger
designation     text
pay_type        text CHECK IN ('weekly','monthly')
team            text
status          text CHECK IN ('active','inactive') DEFAULT 'active'
created_at      timestamptz DEFAULT now()
```

### `salary_history`
```
id              uuid PK DEFAULT gen_random_uuid()
worker_id       uuid FK → workers.id
effective_from  date NOT NULL
salary          numeric NOT NULL
work_days_per_week   integer DEFAULT 6
paid_days_per_week   integer DEFAULT 6
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
```

### `attendance_weekly`
```
id              uuid PK DEFAULT gen_random_uuid()
week_start      date NOT NULL  -- Saturday
week_end        date NOT NULL  -- Friday
worker_id       uuid FK → workers.id
days_worked     numeric DEFAULT 0
friday_extra_days  numeric DEFAULT 0
bonus           numeric DEFAULT 0
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
UNIQUE(worker_id, week_start)
```

### `attendance_monthly`  (staff)
```
id              uuid PK DEFAULT gen_random_uuid()
month           date NOT NULL  -- first of month
worker_id       uuid FK → workers.id
absent_days     numeric DEFAULT 0
bonus           numeric DEFAULT 0
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
UNIQUE(worker_id, month)
```

### `outside_labour_bills`
```
id              uuid PK DEFAULT gen_random_uuid()
entry_date      date NOT NULL
party_id        uuid FK → parties.id
work_description  text
days            numeric DEFAULT 0
rate            numeric DEFAULT 0
lump_sum        numeric DEFAULT 0  -- if lump sum, days/rate ignored
cost_center_id  uuid FK → cost_centers.id
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
```

### `trips`
```
id              uuid PK DEFAULT gen_random_uuid()
entry_date      date NOT NULL
driver_id       uuid FK → parties.id
vehicle         text
from_location   text
to_location     text
goods           text
weight_kg       numeric DEFAULT 0
trip_count      integer DEFAULT 1
fare_per_trip   numeric DEFAULT 0
cost_center_id  uuid FK → cost_centers.id
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
```

### `bhatti_fire_log` (own bhatti — optional)
```
id              uuid PK DEFAULT gen_random_uuid()
entry_date      date NOT NULL
fire_no         text
pot_no          text
coil_kg         numeric DEFAULT 0
bhushi_kg       numeric DEFAULT 0
notes           text
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
```

### `loans`
```
id              uuid PK DEFAULT gen_random_uuid()
reference_id    text UNIQUE NOT NULL  -- matches transaction reference
loan_type       text CHECK IN ('received','given','samity','investor','security_deposit')
party_id        uuid FK → parties.id
principal       numeric NOT NULL
interest_rate   numeric DEFAULT 0  -- % per lakh per month (investors)
start_date      date
notes           text
status          text CHECK IN ('active','closed') DEFAULT 'active'
created_at      timestamptz DEFAULT now()
```

### `assets`
```
id              uuid PK DEFAULT gen_random_uuid()
reference_id    text UNIQUE NOT NULL  -- matches transaction reference
name            text NOT NULL
category        text
qty             integer DEFAULT 1
location        text
status          text CHECK IN ('in_use','stored','for_sale','sold','scrapped') DEFAULT 'in_use'
purchase_date   date
purchase_cost   numeric DEFAULT 0
sale_amount     numeric DEFAULT 0
notes           text
created_at      timestamptz DEFAULT now()
```

### `books_closed`
```
id              uuid PK DEFAULT gen_random_uuid()
closed_up_to    date NOT NULL
set_by          uuid FK → profiles.id
set_at          timestamptz DEFAULT now()
```

### `physical_stock_counts`
```
id              uuid PK DEFAULT gen_random_uuid()
count_date      date NOT NULL
item_type       text CHECK IN ('product','material')
product_id      uuid FK → products.id
material_id     uuid FK → materials.id
counted_qty     numeric NOT NULL
system_qty      numeric NOT NULL  -- snapshot at count time
difference      numeric GENERATED ALWAYS AS (counted_qty - system_qty) STORED
notes           text
created_by      uuid FK → profiles.id
created_at      timestamptz DEFAULT now()
```

---

## SQL Views & Functions List

### Stock Views
- `v_product_stock` — per product: opening + purchase_in + production_out + bhatti_return + sales_return − production_in − bhatti_sent − sales − job_work_issue = factory_stock; at_bhatti; total; avg_purchase_rate; stock_value
- `v_material_stock` — per material: opening + purchases − issues − production_lead = stock; weighted_avg_cost; value; flag negative
- `v_product_avg_cost` — weighted average purchase price per product (for production costing)
- `v_bhatti_open` — open bhatti_log rows with sent_kg, returned_kg, at_bhatti_kg

### Ledger Views
- `v_supplier_ledger` — per party (supplier): purchases, payments, discounts, advances → running balance (we_owe / advance)
- `v_customer_ledger` — per party (customer): opening + sales − discounts − returns − received → running balance; credit_limit warning
- `v_worker_ledger` — per worker: total_bill, paid, advance, balance; "শ্রমিক পাবে / কোম্পানি পাবে / পরিশোধ"
- `v_outside_labour_ledger` — bills vs payments per party
- `v_driver_ledger` — trip fares vs payments per driver
- `v_bhatti_owner_ledger` — bhatti bills vs payments per owner
- `v_loan_ledger` — principal, installments, interest, outstanding per loan
- `v_investor_ledger` — capital, monthly returns due, paid, balance per investor

### Payroll Views
- `v_weekly_payroll` — week × worker: daily_rate, days_worked, friday_extra, bonus, bill, cash_paid, advance, balance
- `v_monthly_payroll` — month × staff: salary, absent_deduct, bonus, bill, paid, balance
- `v_outside_labour_weekly` — week × party: bill, paid, balance
- `v_trip_weekly` — week × driver: total_fare, paid, balance

### Production Views
- `v_production_daily` — date, product, source_bw, output_kg, bw_used, lead_used, coating_cost, bw_cost, total_production_cost
- `v_production_monthly` — month, product: total_output, total_bw, total_lead, total_scrap_kg, scrap_pct
- `v_bhatti_statement` — per owner: total_sent, at_bhatti, returned, loss_kg, bill, paid, balance

### Financial Views
- `v_cashbook` — full transaction list with computed gross, net, cash_in, cash_out
- `v_cash_position` — balance per payment_account (opening + cash_in − cash_out)
- `v_pl_summary(start_date, end_date)` — function: income, production_cost by component, opex by group, finance_cost, net_profit, margin
- `v_pl_monthly` — monthly P&L table (12 columns)
- `v_pending_rates` — transactions with rate_status='pending': customer/supplier, date, product, qty, days_pending
- `v_dashboard` — single-row snapshot: cash_in_hand, bank_main, bank_other, today_sales, today_production, receivables_total, payables_total, raw_stock_value, wire_stock_value, pending_rate_count, net_position, pl_net_profit, integrity_diff

### Integrity / Checks
- `v_integrity_checks` — orphan transactions, missing rates, negative stock, purchases without rate, entries outside books_closed
- `fn_net_position()` — assets (cash + stock + receivables) − liabilities (payables + loans)

### RLS Helper Functions
- `fn_has_permission(user_id, module, action)` — returns bool; used in all RLS policies
- `fn_is_active(user_id)` — profiles.status = 'active'
- `fn_can_backdate(user_id)` — role IN ('super_admin','admin') OR permissions.can_backdate
- `fn_today_dhaka()` — returns current date in Asia/Dhaka timezone

---

## Screens List

### Auth
- `/login` — email + password, Bengali labels
- `/register` — email + password + name, shows pending message after submit
- `/pending` — "অ্যাডমিনের অনুমোদনের অপেক্ষায়" holding screen

### Mobile Navigation (bottom bar, 5 tabs)
- এন্ট্রি (Entry)
- উৎপাদন (Production)
- হিসাব (Ledger/Stock)
- রিপোর্ট (Reports)
- আরও (More)

### Entry Screens (`/entry/*`)
- `/entry` — entry type selector (big cards by category)
- `/entry/cashbook` — dynamic form per entry_type (fields change based on type)
- `/entry/production` — production log form
- `/entry/attendance` — weekly/monthly attendance form
- `/entry/outside-labour` — outside labour bill form
- `/entry/trip` — trip register form
- `/entry/bhatti` — outside bhatti send/return form
- `/entry/physical-count` — physical stock count form

### Ledger / Stock Screens (`/ledger/*`)
- `/ledger/cashbook` — full cashbook list, filters, search
- `/ledger/supplier/:id` — supplier statement with running balance
- `/ledger/customer/:id` — customer statement with running balance + credit warning
- `/ledger/worker/:id` — worker ledger with weekly payroll rows
- `/ledger/outside-labour/:id` — outside labour statement
- `/ledger/driver/:id` — driver/trip statement
- `/ledger/bhatti/:id` — bhatti owner statement
- `/ledger/loans` — all loans summary + detail per loan
- `/ledger/investors` — investor capital + returns
- `/stock/products` — product stock cards (factory + at bhatti)
- `/stock/materials` — material stock cards
- `/stock/pending-rates` — rate-pending list

### Reports (`/reports/*`)
- `/reports/pl` — P&L with date range picker + monthly table
- `/reports/dashboard` — dashboard (default landing after login)
- `/reports/production` — monthly production reconciliation
- `/reports/payroll` — weekly/monthly payroll summary
- `/reports/assets` — asset register

### Admin Area (`/admin/*`, wide sidebar layout)
- `/admin/users` — pending approvals + user list + permissions matrix
- `/admin/audit-log` — full audit log with filters
- `/admin/master/products` — product master CRUD
- `/admin/master/materials` — material master CRUD
- `/admin/master/expenses` — expense items + P&L groups CRUD
- `/admin/master/parties` — parties CRUD (all types)
- `/admin/master/workers` — workers + salary history CRUD
- `/admin/master/accounts` — payment accounts CRUD
- `/admin/master/cost-centers` — cost centers CRUD
- `/admin/transactions` — all transactions table (edit, soft-delete, history)
- `/admin/books-closed` — set/view books closed date
- `/admin/import` — Excel/CSV import wizard
- `/admin/backup` — full export to Excel/CSV

---

## Folder Structure

```
ama-gi-full/
├── public/
│   ├── icons/           # PWA icons (192, 512)
│   └── manifest.json    # generated by vite-plugin-pwa
├── src/
│   ├── main.tsx
│   ├── App.tsx          # router root
│   ├── supabase.ts      # supabase client init
│   ├── types/           # TypeScript interfaces matching DB tables
│   │   ├── database.ts  # generated types from supabase
│   │   └── app.ts       # app-specific types
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   ├── useOnline.ts         # connectivity check
│   │   ├── usePermission.ts
│   │   └── useRealtime.ts
│   ├── contexts/
│   │   ├── AuthContext.tsx
│   │   └── OnlineContext.tsx
│   ├── components/
│   │   ├── ui/                  # base components (Button, Input, Select, Card…)
│   │   ├── layout/
│   │   │   ├── MobileLayout.tsx  # bottom nav
│   │   │   └── AdminLayout.tsx   # sidebar
│   │   ├── forms/
│   │   │   ├── TransactionForm.tsx   # dynamic per entry_type
│   │   │   ├── ProductionForm.tsx
│   │   │   ├── AttendanceForm.tsx
│   │   │   └── ConfirmSummary.tsx    # pre-save confirmation
│   │   ├── OfflineBanner.tsx
│   │   └── ProtectedRoute.tsx
│   ├── pages/
│   │   ├── auth/
│   │   │   ├── Login.tsx
│   │   │   ├── Register.tsx
│   │   │   └── Pending.tsx
│   │   ├── entry/
│   │   ├── ledger/
│   │   ├── stock/
│   │   ├── reports/
│   │   └── admin/
│   └── utils/
│       ├── dateUtils.ts       # Asia/Dhaka helpers
│       ├── formatBDT.ts
│       └── exportUtils.ts     # Excel/PDF export
├── supabase/
│   ├── migrations/
│   │   ├── 001_schema.sql
│   │   ├── 002_rls.sql
│   │   ├── 003_views.sql
│   │   ├── 004_functions.sql
│   │   └── 005_seed.sql       # initial master data
│   └── seed/
│       └── products.sql
├── SPEC.md
├── CLAUDE.md
├── index.html
├── vite.config.ts
├── tailwind.config.ts
├── tsconfig.json
└── package.json
```

---

## Phased Build Plan

### Phase 1 — Auth + Master Data
- Supabase project setup (RLS on, email auth on)
- Migration 001: all tables
- Migration 002: RLS policies (profiles, permissions, fn_has_permission)
- Triggers: super_admin guard, updated_at
- Seed: products, materials, expense items, parties, payment accounts, cost centers
- Screens: Login, Register, Pending, /admin/users (approve/reject + permissions matrix)
- ProtectedRoute + AuthContext + OnlineContext
- Admin master data screens (all 6 master modules)
- Mobile bottom nav shell

### Phase 2 — Transactions (Cashbook)
- Migration 003 partial: v_cashbook, v_cash_position, v_pending_rates
- Dynamic TransactionForm (fields per entry_type)
- Online-only gate (useOnline hook, OfflineBanner)
- Back-date enforcement (RLS trigger + UI)
- Pending rate flow (rate_status, rate update by admin)
- Cashbook list screen with filters + search
- Soft delete + audit log on every change

### Phase 3 — Production + Stock
- Production log form + screens
- Migration 003: v_product_stock, v_material_stock, v_product_avg_cost
- v_production_daily, v_production_monthly, v_bhatti_open
- Outside bhatti send/return form + bhatti_statement view
- Stock screens (products, materials, physical count)
- Own bhatti fire log (optional)

### Phase 4 — Supplier & Customer Ledgers
- v_supplier_ledger, v_customer_ledger
- Supplier/Customer list → detail screens with running balance
- Pending rates list on dashboard
- Credit limit warning

### Phase 5 — Workers, Payroll, Outside Labour, Trips, Bhatti
- Attendance entry (weekly + monthly)
- v_weekly_payroll, v_monthly_payroll
- Outside labour bills + v_outside_labour_ledger
- Trip register + v_trip_weekly + v_driver_ledger
- Bhatti owner + v_bhatti_owner_ledger
- Worker ledger screen

### Phase 6 — Loans, Investors, Assets
- Loans master + v_loan_ledger
- Investor ledger + v_investor_ledger
- Asset register screen
- Security deposits, borrowings, loans given

### Phase 7 — P&L, Dashboard, Integrity Checks
- fn_pl_summary, v_pl_monthly
- v_dashboard, fn_net_position
- v_integrity_checks
- P&L report screen (date range + monthly table)
- Dashboard screen (default landing)
- Production monthly reconciliation report
- Payroll summary report
- Books closed date admin screen

### Phase 8 — Import, Export, Reconciliation
- Excel/CSV import wizard (/admin/import) — map columns to tables
- Side-by-side reconciliation with old Google Sheet
- Export any table/report to Excel + PDF
- Weekly full backup export
- PWA final polish: icons, manifest, offline error screen, install prompt

---

## RLS Policy Summary

Every table enforces:
1. `profiles.status = 'active'` (or is super_admin checking own row)
2. `fn_has_permission(auth.uid(), '<module>', '<action>')` for data tables
3. `entry_date = fn_today_dhaka()` for non-admin INSERT (back-date guard)
4. Soft-delete rows hidden from non-admin SELECT (`is_deleted = false`)
5. `profiles` row for super_admin: UPDATE restricted to own non-role fields; DELETE blocked

## Key Constraints / Business Rules
- Never store computed balances — always compute from transactions
- Never hard-delete any row that has been referenced by transactions
- Deactivating a user account never touches their created_by records
- Rate-pending sales reduce stock immediately; receivable = 0 until rate confirmed
- Back-dated entries get `entry_date` (business) ≠ `created_at` (actual); badge shown
- Weekly salary: use latest `salary_history` row with `effective_from ≤ week_end`
- Production: `black_wire_used = output_kg − lead_kg` (Jhar) or `output_kg × (1 − coating/1000)` (GI)
- Avg cost always = weighted average from purchases (never manually set)
- P&L integrity: net_position_change must equal net_profit (dashboard shows diff)
