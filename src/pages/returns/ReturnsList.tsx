import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

interface SalesReturn {
  id: string
  return_no: string
  entry_date: string
  return_qty_kg: number
  return_value: number
  return_reason: string
  settlement_method: string
  status: string
  created_at: string
  customer_name: string
  original_txn_no: string | null
}

interface PurchaseReturn {
  id: string
  return_no: string
  entry_date: string
  return_qty_kg: number
  return_value: number
  return_reason: string
  settlement_method: string
  status: string
  created_at: string
  supplier_name: string
  original_txn_no: string | null
}

const REASON_LABELS: Record<string, string> = {
  unable_to_sell: 'বিক্রি করতে পারেনি',
  quality_problem: 'মান সমস্যা',
  zinc_coating: 'জিঙ্ক কোটিং',
  wrong_size: 'ভুল সাইজ',
  weight_discrepancy: 'ওজন গরমিল',
  wrong_product: 'ভুল পণ্য',
  excess_supply: 'অতিরিক্ত সরবরাহ',
  transport_damage: 'পরিবহন ক্ষতি',
  replacement: 'প্রতিস্থাপন',
  warranty: 'ওয়ারেন্টি',
  other: 'অন্যান্য',
}

const STATUS_LABELS: Record<string, string> = {
  requested: 'অনুরোধ',
  transit: 'ট্রানজিট',
  received: 'প্রাপ্ত',
  inspected: 'পরিদর্শন',
  approved: 'অনুমোদিত',
  financially_adjusted: 'আর্থিক সমন্বয়',
  completed: 'সম্পন্ন',
  rejected: 'প্রত্যাখ্যাত',
  cancelled: 'বাতিল',
}

const STATUS_COLORS: Record<string, string> = {
  requested: 'bg-yellow-100 text-yellow-800',
  transit: 'bg-blue-100 text-blue-800',
  received: 'bg-indigo-100 text-indigo-800',
  inspected: 'bg-purple-100 text-purple-800',
  approved: 'bg-green-100 text-green-800',
  financially_adjusted: 'bg-teal-100 text-teal-800',
  completed: 'bg-green-200 text-green-900',
  rejected: 'bg-red-100 text-red-800',
  cancelled: 'bg-gray-100 text-gray-700',
}

export default function ReturnsList() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [tab, setTab] = useState<'sales' | 'purchase'>('sales')
  const [salesReturns, setSalesReturns] = useState<SalesReturn[]>([])
  const [purchaseReturns, setPurchaseReturns] = useState<PurchaseReturn[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  useEffect(() => {
    loadReturns()
  }, [])

  async function loadReturns() {
    setLoading(true)
    try {
      const [srRes, prRes] = await Promise.all([
        supabase
          .from('sales_returns')
          .select(`
            id, return_no, entry_date, return_qty_kg, return_value,
            return_reason, settlement_method, status, created_at,
            customer:party_id(name),
            original_txn:original_txn_id(txn_no)
          `)
          .order('entry_date', { ascending: false })
          .limit(200),
        supabase
          .from('purchase_returns')
          .select(`
            id, return_no, entry_date, return_qty_kg, return_value,
            return_reason, settlement_method, status, created_at,
            supplier:party_id(name),
            original_txn:original_txn_id(txn_no)
          `)
          .order('entry_date', { ascending: false })
          .limit(200),
      ])

      if (srRes.data) {
        setSalesReturns(srRes.data.map((r: any) => ({
          ...r,
          customer_name: r.customer?.name ?? '—',
          original_txn_no: r.original_txn?.txn_no ?? null,
        })))
      }
      if (prRes.data) {
        setPurchaseReturns(prRes.data.map((r: any) => ({
          ...r,
          supplier_name: r.supplier?.name ?? '—',
          original_txn_no: r.original_txn?.txn_no ?? null,
        })))
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  const filteredSales = salesReturns.filter(r =>
    !search ||
    r.return_no.toLowerCase().includes(search.toLowerCase()) ||
    r.customer_name.toLowerCase().includes(search.toLowerCase()) ||
    (r.original_txn_no ?? '').toLowerCase().includes(search.toLowerCase())
  )

  const filteredPurchase = purchaseReturns.filter(r =>
    !search ||
    r.return_no.toLowerCase().includes(search.toLowerCase()) ||
    r.supplier_name.toLowerCase().includes(search.toLowerCase()) ||
    (r.original_txn_no ?? '').toLowerCase().includes(search.toLowerCase())
  )

  function fmt(n: number) {
    return '৳' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 })
  }

  function fmtDate(d: string) {
    return new Date(d).toLocaleDateString('bn-BD', { day: '2-digit', month: 'short', year: 'numeric' })
  }

  const isAdmin = profile?.role === 'admin' || profile?.role === 'super_admin'

  return (
    <MobileLayout>
    <div className="px-4 py-6">
      {/* Header */}
      <div className="bg-gradient-to-r from-orange-600 to-red-700 rounded-2xl p-5 text-white mb-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-bold">↩ রিটার্ন ব্যবস্থাপনা</h1>
            <p className="text-orange-100 text-sm mt-0.5">বিক্রয় ও ক্রয় রিটার্নের তালিকা</p>
          </div>
          {isAdmin && (
            <div className="flex gap-2">
              <button
                onClick={() => navigate('/entry/sales-return')}
                className="bg-white/20 hover:bg-white/30 text-white text-sm font-medium px-4 py-2 rounded-xl transition"
              >
                + বিক্রয় রিটার্ন
              </button>
              <button
                onClick={() => navigate('/entry/purchase-return')}
                className="bg-white/20 hover:bg-white/30 text-white text-sm font-medium px-4 py-2 rounded-xl transition"
              >
                + ক্রয় রিটার্ন
              </button>
            </div>
          )}
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
          <div className="bg-white/15 rounded-xl p-3 text-center">
            <div className="text-2xl font-bold">{salesReturns.length}</div>
            <div className="text-xs text-orange-100">বিক্রয় রিটার্ন</div>
          </div>
          <div className="bg-white/15 rounded-xl p-3 text-center">
            <div className="text-2xl font-bold">{purchaseReturns.length}</div>
            <div className="text-xs text-orange-100">ক্রয় রিটার্ন</div>
          </div>
          <div className="bg-white/15 rounded-xl p-3 text-center">
            <div className="text-lg font-bold">
              {fmt(salesReturns.reduce((s, r) => s + (r.return_value || 0), 0))}
            </div>
            <div className="text-xs text-orange-100">বিক্রয় রিটার্ন মূল্য</div>
          </div>
          <div className="bg-white/15 rounded-xl p-3 text-center">
            <div className="text-lg font-bold">
              {fmt(purchaseReturns.reduce((s, r) => s + (r.return_value || 0), 0))}
            </div>
            <div className="text-xs text-orange-100">ক্রয় রিটার্ন মূল্য</div>
          </div>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="flex bg-gray-100 rounded-xl p-1">
          <button
            onClick={() => setTab('sales')}
            className={`flex-1 text-sm font-medium px-4 py-2 rounded-lg transition ${
              tab === 'sales' ? 'bg-white shadow text-orange-700' : 'text-gray-600 hover:text-gray-800'
            }`}
          >
            বিক্রয় রিটার্ন ({salesReturns.length})
          </button>
          <button
            onClick={() => setTab('purchase')}
            className={`flex-1 text-sm font-medium px-4 py-2 rounded-lg transition ${
              tab === 'purchase' ? 'bg-white shadow text-purple-700' : 'text-gray-600 hover:text-gray-800'
            }`}
          >
            ক্রয় রিটার্ন ({purchaseReturns.length})
          </button>
        </div>
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="রিটার্ন নং / নাম / ইনভয়েস খুঁজুন..."
          className="flex-1 border border-gray-200 rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300"
        />
      </div>

      {/* List */}
      {loading ? (
        <div className="text-center py-16 text-gray-400">লোড হচ্ছে...</div>
      ) : tab === 'sales' ? (
        filteredSales.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <div className="text-4xl mb-3">↩</div>
            <p>{search ? 'কোনো ফলাফল নেই' : 'এখনো কোনো বিক্রয় রিটার্ন নেই'}</p>
            {isAdmin && !search && (
              <button
                onClick={() => navigate('/entry/sales-return')}
                className="mt-4 bg-orange-600 text-white px-5 py-2 rounded-xl text-sm font-medium hover:bg-orange-700 transition"
              >
                প্রথম রিটার্ন যোগ করুন
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSales.map(r => (
              <div key={r.id} className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 hover:shadow-md transition">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-gray-900 text-sm">{r.return_no}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[r.status] ?? 'bg-gray-100 text-gray-700'}`}>
                        {STATUS_LABELS[r.status] ?? r.status}
                      </span>
                    </div>
                    <div className="text-sm text-gray-600 mt-0.5">
                      {r.customer_name}
                      {r.original_txn_no && (
                        <span className="text-gray-400 ml-2 text-xs">← {r.original_txn_no}</span>
                      )}
                    </div>
                    <div className="text-xs text-gray-400 mt-1">
                      {fmtDate(r.entry_date)} · {REASON_LABELS[r.return_reason] ?? r.return_reason}
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="font-bold text-orange-700">{fmt(r.return_value)}</div>
                    <div className="text-xs text-gray-500">{r.return_qty_kg.toLocaleString()} কেজি</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        filteredPurchase.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <div className="text-4xl mb-3">↩</div>
            <p>{search ? 'কোনো ফলাফল নেই' : 'এখনো কোনো ক্রয় রিটার্ন নেই'}</p>
            {isAdmin && !search && (
              <button
                onClick={() => navigate('/entry/purchase-return')}
                className="mt-4 bg-purple-600 text-white px-5 py-2 rounded-xl text-sm font-medium hover:bg-purple-700 transition"
              >
                প্রথম রিটার্ন যোগ করুন
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredPurchase.map(r => (
              <div key={r.id} className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 hover:shadow-md transition">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-gray-900 text-sm">{r.return_no}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[r.status] ?? 'bg-gray-100 text-gray-700'}`}>
                        {STATUS_LABELS[r.status] ?? r.status}
                      </span>
                    </div>
                    <div className="text-sm text-gray-600 mt-0.5">
                      {r.supplier_name}
                      {r.original_txn_no && (
                        <span className="text-gray-400 ml-2 text-xs">← {r.original_txn_no}</span>
                      )}
                    </div>
                    <div className="text-xs text-gray-400 mt-1">
                      {fmtDate(r.entry_date)} · {REASON_LABELS[r.return_reason] ?? r.return_reason}
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="font-bold text-purple-700">{fmt(r.return_value)}</div>
                    <div className="text-xs text-gray-500">{r.return_qty_kg.toLocaleString()} কেজি</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}
    </div>
    </MobileLayout>
  )
}
