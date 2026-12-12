import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface PendingRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  party_name: string | null
  product_code: string | null
  product_name: string | null
  qty_in_kg: number
  qty_out_kg: number
  days_pending: number
}

const ENTRY_TYPE_BN: Record<string, string> = {
  sale: 'বিক্রয়',
  purchase: 'ক্রয়',
  sales_return: 'বিক্রয় ফেরত',
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function PendingRatesList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<PendingRow[]>([])
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('v_pending_rates')
      .select('*')
      .order('entry_date', { ascending: true })
    setRows((data ?? []) as PendingRow[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const totalQty = rows.reduce((s, r) => s + Number(r.qty_out_kg ?? r.qty_in_kg ?? 0), 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-orange-700 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate('/dashboard')} className="text-orange-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div className="flex-1">
          <h1 className="text-lg font-bold">রেট বাকি</h1>
          <p className="text-xs text-orange-200">Rate Pending Transactions</p>
        </div>
        {!loading && rows.length > 0 && (
          <span className="bg-white text-orange-700 text-xs font-bold px-2.5 py-1 rounded-full">
            {rows.length}
          </span>
        )}
      </div>

      {/* Summary */}
      {!loading && rows.length > 0 && (
        <div className="bg-orange-50 border-b border-orange-100 px-4 py-2 flex gap-6 text-xs">
          <div>
            <span className="text-gray-400">মোট এন্ট্রি: </span>
            <span className="font-bold text-orange-700">{rows.length}টি</span>
          </div>
          <div>
            <span className="text-gray-400">মোট পরিমাণ: </span>
            <span className="font-bold text-orange-700">{totalQty.toLocaleString('en-BD', { maximumFractionDigits: 1 })} KG</span>
          </div>
        </div>
      )}

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-orange-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">✅</p>
            <p className="text-sm font-medium text-green-600">সব রেট নিশ্চিত করা হয়েছে</p>
            <p className="text-xs text-gray-400 mt-1">কোনো পেন্ডিং রেট নেই</p>
          </div>
        ) : (
          rows.map(r => {
            const qty = Number(r.qty_out_kg ?? 0) > 0 ? r.qty_out_kg : r.qty_in_kg
            const isUrgent = r.days_pending > 7

            return (
              <div key={r.id} className={`bg-white rounded-2xl shadow-sm p-4 ${isUrgent ? 'border border-red-200' : 'border border-orange-100'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        isUrgent ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'
                      }`}>
                        {ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}
                      </span>
                      <span className={`text-xs ${isUrgent ? 'text-red-600 font-semibold' : 'text-gray-500'}`}>
                        {r.days_pending} দিন হলো
                      </span>
                    </div>
                    {r.party_name && (
                      <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
                    )}
                    {r.product_name && (
                      <p className="text-xs text-gray-500 truncate">
                        {r.product_code ? `${r.product_code} · ` : ''}{r.product_name}
                      </p>
                    )}
                    <div className="flex gap-3 mt-1 text-xs text-gray-500">
                      <span>{formatDate(r.entry_date)}</span>
                      <span className="text-gray-300">·</span>
                      <span className="font-medium text-gray-700">
                        {Number(qty).toLocaleString('en-BD', { maximumFractionDigits: 1 })} KG
                      </span>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-[10px] text-gray-400">{r.txn_no}</p>
                    <span className="mt-1 inline-block text-[10px] bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">
                      রেট বাকি
                    </span>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>
    </MobileLayout>
  )
}
