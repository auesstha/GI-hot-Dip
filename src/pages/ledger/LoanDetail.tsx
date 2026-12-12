import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface LoanInfo {
  id: string
  reference_id: string
  loan_type: string
  principal: number
  interest_rate: number
  start_date: string | null
  status: string
  notes: string | null
  party_name: string | null
}

interface TxnRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  amount: number
}

const LOAN_TYPE_BN: Record<string, string> = {
  received: 'ঋণ নেওয়া',
  given: 'ঋণ দেওয়া',
  samity: 'সমিতি',
  investor: 'বিনিয়োগকারী',
  security_deposit: 'জামানত',
}

const ENTRY_TYPE_BN: Record<string, string> = {
  loan_received: 'ঋণ গ্রহণ',
  loan_installment: 'কিস্তি পরিশোধ',
  other_payment: 'অন্যান্য পরিশোধ',
  other_receipt: 'অন্যান্য রসিদ',
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function LoanDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [loan, setLoan] = useState<LoanInfo | null>(null)
  const [txns, setTxns] = useState<TxnRow[]>([])
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)

    const { data: loanData } = await supabase
      .from('loans')
      .select('id, reference_id, loan_type, principal, interest_rate, start_date, status, notes, parties(name)')
      .eq('id', id)
      .single()

    if (loanData) {
      const l = loanData as any
      setLoan({
        id: l.id,
        reference_id: l.reference_id,
        loan_type: l.loan_type,
        principal: Number(l.principal ?? 0),
        interest_rate: Number(l.interest_rate ?? 0),
        start_date: l.start_date,
        status: l.status,
        notes: l.notes,
        party_name: l.parties?.name ?? null,
      })

      // Fetch related transactions
      const { data: txnData } = await supabase
        .from('transactions')
        .select('id, txn_no, entry_date, entry_type, description, amount_input, qty_in_kg, qty_out_kg, rate, discount')
        .eq('reference', l.reference_id)
        .in('entry_type', ['loan_received', 'loan_installment', 'other_payment', 'other_receipt'])
        .eq('is_deleted', false)
        .order('entry_date', { ascending: true })
        .order('txn_no', { ascending: true })

      const mapped: TxnRow[] = (txnData ?? []).map((t: any) => ({
        id: t.id,
        txn_no: t.txn_no,
        entry_date: t.entry_date,
        entry_type: t.entry_type,
        description: t.description,
        amount: Number(
          t.amount_input ??
          (t.rate != null ? Math.max(Number(t.qty_in_kg ?? 0), Number(t.qty_out_kg ?? 0)) * Number(t.rate) : 0)
        ) - Number(t.discount ?? 0),
      }))

      setTxns(mapped)
    }

    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  const totalInstallments = txns
    .filter(t => t.entry_type === 'loan_installment' || t.entry_type === 'other_payment')
    .reduce((s, t) => s + t.amount, 0)
  const outstanding = loan ? loan.principal - totalInstallments : 0

  // Running balance (principal = initial balance, each installment reduces it)
  let running = loan?.principal ?? 0
  const txnsWithBalance = txns.map(t => {
    if (t.entry_type === 'loan_received') {
      // additional receipt increases balance
      running += t.amount
    } else {
      running -= t.amount
    }
    return { ...t, running_balance: running }
  })

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-rose-800 text-white px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => navigate('/ledger/loans')} className="text-rose-200 active:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold truncate">{loan?.party_name ?? loan?.reference_id ?? '...'}</h1>
            <p className="text-xs text-rose-200">{loan ? (LOAN_TYPE_BN[loan.loan_type] ?? loan.loan_type) : ''}</p>
          </div>
          <span className={`text-xs px-2 py-1 rounded-full font-medium ${
            loan?.status === 'active' ? 'bg-green-500/30 text-green-100' : 'bg-gray-500/30 text-gray-200'
          }`}>
            {loan?.status === 'active' ? 'সক্রিয়' : 'বন্ধ'}
          </span>
        </div>

        {!loading && loan && (
          <div className="grid grid-cols-3 gap-2 mt-2 bg-rose-900/40 rounded-xl p-2 text-xs text-center">
            <div>
              <p className="text-rose-300">মূলধন</p>
              <p className="font-bold">{formatBDT(loan.principal)}</p>
            </div>
            <div>
              <p className="text-rose-300">পরিশোধিত</p>
              <p className="font-bold">{formatBDT(totalInstallments)}</p>
            </div>
            <div>
              <p className="text-rose-300">বকেয়া</p>
              <p className={`font-bold ${outstanding > 0 ? 'text-orange-300' : 'text-green-300'}`}>
                {formatBDT(Math.abs(outstanding))}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Loan info */}
      {!loading && loan && (
        <div className="bg-white border-b border-gray-100 px-4 py-3 grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-gray-600">
          {loan.start_date && (
            <>
              <span className="text-gray-400">শুরুর তারিখ</span>
              <span className="font-medium">{formatDate(loan.start_date)}</span>
            </>
          )}
          {loan.interest_rate > 0 && (
            <>
              <span className="text-gray-400">সুদের হার</span>
              <span className="font-medium">{loan.interest_rate}%</span>
            </>
          )}
          {loan.reference_id && (
            <>
              <span className="text-gray-400">রেফারেন্স</span>
              <span className="font-medium">{loan.reference_id}</span>
            </>
          )}
          {loan.notes && (
            <>
              <span className="text-gray-400">নোট</span>
              <span className="font-medium">{loan.notes}</span>
            </>
          )}
        </div>
      )}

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
            <div className="w-8 h-8 border-4 border-rose-700 border-t-transparent rounded-full animate-spin mx-auto mt-16" />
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
                  <p className={`font-medium ${
                    r.entry_type === 'loan_received' ? 'text-red-700' : 'text-green-700'
                  }`}>
                    {formatBDT(r.amount)}
                  </p>
                </div>
                <div className="col-span-3 text-right">
                  <p className={`font-bold ${r.running_balance > 0 ? 'text-red-700' : 'text-green-700'}`}>
                    {formatBDT(Math.abs(r.running_balance))}
                  </p>
                  <p className={`text-[9px] ${r.running_balance > 0 ? 'text-red-400' : 'text-green-400'}`}>
                    {r.running_balance > 0 ? 'বকেয়া' : 'পরিশোধিত'}
                  </p>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer balance */}
      {!loading && loan && txnsWithBalance.length > 0 && (
        <div className={`mx-4 my-3 rounded-2xl p-4 ${outstanding > 0 ? 'bg-red-50' : 'bg-green-50'}`}>
          <div className="flex justify-between items-center">
            <p className="text-sm font-semibold text-gray-700">বকেয়া ব্যালেন্স</p>
            <div className="text-right">
              <p className={`text-lg font-bold ${outstanding > 0 ? 'text-red-700' : 'text-green-700'}`}>
                {formatBDT(Math.abs(outstanding))}
              </p>
              <p className={`text-xs ${outstanding > 0 ? 'text-red-500' : 'text-green-500'}`}>
                {outstanding > 0 ? 'বাকি আছে' : outstanding < 0 ? 'অতিরিক্ত পরিশোধ' : 'সম্পূর্ণ পরিশোধ'}
              </p>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
