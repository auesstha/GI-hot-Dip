import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'

interface PendingTxn {
  id: string
  entry_type: string
  amount_input: number | null
  qty_in_kg: number | null
  qty_out_kg: number | null
  rate: number | null
  entry_date: string
  created_by: string
  submitted_at: string | null
  creator_name: string | null
  creator_email: string | null
}

const ENTRY_TYPE_BN: Record<string, string> = {
  sale: 'বিক্রয়',
  purchase: 'ক্রয়',
  customer_collection: 'গ্রাহক আদায়',
  customer_advance: 'গ্রাহক অগ্রিম',
  purchase_payment: 'ক্রয় পরিশোধ',
  supplier_advance: 'সাপ্লায়ার অগ্রিম',
  expense: 'খরচ',
  maintenance_expense: 'রক্ষণাবেক্ষণ খরচ',
  wage_payment: 'মজুরি প্রদান',
  worker_advance: 'শ্রমিক অগ্রিম',
  worker_bonus: 'শ্রমিক বোনাস',
  worker_donation: 'শ্রমিক অনুদান',
  worker_advance_adjustment: 'শ্রমিক অগ্রিম সমন্বয়',
  outside_labour_payment: 'বাইরের শ্রম পরিশোধ',
  outside_labour_advance: 'বাইরের শ্রম অগ্রিম',
  job_work_payment: 'জব ওয়ার্ক পরিশোধ',
  job_work_issue: 'জব ওয়ার্ক ইস্যু',
  job_work_return: 'জব ওয়ার্ক ফেরত',
  material_issue: 'কাঁচামাল ইস্যু',
  loan_received: 'ঋণ গ্রহণ',
  loan_installment: 'ঋণ কিস্তি',
  sales_return: 'বিক্রয় ফেরত',
  sales_discount: 'বিক্রয় ছাড়',
  purchase_discount: 'ক্রয় ছাড়',
  other_receipt: 'অন্যান্য রশিদ',
  other_income: 'অন্যান্য আয়',
  other_payment: 'অন্যান্য পরিশোধ',
  other_expense: 'অন্যান্য খরচ',
  opening_balance: 'প্রারম্ভিক ব্যালেন্স',
}

function formatDate(dateStr: string): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}/${mm}/${yyyy}`
}

function computeAmount(txn: PendingTxn): number {
  if (txn.amount_input != null) return txn.amount_input
  const qty = (txn.qty_in_kg ?? 0) + (txn.qty_out_kg ?? 0)
  if (qty && txn.rate) return qty * txn.rate
  return 0
}

export default function ApprovalCenter() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [txns, setTxns] = useState<PendingTxn[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null)

  async function fetchPending() {
    setLoading(true)
    setError(null)
    try {
      // Query without transaction_approvals join (table may not exist yet)
      const { data, error: err } = await supabase
        .from('transactions')
        .select(`
          id,
          entry_type,
          amount_input,
          qty_in_kg,
          qty_out_kg,
          rate,
          entry_date,
          created_at,
          created_by,
          profiles!transactions_created_by_fkey (full_name, email)
        `)
        .eq('status', 'pending_approval')
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })

      if (err) throw err

      const mapped: PendingTxn[] = (data ?? []).map((row: any) => ({
        id: row.id,
        entry_type: row.entry_type,
        amount_input: row.amount_input,
        qty_in_kg: row.qty_in_kg,
        qty_out_kg: row.qty_out_kg,
        rate: row.rate,
        entry_date: row.entry_date,
        created_by: row.created_by,
        submitted_at: row.created_at ?? null,
        creator_name: row.profiles?.full_name ?? null,
        creator_email: row.profiles?.email ?? null,
      }))

      setTxns(mapped)
    } catch (err) {
      const msg = err instanceof Error ? err.message
        : (typeof err === 'object' && err !== null && 'message' in err)
          ? String((err as { message: unknown }).message)
          : JSON.stringify(err)
      // If status column missing, migrations haven't been run yet
      if (msg.includes('status') || msg.includes('column') || msg.includes('relation')) {
        setError('ডেটাবেজ মাইগ্রেশন এখনও চালানো হয়নি। Supabase SQL Editor-এ 016–023 মাইগ্রেশন ফাইলগুলো চালান।')
      } else {
        setError('লোড করতে সমস্যা হয়েছে: ' + msg)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchPending()

    // Realtime subscription
    const channel = supabase
      .channel('pending-approvals')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'transactions',
        filter: 'status=eq.pending_approval',
      }, () => {
        fetchPending()
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [])

  function showToast(msg: string, type: 'success' | 'error') {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3000)
  }

  async function handleApprove(id: string) {
    setActionLoading(id + '_approve')
    try {
      const { error: err } = await supabase.rpc('approve_transaction', { p_txn_id: id })
      if (err) throw err
      setTxns(prev => prev.filter(t => t.id !== id))
      showToast('লেনদেন অনুমোদিত হয়েছে ✓', 'success')
    } catch (err) {
      showToast('অনুমোদন করতে সমস্যা: ' + (err instanceof Error ? err.message : (typeof err === 'object' && err !== null && 'message' in err) ? String((err as {message:unknown}).message) : JSON.stringify(err)), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  async function handleReject(id: string) {
    setActionLoading(id + '_reject')
    try {
      const { error: err } = await supabase.rpc('reject_transaction', {
        p_txn_id: id,
        p_note: 'বাতিল',
      })
      if (err) throw err
      setTxns(prev => prev.filter(t => t.id !== id))
      showToast('লেনদেন বাতিল করা হয়েছে', 'success')
    } catch (err) {
      showToast('বাতিল করতে সমস্যা: ' + (err instanceof Error ? err.message : (typeof err === 'object' && err !== null && 'message' in err) ? String((err as {message:unknown}).message) : JSON.stringify(err)), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  async function handleReturn(id: string) {
    const reason = window.prompt('সংশোধনের কারণ লিখুন (ঐচ্ছিক):') ?? 'সংশোধনের জন্য ফেরত'
    setActionLoading(id + '_return')
    try {
      const { error: err } = await supabase.rpc('return_for_correction', {
        p_txn_id: id,
        p_note: reason,
      })
      if (err) throw err
      setTxns(prev => prev.filter(t => t.id !== id))
      showToast('সংশোধনের জন্য ফেরত পাঠানো হয়েছে', 'success')
    } catch (err) {
      showToast('সমস্যা হয়েছে: ' + (err instanceof Error ? err.message : (typeof err === 'object' && err !== null && 'message' in err) ? String((err as {message:unknown}).message) : JSON.stringify(err)), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  const isLoading = (id: string, action: string) => actionLoading === id + '_' + action

  // Super Admin exclusive — no other role may access this screen
  if (profile?.role !== 'super_admin') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-6">
        <div className="text-center">
          <p className="text-4xl mb-3">🔒</p>
          <p className="text-gray-500 text-sm">এই পৃষ্ঠায় প্রবেশের অনুমতি নেই</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Header */}
      <div className="bg-gradient-to-r from-green-600 to-green-500 px-4 pt-10 pb-4 flex-shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/admin/users')}
            className="text-white/80 hover:text-white p-1 -ml-1"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-lg font-bold text-white">অনুমোদন কেন্দ্র</h1>
            {!loading && (
              <p className="text-xs text-green-100 mt-0.5">
                {txns.length} টি লেনদেন অপেক্ষায়
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-7 h-7 border-3 border-green-600 border-t-transparent rounded-full animate-spin" />
            <span className="ml-3 text-sm text-gray-500">লোড হচ্ছে...</span>
          </div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>
        ) : txns.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mb-4">
              <svg className="w-8 h-8 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="text-base font-semibold text-gray-700">কোনো অনুমোদনের অপেক্ষায় লেনদেন নেই</p>
            <p className="text-sm text-gray-400 mt-1">সব লেনদেন প্রক্রিয়া করা হয়েছে</p>
          </div>
        ) : (
          <div className="space-y-3">
            {txns.map(txn => {
              const amount = computeAmount(txn)
              const typeBn = ENTRY_TYPE_BN[txn.entry_type] ?? txn.entry_type
              const creatorDisplay = txn.creator_name ?? txn.creator_email ?? 'অজানা'
              const submittedDate = txn.submitted_at ? formatDate(txn.submitted_at) : formatDate(txn.entry_date)
              const approvingThis = isLoading(txn.id, 'approve')
              const rejectingThis = isLoading(txn.id, 'reject')

              return (
                <div key={txn.id} className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <span className="text-sm font-bold text-gray-800">{typeBn}</span>
                      <p className="text-xs text-gray-500 mt-0.5">
                        জমাকারী: <span className="text-gray-700 font-medium">{creatorDisplay}</span>
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5">{submittedDate}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <span className="text-base font-bold text-blue-700">{formatBDT(amount)}</span>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={() => handleApprove(txn.id)}
                      disabled={!!actionLoading}
                      className="flex-1 h-9 bg-green-500 text-white text-sm font-semibold rounded-xl flex items-center justify-center disabled:opacity-50"
                    >
                      {approvingThis
                        ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : 'অনুমোদন করুন'
                      }
                    </button>
                    <button
                      onClick={() => handleReturn(txn.id)}
                      disabled={!!actionLoading}
                      className="flex-1 h-9 bg-orange-400 text-white text-sm font-semibold rounded-xl flex items-center justify-center disabled:opacity-50"
                    >
                      {isLoading(txn.id, 'return')
                        ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : 'সংশোধন'
                      }
                    </button>
                    <button
                      onClick={() => handleReject(txn.id)}
                      disabled={!!actionLoading}
                      className="flex-1 h-9 bg-red-500 text-white text-sm font-semibold rounded-xl flex items-center justify-center disabled:opacity-50"
                    >
                      {rejectingThis
                        ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : 'বাতিল করুন'
                      }
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-6 inset-x-4 rounded-xl px-4 py-3 text-sm font-semibold text-white text-center shadow-lg z-50 ${
          toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'
        }`}>
          {toast.msg}
        </div>
      )}
    </div>
  )
}
