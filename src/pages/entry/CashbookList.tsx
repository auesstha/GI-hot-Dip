import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { ENTRY_TYPE_MAP, type EntryType } from './entryTypes'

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
  party_name: string | null
  product_name: string | null
  material_name: string | null
  account_name: string | null
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
}

function formatBDT(n: number) {
  return '৳' + Math.abs(n).toLocaleString('en-BD', { maximumFractionDigits: 0 })
}

export default function CashbookList() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [rows, setRows] = useState<TxnRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState<'all' | 'receipt' | 'payment' | 'noncash'>('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<TxnRow | null>(null)
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null)

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  const fetchRows = useCallback(async () => {
    setLoading(true)
    // Join via v_cashbook + parties/products/materials/accounts
    let q = supabase
      .from('v_cashbook')
      .select(`
        id, txn_no, entry_date, entry_type, description, reference,
        rate_status, is_deleted, gross, net, cash_in, cash_out,
        parties(name),
        products(name),
        materials(name),
        payment_accounts(name)
      `)
      .eq('is_deleted', false)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200)

    if (dateFrom) q = q.gte('entry_date', dateFrom)
    if (dateTo)   q = q.lte('entry_date', dateTo)

    const { data } = await q
    const mapped = (data ?? []).map((r: Record<string, unknown>) => ({
      id: r.id as string,
      txn_no: r.txn_no as string,
      entry_date: r.entry_date as string,
      entry_type: r.entry_type as string,
      description: r.description as string | null,
      reference: r.reference as string | null,
      rate_status: r.rate_status as string,
      is_deleted: r.is_deleted as boolean,
      gross: Number(r.gross),
      net: Number(r.net),
      cash_in: Number(r.cash_in),
      cash_out: Number(r.cash_out),
      party_name: (r.parties as { name: string } | null)?.name ?? null,
      product_name: (r.products as { name: string } | null)?.name ?? null,
      material_name: (r.materials as { name: string } | null)?.name ?? null,
      account_name: (r.payment_accounts as { name: string } | null)?.name ?? null,
    }))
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

  // Filter
  const RECEIPT_TYPES = new Set(['sale','customer_collection','customer_advance','other_receipt','other_income','opening_balance','loan_received'])
  const PAYMENT_TYPES = new Set(['purchase','purchase_payment','supplier_advance','wage_payment','worker_advance','worker_bonus','worker_donation','outside_labour_advance','outside_labour_payment','expense','maintenance_expense','other_expense','loan_installment','other_payment','job_work_payment','sales_return'])

  const filtered = rows.filter(r => {
    if (filterType === 'receipt' && !RECEIPT_TYPES.has(r.entry_type)) return false
    if (filterType === 'payment' && !PAYMENT_TYPES.has(r.entry_type)) return false
    if (filterType === 'noncash' && (RECEIPT_TYPES.has(r.entry_type) || PAYMENT_TYPES.has(r.entry_type))) return false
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

  return (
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
          <button onClick={() => navigate('/entry')} className="bg-white text-blue-700 text-xs font-bold px-3 py-1.5 rounded-full press active:opacity-80">
            + নতুন
          </button>
        </div>
        {/* Summary row in header */}
        {!loading && filtered.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white/15 rounded-xl px-2 py-1.5 text-xs text-center"><p className="text-blue-100 text-[10px]">আয়</p><p className="font-bold text-green-200">{formatBDT(totalIn)}</p></div>
            <div className="bg-white/15 rounded-xl px-2 py-1.5 text-xs text-center"><p className="text-blue-100 text-[10px]">ব্যয়</p><p className="font-bold text-red-200">{formatBDT(totalOut)}</p></div>
            <div className="bg-white/15 rounded-xl px-2 py-1.5 text-xs text-center"><p className="text-blue-100 text-[10px]">নিট</p><p className={`font-bold ${totalIn - totalOut >= 0 ? 'text-white' : 'text-red-200'}`}>{formatBDT(totalIn - totalOut)}</p></div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2">
        <input type="search" placeholder="খোঁজুন — TXN, পার্টি, পণ্য…" value={search} onChange={e => setSearch(e.target.value)}
          className="w-full h-10 bg-gray-50 border border-gray-200 rounded-2xl px-4 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent" />
        <div className="flex gap-2">
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
            className="flex-1 h-9 bg-gray-50 border border-gray-200 rounded-xl px-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-300" />
          <span className="text-gray-400 self-center text-xs">—</span>
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
            className="flex-1 h-9 bg-gray-50 border border-gray-200 rounded-xl px-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-300" />
        </div>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
          {(['all','receipt','payment','noncash'] as const).map(f => (
            <button key={f} onClick={() => setFilterType(f)}
              className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-semibold transition-colors ${
                filterType === f ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-500'
              }`}>
              {f === 'all' ? 'সব' : f === 'receipt' ? '↓ রসিদ' : f === 'payment' ? '↑ পরিশোধ' : '⇄ নন-ক্যাশ'}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📒</p>
            <p className="text-sm">কোনো এন্ট্রি নেই</p>
          </div>
        ) : (
          filtered.map(r => {
            const typeMeta = ENTRY_TYPE_MAP[r.entry_type as EntryType]
            const isReceipt = RECEIPT_TYPES.has(r.entry_type)
            const isNonCash = !isReceipt && !PAYMENT_TYPES.has(r.entry_type)
            const amount = isReceipt ? r.cash_in : isNonCash ? r.net : r.cash_out

            return (
              <div key={r.id} className="bg-white rounded-2xl shadow-sm p-3">
                <div className="flex items-start gap-3">
                  {/* Color dot */}
                  <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${
                    isReceipt ? 'bg-green-500' : isNonCash ? 'bg-purple-500' : 'bg-red-500'
                  }`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-800 truncate">
                          {typeMeta?.label ?? r.entry_type}
                          {r.rate_status === 'pending' && (
                            <span className="ml-1.5 text-[10px] bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full">রেট পেন্ডিং</span>
                          )}
                        </p>
                        {r.party_name && <p className="text-xs text-gray-500 truncate">{r.party_name}</p>}
                        {r.product_name && <p className="text-xs text-gray-400 truncate">{r.product_name}</p>}
                        {r.material_name && <p className="text-xs text-gray-400 truncate">{r.material_name}</p>}
                        {r.description && <p className="text-xs text-gray-400 truncate">{r.description}</p>}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className={`text-sm font-bold ${
                          isReceipt ? 'text-green-700' : isNonCash ? 'text-purple-700' : 'text-red-700'
                        }`}>
                          {r.rate_status === 'pending' ? '—' : formatBDT(amount)}
                        </p>
                        <p className="text-[10px] text-gray-400">{formatDate(r.entry_date)}</p>
                        <p className="text-[10px] text-gray-300">{r.txn_no}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Delete confirm */}
                {deleteTarget?.id === r.id ? (
                  <div className="flex items-center gap-2 mt-2 bg-red-50 rounded-xl px-3 py-2">
                    <span className="text-sm text-red-700 flex-1">মুছে ফেলব?</span>
                    <button onClick={() => handleSoftDelete(r)} className="text-sm bg-red-600 text-white px-3 py-1 rounded-lg">হ্যাঁ</button>
                    <button onClick={() => setDeleteTarget(null)} className="text-sm border border-gray-300 text-gray-600 px-3 py-1 rounded-lg">না</button>
                  </div>
                ) : isAdmin && (
                  <div className="flex justify-end mt-1">
                    <button
                      onClick={() => setDeleteTarget(r)}
                      className="text-xs text-gray-400 active:text-red-600 px-2 py-1"
                    >
                      মুছুন
                    </button>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Delete modal backdrop */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/20 z-30" onClick={() => setDeleteTarget(null)} />
      )}
    </div>
  )
}
