import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { ENTRY_TYPE_MAP, type EntryType } from './entryTypes'
import { formatBDT } from '../../utils/formatBDT'
import MobileLayout from '../../components/layout/MobileLayout'
import { exportToExcel } from '../../utils/exportUtils'
import TransactionEditModal from './TransactionEditModal'

// ── Date preset helpers (Asia/Dhaka) ─────────────────────────────────────────
function dhakaToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function dhakaDaysAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function dhakaWeekStart(): string {
  // Saturday = start of week
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  const dow = d.getDay()  // 0=Sun
  const offset = dow === 6 ? 0 : -(dow + 1)
  d.setDate(d.getDate() + offset)
  return d.toLocaleDateString('en-CA')
}
function dhakaMonthStart(offset = 0): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  return new Date(d.getFullYear(), d.getMonth() + offset, 1).toLocaleDateString('en-CA')
}
function dhakaMonthEnd(offset = 0): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  return new Date(d.getFullYear(), d.getMonth() + offset + 1, 0).toLocaleDateString('en-CA')
}
function dhakaYearStart(offset = 0): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  return new Date(d.getFullYear() + offset, 0, 1).toLocaleDateString('en-CA')
}
function dhakaYearEnd(offset = 0): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  return new Date(d.getFullYear() + offset, 11, 31).toLocaleDateString('en-CA')
}

const PRESETS = [
  { key: 'today',    label: 'আজ',         from: () => dhakaToday(),      to: () => dhakaToday() },
  { key: 'yesterday',label: 'গতকাল',      from: () => dhakaDaysAgo(1),   to: () => dhakaDaysAgo(1) },
  { key: 'week',     label: 'এই সপ্তাহ',  from: dhakaWeekStart,          to: () => dhakaToday() },
  { key: 'month',    label: 'এই মাস',     from: () => dhakaMonthStart(0), to: () => dhakaMonthEnd(0) },
  { key: 'prevmonth',label: 'গত মাস',     from: () => dhakaMonthStart(-1), to: () => dhakaMonthEnd(-1) },
  { key: 'year',     label: 'এই বছর',     from: () => dhakaYearStart(0),  to: () => dhakaYearEnd(0) },
  { key: 'prevyear', label: 'গত বছর',     from: () => dhakaYearStart(-1), to: () => dhakaYearEnd(-1) },
  { key: 'all',      label: 'সব',         from: () => '',                 to: () => '' },
]

const RECEIPT_TYPES_SET = new Set(['sale','customer_collection','customer_advance','other_receipt','other_income','opening_balance','loan_received'])
const PAYMENT_TYPES_SET = new Set(['purchase','purchase_payment','supplier_advance','wage_payment','worker_advance','worker_bonus','worker_donation','outside_labour_advance','outside_labour_payment','expense','maintenance_expense','other_expense','loan_installment','other_payment','job_work_payment','sales_return'])

interface TxnRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  reference: string | null
  rate_status: string
  is_deleted: boolean
  gross: number
  net: number
  cash_in: number
  cash_out: number
  qty_in_kg: number
  qty_out_kg: number
  rate: number | null
  discount: number
  amount_input: number | null
  party_id: string | null
  party_type: string | null
  party_name: string | null
  product_id: string | null
  product_name: string | null
  material_id: string | null
  material_name: string | null
  expense_item_id: string | null
  expense_item_name: string | null
  payment_account_id: string | null
  account_name: string | null
  cost_center_id: string | null
  cost_center_name: string | null
}

interface ProductOption { id: string; name: string; code: string }

function partyRoute(type: string | null, id: string): string {
  switch (type) {
    case 'supplier':        return `/ledger/supplier/${id}`
    case 'customer':        return `/ledger/customer/${id}`
    case 'worker':          return `/ledger/worker/${id}`
    case 'outside_labour':  return `/ledger/outside-labour/${id}`
    case 'driver':          return `/ledger/driver/${id}`
    case 'bhatti_owner':    return `/ledger/bhatti/${id}`
    case 'lender':
    case 'borrower':
    case 'investor':        return `/ledger/loans`
    default:                return ''
  }
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
}


function Detail({ label, value, bold, highlight }: { label: string; value: string; bold?: boolean; highlight?: boolean }) {
  return (
    <div className="flex justify-between items-start gap-3">
      <span className="text-xs text-gray-400 w-28 flex-shrink-0">{label}</span>
      <span className={`text-xs text-right flex-1 ${bold ? 'font-bold text-gray-900' : highlight ? 'text-orange-600 font-semibold' : 'text-gray-700'}`}>
        {value}
      </span>
    </div>
  )
}
export default function CashbookList() {
  const navigate = useNavigate()
  const { profile, hasPermission, isSuperAdmin } = useAuth()
  const canEdit   = hasPermission('cashbook', 'can_edit')
  const canDelete = hasPermission('cashbook', 'can_delete')
  const canExport = hasPermission('cashbook', 'can_export')

  const [rows, setRows] = useState<TxnRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState<'all' | 'receipt' | 'payment' | 'noncash'>('all')
  const [dateFrom, setDateFrom] = useState(() => dhakaMonthStart(0))
  const [dateTo, setDateTo]   = useState(() => dhakaMonthEnd(0))
  const [activePreset, setActivePreset] = useState<string>('month')
  const [openingBalance, setOpeningBalance] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<TxnRow | null>(null)
  const [toast,        setToast]        = useState<{ msg: string; ok: boolean } | null>(null)
  const [expandedId,   setExpandedId]   = useState<string | null>(null)
  const [rateEditId,   setRateEditId]   = useState<string | null>(null)
  const [rateInput,    setRateInput]    = useState('')
  const [rateSaving,   setRateSaving]   = useState(false)
  const [productEditId, setProductEditId] = useState<string | null>(null)
  const [productEditProductId, setProductEditProductId] = useState('')
  const [productEditQty, setProductEditQty] = useState('')
  const [productEditRate, setProductEditRate] = useState('')
  const [productOptions, setProductOptions] = useState<ProductOption[]>([])
  const [productSaving, setProductSaving] = useState(false)
  const [editTarget, setEditTarget] = useState<TxnRow | null>(null)
  const [historyTarget, setHistoryTarget] = useState<TxnRow | null>(null)
  const [historyRows, setHistoryRows] = useState<Record<string, unknown>[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  async function openHistory(txn: TxnRow) {
    setHistoryTarget(txn)
    setHistoryLoading(true)
    const { data } = await supabase
      .from('audit_log')
      .select('id, action, old_value, new_value, note, created_at, profiles(full_name)')
      .eq('target_table', 'transactions')
      .eq('target_id', txn.id)
      .order('created_at', { ascending: false })
    setHistoryRows((data ?? []) as Record<string, unknown>[])
    setHistoryLoading(false)
  }

  const [fetchError, setFetchError] = useState<string | null>(null)

  // Compute opening balance = sum of all cash movements before dateFrom
  const fetchOpeningBalance = useCallback(async () => {
    if (!dateFrom) { setOpeningBalance(0); return }
    const { data } = await supabase
      .from('transactions')
      .select('amount_input, qty_in_kg, qty_out_kg, rate, discount, entry_type')
      .eq('is_deleted', false)
      .not('payment_account_id', 'is', null)
      .lt('entry_date', dateFrom)
    if (!data) { setOpeningBalance(0); return }
    let bal = 0
    for (const r of data as Record<string, number | null>[]) {
      const qty = Math.max(Number(r.qty_in_kg ?? 0), Number(r.qty_out_kg ?? 0))
      const rate = Number(r.rate ?? 0)
      const discount = Number(r.discount ?? 0)
      const amt = r.amount_input != null ? Number(r.amount_input) : (rate ? qty * rate : 0)
      const net = amt - discount
      const type = String(r.entry_type ?? '')
      if (RECEIPT_TYPES_SET.has(type)) bal += net
      else if (PAYMENT_TYPES_SET.has(type)) bal -= net
    }
    setOpeningBalance(bal)
  }, [dateFrom])

  const fetchRows = useCallback(async () => {
    setLoading(true)
    setFetchError(null)
    fetchOpeningBalance()

    // Query transactions directly with FK joins — avoids view permission issues
    let q = supabase
      .from('transactions')
      .select(`
        id, txn_no, entry_date, entry_type, description, reference,
        rate_status, is_deleted, amount_input, qty_in_kg, qty_out_kg,
        rate, discount, party_id, product_id, material_id,
        expense_item_id, payment_account_id, cost_center_id,
        parties(name, type),
        products(name),
        materials(name),
        expense_items(name),
        payment_accounts(name),
        cost_centers(name)
      `)
      .eq('is_deleted', false)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(2000)

    if (dateFrom) q = q.gte('entry_date', dateFrom)
    if (dateTo)   q = q.lte('entry_date', dateTo)

    const { data, error } = await q
    if (error) {
      console.error('cashbook fetch error', error)
      setFetchError(error.message)
      setLoading(false)
      return
    }

    const mapped = (data ?? []).map((r: Record<string, unknown>) => {
      const amtInput = r.amount_input as number | null
      const qty = Math.max(Number(r.qty_in_kg ?? 0), Number(r.qty_out_kg ?? 0))
      const rate = r.rate as number | null
      const discount = Number(r.discount ?? 0)
      const gross = amtInput != null ? amtInput : (rate != null ? qty * rate : 0)
      const net = gross - discount
      const type = r.entry_type as string
      const hasCash = !!(r as Record<string, unknown>)['payment_accounts']
      const cash_in  = RECEIPT_TYPES_SET.has(type) && hasCash ? net : 0
      const cash_out = PAYMENT_TYPES_SET.has(type) && hasCash ? net : 0

      return {
        id: r.id as string,
        txn_no: r.txn_no as string,
        entry_date: r.entry_date as string,
        entry_type: type,
        description: r.description as string | null,
        reference: r.reference as string | null,
        rate_status: r.rate_status as string,
        is_deleted: false,
        gross,
        net,
        cash_in,
        cash_out,
        qty_in_kg: Number(r.qty_in_kg ?? 0),
        qty_out_kg: Number(r.qty_out_kg ?? 0),
        rate: r.rate != null ? Number(r.rate) : null,
        discount: Number(r.discount ?? 0),
        amount_input: r.amount_input as number | null,
        party_id: r.party_id as string | null,
        party_type: (r.parties as { name: string; type: string } | null)?.type ?? null,
        party_name: (r.parties as { name: string; type: string } | null)?.name ?? null,
        product_id: r.product_id as string | null,
        product_name: (r.products as { name: string } | null)?.name ?? null,
        material_id: r.material_id as string | null,
        material_name: (r.materials as { name: string } | null)?.name ?? null,
        expense_item_id: r.expense_item_id as string | null,
        expense_item_name: (r.expense_items as { name: string } | null)?.name ?? null,
        payment_account_id: r.payment_account_id as string | null,
        account_name: (r.payment_accounts as { name: string } | null)?.name ?? null,
        cost_center_id: r.cost_center_id as string | null,
        cost_center_name: (r.cost_centers as { name: string } | null)?.name ?? null,
      }
    })
    setRows(mapped)
    setLoading(false)
  }, [dateFrom, dateTo])

  useEffect(() => { fetchRows() }, [fetchRows])

  async function handleSoftDelete(txn: TxnRow) {
    const { error } = await supabase
      .from('transactions')
      .update({ is_deleted: true, deleted_by: profile!.id, deleted_at: new Date().toISOString() })
      .eq('id', txn.id)
    if (error) { showToast('মুছতে ব্যর্থ।', false); return }
    await supabase.from('audit_log').insert({
      performed_by: profile!.id,
      action: 'soft_delete_txn',
      target_table: 'transactions',
      target_id: txn.id,
      new_value: { is_deleted: true },
      note: `${txn.txn_no} মুছে ফেলা হয়েছে`,
    })
    showToast('এন্ট্রি মুছে ফেলা হয়েছে।', true)
    setDeleteTarget(null)
    fetchRows()
  }

  async function handleSaveRate(txn: TxnRow) {
    const rateVal = parseFloat(rateInput)
    if (!rateVal || rateVal <= 0) { showToast('সঠিক রেট দিন', false); return }
    setRateSaving(true)
    const { error } = await supabase
      .from('transactions')
      .update({ rate: rateVal, rate_status: 'confirmed', updated_by: profile!.id, updated_at: new Date().toISOString() })
      .eq('id', txn.id)
    setRateSaving(false)
    if (error) { showToast('সংরক্ষণ ব্যর্থ হয়েছে', false); return }
    await supabase.from('audit_log').insert({
      performed_by: profile!.id, action: 'confirm_rate', target_table: 'transactions', target_id: txn.id,
      old_value: { rate: null, rate_status: 'pending' }, new_value: { rate: rateVal, rate_status: 'confirmed' },
    })
    showToast('রেট সংরক্ষিত হয়েছে ✓', true)
    setRateEditId(null); setRateInput('')
    fetchRows()
  }

  async function openProductEdit(txn: TxnRow) {
    if (productOptions.length === 0) {
      const { data } = await supabase.from('products').select('id,name,code').eq('status', 'active').order('name')
      setProductOptions((data ?? []) as ProductOption[])
    }
    setProductEditId(txn.id)
    setProductEditProductId(txn.product_id ?? '')
    setProductEditQty(txn.qty_in_kg > 0 ? String(txn.qty_in_kg) : '')
    setProductEditRate(txn.rate != null ? String(txn.rate) : '')
  }

  async function handleSaveProductEdit(txn: TxnRow) {
    const qty = parseFloat(productEditQty)
    const rate = parseFloat(productEditRate)
    if (!productEditProductId) { showToast('পণ্য বেছে নিন', false); return }
    if (!qty || qty <= 0) { showToast('পরিমাণ (KG) দিন', false); return }
    setProductSaving(true)
    const updateData: Record<string, unknown> = {
      product_id: productEditProductId,
      qty_in_kg: qty,
      updated_by: profile!.id,
      updated_at: new Date().toISOString(),
    }
    if (rate > 0) { updateData.rate = rate; updateData.rate_status = 'confirmed' }
    const { error } = await supabase.from('transactions').update(updateData).eq('id', txn.id)
    setProductSaving(false)
    if (error) { showToast('সংরক্ষণ ব্যর্থ।', false); return }
    await supabase.from('audit_log').insert({
      performed_by: profile!.id, action: 'edit_product_qty',
      target_table: 'transactions', target_id: txn.id,
      new_value: updateData, note: `${txn.txn_no} — পণ্য ও পরিমাণ সংশোধন`,
    })
    showToast('সংরক্ষিত হয়েছে ✓', true)
    setProductEditId(null)
    fetchRows()
  }

  // Filter
  const filtered = rows.filter(r => {
    if (filterType === 'receipt' && !RECEIPT_TYPES_SET.has(r.entry_type)) return false
    if (filterType === 'payment' && !PAYMENT_TYPES_SET.has(r.entry_type)) return false
    if (filterType === 'noncash' && (RECEIPT_TYPES_SET.has(r.entry_type) || PAYMENT_TYPES_SET.has(r.entry_type))) return false
    if (search) {
      const s = search.toLowerCase()
      return (
        r.txn_no.toLowerCase().includes(s) ||
        (r.party_name ?? '').toLowerCase().includes(s) ||
        (r.product_name ?? '').toLowerCase().includes(s) ||
        (r.description ?? '').toLowerCase().includes(s) ||
        (r.reference ?? '').toLowerCase().includes(s)
      )
    }
    return true
  })

  const totalIn = filtered.reduce((s, r) => s + r.cash_in, 0)
  const totalOut = filtered.reduce((s, r) => s + r.cash_out, 0)

  function handleExport() {
    const exportRows = filtered.map(r => ({
      তারিখ: r.entry_date,
      ক্রমিক: r.txn_no,
      এন্ট্রি_টাইপ: ENTRY_TYPE_MAP[r.entry_type as EntryType]?.label ?? r.entry_type,
      পক্ষ: r.party_name ?? '',
      পণ্য: r.product_name ?? r.material_name ?? '',
      বিবরণ: r.description ?? '',
      নগদ_আসে: r.cash_in || '',
      নগদ_যায়: r.cash_out || '',
      নিট: r.net,
      হিসাব: r.account_name ?? '',
    }))
    const label = dateFrom && dateTo ? `${dateFrom}_${dateTo}` : new Date().toLocaleDateString('en-CA')
    exportToExcel(exportRows, `Cashbook_${label}`, 'ক্যাশবুক')
  }

  return (
    <MobileLayout>
    <div className="min-h-screen bg-gray-50 pb-4">
      {/* Toast */}
      {toast && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 w-[90%] max-w-[380px] z-50 px-4 py-3 rounded-2xl text-white text-sm font-semibold shadow-xl text-center ${toast.ok ? 'bg-green-600' : 'bg-red-600'}`}>
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div className="bg-gradient-to-r from-blue-800 to-blue-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate('/dashboard')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors flex-shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <h1 className="text-base font-bold flex-1">ক্যাশবুক</h1>
          <button onClick={handleExport} className="text-xs bg-white/20 text-white px-2 py-1.5 rounded-full active:bg-white/30">
            ⬇ XLS
          </button>
          <button
            onClick={() => {
              const params = new URLSearchParams()
              if (dateFrom) params.set('from', dateFrom)
              if (dateTo)   params.set('to', dateTo)
              navigate(`/ledger/cashbook-report?${params}`)
            }}
            className="text-xs bg-white/20 text-white px-2 py-1.5 rounded-full active:bg-white/30"
          >
            🖨 প্রিন্ট
          </button>
          <button onClick={() => navigate('/entry')} className="bg-white text-blue-700 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80">
            + নতুন
          </button>
        </div>
        {/* 4-column accounting summary */}
        {!loading && (
          <div className="grid grid-cols-4 gap-1.5">
            <div className="bg-white/15 rounded-xl px-1.5 py-1.5 text-center">
              <p className="text-blue-100 text-[9px] leading-tight">প্রারম্ভিক</p>
              <p className={`font-bold text-[11px] ${(openingBalance ?? 0) < 0 ? 'text-red-200' : 'text-white'}`}>{openingBalance == null ? '…' : formatBDT(openingBalance)}</p>
            </div>
            <div className="bg-white/15 rounded-xl px-1.5 py-1.5 text-center">
              <p className="text-blue-100 text-[9px] leading-tight">মোট জমা</p>
              <p className="font-bold text-[11px] text-green-200">{formatBDT(totalIn)}</p>
            </div>
            <div className="bg-white/15 rounded-xl px-1.5 py-1.5 text-center">
              <p className="text-blue-100 text-[9px] leading-tight">মোট পরিশোধ</p>
              <p className="font-bold text-[11px] text-red-200">{formatBDT(totalOut)}</p>
            </div>
            <div className="bg-white/15 rounded-xl px-1.5 py-1.5 text-center">
              <p className="text-blue-100 text-[9px] leading-tight">সমাপনী</p>
              <p className={`font-bold text-[11px] ${(openingBalance ?? 0) + totalIn - totalOut < 0 ? 'text-red-200' : 'text-white'}`}>{openingBalance == null ? '…' : formatBDT((openingBalance) + totalIn - totalOut)}</p>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2">
        {/* Date presets */}
        <div className="flex gap-1 overflow-x-auto scrollbar-none pb-0.5">
          {PRESETS.map(p => (
            <button key={p.key}
              onClick={() => {
                const f = p.from(); const t = p.to()
                setDateFrom(f); setDateTo(t); setActivePreset(p.key)
              }}
              className={`flex-shrink-0 text-[11px] px-3 py-1.5 rounded-full font-semibold transition-colors ${
                activePreset === p.key ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
              }`}
            >{p.label}</button>
          ))}
        </div>
        {/* Custom date range */}
        <div className="flex gap-2">
          <input type="date" value={dateFrom}
            onChange={e => { setDateFrom(e.target.value); setActivePreset('custom') }}
            className="flex-1 h-9 bg-gray-50 border border-gray-200 rounded-xl px-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-300" />
          <span className="text-gray-400 self-center text-xs">—</span>
          <input type="date" value={dateTo}
            onChange={e => { setDateTo(e.target.value); setActivePreset('custom') }}
            className="flex-1 h-9 bg-gray-50 border border-gray-200 rounded-xl px-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-300" />
        </div>
        <input type="search" placeholder="খোঁজুন — TXN, পার্টি, পণ্য…" value={search} onChange={e => setSearch(e.target.value)}
          className="w-full h-9 bg-gray-50 border border-gray-200 rounded-xl px-4 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
          {(['all','receipt','payment','noncash'] as const).map(f => (
            <button key={f} onClick={() => setFilterType(f)}
              className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-semibold transition-colors ${
                filterType === f ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-500'
              }`}>
              {f === 'all' ? 'সব' : f === 'receipt' ? '↓ রসিদ' : f === 'payment' ? '↑ পরিশোধ' : '⇄ নন-ক্যাশ'}
            </button>
          ))}
          {isSuperAdmin && (
            <button
              onClick={() => navigate('/reports/monthly-meeting')}
              className="flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-semibold bg-green-100 text-green-700 active:bg-green-200"
            >
              📊 মিটিং রিপোর্ট
            </button>
          )}
        </div>
      </div>

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : fetchError ? (
          <div className="text-center py-16 text-red-500">
            <p className="text-4xl mb-3">⚠️</p>
            <p className="text-sm font-semibold">ডেটা লোড করা যায়নি</p>
            <p className="text-xs mt-1 text-red-400">{fetchError}</p>
            <button onClick={fetchRows} className="mt-4 px-4 py-2 bg-blue-700 text-white text-xs rounded-xl">আবার চেষ্টা করুন</button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📒</p>
            <p className="text-sm">কোনো এন্ট্রি নেই</p>
          </div>
        ) : (
          filtered.map(r => {
            const typeMeta = ENTRY_TYPE_MAP[r.entry_type as EntryType]
            const isReceipt = RECEIPT_TYPES_SET.has(r.entry_type)
            const isNonCash = !isReceipt && !PAYMENT_TYPES_SET.has(r.entry_type)
            const amount = isReceipt ? r.cash_in : isNonCash ? r.net : r.cash_out

            const isExpanded = expandedId === r.id
            const isRateEdit = rateEditId === r.id
            const previewAmt = rateInput && parseFloat(rateInput) > 0
              ? parseFloat(rateInput) * (r.gross > 0 ? r.gross / (r.net || 1) : 1)
              : null

            return (
              <div key={r.id} className={`bg-white rounded-2xl shadow-sm overflow-hidden ${isExpanded ? 'ring-1 ring-blue-200' : ''}`}>
                {/* Main row — tap to expand */}
                <div className="p-3 cursor-pointer active:bg-gray-50"
                  onClick={() => { setExpandedId(isExpanded ? null : r.id); setRateEditId(null) }}>
                  <div className="flex items-start gap-3">
                    <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${
                      isReceipt ? 'bg-green-500' : isNonCash ? 'bg-purple-500' : 'bg-red-500'
                    }`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-800 truncate">
                            {typeMeta?.label ?? r.entry_type}
                            {r.rate_status === 'pending' && (
                              <span className="ml-1.5 text-[10px] bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full">রেট বাকি</span>
                            )}
                          </p>
                          {r.party_name && r.party_id && (() => {
                            const route = partyRoute(r.party_type, r.party_id)
                            return route
                              ? <button onClick={e => { e.stopPropagation(); navigate(route) }}
                                  className="text-xs text-blue-600 font-medium truncate block max-w-full active:opacity-70">
                                  {r.party_name}
                                </button>
                              : <p className="text-xs text-gray-500 truncate">{r.party_name}</p>
                          })()}
                          {r.product_name && <p className="text-xs text-gray-400 truncate">{r.product_name}</p>}
                          {r.material_name && <p className="text-xs text-gray-400 truncate">{r.material_name}</p>}
                          {r.expense_item_name && <p className="text-xs text-gray-400 truncate">{r.expense_item_name}</p>}
                          {r.description  && <p className="text-xs text-gray-400 truncate italic">{r.description}</p>}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className={`text-sm font-bold ${isReceipt ? 'text-green-700' : isNonCash ? 'text-purple-700' : 'text-red-700'}`}>
                            {r.rate_status === 'pending' ? '—' : formatBDT(amount)}
                          </p>
                          <p className="text-[10px] text-gray-400">{formatDate(r.entry_date)}</p>
                          <p className="text-[10px] text-gray-300">{r.txn_no}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Expanded detail */}
                {isExpanded && (
                  <div className="border-t border-gray-100 bg-gray-50 px-4 py-3 space-y-1.5">
                    <Detail label="এন্ট্রি ধরন"  value={typeMeta?.label ?? r.entry_type} />
                    <Detail label="তারিখ"         value={r.entry_date} />

                    {r.party_name        && <Detail label="পক্ষ"          value={r.party_name} />}
                    {r.expense_item_name && r.expense_item_id && (
                      <div className="flex justify-between items-start gap-3">
                        <span className="text-xs text-gray-400 w-28 flex-shrink-0">খরচের ধরন</span>
                        <button
                          onClick={e => { e.stopPropagation(); navigate(`/ledger/category/${r.expense_item_id}`) }}
                          className="text-xs text-blue-600 font-medium text-right flex-1 active:opacity-70"
                        >{r.expense_item_name}</button>
                      </div>
                    )}
                    {r.expense_item_name && !r.expense_item_id && <Detail label="খরচের ধরন" value={r.expense_item_name} />}
                    {r.product_name      && <Detail label="পণ্য"          value={r.product_name} />}
                    {r.material_name     && <Detail label="কাঁচামাল"     value={r.material_name} />}
                    {r.account_name      && <Detail label="অ্যাকাউন্ট"   value={r.account_name} />}
                    {r.cost_center_name  && <Detail label="কস্ট সেন্টার"  value={r.cost_center_name} />}
                    {r.reference         && <Detail label="রেফারেন্স"    value={r.reference} />}
                    {r.description       && <Detail label="বিবরণ"         value={r.description} bold />}
                    {(r.qty_in_kg > 0 || r.qty_out_kg > 0) && (
                      <Detail label="পরিমাণ (KG)" value={`${r.qty_in_kg > 0 ? r.qty_in_kg : r.qty_out_kg} KG`} />
                    )}
                    {r.rate != null && r.rate_status !== 'pending'
                      ? <Detail label="রেট" value={`${formatBDT(r.rate)} / KG`} />
                      : r.rate_status === 'pending' && <Detail label="রেট" value="নির্ধারিত নয়" highlight />
                    }
                    {r.gross > 0 && r.rate_status !== 'pending' && <Detail label="মোট" value={formatBDT(r.gross)} bold />}
                    <Detail label="TXN নম্বর" value={r.txn_no} />

                    {/* Actions */}
                    <div className="pt-2 space-y-2" onClick={e => e.stopPropagation()}>
                      {/* Primary actions — permission gated */}
                      {(canEdit || canExport || isSuperAdmin) && (
                        <div className="grid grid-cols-2 gap-2">
                          {canEdit && (
                          <button onClick={() => setEditTarget(r)}
                            className="bg-blue-700 text-white text-xs font-semibold py-2 rounded-xl active:bg-blue-800">
                            ✏️ সংশোধন করুন
                          </button>
                          )}
                          {r.expense_item_id && (
                            <button onClick={() => navigate(`/ledger/category/${r.expense_item_id}`)}
                              className="bg-purple-600 text-white text-xs font-semibold py-2 rounded-xl active:bg-purple-700">
                              📂 খাতের লেজার
                            </button>
                          )}
                          <button onClick={() => openHistory(r)}
                            className="border border-gray-300 text-gray-600 text-xs font-semibold py-2 rounded-xl active:bg-gray-50">
                            🕐 পরিবর্তনের ইতিহাস
                          </button>
                          <button onClick={() => {
                            const params = new URLSearchParams({ txn: r.id })
                            navigate(`/ledger/cashbook-report?${params}`)
                          }}
                            className="border border-gray-300 text-gray-600 text-xs font-semibold py-2 rounded-xl active:bg-gray-50">
                            🖨 ভাউচার প্রিন্ট
                          </button>
                        </div>
                      )}
                      {/* Rate pending */}
                      {r.rate_status === 'pending' && !isRateEdit && (
                        <button onClick={() => { setRateEditId(r.id); setRateInput('') }}
                          className="w-full bg-orange-600 text-white text-xs font-semibold py-2 rounded-xl active:bg-orange-700">
                          রেট দিন
                        </button>
                      )}
                      {/* Delete — only shown when delete permission is explicitly granted */}
                      {canDelete && deleteTarget?.id !== r.id && (
                        <button onClick={() => setDeleteTarget(r)}
                          className="w-full border border-red-200 text-red-600 text-xs font-semibold py-2 rounded-xl active:bg-red-50">
                          🗑 বাতিল করুন
                        </button>
                      )}
                      {deleteTarget?.id === r.id && (
                        <div className="flex gap-2">
                          <button onClick={() => handleSoftDelete(r)} className="flex-1 bg-red-600 text-white text-xs font-semibold py-2 rounded-xl">নিশ্চিত মুছুন</button>
                          <button onClick={() => setDeleteTarget(null)} className="flex-1 border border-gray-300 text-gray-600 text-xs font-semibold py-2 rounded-xl">বাতিল</button>
                        </div>
                      )}
                    </div>

                    {/* Change History inline panel */}
                    {historyTarget?.id === r.id && (
                      <div className="bg-gray-100 rounded-xl p-3 mt-2 space-y-2" onClick={e => e.stopPropagation()}>
                        <div className="flex justify-between items-center">
                          <p className="text-xs font-bold text-gray-700">পরিবর্তনের ইতিহাস</p>
                          <button onClick={() => setHistoryTarget(null)} className="text-gray-400 text-xs">✕ বন্ধ</button>
                        </div>
                        {historyLoading ? (
                          <div className="flex justify-center py-4"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
                        ) : historyRows.length === 0 ? (
                          <p className="text-xs text-gray-400 text-center py-2">কোনো পরিবর্তন নেই</p>
                        ) : (
                          historyRows.map((h, i) => (
                            <div key={i} className="bg-white rounded-lg p-2 text-xs space-y-0.5">
                              <div className="flex justify-between">
                                <span className="font-semibold text-gray-700">{String(h.action ?? '')}</span>
                                <span className="text-gray-400">{new Date(String(h.created_at)).toLocaleString('bn-BD')}</span>
                              </div>
                              {h.note != null && <p className="text-gray-500 italic">{String(h.note)}</p>}
                              <p className="text-gray-400">
                                {((h.profiles as { full_name?: string } | null)?.full_name) ?? 'অজানা'}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {/* Product + qty edit — purchase entries, requires edit permission */}
                    {canEdit && r.entry_type === 'purchase' && productEditId !== r.id && (
                      <button onClick={() => openProductEdit(r)}
                        className="w-full border border-blue-200 text-blue-700 text-xs font-semibold py-2 rounded-xl active:bg-blue-50 mt-2">
                        ✏️ পণ্য ও পরিমাণ সম্পাদনা
                      </button>
                    )}
                    {productEditId === r.id && (
                      <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 mt-2 space-y-2">
                        <p className="text-xs font-bold text-blue-800">পণ্য ও পরিমাণ সম্পাদনা</p>
                        <select value={productEditProductId} onChange={e => setProductEditProductId(e.target.value)}
                          className="w-full border border-blue-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none">
                          <option value="">— পণ্য বেছে নিন —</option>
                          {productOptions.map(p => (
                            <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                          ))}
                        </select>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="number" inputMode="decimal" placeholder="পরিমাণ (KG)"
                            value={productEditQty} onChange={e => setProductEditQty(e.target.value)}
                            className="border border-blue-300 rounded-xl px-3 py-2 text-sm focus:outline-none" />
                          <input type="number" inputMode="decimal" placeholder="রেট ৳/KG"
                            value={productEditRate} onChange={e => setProductEditRate(e.target.value)}
                            className="border border-blue-300 rounded-xl px-3 py-2 text-sm focus:outline-none" />
                        </div>
                        <div className="flex gap-2">
                          <button onClick={() => handleSaveProductEdit(r)} disabled={productSaving}
                            className="flex-1 bg-blue-700 text-white text-xs font-bold py-2 rounded-xl disabled:opacity-50">
                            {productSaving ? '...' : 'সংরক্ষণ করুন'}
                          </button>
                          <button onClick={() => setProductEditId(null)}
                            className="border border-gray-300 text-gray-500 text-xs px-4 py-2 rounded-xl">বাদ</button>
                        </div>
                      </div>
                    )}

                    {/* Inline rate input */}
                    {isRateEdit && (
                      <div className="bg-orange-50 border border-orange-200 rounded-xl p-3 mt-2" onClick={e => e.stopPropagation()}>
                        <p className="text-xs font-semibold text-orange-700 mb-2">রেট দিন — {r.product_name}</p>
                        <div className="flex gap-2">
                          <input type="number" inputMode="decimal" placeholder="৳/KG" autoFocus
                            value={rateInput} onChange={e => setRateInput(e.target.value)}
                            className="flex-1 border border-orange-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-orange-500" />
                          <button onClick={() => handleSaveRate(r)} disabled={rateSaving}
                            className="bg-orange-600 text-white px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-60">
                            {rateSaving ? '...' : 'সেভ'}
                          </button>
                          <button onClick={() => setRateEditId(null)}
                            className="text-gray-500 px-3 py-2 rounded-xl text-sm font-semibold active:bg-gray-100">
                            বাতিল
                          </button>
                        </div>
                        {previewAmt !== null && rateInput && (
                          <p className="text-xs text-orange-700 font-semibold mt-1.5">
                            আনুমানিক মোট: {formatBDT(parseFloat(rateInput) * (r.cash_in || r.cash_out || 0))}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Transaction Edit Modal */}
      {editTarget && (
        <TransactionEditModal
          txn={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={() => { setEditTarget(null); showToast('সংশোধন সংরক্ষিত হয়েছে ✓', true); fetchRows() }}
        />
      )}

      {/* Delete modal backdrop */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/20 z-30" onClick={() => setDeleteTarget(null)} />
      )}
    </div>
    </MobileLayout>
  )
}