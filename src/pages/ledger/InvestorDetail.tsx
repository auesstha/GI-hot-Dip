import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface PartyInfo {
  name: string
  phone: string | null
  address: string | null
}

interface TxnRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  amount: number
  is_receipt: boolean
}

const ENTRY_TYPE_BN: Record<string, string> = {
  loan_received: 'ঋণ গ্রহণ',
  loan_installment: 'কিস্তি পরিশোধ',
  other_payment: 'অন্যান্য পরিশোধ',
  other_expense: 'অন্যান্য খরচ',
  other_receipt: 'অন্যান্য রসিদ',
  other_income: 'অন্যান্য আয়',
}

const RECEIPT_TYPES = new Set(['loan_received', 'other_receipt', 'other_income'])

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function InvestorDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [party, setParty] = useState<PartyInfo | null>(null)
  const [txns, setTxns] = useState<TxnRow[]>([])
  const [capital, setCapital] = useState(0)
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)

    const [{ data: partyData }, { data: txnData }, { data: loanData }] = await Promise.all([
      supabase.from('parties').select('name, phone, address').eq('id', id).single(),
      supabase
        .from('transactions')
        .select('id, txn_no, entry_date, entry_type, description, amount_input, qty_in_kg, qty_out_kg, rate, discount')
        .eq('party_id', id)
        .eq('is_deleted', false)
        .order('entry_date', { ascending: true })
        .order('txn_no', { ascending: true }),
      supabase
        .from('loans')
        .select('principal')
        .eq('party_id', id)
        .eq('loan_type', 'investor'),
    ])

    if (partyData) setParty(partyData as PartyInfo)

    const totalCapital = (loanData ?? []).reduce((s: number, l: any) => s + Number(l.principal ?? 0), 0)
    setCapital(totalCapital)

    const mapped: TxnRow[] = (txnData ?? []).map((t: any) => {
      const amt = Number(
        t.amount_input ??
        (t.rate != null ? Math.max(Number(t.qty_in_kg ?? 0), Number(t.qty_out_kg ?? 0)) * Number(t.rate) : 0)
      ) - Number(t.discount ?? 0)
      return {
        id: t.id,
        txn_no: t.txn_no,
        entry_date: t.entry_date,
        entry_type: t.entry_type,
        description: t.description,
        amount: amt,
        is_receipt: RECEIPT_TYPES.has(t.entry_type),
      }
    })

    setTxns(mapped)
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  const totalPaid = txns
    .filter(t => !t.is_receipt)
    .reduce((s, t) => s + t.amount, 0)
  const balance = capital - totalPaid

  // Running balance starting from capital
  let running = capital
  const txnsWithBalance = txns.map(t => {
    if (t.is_receipt) {
      running += t.amount
    } else {
      running -= t.amount
    }
    return { ...t, running_balance: running }
  })

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-purple-800 text-white px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => navigate('/ledger/investors')} className="text-purple-200 active:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold truncate">{party?.name ?? '...'}</h1>
            {party?.phone && (
              <a href={`tel:${party.phone}`} className="text-xs text-purple-200 active:text-white">
                📞 {party.phone}
              </a>
            )}
          </div>
        </div>

        {!loading && (
          <div className="grid grid-cols-3 gap-2 mt-2 bg-purple-900/40 rounded-xl p-2 text-xs text-center">
            <div>
              <p className="text-purple-300">মূলধন</p>
              <p className="font-bold">{formatBDT(capital)}</p>
            </div>
            <div>
              <p className="text-purple-300">পরিশোধিত</p>
              <p className="font-bold">{formatBDT(totalPaid)}</p>
            </div>
            <div>
              <p className="text-purple-300">{balance > 0 ? 'বকেয়া' : 'অতিরিক্ত'}</p>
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
        <div className="col-span-4">ধরন</div>
        <div className="col-span-2 text-right">পরিমাণ</div>
        <div className="col-span-3 text-right">ব্যালেন্স</div>
      </div>

      {/* Rows */}
      <div className="divide-y divide-gray-100">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-purple-700 border-t-transparent rounded-full animate-spin mx-auto mt-16" />
          </div>
        ) : txnsWithBalance.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>
        ) : (
          txnsWithBalance.map(r => (
            <div key={r.id} className="px-4 py-2.5 bg-white">
              <div className="grid grid-cols-12 gap-1 items-start text-xs">
                <div className="col-span-3 text-gray-500 leading-tight">
                  <p>{formatDate(r.entry_date)}</p>
                  <p className="text-[10px] text-gray-300">{r.txn_no}</p>
                </div>
                <div className="col-span-4 leading-tight">
                  <p className="font-medium text-gray-700">
                    {ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}
                  </p>
                  {r.description && (
                    <p className="text-[10px] text-gray-400 truncate">{r.description}</p>
                  )}
                </div>
                <div className="col-span-2 text-right">
                  <p className={`font-medium ${r.is_receipt ? 'text-red-700' : 'text-green-700'}`}>
                    {formatBDT(r.amount)}
                  </p>
                </div>
                <div className="col-span-3 text-right">
                  <p className={`font-bold ${r.running_balance > 0 ? 'text-red-700' : 'text-green-700'}`}>
                    {formatBDT(Math.abs(r.running_balance))}
                  </p>
                  <p className={`text-[9px] ${r.running_balance > 0 ? 'text-red-400' : 'text-green-400'}`}>
                    {r.running_balance > 0 ? 'বকেয়া' : 'অতিরিক্ত'}
                  </p>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer balance */}
      {!loading && txnsWithBalance.length > 0 && (
        <div className={`mx-4 my-3 rounded-2xl p-4 ${balance > 0 ? 'bg-red-50' : 'bg-green-50'}`}>
          <div className="flex justify-between items-center">
            <p className="text-sm font-semibold text-gray-700">সমাপনী ব্যালেন্স</p>
            <div className="text-right">
              <p className={`text-lg font-bold ${balance > 0 ? 'text-red-700' : 'text-green-700'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
              <p className={`text-xs ${balance > 0 ? 'text-red-500' : 'text-green-500'}`}>
                {balance > 0 ? 'বকেয়া আছে' : balance < 0 ? 'অতিরিক্ত পরিশোধ' : 'পরিশোধিত'}
              </p>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
