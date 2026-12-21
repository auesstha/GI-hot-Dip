import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { ENTRY_TYPE_MAP, type EntryType } from '../entry/entryTypes'
import { formatBDT } from '../../utils/formatBDT'

// ─── Types ───────────────────────────────────────────────────────────────────

interface TxnRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  rate_status: string
  is_deleted: boolean
  gross: number
  net: number
  cash_in: number
  cash_out: number
  qty_in_kg: number
  qty_out_kg: number
  rate: number | null
  amount_input: number | null
  discount: number
  description: string | null
  reference: string | null
  created_at: string
  party_name: string | null
  product_id: string | null
  product_name: string | null
  material_name: string | null
  account_name: string | null
  creator_name: string | null
  deleter_name: string | null
  deleted_at: string | null
}

interface RateEditState {
  id: string
  txn_no: string
  qty: number
  rate: string
}

interface ProductEditState {
  id: string
  txn_no: string
  product_id: string
  qty_in_kg: string
  rate: string
}

interface ProductOption {
  id: string
  name: string
  code: string
}

interface Toast { msg: string; ok: boolean }

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

const RECEIPT_TYPES = new Set([
  'sale','customer_collection','customer_advance','other_receipt',
  'other_income','opening_balance','loan_received',
])
const PAYMENT_TYPES = new Set([
  'purchase','purchase_payment','supplier_advance','wage_payment',
  'worker_advance','worker_bonus','worker_donation',
  'outside_labour_advance','outside_labour_payment',
  'expense','maintenance_expense','other_expense',
  'loan_installment','other_payment','job_work_payment','sales_return',
])

function txnCategory(entryType: string): 'receipt' | 'payment' | 'noncash' {
  if (RECEIPT_TYPES.has(entryType)) return 'receipt'
  if (PAYMENT_TYPES.has(entryType)) return 'payment'
  return 'noncash'
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function TransactionsAdmin() {
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [rows, setRows] = useState<TxnRow[]>([])
  const [loading, setLoading] = useState(true)
  const [showDeleted, setShowDeleted] = useState(false)
  const [search, setSearch] = useState('')
  const [filterCat, setFilterCat] = useState<'all' | 'receipt' | 'payment' | 'noncash'>('all')
  const [filterRate, setFilterRate] = useState<'all' | 'pending'>('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const [deleteTarget, setDeleteTarget] = useState<TxnRow | null>(null)
  const [restoreTarget, setRestoreTarget] = useState<TxnRow | null>(null)
  const [rateEdit, setRateEdit] = useState<RateEditState | null>(null)
  const [productEdit, setProductEdit] = useState<ProductEditState | null>(null)
  const [productOptions, setProductOptions] = useState<ProductOption[]>([])
  const [productSaving, setProductSaving] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const [toast, setToast] = useState<Toast | null>(null)

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  // ── Fetch ────────────────────────────────────────────────────────────────

  const fetchRows = useCallback(async () => {
    setLoading(true)

    let q = supabase
      .from('v_cashbook')
      .select(`
        id, txn_no, entry_date, entry_type, rate_status, is_deleted,
        gross, net, cash_in, cash_out, qty_in_kg, qty_out_kg,
        rate, amount_input, discount,
        description, reference, created_at, product_id,
        parties(name),
        products(name),
        materials(name),
        payment_accounts(name),
        creator:profiles!transactions_created_by_fkey(full_name),
        deleter:profiles!transactions_deleted_by_fkey(full_name),
        deleted_at
      `)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(500)

    if (!showDeleted) q = q.eq('is_deleted', false)
    if (dateFrom)     q = q.gte('entry_date', dateFrom)
    if (dateTo)       q = q.lte('entry_date', dateTo)
    if (filterRate === 'pending') q = q.eq('rate_status', 'pending')

    const { data, error } = await q
    if (error) { console.error(error); setLoading(false); return }

    const mapped: TxnRow[] = (data ?? []).map((r: Record<string, unknown>) => {
      const parties = r.parties as { name: string } | null
      const products = r.products as { name: string } | null
      const materials = r.materials as { name: string } | null
      const accounts = r.payment_accounts as { name: string } | null
      const creator = r.creator as { full_name: string } | null
      const deleter = r.deleter as { full_name: string } | null
      return {
        id: r.id as string,
        txn_no: r.txn_no as string,
        entry_date: r.entry_date as string,
        entry_type: r.entry_type as string,
        rate_status: r.rate_status as string,
        is_deleted: r.is_deleted as boolean,
        gross: Number(r.gross ?? 0),
        net: Number(r.net ?? 0),
        cash_in: Number(r.cash_in ?? 0),
        cash_out: Number(r.cash_out ?? 0),
        qty_in_kg: Number(r.qty_in_kg ?? 0),
        qty_out_kg: Number(r.qty_out_kg ?? 0),
        rate: r.rate != null ? Number(r.rate) : null,
        amount_input: r.amount_input != null ? Number(r.amount_input) : null,
        discount: Number(r.discount ?? 0),
        description: r.description as string | null,
        reference: r.reference as string | null,
        created_at: r.created_at as string,
        party_name: parties?.name ?? null,
        product_id: r.product_id as string | null,
        product_name: products?.name ?? null,
        material_name: materials?.name ?? null,
        account_name: accounts?.name ?? null,
        creator_name: creator?.full_name ?? null,
        deleter_name: deleter?.full_name ?? null,
        deleted_at: r.deleted_at as string | null,
      }
    })

    setRows(mapped)
    setLoading(false)
  }, [showDeleted, dateFrom, dateTo, filterRate])

  useEffect(() => { fetchRows() }, [fetchRows])

  // ── Soft delete ──────────────────────────────────────────────────────────

  async function handleDelete(txn: TxnRow, reason: string) {
    // Try SECURITY DEFINER RPC first; fall back to direct update
    const rpcResult = await supabase.rpc('soft_delete_transaction', { p_txn_id: txn.id })
    if (!rpcResult.error) {
      showToast(`${txn.txn_no} মুছে ফেলা হয়েছে।`, true)
      setDeleteTarget(null)
      fetchRows()
      return
    }

    const { data, error } = await supabase
      .from('transactions')
      .update({
        is_deleted: true,
        deleted_by: profile!.id,
        deleted_at: new Date().toISOString(),
        updated_by: profile!.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', txn.id)
      .select('id')
    if (error) { showToast('মুছতে ব্যর্থ: ' + error.message, false); return }
    if (!data || data.length === 0) { showToast('মুছতে ব্যর্থ — অনুমতি নেই।', false); return }

    await supabase.from('audit_log').insert({
      performed_by: profile!.id,
      action: 'soft_delete_txn',
      target_table: 'transactions',
      target_id: txn.id,
      old_value: { is_deleted: false },
      new_value: { is_deleted: true },
      note: reason ? `${txn.txn_no} — ${reason}` : txn.txn_no,
    })

    showToast(`${txn.txn_no} মুছে ফেলা হয়েছে।`, true)
    setDeleteTarget(null)
    fetchRows()
  }

  // ── Restore ──────────────────────────────────────────────────────────────

  async function handleRestore(txn: TxnRow) {
    const { error } = await supabase
      .from('transactions')
      .update({ is_deleted: false, deleted_by: null, deleted_at: null })
      .eq('id', txn.id)
    if (error) { showToast('পুনরুদ্ধার ব্যর্থ।', false); return }

    await supabase.from('audit_log').insert({
      performed_by: profile!.id,
      action: 'restore_txn',
      target_table: 'transactions',
      target_id: txn.id,
      old_value: { is_deleted: true },
      new_value: { is_deleted: false },
      note: `${txn.txn_no} পুনরুদ্ধার করা হয়েছে`,
    })

    showToast(`${txn.txn_no} পুনরুদ্ধার হয়েছে।`, true)
    setRestoreTarget(null)
    fetchRows()
  }

  // ── Confirm rate ─────────────────────────────────────────────────────────

  async function handleConfirmRate(txn: TxnRow, newRate: number) {
    if (isNaN(newRate) || newRate <= 0) {
      showToast('বৈধ রেট দিন।', false)
      return
    }

    const qty = txn.qty_in_kg > 0 ? txn.qty_in_kg : txn.qty_out_kg
    const { error } = await supabase
      .from('transactions')
      .update({
        rate: newRate,
        rate_status: 'confirmed',
        updated_by: profile!.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', txn.id)
    if (error) { showToast('রেট আপডেট ব্যর্থ।', false); return }

    await supabase.from('audit_log').insert({
      performed_by: profile!.id,
      action: 'rate_updated',
      target_table: 'transactions',
      target_id: txn.id,
      old_value: { rate: txn.rate, rate_status: 'pending' },
      new_value: { rate: newRate, rate_status: 'confirmed', amount: qty * newRate },
      note: `${txn.txn_no} রেট নিশ্চিত: ৳${newRate}/কেজি × ${qty} কেজি = ৳${(qty * newRate).toLocaleString()}`,
    })

    showToast(`রেট নিশ্চিত হয়েছে।`, true)
    setRateEdit(null)
    fetchRows()
  }

  // ── Edit product + qty ───────────────────────────────────────────────────

  async function openProductEdit(txn: TxnRow) {
    if (productOptions.length === 0) {
      const { data } = await supabase.from('products').select('id,name,code').eq('status', 'active').order('name')
      setProductOptions((data ?? []) as ProductOption[])
    }
    setProductEdit({
      id: txn.id,
      txn_no: txn.txn_no,
      product_id: txn.product_id ?? '',
      qty_in_kg: txn.qty_in_kg > 0 ? String(txn.qty_in_kg) : '',
      rate: txn.rate != null ? String(txn.rate) : '',
    })
  }

  async function handleSaveProductEdit() {
    if (!productEdit) return
    const qty = parseFloat(productEdit.qty_in_kg)
    const rate = parseFloat(productEdit.rate)
    if (!productEdit.product_id) { showToast('পণ্য বেছে নিন', false); return }
    if (!qty || qty <= 0) { showToast('পরিমাণ (KG) দিন', false); return }
    setProductSaving(true)
    const updateData: Record<string, unknown> = {
      product_id: productEdit.product_id,
      qty_in_kg: qty,
      updated_by: profile!.id,
      updated_at: new Date().toISOString(),
    }
    if (rate > 0) {
      updateData.rate = rate
      updateData.rate_status = 'confirmed'
    }
    const { error } = await supabase.from('transactions').update(updateData).eq('id', productEdit.id)
    setProductSaving(false)
    if (error) { showToast('সংরক্ষণ ব্যর্থ।', false); return }
    await supabase.from('audit_log').insert({
      performed_by: profile!.id,
      action: 'edit_product_qty',
      target_table: 'transactions',
      target_id: productEdit.id,
      new_value: updateData,
      note: `${productEdit.txn_no} — পণ্য ও পরিমাণ সংশোধন`,
    })
    showToast('সংরক্ষিত হয়েছে ✓', true)
    setProductEdit(null)
    fetchRows()
  }

  // ── Filter ───────────────────────────────────────────────────────────────

  const filtered = rows.filter(r => {
    if (filterCat !== 'all' && txnCategory(r.entry_type) !== filterCat) return false
    if (search) {
      const s = search.toLowerCase()
      return (
        r.txn_no.toLowerCase().includes(s) ||
        (r.party_name ?? '').toLowerCase().includes(s) ||
        (r.product_name ?? '').toLowerCase().includes(s) ||
        (r.material_name ?? '').toLowerCase().includes(s) ||
        (r.description ?? '').toLowerCase().includes(s) ||
        (r.reference ?? '').toLowerCase().includes(s)
      )
    }
    return true
  })

  const totalIn  = filtered.filter(r => !r.is_deleted).reduce((s, r) => s + r.cash_in, 0)
  const totalOut = filtered.filter(r => !r.is_deleted).reduce((s, r) => s + r.cash_out, 0)
  const pendingCount = filtered.filter(r => !r.is_deleted && r.rate_status === 'pending').length
  const deletedCount = filtered.filter(r => r.is_deleted).length

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-gray-50 pb-8">

      {/* Toast */}
      {toast && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 w-[90%] max-w-sm z-50 px-4 py-3 rounded-2xl text-white text-sm font-semibold shadow-xl text-center ${toast.ok ? 'bg-green-600' : 'bg-red-600'}`}>
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div className="bg-gradient-to-r from-slate-800 to-slate-700 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button
            onClick={() => navigate('/dashboard')}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold">এন্ট্রি ব্যবস্থাপনা</h1>
            <p className="text-xs text-slate-300">সব লেনদেন — সম্পাদনা ও মুছুন</p>
          </div>
          <button
            onClick={() => navigate('/entry')}
            className="bg-white text-slate-700 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80 flex-shrink-0"
          >
            + নতুন
          </button>
        </div>

        {/* Summary strip */}
        {!loading && (
          <div className="grid grid-cols-4 gap-1.5">
            <div className="bg-white/10 rounded-xl px-2 py-1.5 text-center">
              <p className="text-slate-300 text-[9px]">এন্ট্রি</p>
              <p className="text-xs font-bold">{filtered.filter(r => !r.is_deleted).length}</p>
            </div>
            <div className="bg-white/10 rounded-xl px-2 py-1.5 text-center">
              <p className="text-slate-300 text-[9px]">আয়</p>
              <p className="text-xs font-bold text-green-300">{formatBDT(totalIn)}</p>
            </div>
            <div className="bg-white/10 rounded-xl px-2 py-1.5 text-center">
              <p className="text-slate-300 text-[9px]">ব্যয়</p>
              <p className="text-xs font-bold text-red-300">{formatBDT(totalOut)}</p>
            </div>
            <div className="bg-white/10 rounded-xl px-2 py-1.5 text-center">
              <p className="text-slate-300 text-[9px]">পেন্ডিং</p>
              <p className={`text-xs font-bold ${pendingCount > 0 ? 'text-orange-300' : 'text-slate-400'}`}>{pendingCount}</p>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2">
        {/* Search */}
        <input
          type="search"
          placeholder="TXN নং, পার্টি, পণ্য, বিবরণ খুঁজুন…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full h-10 bg-gray-50 border border-gray-200 rounded-2xl px-4 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400"
        />

        {/* Date range */}
        <div className="flex gap-2 items-center">
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
            className="flex-1 h-9 bg-gray-50 border border-gray-200 rounded-xl px-2 text-xs focus:outline-none focus:ring-2 focus:ring-slate-300" />
          <span className="text-gray-400 text-xs">—</span>
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
            className="flex-1 h-9 bg-gray-50 border border-gray-200 rounded-xl px-2 text-xs focus:outline-none focus:ring-2 focus:ring-slate-300" />
          {(dateFrom || dateTo) && (
            <button onClick={() => { setDateFrom(''); setDateTo('') }}
              className="text-xs text-gray-400 active:text-red-500 px-1">✕</button>
          )}
        </div>

        {/* Category + pending + deleted toggles */}
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
          {(['all','receipt','payment','noncash'] as const).map(f => (
            <button key={f} onClick={() => setFilterCat(f)}
              className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-semibold transition-colors ${
                filterCat === f ? 'bg-slate-700 text-white' : 'bg-gray-100 text-gray-500'
              }`}>
              {f === 'all' ? 'সব' : f === 'receipt' ? '↓ রসিদ' : f === 'payment' ? '↑ পরিশোধ' : '⇄ নন-ক্যাশ'}
            </button>
          ))}
          <button onClick={() => setFilterRate(r => r === 'all' ? 'pending' : 'all')}
            className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-semibold transition-colors ${
              filterRate === 'pending' ? 'bg-orange-600 text-white' : 'bg-gray-100 text-gray-500'
            }`}>
            ⏳ রেট পেন্ডিং
          </button>
          <button onClick={() => setShowDeleted(d => !d)}
            className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-semibold transition-colors ${
              showDeleted ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-500'
            }`}>
            🗑 মুছা {deletedCount > 0 && `(${deletedCount})`}
          </button>
        </div>
      </div>

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-slate-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো এন্ট্রি নেই</p>
          </div>
        ) : (
          filtered.map(r => {
            const typeMeta = ENTRY_TYPE_MAP[r.entry_type as EntryType]
            const cat = txnCategory(r.entry_type)
            const qty = r.qty_in_kg > 0 ? r.qty_in_kg : r.qty_out_kg
            const amount = cat === 'receipt' ? r.cash_in : cat === 'noncash' ? r.net : r.cash_out
            const isExpanded = expandedId === r.id

            return (
              <div key={r.id}
                className={`rounded-2xl shadow-sm overflow-hidden ${
                  r.is_deleted ? 'bg-red-50 border border-red-100 opacity-70' : 'bg-white'
                }`}
              >
                {/* Main row */}
                <button
                  className="w-full p-3 text-left active:bg-gray-50"
                  onClick={() => setExpandedId(isExpanded ? null : r.id)}
                >
                  <div className="flex items-start gap-3">
                    {/* Category dot */}
                    <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${
                      r.is_deleted ? 'bg-red-400' :
                      cat === 'receipt' ? 'bg-green-500' :
                      cat === 'noncash' ? 'bg-purple-500' : 'bg-red-500'
                    }`} />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          {/* Type + badges */}
                          <div className="flex flex-wrap items-center gap-1 mb-0.5">
                            <span className="text-sm font-semibold text-gray-800">
                              {typeMeta?.label ?? r.entry_type}
                            </span>
                            {r.is_deleted && (
                              <span className="text-[9px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded-full font-semibold">মুছা</span>
                            )}
                            {r.rate_status === 'pending' && !r.is_deleted && (
                              <span className="text-[9px] bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full font-semibold">রেট পেন্ডিং</span>
                            )}
                          </div>

                          {/* Party / product / material */}
                          {r.party_name && <p className="text-xs text-gray-600 truncate">{r.party_name}</p>}
                          {r.product_name && <p className="text-xs text-gray-400 truncate">{r.product_name}{qty > 0 ? ` · ${qty} কেজি` : ''}</p>}
                          {r.material_name && <p className="text-xs text-gray-400 truncate">{r.material_name}{qty > 0 ? ` · ${qty} কেজি` : ''}</p>}
                          {r.description && <p className="text-xs text-gray-400 truncate">{r.description}</p>}
                        </div>

                        {/* Amount + date */}
                        <div className="text-right flex-shrink-0">
                          <p className={`text-sm font-bold ${
                            r.is_deleted ? 'text-red-400 line-through' :
                            cat === 'receipt' ? 'text-green-700' :
                            cat === 'noncash' ? 'text-purple-700' : 'text-red-700'
                          }`}>
                            {r.rate_status === 'pending' ? '—' : formatBDT(amount)}
                          </p>
                          <p className="text-[10px] text-gray-400">{fmtDate(r.entry_date)}</p>
                          <p className="text-[10px] text-gray-300">{r.txn_no}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </button>

                {/* Expanded detail + actions */}
                {isExpanded && (
                  <div className="border-t border-gray-100 px-4 py-3 space-y-3">

                    {/* Detail grid */}
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                      {r.account_name && (
                        <><span className="text-gray-400">অ্যাকাউন্ট</span><span className="text-gray-700 font-medium">{r.account_name}</span></>
                      )}
                      {qty > 0 && (
                        <><span className="text-gray-400">পরিমাণ</span><span className="text-gray-700 font-medium">{qty} কেজি</span></>
                      )}
                      {r.rate != null && (
                        <><span className="text-gray-400">রেট</span><span className="text-gray-700 font-medium">{formatBDT(r.rate)}/কেজি</span></>
                      )}
                      {r.discount > 0 && (
                        <><span className="text-gray-400">ছাড়</span><span className="text-gray-700 font-medium">{formatBDT(r.discount)}</span></>
                      )}
                      {r.reference && (
                        <><span className="text-gray-400">রেফারেন্স</span><span className="text-gray-700 font-medium truncate">{r.reference}</span></>
                      )}
                      <span className="text-gray-400">তৈরিকর্তা</span>
                      <span className="text-gray-700 font-medium">{r.creator_name ?? '—'}</span>
                      <span className="text-gray-400">তৈরির সময়</span>
                      <span className="text-gray-700 font-medium">{fmtDateTime(r.created_at)}</span>
                      {r.is_deleted && r.deleted_at && (
                        <>
                          <span className="text-red-400">মুছেছেন</span>
                          <span className="text-red-600 font-medium">{r.deleter_name ?? '—'} · {fmtDateTime(r.deleted_at)}</span>
                        </>
                      )}
                    </div>

                    {/* Product + qty edit — for purchase entries */}
                    {r.entry_type === 'purchase' && !r.is_deleted && (
                      productEdit?.id === r.id ? (
                        <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 space-y-2">
                          <p className="text-xs font-bold text-blue-800 mb-1">পণ্য ও পরিমাণ সম্পাদনা</p>
                          <select
                            value={productEdit.product_id}
                            onChange={e => setProductEdit(pe => pe ? { ...pe, product_id: e.target.value } : pe)}
                            className="w-full border border-blue-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none"
                          >
                            <option value="">— পণ্য বেছে নিন —</option>
                            {productOptions.map(p => (
                              <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                            ))}
                          </select>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="number" inputMode="decimal" placeholder="পরিমাণ (KG)"
                              value={productEdit.qty_in_kg}
                              onChange={e => setProductEdit(pe => pe ? { ...pe, qty_in_kg: e.target.value } : pe)}
                              className="border border-blue-300 rounded-xl px-3 py-2 text-sm focus:outline-none"
                            />
                            <input
                              type="number" inputMode="decimal" placeholder="রেট ৳/KG (ঐচ্ছিক)"
                              value={productEdit.rate}
                              onChange={e => setProductEdit(pe => pe ? { ...pe, rate: e.target.value } : pe)}
                              className="border border-blue-300 rounded-xl px-3 py-2 text-sm focus:outline-none"
                            />
                          </div>
                          <div className="flex gap-2">
                            <button onClick={handleSaveProductEdit} disabled={productSaving}
                              className="flex-1 bg-blue-700 text-white text-sm font-bold py-2 rounded-xl disabled:opacity-50">
                              {productSaving ? '...' : 'সংরক্ষণ করুন'}
                            </button>
                            <button onClick={() => setProductEdit(null)}
                              className="border border-gray-300 text-gray-500 text-sm px-4 py-2 rounded-xl">
                              বাদ
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button onClick={() => openProductEdit(r)}
                          className="w-full border border-blue-200 text-blue-700 text-sm font-semibold py-2.5 rounded-xl active:bg-blue-50">
                          ✏️ পণ্য ও পরিমাণ সম্পাদনা
                        </button>
                      )
                    )}

                    {/* Rate confirm form */}
                    {r.rate_status === 'pending' && !r.is_deleted && (
                      rateEdit?.id === r.id ? (
                        <div className="bg-orange-50 border border-orange-200 rounded-xl p-3">
                          <p className="text-xs font-semibold text-orange-800 mb-2">
                            রেট নিশ্চিত করুন — {qty} কেজি
                          </p>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              inputMode="decimal"
                              placeholder="রেট ৳/কেজি"
                              value={rateEdit.rate}
                              onChange={e => setRateEdit(re => re ? { ...re, rate: e.target.value } : re)}
                              className="flex-1 h-10 border border-orange-300 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                              autoFocus
                            />
                            <button
                              onClick={() => handleConfirmRate(r, parseFloat(rateEdit.rate))}
                              disabled={!rateEdit.rate}
                              className="bg-orange-600 text-white text-sm font-bold px-4 rounded-xl disabled:opacity-50"
                            >
                              নিশ্চিত
                            </button>
                            <button
                              onClick={() => setRateEdit(null)}
                              className="border border-gray-300 text-gray-500 text-sm px-3 rounded-xl"
                            >
                              বাদ
                            </button>
                          </div>
                          {rateEdit.rate && !isNaN(parseFloat(rateEdit.rate)) && qty > 0 && (
                            <p className="text-xs text-orange-700 mt-1.5">
                              মোট: {formatBDT(qty * parseFloat(rateEdit.rate))}
                            </p>
                          )}
                        </div>
                      ) : (
                        <button
                          onClick={() => setRateEdit({ id: r.id, txn_no: r.txn_no, qty, rate: '' })}
                          className="w-full bg-orange-600 text-white text-sm font-bold py-2.5 rounded-xl active:opacity-80"
                        >
                          ⏳ রেট নিশ্চিত করুন
                        </button>
                      )
                    )}

                    {/* Restore / Delete actions */}
                    {r.is_deleted ? (
                      restoreTarget?.id === r.id ? (
                        <div className="bg-green-50 border border-green-200 rounded-xl p-3 flex items-center gap-2">
                          <span className="text-sm text-green-700 flex-1">পুনরুদ্ধার করব?</span>
                          <button onClick={() => handleRestore(r)} className="bg-green-600 text-white text-sm font-bold px-4 py-1.5 rounded-xl">হ্যাঁ</button>
                          <button onClick={() => setRestoreTarget(null)} className="border border-gray-300 text-gray-500 text-sm px-3 py-1.5 rounded-xl">না</button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setRestoreTarget(r)}
                          className="w-full bg-green-600 text-white text-sm font-bold py-2.5 rounded-xl active:opacity-80"
                        >
                          ↺ পুনরুদ্ধার করুন
                        </button>
                      )
                    ) : (
                      deleteTarget?.id === r.id ? (
                        <DeleteConfirm
                          txn={r}
                          onConfirm={(reason) => handleDelete(r, reason)}
                          onCancel={() => setDeleteTarget(null)}
                        />
                      ) : (
                        <button
                          onClick={() => setDeleteTarget(r)}
                          className="w-full border border-red-200 text-red-600 text-sm font-semibold py-2.5 rounded-xl active:bg-red-50"
                        >
                          🗑 মুছে ফেলুন
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}

        {!loading && filtered.length > 0 && (
          <p className="text-center text-xs text-gray-400 py-2">
            {filtered.length}টি এন্ট্রি · সর্বোচ্চ ৫০০টি দেখানো হচ্ছে
          </p>
        )}
      </div>
    </div>
  )
}

// ─── Delete confirm sub-component ────────────────────────────────────────────

function DeleteConfirm({
  txn,
  onConfirm,
  onCancel,
}: {
  txn: TxnRow
  onConfirm: (reason: string) => void
  onCancel: () => void
}) {
  const [reason, setReason] = useState('')

  return (
    <div className="bg-red-50 border border-red-200 rounded-xl p-3 space-y-2">
      <p className="text-sm font-semibold text-red-800">
        {txn.txn_no} মুছে ফেলব?
      </p>
      <input
        type="text"
        placeholder="কারণ লিখুন (ঐচ্ছিক)"
        value={reason}
        onChange={e => setReason(e.target.value)}
        className="w-full h-9 border border-red-200 bg-white rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-red-300"
      />
      <div className="flex gap-2">
        <button
          onClick={() => onConfirm(reason)}
          className="flex-1 bg-red-600 text-white text-sm font-bold py-2 rounded-xl"
        >
          হ্যাঁ, মুছুন
        </button>
        <button
          onClick={onCancel}
          className="flex-1 border border-gray-300 text-gray-600 text-sm py-2 rounded-xl"
        >
          বাদ দিন
        </button>
      </div>
    </div>
  )
}
