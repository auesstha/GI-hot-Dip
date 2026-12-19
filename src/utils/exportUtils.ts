import * as XLSX from 'xlsx'

// ── Types ─────────────────────────────────────────────────────────────────────

export type SheetRow = Record<string, unknown>

// ── Bengali column-header map ─────────────────────────────────────────────────

const HEADER_BN: Record<string, string> = {
  id: 'আইডি', created_at: 'তৈরির সময়', updated_at: 'আপডেটের সময়',
  entry_date: 'তারিখ', created_by: 'তৈরিকারী', updated_by: 'আপডেটকারী',
  txn_no: 'লেনদেন নম্বর', entry_type: 'এন্ট্রি ধরন',
  party_id: 'পার্টি আইডি', product_id: 'পণ্য আইডি',
  material_id: 'কাঁচামাল আইডি', expense_item_id: 'ব্যয় আইটেম আইডি',
  qty_in_kg: 'পরিমাণ ভেতরে (KG)', qty_out_kg: 'পরিমাণ বাইরে (KG)',
  rate: 'রেট (৳)', amount_input: 'পরিমাণ (৳)', discount: 'ছাড় (৳)',
  payment_account_id: 'পেমেন্ট অ্যাকাউন্ট আইডি', reference: 'রেফারেন্স',
  description: 'বিবরণ', photo_url: 'ছবি URL',
  cost_center_id: 'কস্ট সেন্টার আইডি', bundle_count: 'বান্ডেল সংখ্যা',
  rate_status: 'রেট স্ট্যাটাস', is_deleted: 'মুছে ফেলা হয়েছে',
  deleted_by: 'মুছেছেন', deleted_at: 'মোছার সময়',
  name: 'নাম', phone: 'ফোন', address: 'ঠিকানা',
  type: 'ধরন', opening_due: 'প্রারম্ভিক দেনা (৳)',
  credit_limit: 'ক্রেডিট সীমা (৳)', status: 'স্ট্যাটাস',
  code: 'কোড', size: 'সাইজ', unit: 'একক',
  opening_qty: 'প্রারম্ভিক পরিমাণ (KG)', opening_rate: 'প্রারম্ভিক রেট (৳)',
  coating_kg_per_1000: 'কোটিং (KG/১০০০)',
  source_product_id: 'উৎস পণ্য আইডি', output_kg: 'উৎপাদন (KG)',
  lead_kg: 'সীসা (KG)', note: 'নোট',
  send_date: 'পাঠানোর তারিখ', bhatti_owner_id: 'ভাট্টি মালিক আইডি',
  sent_kg: 'পাঠানো (KG)', return_date: 'ফেরতের তারিখ',
  returned_kg: 'ফেরত (KG)', rate_per_kg: 'রেট/KG (৳)',
  designation: 'পদবী', pay_type: 'বেতনের ধরন', team: 'দল',
  worker_id: 'শ্রমিক আইডি', effective_from: 'কার্যকর তারিখ',
  salary: 'বেতন (৳)', work_days_per_week: 'কাজের দিন/সপ্তাহ',
  paid_days_per_week: 'বেতনযোগ্য দিন/সপ্তাহ',
  week_start: 'সপ্তাহ শুরু', week_end: 'সপ্তাহ শেষ',
  days_worked: 'কাজের দিন', friday_extra_days: 'শুক্রবার অতিরিক্ত',
  bonus: 'বোনাস (৳)', month: 'মাস', absent_days: 'অনুপস্থিত দিন',
  work_description: 'কাজের বিবরণ', days: 'দিন',
  lump_sum: 'একসাথে পরিমাণ (৳)',
  driver_id: 'ড্রাইভার আইডি', vehicle: 'যানবাহন',
  from_location: 'থেকে', to_location: 'পর্যন্ত',
  goods: 'পণ্য', weight_kg: 'ওজন (KG)',
  trip_count: 'ট্রিপ সংখ্যা', fare_per_trip: 'ভাড়া/ট্রিপ (৳)',
  reference_id: 'রেফারেন্স আইডি', loan_type: 'ঋণের ধরন',
  principal: 'আসল (৳)', interest_rate: 'সুদের হার (%)',
  start_date: 'শুরুর তারিখ', notes: 'নোট',
  category: 'ক্যাটাগরি', qty: 'পরিমাণ', location: 'অবস্থান',
  purchase_date: 'ক্রয়ের তারিখ', purchase_cost: 'ক্রয় মূল্য (৳)',
  sale_amount: 'বিক্রয় মূল্য (৳)',
  // view columns
  party_name: 'পার্টির নাম', payment_account: 'পেমেন্ট অ্যাকাউন্ট',
  cash_in: 'নগদ প্রাপ্তি (৳)', cash_out: 'নগদ প্রদান (৳)',
  gross: 'মোট (৳)', net: 'নিট (৳)',
  factory_stock: 'কারখানায় স্টক (KG)', at_bhatti: 'ভাট্টিতে (KG)',
  total_stock: 'মোট স্টক (KG)', avg_purchase_rate: 'গড় ক্রয় রেট (৳)',
  stock_value: 'স্টক মূল্য (৳)', stock_qty: 'স্টক পরিমাণ',
  weighted_avg_cost: 'গড় মূল্য (৳)', is_negative: 'ঋণাত্মক',
  debit: 'ডেবিট (৳)', credit: 'ক্রেডিট (৳)',
  balance: 'ব্যালেন্স (৳)', running_balance: 'চলতি ব্যালেন্স (৳)',
  account_name: 'অ্যাকাউন্টের নাম', account_type: 'অ্যাকাউন্ট ধরন',
  opening_balance: 'প্রারম্ভিক (৳)', total_in: 'মোট প্রাপ্তি (৳)',
  total_out: 'মোট প্রদান (৳)', closing_balance: 'সমাপনী (৳)',
  daily_rate: 'দৈনিক রেট (৳)', wage_bill: 'মজুরি বিল (৳)',
  cash_paid: 'নগদ প্রদান (৳)', advance: 'অগ্রিম (৳)',
  days_pending: 'বাকি দিন', customer_name: 'ক্রেতার নাম',
  supplier_name: 'সরবরাহকারীর নাম',
  performed_by: 'সম্পাদনকারী', action: 'কার্যক্রম',
  target_table: 'টেবিল', target_id: 'লক্ষ্য আইডি',
  old_value: 'পুরানো মান', new_value: 'নতুন মান',
  pl_group: 'P&L গ্রুপ',
  user_id: 'ব্যবহারকারী আইডি', module: 'মডিউল',
  can_view: 'দেখতে পারবেন', can_create: 'তৈরি করতে পারবেন',
  can_edit: 'সম্পাদনা করতে পারবেন', can_delete: 'মুছতে পারবেন',
  can_backdate: 'পূর্ববর্তী তারিখে এন্ট্রি', can_export: 'এক্সপোর্ট করতে পারবেন',
}

function translateHeaders(data: SheetRow[]): SheetRow[] {
  if (!data.length) return data
  return data.map(row => {
    const out: SheetRow = {}
    for (const [k, v] of Object.entries(row)) out[HEADER_BN[k] ?? k] = v
    return out
  })
}

function autoColWidths(ws: XLSX.WorkSheet, data: SheetRow[]): void {
  if (!data.length) return
  const keys = Object.keys(data[0])
  ws['!cols'] = keys.map(k => {
    const label = HEADER_BN[k] ?? k
    const maxVal = data.reduce((m, r) => {
      const v = r[k]; return Math.max(m, v == null ? 0 : String(v).length)
    }, 0)
    return { wch: Math.min(Math.max(label.length * 1.6, maxVal, 10), 55) }
  })
}

// ── Single-sheet export ───────────────────────────────────────────────────────

export function exportToExcel(data: SheetRow[], filename: string, sheetName = 'Sheet1'): void {
  const ws = XLSX.utils.json_to_sheet(translateHeaders(data))
  autoColWidths(ws, data)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheetName.substring(0, 31))
  XLSX.writeFile(wb, ensureExt(filename, '.xlsx'))
}

// ── Multi-sheet export (basic, used by old full backup) ───────────────────────

export function exportToExcelMultiSheet(
  sheets: { name: string; data: SheetRow[] }[],
  filename: string,
): void {
  const wb = XLSX.utils.book_new()
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(translateHeaders(s.data))
    autoColWidths(ws, s.data)
    XLSX.utils.book_append_sheet(wb, ws, s.name.substring(0, 31))
  }
  XLSX.writeFile(wb, ensureExt(filename, '.xlsx'))
}

// ── CSV export ────────────────────────────────────────────────────────────────

export function exportToCSV(data: SheetRow[], filename: string): void {
  const escape = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
  }
  if (!data.length) {
    triggerDownload(new Blob([''], { type: 'text/csv;charset=utf-8;' }), ensureExt(filename, '.csv'))
    return
  }
  const headers = Object.keys(data[0])
  const rows = [headers.map(escape).join(','), ...data.map(r => headers.map(h => escape(r[h])).join(','))]
  triggerDownload(new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), ensureExt(filename, '.csv'))
}

// ── Full Working Backup workbook ──────────────────────────────────────────────

export interface BackupSheetDef {
  name: string   // sheet tab name
  label: string  // Bengali description
  data: SheetRow[]
}

export function exportFullBackup(
  rawSheets: BackupSheetDef[],
  viewSheets: BackupSheetDef[],
  meta: { generatedAt: string; totalRecords: number; version: string },
): void {
  const wb = XLSX.utils.book_new()

  // ── Info sheet ──────────────────────────────────────────────────────────
  const infoWs = XLSX.utils.json_to_sheet([
    { বিষয়: 'কোম্পানি',              মান: 'AMA METAL — জিআই ওয়্যার ফ্যাক্টরি, বাংলাদেশ' },
    { বিষয়: 'ব্যাকআপ তৈরির সময়',    মান: meta.generatedAt },
    { বিষয়: 'অ্যাপ্লিকেশন সংস্করণ', মান: meta.version },
    { বিষয়: 'মোট রেকর্ড',           মান: String(meta.totalRecords) },
    { বিষয়: 'টাইমজোন',               মান: 'Asia/Dhaka (UTC+6)' },
    { বিষয়: '',                       মান: '' },
    { বিষয়: '── গণনা করা রিপোর্ট শিট ──', মান: '' },
    ...viewSheets.map(s => ({ বিষয়: s.name, মান: s.label })),
    { বিষয়: '',                       মান: '' },
    { বিষয়: '── কাঁচা ডেটা শিট ──',   মান: '' },
    ...rawSheets.map(s => ({ বিষয়: s.name, মান: s.label })),
    { বিষয়: '',                       মান: '' },
    { বিষয়: '── নির্দেশনা ──',         মান: '' },
    { বিষয়: '১', মান: 'গণনা করা শিট শুধু পড়ার জন্য — সম্পাদনা করবেন না।' },
    { বিষয়: '২', মান: 'নতুন এন্ট্রি শুধুমাত্র কাঁচা ডেটা শিটে যোগ করুন।' },
    { বিষয়: '৩', মান: 'আইডি (id) কলাম খালি রাখুন — সিস্টেম স্বয়ংক্রিয়ভাবে তৈরি করবে।' },
    { বিষয়: '৪', মান: 'তারিখ ফরম্যাট: YYYY-MM-DD (যেমন: 2026-01-15)' },
    { বিষয়: '৫', মান: 'আমদানির আগে সুপার অ্যাডমিনের যাচাই ও অনুমোদন প্রয়োজন।' },
    { বিষয়: '৬', মান: 'পাসওয়ার্ড, API কী বা সিক্রেট এই ফাইলে নেই — নিরাপদ।' },
  ])
  infoWs['!cols'] = [{ wch: 32 }, { wch: 70 }]
  XLSX.utils.book_append_sheet(wb, infoWs, 'নির্দেশনা')

  // ── View sheets (computed reports) ─────────────────────────────────────
  for (const s of viewSheets) {
    const ws = XLSX.utils.json_to_sheet(translateHeaders(s.data))
    autoColWidths(ws, s.data)
    XLSX.utils.book_append_sheet(wb, ws, s.name.substring(0, 31))
  }

  // ── Raw table sheets ─────────────────────────────────────────────────
  for (const s of rawSheets) {
    const ws = XLSX.utils.json_to_sheet(translateHeaders(s.data))
    autoColWidths(ws, s.data)
    XLSX.utils.book_append_sheet(wb, ws, s.name.substring(0, 31))
  }

  const dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
  XLSX.writeFile(wb, `AMA_Metal_Backup_${dateStr}.xlsx`)
}

// ── Empty import template ─────────────────────────────────────────────────────

export function exportImportTemplate(): void {
  const wb = XLSX.utils.book_new()

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { নির্দেশনা: 'AMA Metal ERP — আমদানি টেমপ্লেট' },
    { নির্দেশনা: 'নিচের শিটগুলোতে শুধু নতুন সারি যোগ করুন।' },
    { নির্দেশনা: 'হেডার সারি পরিবর্তন করবেন না।' },
    { নির্দেশনা: 'id কলাম খালি রাখুন — সিস্টেম স্বয়ংক্রিয়ভাবে দেবে।' },
    { নির্দেশনা: 'তারিখ: YYYY-MM-DD ফরম্যাটে লিখুন (যেমন: 2026-01-15)' },
  ]), 'নির্দেশনা')

  const sheets: { name: string; row: SheetRow }[] = [
    { name: 'Raw_Transactions', row: { entry_date: '', entry_type: '', party_id: '', product_id: '', material_id: '', qty_in_kg: '', qty_out_kg: '', rate: '', amount_input: '', discount: 0, payment_account_id: '', description: '', reference: '', rate_status: 'confirmed', cost_center_id: '', bundle_count: 0 } },
    { name: 'Raw_Parties',      row: { name: '', type: 'supplier', phone: '', address: '', opening_due: 0, credit_limit: 0, status: 'active' } },
    { name: 'Raw_Production',   row: { entry_date: '', product_id: '', source_product_id: '', output_kg: '', lead_kg: 0, note: '' } },
    { name: 'Raw_Bhatti',       row: { send_date: '', bhatti_owner_id: '', product_id: '', sent_kg: '', return_date: '', returned_kg: 0, rate_per_kg: '', note: '', status: 'open' } },
    { name: 'Raw_Attendance',   row: { week_start: '', week_end: '', worker_id: '', days_worked: 0, friday_extra_days: 0, bonus: 0 } },
    { name: 'Raw_Trips',        row: { entry_date: '', driver_id: '', vehicle: '', from_location: '', to_location: '', goods: '', weight_kg: 0, trip_count: 1, fare_per_trip: '', cost_center_id: '' } },
  ]
  for (const s of sheets) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([s.row]), s.name)
  }

  XLSX.writeFile(wb, 'AMA_Metal_Import_Template.xlsx')
}

// ── Parse uploaded Excel / CSV file ──────────────────────────────────────────

export interface ParsedSheet {
  sheetName: string
  headers: string[]
  rows: Record<string, string>[]
}

export function parseUploadedFile(file: File): Promise<ParsedSheet[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = e => {
      try {
        const buf = e.target?.result
        if (!buf) return reject(new Error('Empty file'))

        if (file.name.endsWith('.csv')) {
          const text = typeof buf === 'string' ? buf : new TextDecoder().decode(buf as ArrayBuffer)
          resolve([parseCSVText(text, 'Sheet1')])
        } else {
          const wb = XLSX.read(buf, { type: 'array', cellDates: true })
          const result: ParsedSheet[] = wb.SheetNames.map(sn => {
            const ws = wb.Sheets[sn]
            const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' })
            if (!rows.length) return { sheetName: sn, headers: [], rows: [] }
            const headers = Object.keys(rows[0])
            return { sheetName: sn, headers, rows: rows.map(r => Object.fromEntries(headers.map(h => [h, String(r[h] ?? '')]))) }
          })
          resolve(result)
        }
      } catch (err) {
        reject(err)
      }
    }
    reader.onerror = () => reject(new Error('File read error'))
    if (file.name.endsWith('.csv')) reader.readAsText(file, 'UTF-8')
    else reader.readAsArrayBuffer(file)
  })
}

function parseCSVText(text: string, sheetName: string): ParsedSheet {
  const lines = text.trim().split(/\r?\n/)
  if (lines.length < 1) return { sheetName, headers: [], rows: [] }
  const parseRow = (line: string): string[] => {
    const result: string[] = []; let inQ = false; let cur = ''
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') { if (inQ && line[i + 1] === '"') { cur += '"'; i++ } else inQ = !inQ }
      else if (ch === ',' && !inQ) { result.push(cur); cur = '' }
      else cur += ch
    }
    result.push(cur); return result
  }
  const headers = parseRow(lines[0])
  const rows = lines.slice(1).filter(l => l.trim()).map(line => {
    const vals = parseRow(line)
    const obj: Record<string, string> = {}
    headers.forEach((h, i) => { obj[h] = vals[i] ?? '' })
    return obj
  })
  return { sheetName, headers, rows }
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function ensureExt(filename: string, ext: string): string {
  return filename.endsWith(ext) ? filename : `${filename}${ext}`
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click()
  document.body.removeChild(a); URL.revokeObjectURL(url)
}
