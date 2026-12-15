import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface LedgerRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  rate_status: string
  debit: number
  credit: number
}

interface PartyInfo {
  name: string
  phone: string | null
  address: string | null
}

const ENTRY_TYPE_BN: Record<string, string> = {
  purchase: 'ক্রয়',
  purchase_payment: 'পরিশোধ',
  supplier_advance: 'অগ্রিম',
  purchase_discount: 'ক্রয় ছাড়',
  opening_balance: 'প্রারম্ভিক',
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function SupplierDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [party, setParty] = useState<PartyInfo | null>(null)
  const [rows, setRows] = useState<LedgerRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)

    const [{ data: partyData, error: partyErr }, { data: ledgerData, error: ledgerErr }] = await Promise.all([
      supabase.from('parties').select('name, phone, address').eq('id', id).single(),
      supabase
        .from('v_supplier_ledger')
        .select('id, txn_no, entry_date, entry_type, description, rate_status, debit, credit')
        .eq('party_id', id)
        .order('entry_date', { ascending: true })
        .order('txn_no', { ascending: true }),
    ])

    if (partyErr) setError(partyErr.message)
    else if (ledgerErr) setError(ledgerErr.message)
    if (partyData) setParty(partyData as PartyInfo)
    setRows((ledgerData ?? []) as LedgerRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // Compute running balance per row
  let running = 0
  const rowsWithBalance = rows.map(r => {
    running += Number(r.debit ?? 0) - Number(r.credit ?? 0)
    return { ...r, running_balance: running }
  })

  const totalDebit = rows.reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const totalCredit = rows.reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const balance = totalDebit - totalCredit

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-orange-700 to-orange-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-2">
          <button onClick={() => navigate('/ledger/suppliers')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors flex-shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold truncate">{party?.name ?? '...'}</h1>
            {party?.phone && <p className="text-xs text-blue-200">{party.phone}</p>}
          </div>
        </div>
        {/* Balance summary */}
        {!loading && (
          <div className="grid grid-cols-3 gap-2 mt-2 bg-black/20 rounded-2xl p-2 text-xs text-center">
            <div>
              <p className="text-blue-300">মোট ক্রয়</p>
              <p className="font-bold">{formatBDT(totalDebit)}</p>
            </div>
            <div>
              <p className="text-blue-300">মোট পরিশোধ</p>
              <p className="font-bold">{formatBDT(totalCredit)}</p>
            </div>
            <div>
              <p className="text-blue-300">{balance > 0 ? 'আমরা দেব' : 'অগ্রিম'}</p>
              <p className={`font-bold ${balance > 0 ? 'text-orange-300' : 'text-green-300'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Table header */}
      <div className="bg-gray-100 border-b border-gray-200 px-4 py-2 grid grid-cols-12 gap-1 text-[10px] text-gray-500 font-medium">
        <div className="col-span-3">তারিখ</div>
        <div className="col-span-3">ধরন</div>
        <div className="col-span-2 text-right">ডেবিট</div>
        <div className="col-span-2 text-right">ক্রেডিট</div>
        <div className="col-span-2 text-right">ব্যালেন্স</div>
      </div>

      {/* Rows */}
      <div className="divide-y divide-gray-100">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="text-center py-16 px-4 text-red-500">
            <p className="text-sm font-medium mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
          </div>
        ) : rowsWithBalance.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>
        ) : (
          rowsWithBalance.map(r => {
            const weOwe = r.running_balance > 0
            return (
              <div key={r.id} className="px-4 py-2.5 bg-white">
                <div className="grid grid-cols-12 gap-1 items-start text-xs">
                  <div className="col-span-3 text-gray-500 leading-tight">
                    <p>{formatDate(r.entry_date)}</p>
                    <p className="text-[10px] text-gray-300">{r.txn_no}</p>
                  </div>
                  <div className="col-span-3 leading-tight">
                    <p className="font-medium text-gray-700">
                      {ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}
                    </p>
                    {r.rate_status === 'pending' && (
                      <span className="text-[9px] bg-orange-100 text-orange-700 px-1 py-0.5 rounded-full">রেট বাকি</span>
                    )}
                    {r.description && <p className="text-[10px] text-gray-400 truncate">{r.description}</p>}
                  </div>
                  <div className="col-span-2 text-right">
                    {Number(r.debit) > 0 && (
                      <p className="text-red-700 font-medium">{formatBDT(r.debit)}</p>
                    )}
                  </div>
                  <div className="col-span-2 text-right">
                    {Number(r.credit) > 0 && (
                      <p className="text-green-700 font-medium">{formatBDT(r.credit)}</p>
                    )}
                  </div>
                  <div className="col-span-2 text-right">
                    <p className={`font-bold ${weOwe ? 'text-red-700' : 'text-green-700'}`}>
                      {formatBDT(Math.abs(r.running_balance))}
                    </p>
                    <p className={`text-[9px] ${weOwe ? 'text-red-400' : 'text-green-400'}`}>
                      {weOwe ? 'দেব' : 'অগ্রিম'}
                    </p>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Footer balance */}
      {!loading && rowsWithBalance.length > 0 && (
        <div className={`mx-4 my-3 rounded-2xl p-4 ${balance > 0 ? 'bg-red-50' : 'bg-green-50'}`}>
          <div className="flex justify-between items-center">
            <p className="text-sm font-semibold text-gray-700">সমাপনী ব্যালেন্স</p>
            <div className="text-right">
              <p className={`text-lg font-bold ${balance > 0 ? 'text-red-700' : 'text-green-700'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
              <p className={`text-xs ${balance > 0 ? 'text-red-500' : 'text-green-500'}`}>
                {balance > 0 ? 'আমরা দেব' : balance < 0 ? 'অগ্রিম আছে' : 'পরিশোধিত'}
              </p>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
