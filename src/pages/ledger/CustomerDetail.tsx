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
  credit_limit: number
}

const ENTRY_TYPE_BN: Record<string, string> = {
  sale: 'বিক্রয়',
  customer_collection: 'আদায়',
  customer_advance: 'অগ্রিম',
  sales_discount: 'বিক্রয় ছাড়',
  sales_return: 'বিক্রয় ফেরত',
  opening_balance: 'প্রারম্ভিক',
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function CustomerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [party, setParty] = useState<PartyInfo | null>(null)
  const [rows, setRows] = useState<LedgerRow[]>([])
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)

    const [{ data: partyData }, { data: ledgerData }] = await Promise.all([
      supabase.from('parties').select('name, phone, address, credit_limit').eq('id', id).single(),
      supabase
        .from('v_customer_ledger')
        .select('id, txn_no, entry_date, entry_type, description, rate_status, debit, credit')
        .eq('party_id', id)
        .order('entry_date', { ascending: true })
        .order('txn_no', { ascending: true }),
    ])

    if (partyData) setParty({ ...(partyData as PartyInfo), credit_limit: Number((partyData as { credit_limit: unknown }).credit_limit ?? 0) })
    setRows((ledgerData ?? []) as LedgerRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // Running balance
  let running = 0
  const rowsWithBalance = rows.map(r => {
    running += Number(r.debit ?? 0) - Number(r.credit ?? 0)
    return { ...r, running_balance: running }
  })

  const totalDebit = rows.reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const totalCredit = rows.reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const balance = totalDebit - totalCredit
  const creditLimit = party?.credit_limit ?? 0
  const overLimit = creditLimit > 0 && balance > creditLimit
  const usedPct = creditLimit > 0 ? Math.min(100, (balance / creditLimit) * 100) : 0

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => navigate('/ledger/customers')} className="text-blue-200 active:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold truncate">{party?.name ?? '...'}</h1>
            {party?.phone && <p className="text-xs text-blue-200">{party.phone}</p>}
          </div>
        </div>

        {/* Summary grid */}
        {!loading && (
          <div className="grid grid-cols-3 gap-2 mt-2 bg-blue-900/40 rounded-xl p-2 text-xs text-center">
            <div>
              <p className="text-blue-300">মোট বিক্রয়</p>
              <p className="font-bold">{formatBDT(totalDebit)}</p>
            </div>
            <div>
              <p className="text-blue-300">মোট আদায়</p>
              <p className="font-bold">{formatBDT(totalCredit)}</p>
            </div>
            <div>
              <p className="text-blue-300">{balance > 0 ? 'পাওনা' : 'অগ্রিম'}</p>
              <p className={`font-bold ${balance > 0 ? 'text-yellow-300' : 'text-green-300'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Over-limit warning */}
      {!loading && overLimit && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2.5 flex items-center gap-2">
          <span className="text-red-600 text-lg">⚠️</span>
          <div>
            <p className="text-sm font-bold text-red-700">ক্রেডিট লিমিট অতিক্রম!</p>
            <p className="text-xs text-red-500">বর্তমান পাওনা {formatBDT(balance)} — লিমিট {formatBDT(creditLimit)}</p>
          </div>
        </div>
      )}

      {/* Credit limit bar */}
      {!loading && creditLimit > 0 && (
        <div className="bg-white border-b border-gray-100 px-4 py-2">
          <div className="flex justify-between text-xs text-gray-500 mb-1">
            <span>ক্রেডিট ব্যবহার</span>
            <span>{formatBDT(balance)} / {formatBDT(creditLimit)}</span>
          </div>
          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${overLimit ? 'bg-red-500' : usedPct > 80 ? 'bg-orange-500' : 'bg-green-500'}`}
              style={{ width: `${usedPct}%` }}
            />
          </div>
        </div>
      )}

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
        ) : rowsWithBalance.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>
        ) : (
          rowsWithBalance.map(r => {
            const owes = r.running_balance > 0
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
                      <p className="text-blue-700 font-medium">{formatBDT(r.debit)}</p>
                    )}
                  </div>
                  <div className="col-span-2 text-right">
                    {Number(r.credit) > 0 && (
                      <p className="text-green-700 font-medium">{formatBDT(r.credit)}</p>
                    )}
                  </div>
                  <div className="col-span-2 text-right">
                    <p className={`font-bold ${owes ? 'text-blue-700' : 'text-orange-600'}`}>
                      {formatBDT(Math.abs(r.running_balance))}
                    </p>
                    <p className={`text-[9px] ${owes ? 'text-blue-400' : 'text-orange-400'}`}>
                      {owes ? 'পাওনা' : 'অগ্রিম'}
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
        <div className={`mx-4 my-3 rounded-2xl p-4 ${overLimit ? 'bg-red-50 border border-red-200' : balance > 0 ? 'bg-blue-50' : 'bg-green-50'}`}>
          <div className="flex justify-between items-center">
            <p className="text-sm font-semibold text-gray-700">সমাপনী ব্যালেন্স</p>
            <div className="text-right">
              <p className={`text-lg font-bold ${balance > 0 ? 'text-blue-700' : 'text-orange-600'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
              <p className={`text-xs ${balance > 0 ? 'text-blue-500' : 'text-orange-500'}`}>
                {balance > 0 ? 'ক্রেতা দেবে' : balance < 0 ? 'অগ্রিম দেওয়া আছে' : 'পরিশোধিত'}
              </p>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
