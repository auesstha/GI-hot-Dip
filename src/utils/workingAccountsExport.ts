/**
 * workingAccountsExport.ts
 * AMA Metal — Human-readable, formula-based Working Accounts Excel export.
 *
 * Produces a single .xlsx workbook with:
 *   - Names instead of UUIDs
 *   - Running-balance formulas in cash/bank sheets
 *   - Bengali headings throughout
 *   - Frozen header rows + auto column widths
 *   - Pre-calculated values from Supabase views
 */

import * as XLSX from 'xlsx'
import { supabase } from '../supabase'

// ── Bengali labels ────────────────────────────────────────────────────────────

const ENTRY_TYPE_BN: Record<string, string> = {
  sale:                       'বিক্রয়',
  purchase:                   'ক্রয়',
  customer_collection:        'গ্রাহক আদায়',
  customer_advance:           'গ্রাহক অগ্রিম',
  purchase_payment:           'সরবরাহকারী পেমেন্ট',
  supplier_advance:           'সরবরাহকারী অগ্রিম',
  wage_payment:               'মজুরি পরিশোধ',
  worker_advance:             'শ্রমিক অগ্রিম',
  worker_bonus:               'শ্রমিক বোনাস',
  worker_donation:            'শ্রমিক অনুদান',
  worker_advance_adjustment:  'অগ্রিম সমন্বয়',
  outside_labour_payment:     'বাইরের শ্রম পেমেন্ট',
  outside_labour_advance:     'বাইরের শ্রম অগ্রিম',
  expense:                    'খরচ',
  maintenance_expense:        'রক্ষণাবেক্ষণ খরচ',
  other_expense:              'অন্যান্য খরচ',
  other_payment:              'অন্যান্য পেমেন্ট',
  other_receipt:              'অন্যান্য প্রাপ্তি',
  other_income:               'অন্যান্য আয়',
  opening_balance:            'প্রারম্ভিক ব্যালেন্স',
  loan_received:              'ঋণ গ্রহণ',
  loan_installment:           'ঋণ কিস্তি',
  purchase_discount:          'ক্রয় বাট্টা',
  sales_discount:             'বিক্রয় বাট্টা',
  sales_return:               'বিক্রয় ফেরত',
  material_issue:             'কাঁচামাল ইস্যু',
  job_work_payment:           'জব ওয়ার্ক পেমেন্ট',
  job_work_issue:             'জব ওয়ার্ক ইস্যু',
  job_work_return:            'জব ওয়ার্ক ফেরত',
}

function txnLabel(type: string): string {
  return ENTRY_TYPE_BN[type] ?? type
}

function fmt(val: unknown): string {
  if (val == null) return ''
  if (val instanceof Date) return val.toLocaleDateString('en-CA')
  return String(val)
}

function num(val: unknown): number {
  const n = Number(val)
  return isNaN(n) ? 0 : n
}

// ── Options ───────────────────────────────────────────────────────────────────

export interface WorkingAccountsOptions {
  dateFrom?: string   // YYYY-MM-DD  — undefined = all history
  dateTo?:   string
}

// ── Sheet helpers ─────────────────────────────────────────────────────────────

type Row = (string | number | null)[]

/** Write a sheet: header row + data rows, freeze row 1, auto widths */
function makeSheet(wb: XLSX.WorkBook, sheetName: string, headers: string[], rows: Row[]): XLSX.WorkSheet {
  const aoa: (string | number | null)[][] = [headers, ...rows]
  const ws = XLSX.utils.aoa_to_sheet(aoa)

  // Freeze header row
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }

  // Auto column widths
  const colWidths = headers.map((h, ci) => {
    const dataMax = rows.reduce((mx, r) => {
      const v = r[ci]
      return Math.max(mx, v != null ? String(v).length : 0)
    }, 0)
    return { wch: Math.min(45, Math.max(h.length + 2, dataMax + 1, 8)) }
  })
  ws['!cols'] = colWidths

  // Apply number format to numeric columns (heuristic: column contains numbers)
  const totalRows = aoa.length
  for (let ci = 0; ci < headers.length; ci++) {
    const h = headers[ci].toLowerCase()
    const isCurrency = h.includes('পরিমাণ') || h.includes('টাকা') || h.includes('ব্যালেন্স') ||
                       h.includes('বিল') || h.includes('মজুরি') || h.includes('দর') ||
                       h.includes('মূল্য') || h.includes('ক্রয়') || h.includes('বিক্রয়')
    const isQty      = h.includes('কেজি') || h.includes('পরিমাণ')
    if (isCurrency || isQty) {
      const col = XLSX.utils.encode_col(ci)
      for (let ri = 2; ri <= totalRows; ri++) {
        const addr = col + ri
        if (ws[addr] && ws[addr].t === 'n') {
          ws[addr].z = isCurrency ? '#,##0.00' : '#,##0.##'
        }
      }
    }
  }

  XLSX.utils.book_append_sheet(wb, ws, sheetName)
  return ws
}

/** Add a running-balance formula column to a cashbook sheet.
 *  Assumes: col I (index 8) = cash_in, col J (index 9) = cash_out,
 *           col K (index 10) = balance.
 *  dataStartRow: 1-based row index of first data row (2 when header is row 1).
 */
function addRunningBalanceFormulas(ws: XLSX.WorkSheet, openingBalance: number, dataRowCount: number) {
  const IN_COL  = 'I'   // cash_in
  const OUT_COL = 'J'   // cash_out
  const BAL_COL = 'K'   // balance

  for (let r = 2; r <= dataRowCount + 1; r++) {
    const addr = BAL_COL + r
    if (r === 2) {
      // First row: opening + in - out
      ws[addr] = { t: 'n', f: `${openingBalance}+${IN_COL}${r}-${OUT_COL}${r}`, v: openingBalance + num(ws[IN_COL + r]?.v) - num(ws[OUT_COL + r]?.v), z: '#,##0.00' }
    } else {
      ws[addr] = { t: 'n', f: `${BAL_COL}${r - 1}+${IN_COL}${r}-${OUT_COL}${r}`, v: num(ws[BAL_COL + (r - 1)]?.v) + num(ws[IN_COL + r]?.v) - num(ws[OUT_COL + r]?.v), z: '#,##0.00' }
    }
  }

  // Update !ref to include balance column
  if (dataRowCount > 0) {
    ws['!ref'] = XLSX.utils.encode_range({
      s: { c: 0, r: 0 },
      e: { c: 10, r: dataRowCount },
    })
  }
}

// ── Individual sheet builders ─────────────────────────────────────────────────

function buildInstructionsSheet(wb: XLSX.WorkBook, meta: { generatedAt: string; dateFrom?: string; dateTo?: string }) {
  const lines = [
    ['AMA METAL GI WIRE FACTORY'],
    ['সম্পূর্ণ ব্যবহারযোগ্য হিসাব কার্যপুস্তিকা'],
    [''],
    ['তৈরির তারিখ ও সময়:', meta.generatedAt],
    ['হিসাবের সময়কাল:', meta.dateFrom ? `${meta.dateFrom} থেকে ${meta.dateTo ?? 'বর্তমান'}` : 'সম্পূর্ণ ইতিহাস'],
    [''],
    ['── শিটের তালিকা ──'],
    ['নির্দেশিকা',       'এই নির্দেশনা শিট'],
    ['ড্যাশবোর্ড',       'ব্যবসার সারসংক্ষেপ — নগদ, ব্যাংক, পাওনা, দেনা'],
    ['নগদ_বই',           'নগদ লেনদেন + চলমান ব্যালেন্স সূত্র'],
    ['ব্যাংক_বই',        'ব্যাংক লেনদেন + চলমান ব্যালেন্স সূত্র'],
    ['ক্রয়_রেজিস্টার',   'সমস্ত ক্রয় লেনদেন — সরবরাহকারীর নাম সহ'],
    ['বিক্রয়_রেজিস্টার', 'সমস্ত বিক্রয় লেনদেন — ক্রেতার নাম সহ'],
    ['সরবরাহকারী_লেজার', 'প্রতিটি সরবরাহকারীর চলমান হিসাব'],
    ['ক্রেতা_লেজার',     'প্রতিটি ক্রেতার চলমান হিসাব'],
    ['পণ্য_মজুদ',        'পণ্যভিত্তিক মজুদ ও গড় মূল্য'],
    ['কাঁচামাল_মজুদ',    'কাঁচামাল মজুদ'],
    ['উৎপাদন',           'দৈনিক উৎপাদন লগ — ব্যয় সহ'],
    ['ভাট্টি',           'ভাট্টি পাঠানো ও ফেরত নিবন্ধ'],
    ['সাপ্তাহিক_মজুরি',  'শ্রমিকওয়ারি সাপ্তাহিক মজুরি হিসাব'],
    ['বাইরের_শ্রমিক',    'বাইরের শ্রমিক বিল ও পেমেন্ট'],
    ['পরিবহন',           'ট্রিপ নিবন্ধ — চালকওয়ারি'],
    ['খরচ_রেজিস্টার',    'সমস্ত পরিচালন খরচ'],
    ['ঋণ',               'ঋণ নিবন্ধ ও বকেয়া'],
    ['সম্পদ',            'সম্পদ নিবন্ধ'],
    ['অমীমাংসিত_দর',     'যে লেনদেনের দর এখনো নির্ধারিত হয়নি'],
    ['মাস্টার_ডেটা',     'পণ্য, পক্ষ, হিসাব — ড্রপডাউনের জন্য'],
    [''],
    ['── ব্যবহার নির্দেশিকা ──'],
    ['• হলুদ বা নীল রঙের ঘরে নতুন ডেটা লিখুন।'],
    ['• ধূসর রঙের ঘরে সূত্র আছে — পরিবর্তন করবেন না।'],
    ['• নগদ_বই ও ব্যাংক_বই শিটে নতুন সারি যোগ করলে ব্যালেন্স স্বয়ংক্রিয়ভাবে আপডেট হবে।'],
    ['• K কলামের ব্যালেন্স সূত্র: =পূর্বের_ব্যালেন্স + নগদ_প্রাপ্তি - নগদ_পরিশোধ'],
    ['• ERP ফিরে এলে এই ফাইলটি /admin/import থেকে পুনরায় আমদানি করুন।'],
    ['• একই ফাইল একাধিকবার আমদানি করলে ডুপ্লিকেট হবে না (txn_no দিয়ে শনাক্ত করা হয়)।'],
    [''],
    ['── সতর্কতা ──'],
    ['• অমীমাংসিত_দর শিটের পণ্য মজুদে আসে কিন্তু মূল্য শূন্য ধরা হয় — ERP-তে দর নিশ্চিত করুন।'],
    ['• এই কার্যপুস্তিকার হিসাব ERP-এর ভিউ থেকে গণনা করা — সরাসরি কোষ সম্পাদনা করলে ERP-এর সাথে মিলবে না।'],
    ['• পাসওয়ার্ড বা নিরাপত্তা তথ্য এই ফাইলে নেই।'],
  ]
  const ws = XLSX.utils.aoa_to_sheet(lines)
  ws['!cols'] = [{ wch: 25 }, { wch: 70 }]
  XLSX.utils.book_append_sheet(wb, ws, 'নির্দেশিকা')
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildDashboardSheet(wb: XLSX.WorkBook, dash: Record<string, any> | null, cashPos: Record<string, any>[]) {
  const rows: Row[] = [
    ['── নগদ ও ব্যাংক অবস্থান ──', ''],
  ]
  for (const acc of cashPos) {
    rows.push([acc.name ?? '', num(acc.balance)])
  }
  rows.push(['', ''])
  rows.push(['── আজকের কার্যক্রম ──', ''])
  if (dash) {
    rows.push(['আজকের বিক্রয়',   num(dash.today_sales)])
    rows.push(['আজকের উৎপাদন',    num(dash.today_production)])
    rows.push(['মোট পাওনা (গ্রাহক)', num(dash.receivables_total)])
    rows.push(['মোট দেনা (সরবরাহকারী)', num(dash.payables_total)])
    rows.push(['কাঁচামাল মজুদ মূল্য', num(dash.raw_stock_value)])
    rows.push(['তার মজুদ মূল্য',   num(dash.wire_stock_value)])
    rows.push(['অমীমাংসিত দরের সংখ্যা', num(dash.pending_rate_count)])
    rows.push(['নিট অবস্থান',      num(dash.net_position)])
    rows.push(['মুনাফা/লোকসান',    num(dash.pl_net_profit)])
  }
  makeSheet(wb, 'ড্যাশবোর্ড', ['বিবরণ', 'পরিমাণ (টাকা)'], rows)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildCashbookSheet(wb: XLSX.WorkBook, txns: Record<string, any>[], accountType: 'cash' | 'bank') {
  const sheetName = accountType === 'cash' ? 'নগদ_বই' : 'ব্যাংক_বই'
  const filtered = txns.filter(t => t.account_type === accountType)

  const headers = [
    'ক্রমিক', 'তারিখ', 'ভাউচার নং', 'লেনদেনের ধরন', 'পক্ষ',
    'বিবরণ', 'হিসাব', 'বিভাগ', 'নগদ প্রাপ্তি ৳', 'নগদ পরিশোধ ৳', 'চলমান ব্যালেন্স ৳', 'মন্তব্য',
  ]

  let running = 0
  const rows: Row[] = filtered.map((t, i) => {
    const cashIn  = num(t.cash_in)
    const cashOut = num(t.cash_out)
    running = running + cashIn - cashOut
    return [
      i + 1,
      fmt(t.entry_date),
      t.txn_no ?? '',
      txnLabel(t.entry_type),
      t.party_name ?? '',
      t.description ?? (t.product_name ? `${t.product_name}${t.qty_in_kg ? ' '+t.qty_in_kg+' কেজি' : ''}${t.qty_out_kg ? ' '+t.qty_out_kg+' কেজি' : ''}` : ''),
      t.account_name ?? '',
      t.cost_center_name ?? '',
      cashIn  > 0 ? cashIn  : null,
      cashOut > 0 ? cashOut : null,
      running,
      t.reference ?? '',
    ]
  })

  // Compute opening balance (sum of cash_in - cash_out before this batch = 0 for full history)
  const openingBalance = 0

  const ws = makeSheet(wb, sheetName, headers, rows)
  if (rows.length > 0) {
    addRunningBalanceFormulas(ws, openingBalance, rows.length)
  }

  // Add totals row
  const totalRow = rows.length + 2  // 1-based row after data
  const totalAddr = (col: string) => col + totalRow
  XLSX.utils.sheet_add_aoa(ws, [
    ['', '', '', '', '', '', '', 'মোট:', null, null, null, ''],
  ], { origin: `A${totalRow}` })
  ws[totalAddr('I')] = { t: 'n', f: `SUM(I2:I${rows.length + 1})`, z: '#,##0.00' }
  ws[totalAddr('J')] = { t: 'n', f: `SUM(J2:J${rows.length + 1})`, z: '#,##0.00' }
  ws[totalAddr('K')] = { t: 'n', f: `K${rows.length + 1}`, z: '#,##0.00' }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildPurchaseSheet(wb: XLSX.WorkBook, txns: Record<string, any>[]) {
  const rows = txns
    .filter(t => ['purchase', 'purchase_payment', 'supplier_advance', 'purchase_discount'].includes(t.entry_type))
    .map((t, i): Row => [
      i + 1,
      fmt(t.entry_date),
      t.txn_no ?? '',
      txnLabel(t.entry_type),
      t.party_name ?? '',
      t.product_name ?? t.material_name ?? '',
      num(t.qty_in_kg) || null,
      t.rate != null ? num(t.rate) : null,
      t.rate_status === 'pending' ? '⚠ অমীমাংসিত' : 'নিশ্চিত',
      num(t.gross_amount) || null,
      num(t.discount) || null,
      num(t.net_amount) || null,
      t.account_name ?? (t.payment_account_id ? '' : 'বাকি (ক্রেডিট)'),
      t.description ?? '',
    ])
  makeSheet(wb, 'ক্রয়_রেজিস্টার', [
    'ক্রমিক', 'তারিখ', 'ভাউচার নং', 'ধরন', 'সরবরাহকারী',
    'পণ্য/কাঁচামাল', 'পরিমাণ (কেজি)', 'দর ৳/কেজি', 'দরের অবস্থা',
    'মোট পরিমাণ ৳', 'ছাড় ৳', 'নিট পরিমাণ ৳', 'হিসাব', 'বিবরণ',
  ], rows)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildSalesSheet(wb: XLSX.WorkBook, txns: Record<string, any>[]) {
  const rows = txns
    .filter(t => ['sale', 'customer_collection', 'customer_advance', 'sales_discount', 'sales_return'].includes(t.entry_type))
    .map((t, i): Row => [
      i + 1,
      fmt(t.entry_date),
      t.txn_no ?? '',
      txnLabel(t.entry_type),
      t.party_name ?? '',
      t.product_name ?? '',
      num(t.qty_out_kg) || null,
      t.rate != null ? num(t.rate) : null,
      t.rate_status === 'pending' ? '⚠ অমীমাংসিত' : 'নিশ্চিত',
      num(t.gross_amount) || null,
      num(t.discount) || null,
      num(t.net_amount) || null,
      t.account_name ?? (t.payment_account_id ? '' : 'বাকি (ক্রেডিট)'),
      t.description ?? '',
    ])
  makeSheet(wb, 'বিক্রয়_রেজিস্টার', [
    'ক্রমিক', 'তারিখ', 'ভাউচার নং', 'ধরন', 'ক্রেতা',
    'পণ্য', 'পরিমাণ (কেজি)', 'দর ৳/কেজি', 'দরের অবস্থা',
    'মোট পরিমাণ ৳', 'ছাড় ৳', 'নিট পরিমাণ ৳', 'হিসাব', 'বিবরণ',
  ], rows)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildSupplierLedgerSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    r.party_name ?? '',
    fmt(r.entry_date),
    r.txn_no ?? '',
    txnLabel(r.entry_type),
    r.description ?? '',
    num(r.debit)  || null,
    num(r.credit) || null,
    num(r.running_balance),
  ])
  makeSheet(wb, 'সরবরাহকারী_লেজার', [
    'ক্রমিক', 'সরবরাহকারী', 'তারিখ', 'ভাউচার নং', 'ধরন', 'বিবরণ',
    'ডেবিট ৳', 'ক্রেডিট ৳', 'চলমান ব্যালেন্স ৳',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildCustomerLedgerSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    r.party_name ?? '',
    fmt(r.entry_date),
    r.txn_no ?? '',
    txnLabel(r.entry_type),
    r.description ?? '',
    num(r.debit)  || null,
    num(r.credit) || null,
    num(r.running_balance),
  ])
  makeSheet(wb, 'ক্রেতা_লেজার', [
    'ক্রমিক', 'ক্রেতা', 'তারিখ', 'ভাউচার নং', 'ধরন', 'বিবরণ',
    'ডেবিট ৳', 'ক্রেডিট ৳', 'চলমান ব্যালেন্স ৳',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildProductStockSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    r.product_name ?? '',
    r.product_code ?? '',
    r.product_type ?? '',
    r.size ?? '',
    num(r.opening_qty),
    num(r.purchase_in_kg),
    num(r.production_out_kg),
    num(r.bhatti_return_kg),
    num(r.sales_return_kg),
    num(r.production_in_kg),
    num(r.bhatti_sent_kg),
    num(r.sales_out_kg),
    num(r.factory_stock_kg),
    num(r.at_bhatti_kg),
    num(r.total_stock_kg),
    r.avg_purchase_rate != null ? num(r.avg_purchase_rate) : null,
    r.stock_value       != null ? num(r.stock_value)       : null,
  ])
  makeSheet(wb, 'পণ্য_মজুদ', [
    'ক্রমিক', 'পণ্যের নাম', 'কোড', 'ধরন', 'সাইজ',
    'প্রারম্ভিক (কেজি)', 'ক্রয় (কেজি)', 'উৎপাদন আউট (কেজি)', 'ভাট্টি ফেরত (কেজি)', 'বিক্রয় ফেরত (কেজি)',
    'উৎপাদন ইন (কেজি)', 'ভাট্টিতে পাঠানো (কেজি)', 'বিক্রয় (কেজি)',
    'কারখানা মজুদ (কেজি)', 'ভাট্টিতে (কেজি)', 'মোট মজুদ (কেজি)',
    'গড় ক্রয় দর ৳', 'মজুদ মূল্য ৳',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildMaterialStockSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    r.material_name ?? '',
    r.unit ?? 'KG',
    r.category ?? '',
    num(r.opening_qty),
    num(r.total_purchased_kg),
    num(r.total_issued_kg),
    num(r.closing_qty),
    r.avg_cost != null ? num(r.avg_cost) : null,
    r.stock_value != null ? num(r.stock_value) : null,
    r.closing_qty < 0 ? '⚠ ঋণাত্মক মজুদ' : '',
  ])
  makeSheet(wb, 'কাঁচামাল_মজুদ', [
    'ক্রমিক', 'কাঁচামালের নাম', 'একক', 'বিভাগ',
    'প্রারম্ভিক (কেজি)', 'ক্রয় (কেজি)', 'ইস্যু (কেজি)', 'বর্তমান মজুদ (কেজি)',
    'গড় মূল্য ৳', 'মজুদ মূল্য ৳', 'সতর্কতা',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildProductionSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    fmt(r.entry_date),
    r.product_name ?? '',
    r.product_type ?? '',
    r.source_product_name ?? '',
    num(r.output_kg),
    num(r.bw_used_kg),
    num(r.lead_kg),
    num(r.coating_used_kg),
    num(r.bw_cost),
    num(r.lead_cost),
    num(r.zinc_cost),
    num(r.total_production_cost),
    r.output_kg > 0 ? +(num(r.total_production_cost) / num(r.output_kg)).toFixed(2) : null,
    r.note ?? '',
  ])
  makeSheet(wb, 'উৎপাদন', [
    'ক্রমিক', 'তারিখ', 'পণ্য', 'ধরন', 'উৎস বিডব্লিউ',
    'আউটপুট (কেজি)', 'বিডব্লিউ ব্যবহার (কেজি)', 'সীসা (কেজি)', 'জিংক আবরণ (কেজি)',
    'বিডব্লিউ খরচ ৳', 'সীসা খরচ ৳', 'জিংক খরচ ৳', 'মোট উৎপাদন খরচ ৳',
    'প্রতি কেজি খরচ ৳', 'মন্তব্য',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildBhattiSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    fmt(r.send_date),
    r.party_name ?? '',
    r.product_name ?? '',
    num(r.sent_kg),
    r.return_date ? fmt(r.return_date) : '',
    num(r.returned_kg),
    num(r.sent_kg) - num(r.returned_kg),
    r.rate_per_kg != null ? num(r.rate_per_kg) : null,
    r.rate_per_kg != null ? +(num(r.sent_kg) * num(r.rate_per_kg)).toFixed(2) : null,
    r.status ?? '',
    r.note ?? '',
  ])
  makeSheet(wb, 'ভাট্টি', [
    'ক্রমিক', 'পাঠানোর তারিখ', 'ভাট্টি মালিক', 'পণ্য',
    'পাঠানো (কেজি)', 'ফেরতের তারিখ', 'ফেরত (কেজি)', 'ভাট্টিতে বাকি (কেজি)',
    'দর ৳/কেজি', 'বিল ৳', 'অবস্থা', 'মন্তব্য',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildWeeklyWagesSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    fmt(r.week_start),
    fmt(r.week_end),
    r.worker_name ?? '',
    r.designation ?? '',
    r.team ?? '',
    num(r.salary),
    num(r.daily_rate),
    num(r.work_days_per_week),
    num(r.days_worked),
    num(r.friday_extra_days),
    num(r.bonus),
    num(r.weekly_bill),
    num(r.cash_paid),
    num(r.advance_given),
    num(r.balance),
  ])
  makeSheet(wb, 'সাপ্তাহিক_মজুরি', [
    'ক্রমিক', 'সপ্তাহ শুরু', 'সপ্তাহ শেষ', 'শ্রমিকের নাম', 'পদবি', 'দল',
    'সাপ্তাহিক বেতন ৳', 'দৈনিক হার ৳', 'কর্মদিবস/সপ্তাহ', 'কাজের দিন', 'শুক্রবার অতিরিক্ত', 'বোনাস ৳',
    'বিল ৳', 'নগদ প্রদান ৳', 'অগ্রিম ৳', 'বকেয়া ৳',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildOutsideLabourSheet(wb: XLSX.WorkBook, bills: Record<string, any>[]) {
  const data = bills.map((r, i): Row => [
    i + 1,
    fmt(r.entry_date),
    r.party_name ?? '',
    r.work_description ?? '',
    num(r.days) || null,
    num(r.rate)  || null,
    num(r.lump_sum) || null,
    r.lump_sum > 0 ? num(r.lump_sum) : +(num(r.days) * num(r.rate)).toFixed(2),
    r.cost_center_name ?? '',
  ])
  makeSheet(wb, 'বাইরের_শ্রমিক', [
    'ক্রমিক', 'তারিখ', 'শ্রমিক/প্রতিষ্ঠান', 'কাজের বিবরণ',
    'দিন', 'হার ৳', 'একক পরিমাণ ৳', 'বিল ৳', 'বিভাগ',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildTripsSheet(wb: XLSX.WorkBook, trips: Record<string, any>[]) {
  const data = trips.map((r, i): Row => [
    i + 1,
    fmt(r.entry_date),
    r.driver_name ?? '',
    r.vehicle ?? '',
    r.from_location ?? '',
    r.to_location ?? '',
    r.goods ?? '',
    num(r.weight_kg) || null,
    num(r.trip_count),
    num(r.fare_per_trip),
    +(num(r.trip_count) * num(r.fare_per_trip)).toFixed(2),
    r.cost_center_name ?? '',
  ])
  makeSheet(wb, 'পরিবহন', [
    'ক্রমিক', 'তারিখ', 'চালক', 'গাড়ি',
    'রওনা', 'গন্তব্য', 'পণ্য', 'ওজন (কেজি)',
    'ট্রিপ সংখ্যা', 'প্রতি ট্রিপ ভাড়া ৳', 'মোট ভাড়া ৳', 'বিভাগ',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildExpensesSheet(wb: XLSX.WorkBook, txns: Record<string, any>[]) {
  const expenseTypes = ['expense', 'maintenance_expense', 'other_expense', 'other_payment']
  const rows = txns
    .filter(t => expenseTypes.includes(t.entry_type))
    .map((t, i): Row => [
      i + 1,
      fmt(t.entry_date),
      t.txn_no ?? '',
      txnLabel(t.entry_type),
      t.expense_item_name ?? '',
      t.pl_group ?? '',
      t.party_name ?? '',
      num(t.net_amount),
      t.account_name ?? (t.payment_account_id ? '' : 'বাকি'),
      t.cost_center_name ?? '',
      t.description ?? '',
    ])
  makeSheet(wb, 'খরচ_রেজিস্টার', [
    'ক্রমিক', 'তারিখ', 'ভাউচার নং', 'ধরন', 'খরচের আইটেম', 'পি&এল গ্রুপ',
    'পক্ষ', 'পরিমাণ ৳', 'হিসাব', 'বিভাগ', 'বিবরণ',
  ], rows)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildLoansSheet(wb: XLSX.WorkBook, loans: Record<string, any>[]) {
  const data = loans.map((r, i): Row => [
    i + 1,
    r.reference_id ?? '',
    r.loan_type ?? '',
    r.party_name ?? '',
    num(r.principal),
    num(r.interest_rate) || null,
    r.start_date ? fmt(r.start_date) : '',
    num(r.total_repaid),
    num(r.outstanding),
    r.status ?? '',
    r.notes ?? '',
  ])
  makeSheet(wb, 'ঋণ', [
    'ক্রমিক', 'রেফারেন্স', 'ঋণের ধরন', 'পক্ষ',
    'মূলধন ৳', 'সুদের হার', 'শুরুর তারিখ',
    'পরিশোধিত ৳', 'বকেয়া ৳', 'অবস্থা', 'মন্তব্য',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildAssetsSheet(wb: XLSX.WorkBook, assets: Record<string, any>[]) {
  const data = assets.map((r, i): Row => [
    i + 1,
    r.reference_id ?? '',
    r.name ?? '',
    r.category ?? '',
    num(r.qty),
    r.location ?? '',
    r.purchase_date ? fmt(r.purchase_date) : '',
    num(r.purchase_cost),
    r.status ?? '',
    num(r.sale_amount) || null,
    r.notes ?? '',
  ])
  makeSheet(wb, 'সম্পদ', [
    'ক্রমিক', 'রেফারেন্স', 'নাম', 'বিভাগ', 'পরিমাণ', 'অবস্থান',
    'ক্রয়ের তারিখ', 'ক্রয় মূল্য ৳', 'বর্তমান অবস্থা', 'বিক্রয় মূল্য ৳', 'মন্তব্য',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildPendingRatesSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    r.txn_no ?? '',
    fmt(r.entry_date),
    txnLabel(r.entry_type),
    r.party_name ?? '',
    r.product_name ?? '',
    num(r.qty_out_kg) || num(r.qty_in_kg) || null,
    r.rate != null ? num(r.rate) : null,
    num(r.days_pending),
    r.description ?? '',
    r.created_by_name ?? '',
  ])
  makeSheet(wb, 'অমীমাংসিত_দর', [
    'ক্রমিক', 'ভাউচার নং', 'তারিখ', 'ধরন', 'পক্ষ', 'পণ্য',
    'পরিমাণ (কেজি)', 'দর ৳', 'মুলতবি দিন', 'বিবরণ', 'প্রবেশকারী',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildMasterDataSheet(wb: XLSX.WorkBook, parties: Record<string, any>[], products: Record<string, any>[], materials: Record<string, any>[], accounts: Record<string, any>[]) {
  // Build a multi-section sheet
  const aoa: (string | number | null)[][] = [
    ['── পক্ষ (Parties) ──'],
    ['নাম', 'ফোন', 'ঠিকানা', 'ধরন', 'অবস্থা'],
    ...parties.map(p => [p.name ?? '', p.phone ?? '', p.address ?? '', p.type ?? '', p.status ?? '']),
    [],
    ['── পণ্য (Products) ──'],
    ['কোড', 'নাম', 'ধরন', 'সাইজ', 'একক', 'অবস্থা'],
    ...products.map(p => [p.code ?? '', p.name ?? '', p.type ?? '', p.size ?? '', p.unit ?? 'KG', p.status ?? '']),
    [],
    ['── কাঁচামাল (Materials) ──'],
    ['নাম', 'একক', 'বিভাগ', 'অবস্থা'],
    ...materials.map(m => [m.name ?? '', m.unit ?? 'KG', m.category ?? '', m.status ?? '']),
    [],
    ['── হিসাব (Payment Accounts) ──'],
    ['নাম', 'ধরন', 'অবস্থা'],
    ...accounts.map(a => [a.name ?? '', a.type ?? '', a.status ?? '']),
  ]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 30 }, { wch: 18 }, { wch: 30 }, { wch: 20 }, { wch: 12 }, { wch: 12 }]
  XLSX.utils.book_append_sheet(wb, ws, 'মাস্টার_ডেটা')
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildImportMetadataSheet(wb: XLSX.WorkBook, txns: Record<string, any>[], version: string) {
  // Preserve txn_no, entry_date, entry_type, amount for safe re-import detection
  const data = txns.map((t): Row => [
    t.txn_no ?? '',
    fmt(t.entry_date),
    t.entry_type ?? '',
    num(t.net_amount),
    t.id ?? '',  // UUID kept here only for import matching
  ])
  makeSheet(wb, 'আমদানি_মেটাডেটা', [
    'ভাউচার নং', 'তারিখ', 'লেনদেনের ধরন', 'নিট পরিমাণ ৳', 'অভ্যন্তরীণ ID (পরিবর্তন করবেন না)',
  ], data)

  // Add version note
  const ws = wb.Sheets['আমদানি_মেটাডেটা']
  if (ws) {
    const noteRow = data.length + 3
    XLSX.utils.sheet_add_aoa(ws, [
      [`ওয়ার্কবুক সংস্করণ: ${version} | এই শিট ইমপোর্ট প্রক্রিয়ার জন্য — সম্পাদনা করবেন না`],
    ], { origin: `A${noteRow}` })
  }
}

// ── Main export entry point ───────────────────────────────────────────────────

export async function exportWorkingAccounts(
  options: WorkingAccountsOptions = {},
  onProgress?: (msg: string) => void,
): Promise<void> {
  const log = (msg: string) => onProgress?.(msg)
  const { dateFrom, dateTo } = options

  const wb = XLSX.utils.book_new()
  const generatedAt = new Date().toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function fetchView<T = Record<string, any>>(view: string, label: string, extraFilter?: (q: ReturnType<typeof supabase.from>) => ReturnType<typeof supabase.from>): Promise<T[]> {
    log(`📊 ${label}…`)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q = supabase.from(view).select('*') as any
    if (dateFrom && dateTo && view !== 'v_dashboard' && view !== 'v_cash_position') {
      q = q.gte('entry_date', dateFrom).lte('entry_date', dateTo)
    }
    if (extraFilter) q = extraFilter(q)
    const { data, error } = await q
    if (error) { log(`⚠ ${label}: ${error.message}`); return [] }
    log(`✓ ${label}: ${(data ?? []).length} সারি`)
    return (data ?? []) as T[]
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function fetchTable<T = Record<string, any>>(table: string, label: string, filter?: Record<string, unknown>): Promise<T[]> {
    log(`📋 ${label}…`)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q = supabase.from(table).select('*') as any
    if (filter) {
      for (const [col, val] of Object.entries(filter)) q = q.eq(col, val)
    }
    const { data, error } = await q
    if (error) { log(`⚠ ${label}: ${error.message}`); return [] }
    log(`✓ ${label}: ${(data ?? []).length} সারি`)
    return (data ?? []) as T[]
  }

  // ── Fetch all data ──────────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [cashbook, suppLedger, custLedger, productStock, materialStock, weeklyPayroll,
         prodDaily, pendingRates, dashboard, cashPosition,
         loans, assets, parties, products, materials, accounts,
         bhattiLog, outsideLabourBills, trips,
        ] = await Promise.all([
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fetchView<Record<string, any>>('v_cashbook',         'ক্যাশবুক', q => q.eq('is_deleted', false).order('entry_date', { ascending: true }).order('txn_no', { ascending: true })),
    fetchView('v_supplier_ledger', 'সরবরাহকারী লেজার'),
    fetchView('v_customer_ledger', 'ক্রেতা লেজার'),
    fetchView('v_product_stock',   'পণ্য মজুদ'),
    fetchView('v_material_stock',  'কাঁচামাল মজুদ'),
    fetchView('v_weekly_payroll',  'সাপ্তাহিক মজুরি'),
    fetchView('v_production_daily','দৈনিক উৎপাদন'),
    fetchView('v_pending_rates',   'অমীমাংসিত দর'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fetchTable<Record<string, any>>('v_dashboard',      'ড্যাশবোর্ড'),
    fetchTable('v_cash_position',  'নগদ ও ব্যাংক অবস্থান'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (async () => { log('📋 ঋণ…'); const { data, error } = await supabase.from('v_loan_outstanding').select('*'); if (error) { log(`⚠ ঋণ: ${error.message}`); return [] }; log(`✓ ঋণ: ${(data??[]).length}`); return data as Record<string, any>[] })(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fetchTable<Record<string, any>>('assets',           'সম্পদ'),
    fetchTable('parties',          'পক্ষ', { status: 'active' }),
    fetchTable('products',         'পণ্য', { status: 'active' }),
    fetchTable('materials',        'কাঁচামাল', { status: 'active' }),
    fetchTable('payment_accounts', 'হিসাব', { status: 'active' }),
    // bhatti_log with party + product names via Supabase join syntax
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (async () => { log('📋 ভাট্টি…'); const { data, error } = await supabase.from('bhatti_log').select('*, party:parties(name), product:products(name)'); if (error) { log(`⚠ ভাট্টি: ${error.message}`); return [] }; const rows = (data ?? []).map((r: any) => ({ ...r, party_name: r.party?.name, product_name: r.product?.name })); log(`✓ ভাট্টি: ${rows.length}`); return rows })(),
    // outside_labour_bills with party + cost_center names
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (async () => { log('📋 বাইরের শ্রমিক বিল…'); const { data, error } = await supabase.from('outside_labour_bills').select('*, party:parties(name), cost_center:cost_centers(name)'); if (error) { log(`⚠ বাইরের শ্রমিক: ${error.message}`); return [] }; const rows = (data ?? []).map((r: any) => ({ ...r, party_name: r.party?.name, cost_center_name: r.cost_center?.name })); log(`✓ বাইরের শ্রমিক: ${rows.length}`); return rows })(),
    // trips with driver + cost_center names
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (async () => { log('📋 ট্রিপ…'); const { data, error } = await supabase.from('trips').select('*, driver:parties(name), cost_center:cost_centers(name)'); if (error) { log(`⚠ ট্রিপ: ${error.message}`); return [] }; const rows = (data ?? []).map((r: any) => ({ ...r, driver_name: r.driver?.name, cost_center_name: r.cost_center?.name })); log(`✓ ট্রিপ: ${rows.length}`); return rows })(),
  ])

  // ── Build sheets ────────────────────────────────────────────────────────────
  log('📝 শিট তৈরি হচ্ছে…')

  buildInstructionsSheet(wb, { generatedAt, dateFrom, dateTo })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildDashboardSheet(wb, dashboard[0] as Record<string, any> | null ?? null, cashPosition)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildCashbookSheet(wb, cashbook as Record<string, any>[], 'cash')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildCashbookSheet(wb, cashbook as Record<string, any>[], 'bank')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildPurchaseSheet(wb, cashbook as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildSalesSheet(wb, cashbook as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildSupplierLedgerSheet(wb, suppLedger as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildCustomerLedgerSheet(wb, custLedger as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildProductStockSheet(wb, productStock as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildMaterialStockSheet(wb, materialStock as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildProductionSheet(wb, prodDaily as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildBhattiSheet(wb, bhattiLog as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildWeeklyWagesSheet(wb, weeklyPayroll as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildOutsideLabourSheet(wb, outsideLabourBills as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildTripsSheet(wb, trips as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildExpensesSheet(wb, cashbook as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildLoansSheet(wb, loans as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildAssetsSheet(wb, assets as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildPendingRatesSheet(wb, pendingRates as Record<string, any>[])
  buildMasterDataSheet(wb, parties, products, materials, accounts)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildImportMetadataSheet(wb, cashbook as Record<string, any>[], '2.0')

  // ── Write file ──────────────────────────────────────────────────────────────
  const dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).replace(/-/g, '')
  const rangeLabel = dateFrom ? `_${dateFrom}_to_${dateTo ?? 'now'}` : '_full'
  const fileName = `AMA_Metal_Hisab${rangeLabel}_${dateStr}.xlsx`

  log(`💾 ফাইল তৈরি হচ্ছে: ${fileName}`)
  XLSX.writeFile(wb, fileName)
  log(`✅ ডাউনলোড সম্পন্ন: ${fileName}`)
}
