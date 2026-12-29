import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import { useAuth } from '../../contexts/AuthContext'
import EvidenceViewer from '../../components/evidence/EvidenceViewer'
import PartyDiary from '../../components/diary/PartyDiary'

// ── Types ─────────────────────────────────────────────────────────────────────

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

interface TxnDetail {
  qty_in_kg: number | null
  qty_out_kg: number | null
  rate: number | null
  discount: number | null
  bundle_count: number | null
  payment_account: string | null
  product_name: string | null
  product_code: string | null
  product_size: string | null
  reference: string | null
}

interface PartyInfo {
  name: string
  phone: string | null
  address: string | null
  opening_due: number
}

interface RateModal {
  txnId: string
  txnNo: string
  entryDate: string
  productName: string | null
  productCode: string | null
  productSize: string | null
  qtyKg: number
  description: string | null
  reference: string | null
  prevRate: number | null
  isCorrection: boolean
}

type FilterType = 'all' | 'purchase' | 'payment' | 'pending' | 'opening_balance'

// ── Constants ─────────────────────────────────────────────────────────────────

const ENTRY_TYPE_BN: Record<string, string> = {
  purchase:               'ক্রয়',
  material_purchase:      'কাঁচামাল ক্রয়',
  purchase_payment:       'পরিশোধ',
  cash_purchase_payment:  'নগদ পরিশোধ',
  supplier_advance:       'অগ্রিম',
  purchase_discount:      'ক্রয় ছাড়',
  purchase_return:        'ক্রয় ফেরত',
  opening_balance:        'প্রারম্ভিক',
  opening_due:            'প্রারম্ভিক',
}

const TYPE_STYLE: Record<string, { bg: string; text: string; border: string; icon: string }> = {
  purchase:              { bg: 'bg-red-50',    text: 'text-red-700',    border: 'border-red-200',    icon: '📦' },
  material_purchase:     { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200', icon: '🧪' },
  purchase_payment:      { bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200',  icon: '💳' },
  cash_purchase_payment: { bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200',  icon: '💵' },
  supplier_advance:      { bg: 'bg-blue-50',   text: 'text-blue-700',   border: 'border-blue-200',   icon: '💰' },
  purchase_discount:     { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200', icon: '🏷️' },
  purchase_return:       { bg: 'bg-amber-50',  text: 'text-amber-700',  border: 'border-amber-200',  icon: '↩️' },
  opening_balance:       { bg: 'bg-gray-50',   text: 'text-gray-600',   border: 'border-gray-200',   icon: '📂' },
  opening_due:           { bg: 'bg-gray-50',   text: 'text-gray-600',   border: 'border-gray-200',   icon: '📂' },
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtMonth(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
}
function fmtNum(n: number) {
  return n.toLocaleString('bn-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function SupplierDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [party,       setParty]       = useState<PartyInfo | null>(null)
  const [rows,        setRows]        = useState<LedgerRow[]>([])
  const [details,     setDetails]     = useState<Record<string, TxnDetail>>({})
  const [loading,     setLoading]     = useState(true)
  const [error,       setError]       = useState<string | null>(null)
  const [filter,      setFilter]      = useState<FilterType>('all')
  const [activeTab,   setActiveTab]   = useState<'ledger'|'diary'>('ledger')
  const [rateModal,   setRateModal]   = useState<RateModal | null>(null)
  const [modalRate,   setModalRate]   = useState('')
  const [modalDisc,   setModalDisc]   = useState('')
  const [modalReason, setModalReason] = useState('')
  const [savingRate,  setSavingRate]  = useState(false)
  const [saveError,   setSaveError]   = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)

    const [{ data: partyData, error: partyErr }, { data: ledgerData, error: ledgerErr }] = await Promise.all([
      supabase.from('parties').select('name, phone, address, opening_due').eq('id', id).single(),
      supabase
        .from('v_supplier_ledger')
        .select('id, txn_no, entry_date, entry_type, description, rate_status, debit, credit')
        .eq('party_id', id)
        .order('entry_date', { ascending: true })
        .order('txn_no',     { ascending: true }),
    ])

    if (partyErr)  { setError(partyErr.message);  setLoading(false); return }
    if (ledgerErr) { setError(ledgerErr.message); setLoading(false); return }
    if (partyData) setParty(partyData as PartyInfo)

    const fetchedRows = (ledgerData ?? []) as LedgerRow[]
    setRows(fetchedRows)

    const txnIds = fetchedRows.map(r => r.id).filter((x): x is string => !!x)
    if (txnIds.length > 0) {
      const { data: txnData } = await supabase
        .from('transactions')
        .select('id, qty_in_kg, qty_out_kg, rate, discount, bundle_count, reference, payment_accounts(name), products(name,code,size)')
        .in('id', txnIds)
      if (txnData) {
        const map: Record<string, TxnDetail> = {}
        for (const d of txnData as unknown as {
          id: string; qty_in_kg: number | null; qty_out_kg: number | null;
          rate: number | null; discount: number | null; bundle_count: number | null;
          reference: string | null;
          payment_accounts: { name: string } | null;
          products: { name: string; code: string; size: string | null } | null;
        }[]) {
          map[d.id] = {
            qty_in_kg:       d.qty_in_kg,
            qty_out_kg:      d.qty_out_kg,
            rate:            d.rate,
            discount:        d.discount,
            bundle_count:    d.bundle_count,
            reference:       d.reference,
            payment_account: d.payment_accounts?.name ?? null,
            product_name:    d.products?.name ?? null,
            product_code:    d.products?.code ?? null,
            product_size:    d.products?.size ?? null,
          }
        }
        setDetails(map)
      }
    }
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Derived totals ──────────────────────────────────────────────────────────

  const purchaseRows   = rows.filter(r => r.entry_type === 'purchase' || r.entry_type === 'material_purchase')
  const pendingRows    = purchaseRows.filter(r => r.rate_status === 'pending')
  const confirmedRows  = purchaseRows.filter(r => r.rate_status !== 'pending')

  const totalDiscounts = rows.filter(r => r.entry_type === 'purchase_discount').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalActualPayment = rows
    .filter(r => ['purchase_payment', 'cash_purchase_payment', 'supplier_advance'].includes(r.entry_type))
    .reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalCredit    = rows.reduce((s, r) => s + Number(r.credit ?? 0), 0)

  // Confirmed debit: exclude pending purchases (their debit is 0 in the view, so this is correct)
  const confirmedDebit = rows
    .filter(r => r.rate_status !== 'pending')
    .reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const confirmedPurchaseAmt = confirmedRows.reduce((s, r) => s + Number(r.debit ?? 0), 0)

  // The true payable balance based only on finalized amounts
  const confirmedBalance = confirmedDebit - totalCredit

  const totalKg = purchaseRows.reduce((s, r) => s + Number(details[r.id]?.qty_in_kg ?? 0), 0)
  const pendingKg = pendingRows.reduce((s, r) => {
    const det = details[r.id]
    return s + Number(det?.qty_in_kg ?? 0)
  }, 0)

  const datedRows = rows.filter(r => r.entry_type !== 'opening_balance' && r.entry_type !== 'opening_due')
  const firstDate = datedRows[0]?.entry_date ?? null
  const lastDate  = datedRows[datedRows.length - 1]?.entry_date ?? null

  // ── Balance status label (never "পরিশোধিত" if rates are pending) ────────────

  const hasPending = pendingRows.length > 0

  let balanceLabel = ''
  let balanceColor = ''
  let balanceSub   = ''

  if (rows.length === 0) {
    balanceLabel = 'কোনো লেনদেন নেই'; balanceColor = 'text-gray-300'
  } else if (hasPending && confirmedBalance === 0) {
    balanceLabel = 'রেট নির্ধারণ বাকি'; balanceColor = 'text-amber-200'
    balanceSub   = `${pendingKg > 0 ? fmtNum(pendingKg) + ' কেজির রেট অনির্ধারিত' : ''}`
  } else if (hasPending && confirmedBalance > 0) {
    balanceLabel = 'বকেয়া আছে + রেট বাকি'; balanceColor = 'text-red-200'
    balanceSub   = `আরও ${fmtNum(pendingKg)} কেজির রেট বাকি`
  } else if (confirmedBalance > 0) {
    balanceLabel = 'আমরা দেব'; balanceColor = 'text-red-300'
  } else if (confirmedBalance < 0) {
    balanceLabel = 'অগ্রিম আছে'; balanceColor = 'text-green-300'
  } else {
    // confirmedBalance === 0 AND !hasPending → truly settled
    balanceLabel = 'পরিশোধিত'; balanceColor = 'text-orange-200'
  }

  // ── Running balance ──────────────────────────────────────────────────────────

  let running = 0
  const rowsWithBalance = rows.map(r => {
    running += Number(r.debit ?? 0) - Number(r.credit ?? 0)
    return { ...r, running_balance: running }
  })

  // ── Grouping: link auto-generated sub-rows to their parent purchase ───────────
  // cash_purchase_payment rows share the same id as their parent purchase row.
  // Auto supplier_advance rows reference parent via description "(TXN-... এর বিপরীতে)".

  const cashPaymentById = new Map<string, typeof rowsWithBalance[0]>()
  const autoAdvanceByParentTxnNo = new Map<string, typeof rowsWithBalance[0]>()

  rowsWithBalance.forEach(r => {
    if (r.entry_type === 'cash_purchase_payment') {
      cashPaymentById.set(r.id, r)
    }
    if (r.entry_type === 'supplier_advance' && r.description) {
      const m = r.description.match(/\(([A-Z]+-\d{8}-\d{4})\s+এর\s+বিপরীতে\)/)
      if (m) autoAdvanceByParentTxnNo.set(m[1], r)
    }
  })

  function isGroupedSubRow(r: typeof rowsWithBalance[0]): boolean {
    if (r.entry_type === 'cash_purchase_payment') return true
    if (r.entry_type === 'supplier_advance' && r.description) {
      return /Auto:.*এর বিপরীতে/.test(r.description)
    }
    return false
  }

  // Logical transaction count (excludes sub-rows that are grouped inside parent cards)
  const logicalTxnCount = rowsWithBalance.filter(r => !isGroupedSubRow(r)).length

  // ── Filter ────────────────────────────────────────────────────────────────────

  const filtered = rowsWithBalance.filter(r => {
    if (filter === 'all')             return !isGroupedSubRow(r)
    if (filter === 'purchase')        return r.entry_type === 'purchase' || r.entry_type === 'material_purchase'
    if (filter === 'payment')         return ['purchase_payment', 'cash_purchase_payment', 'supplier_advance', 'purchase_discount', 'purchase_return'].includes(r.entry_type)
    if (filter === 'pending')         return r.rate_status === 'pending'
    if (filter === 'opening_balance') return r.entry_type === 'opening_balance' || r.entry_type === 'opening_due'
    return true
  })

  // ── Rate finalization ────────────────────────────────────────────────────────

  function openRateModal(r: LedgerRow, isCorrection = false) {
    const det = details[r.id]
    setRateModal({
      txnId:       r.id,
      txnNo:       r.txn_no,
      entryDate:   r.entry_date,
      productName: det?.product_name ?? null,
      productCode: det?.product_code ?? null,
      productSize: det?.product_size ?? null,
      qtyKg:       det?.qty_in_kg ?? 0,
      description: r.description,
      reference:   det?.reference ?? null,
      prevRate:    det?.rate ?? null,
      isCorrection,
    })
    setModalRate(isCorrection && det?.rate != null ? String(det.rate) : '')
    setModalDisc(det?.discount != null ? String(det.discount) : '')
    setModalReason('')
    setSaveError(null)
  }

  async function handleFinalizeRate() {
    if (!rateModal || !profile) return
    const rate     = Number(modalRate)
    const disc     = Number(modalDisc) || 0
    if (!rate || rate <= 0) { setSaveError('রেট লিখুন'); return }
    if (rateModal.isCorrection && !modalReason.trim()) { setSaveError('সংশোধনের কারণ লিখুন'); return }

    setSavingRate(true); setSaveError(null)
    const amount = rateModal.qtyKg * rate - disc

    // 1. Update transaction
    const { error: upErr } = await supabase
      .from('transactions')
      .update({
        rate,
        amount_input: amount,
        discount:     disc > 0 ? disc : undefined,
        rate_status: 'confirmed',
        updated_by:  profile.id,
        updated_at:  new Date().toISOString(),
      })
      .eq('id', rateModal.txnId)

    if (upErr) { setSaveError(upErr.message); setSavingRate(false); return }

    // 2. Insert audit log
    await supabase.from('rate_audit_log').insert({
      txn_id:       rateModal.txnId,
      party_id:     id,
      action:       rateModal.isCorrection ? 'corrected' : 'finalized',
      prev_rate:    rateModal.prevRate,
      new_rate:     rate,
      prev_amount:  rateModal.isCorrection && rateModal.prevRate != null ? rateModal.qtyKg * rateModal.prevRate : null,
      new_amount:   amount,
      qty_kg:       rateModal.qtyKg,
      reason:       modalReason.trim() || null,
      performed_by: profile.id,
    })

    setSavingRate(false)
    setRateModal(null)
    fetchData()
  }

  // ── Modal computed values ────────────────────────────────────────────────────
  const modalRateNum = Number(modalRate) || 0
  const modalDiscNum = Number(modalDisc) || 0
  const modalGross   = rateModal ? rateModal.qtyKg * modalRateNum : 0
  const modalNet     = modalGross - modalDiscNum
  const modalPrevAmt = rateModal?.prevRate != null && rateModal.qtyKg ? rateModal.qtyKg * rateModal.prevRate : null
  const modalDiff    = modalPrevAmt != null ? modalNet - modalPrevAmt : null

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* ── Scrollable header ── */}
      <div>

        {/* Title + summary */}
        <div className="bg-gradient-to-br from-orange-700 via-orange-600 to-orange-500 text-white px-4 pt-5 pb-4">

          {/* Back + name + print */}
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={() => navigate('/ledger/suppliers')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] text-orange-200 uppercase tracking-widest font-semibold mb-0.5">সাপ্লায়ার স্টেটমেন্ট</p>
              <h1 className="text-lg font-extrabold truncate leading-tight">{party?.name ?? '…'}</h1>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                {party?.phone && (
                  <a href={`tel:${party.phone}`} className="text-xs text-orange-200 active:text-white">
                    📞 {party.phone}
                  </a>
                )}
                {party?.address && <span className="text-xs text-orange-200 truncate">📍 {party.address}</span>}
              </div>
            </div>
            {!loading && (
              <button
                onClick={() => window.open(`/ledger/supplier/${id}/print`, '_blank')}
                className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
                title="প্রিন্ট করুন"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z" />
                </svg>
              </button>
            )}
          </div>

          {/* Balance hero */}
          {!loading && (
            <>
              {/* Balance card */}
              <div className={`rounded-2xl p-4 mb-3 ${
                hasPending && confirmedBalance === 0 ? 'bg-amber-500/30 border border-amber-400/30' :
                confirmedBalance > 0 ? 'bg-red-500/30 border border-red-400/30' :
                confirmedBalance < 0 ? 'bg-green-500/30 border border-green-400/30' :
                'bg-white/10'
              }`}>
                <p className="text-xs text-orange-200 mb-1">
                  {confirmedBalance < 0 ? 'বর্তমান অগ্রিম' :
                   confirmedBalance > 0 ? 'বর্তমান বকেয়া' :
                   'বর্তমান ব্যালেন্স'}
                </p>
                {hasPending && confirmedBalance === 0 ? (
                  <p className="text-2xl font-black text-amber-200">রেট নির্ধারণ বাকি ⏳</p>
                ) : (
                  <p className={`text-3xl font-black tracking-tight ${
                    confirmedBalance > 0 ? 'text-red-200' : confirmedBalance < 0 ? 'text-green-200' : 'text-white'
                  }`}>
                    {confirmedBalance === 0 && !hasPending ? 'পরিশোধিত' : formatBDT(Math.abs(confirmedBalance))}
                  </p>
                )}
                <p className={`text-xs font-semibold mt-0.5 ${balanceColor}`}>{balanceLabel}</p>
                {balanceSub && <p className="text-[10px] text-amber-300 mt-0.5">{balanceSub}</p>}
              </div>

              {/* Pending banner */}
              {hasPending && (
                <div className="bg-amber-500/25 border border-amber-400/40 rounded-xl px-3 py-2 mb-3 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] text-amber-200 font-semibold">রেট নির্ধারণ বাকি</p>
                    <p className="text-sm font-black text-amber-100">{pendingRows.length}টি এন্ট্রি · {fmtNum(pendingKg)} কেজি</p>
                  </div>
                  <span className="text-xl">⏳</span>
                </div>
              )}

              {/* 2×2 stat grid */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <StatTile label="মোট ক্রয় (নির্ধারিত)"  value={formatBDT(confirmedPurchaseAmt)} sub={totalKg > 0 ? `${fmtNum(totalKg)} কেজি` : undefined} color="text-red-200" />
                <StatTile label="মোট পরিশোধ"             value={formatBDT(totalActualPayment)}  color="text-green-200" />
                <StatTile label="ক্রয় ছাড়"               value={totalDiscounts > 0 ? formatBDT(totalDiscounts) : '—'} color="text-purple-200" />
                <StatTile
                  label={confirmedBalance < 0 ? 'বর্তমান অগ্রিম' : 'বর্তমান দেনা'}
                  value={confirmedBalance !== 0 ? formatBDT(Math.abs(confirmedBalance)) : '—'}
                  color={confirmedBalance < 0 ? 'text-blue-200' : 'text-red-200'}
                />
              </div>

              {/* Meta row */}
              <div className="flex items-center justify-between text-[10px] text-orange-300 px-1">
                <span>{logicalTxnCount}টি লেনদেন</span>
                {firstDate && lastDate && (
                  <span>{fmtDate(firstDate)} – {fmtDate(lastDate)}</span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Tab switcher */}
        <div className="bg-white border-b border-gray-200 px-4 flex">
          {[['ledger','📋 লেজার'],['diary','📒 ডায়েরি']] .map(([k,l]) => (
            <button key={k} onClick={() => setActiveTab(k as 'ledger'|'diary')}
              className={`flex-1 py-2.5 text-sm font-semibold border-b-2 transition-colors ${activeTab===k ? 'border-orange-600 text-orange-700' : 'border-transparent text-gray-400'}`}>
              {l}
            </button>
          ))}
        </div>

        {/* Filter tabs — ledger only */}
        {activeTab === 'ledger' && (
        <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2 overflow-x-auto no-scrollbar">
          {([
            ['all',             'সব'],
            ['purchase',        'ক্রয়'],
            ['payment',         'পরিশোধ'],
            ['pending',         `রেট বাকি${pendingRows.length > 0 ? ` (${pendingRows.length})` : ''}`],
            ['opening_balance', 'প্রারম্ভিক'],
          ] as [FilterType, string][]).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                filter === k
                  ? k === 'pending' ? 'bg-amber-500 text-white shadow-sm' : 'bg-orange-600 text-white shadow-sm'
                  : k === 'pending' && pendingRows.length > 0
                    ? 'bg-amber-50 text-amber-700 border border-amber-300'
                    : 'bg-gray-100 text-gray-500 active:bg-gray-200'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
        )}
      </div>

      {/* ── Diary tab ── */}
      {activeTab === 'diary' && id && (
        <PartyDiary partyId={id} accentColor="orange" contextLabel="সরবরাহকারী"
          partyName={party?.name}
          txnRows={rows.map(r => ({ id: r.id, txn_no: r.txn_no, entry_date: r.entry_date, entry_type: r.entry_type, debit: Number(r.debit??0), credit: Number(r.credit??0), description: r.description }))}
        />
      )}

      {/* ── Ledger Body ── */}
      {activeTab === 'ledger' && (
      <div className="px-3 pt-3 pb-8 space-y-2">

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>

        ) : error ? (
          <div className="text-center py-16 px-4">
            <p className="text-3xl mb-3">⚠️</p>
            <p className="text-sm font-medium text-red-600 mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
            <button onClick={fetchData} className="mt-4 px-4 py-2 bg-orange-600 text-white text-xs rounded-xl">আবার চেষ্টা করুন</button>
          </div>

        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>

        ) : (
          <>
            {filtered.map((r, idx) => {
              const det      = details[r.id]
              const qty      = det?.qty_in_kg ?? det?.qty_out_kg ?? null
              const rate     = det?.rate ?? null
              const isPending  = r.rate_status === 'pending'
              const isPurchase = r.entry_type === 'purchase' || r.entry_type === 'material_purchase'
              const gross    = qty != null && rate != null ? qty * rate : null

              // Linked sub-rows for this purchase (shown inline)
              const linkedCashPay   = isPurchase ? cashPaymentById.get(r.id) : null
              const linkedAutoAdv   = isPurchase ? autoAdvanceByParentTxnNo.get(r.txn_no) : null
              const linkedCashPayDet = linkedCashPay ? details[linkedCashPay.id] : null
              const discount = det?.discount ?? null
              const net      = gross != null ? gross - (discount ?? 0) : null
              const isDebit  = Number(r.debit) > 0
              const style    = TYPE_STYLE[r.entry_type] ?? TYPE_STYLE.opening_balance

              const prevRow  = idx > 0 ? filtered[idx - 1] : null
              const showMonth = !prevRow || fmtMonth(prevRow.entry_date) !== fmtMonth(r.entry_date)

              return (
                <div key={r.id ?? idx}>

                  {/* Month divider */}
                  {showMonth && r.entry_date && (
                    <div className="flex items-center gap-2 pt-2 pb-1">
                      <div className="flex-1 h-px bg-gray-200" />
                      <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide px-1">
                        {fmtMonth(r.entry_date)}
                      </span>
                      <div className="flex-1 h-px bg-gray-200" />
                    </div>
                  )}

                  {/* ── Transaction card ── */}
                  <div className={`rounded-2xl border overflow-hidden shadow-sm ${
                    isPending ? 'border-amber-300 ring-1 ring-amber-200' : style.border
                  } bg-white`}>

                    {/* Card header strip */}
                    <div className={`${isPending ? 'bg-amber-50' : style.bg} px-4 py-2.5 flex items-center justify-between gap-3`}>
                      <div className="flex items-center gap-2">
                        <span className="text-base">{style.icon}</span>
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`text-xs font-bold ${isPending ? 'text-amber-700' : style.text}`}>
                              {ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}
                            </span>
                            {isPending && (
                              <span className="text-[9px] bg-amber-200 text-amber-800 font-bold px-1.5 py-0.5 rounded-full">⏳ রেট বাকি</span>
                            )}
                            {!isPending && isPurchase && (
                              <span className="text-[9px] bg-green-100 text-green-700 font-bold px-1.5 py-0.5 rounded-full">🔒 নির্ধারিত</span>
                            )}
                          </div>
                          <p className="text-[10px] text-gray-400 mt-0.5">{r.entry_date ? fmtDate(r.entry_date) : 'প্রারম্ভিক'}</p>
                        </div>
                      </div>
                      <p className="text-[10px] font-mono text-gray-400">{r.txn_no}</p>
                    </div>

                    {/* Card body */}
                    <div className="px-4 py-3 space-y-2.5">

                      {/* Product + qty row */}
                      {(det?.product_name || (qty != null && qty > 0)) && (
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            {det?.product_name && (
                              <p className="text-sm font-bold text-gray-800">
                                {det.product_name}
                                {det.product_size && <span className="text-gray-500 font-medium text-xs"> · {det.product_size}</span>}
                                {det.product_code && <span className="text-gray-400 font-normal text-xs"> ({det.product_code})</span>}
                              </p>
                            )}
                            {det?.reference && (
                              <p className="text-xs text-blue-600 mt-0.5">চালান: {det.reference}</p>
                            )}
                            {det?.bundle_count != null && det.bundle_count > 0 && (
                              <p className="text-xs text-gray-400 mt-0.5">{fmtNum(det.bundle_count)}টি বান্ডেল</p>
                            )}
                          </div>
                          {qty != null && qty > 0 && (
                            <span className="flex-shrink-0 bg-blue-50 text-blue-700 text-xs font-bold px-3 py-1 rounded-full border border-blue-100">
                              {fmtNum(qty)} কেজি
                            </span>
                          )}
                        </div>
                      )}

                      {/* Calculation breakdown */}
                      <div className={`rounded-xl px-3 py-2.5 space-y-1.5 ${isPending ? 'bg-amber-50 border border-amber-200' : 'bg-gray-50'}`}>
                        {isPurchase && isPending ? (
                          // Pending rate display
                          <>
                            <CalcRow label="প্রতি কেজি রেট" value="অনির্ধারিত" valueClass="text-amber-700 font-bold" />
                            {qty != null && qty > 0 && (
                              <CalcRow
                                label={`${fmtNum(qty)} কেজি × ?`}
                                value="নির্ধারণ হয়নি"
                                valueClass="text-amber-700 font-bold"
                              />
                            )}
                            <div className="border-t border-amber-200 pt-1.5 mt-1">
                              <CalcRow label="মোট বিল" value="রেট নির্ধারণের পর" valueClass="text-amber-700 font-semibold text-sm" labelClass="font-semibold text-amber-800" />
                            </div>
                          </>
                        ) : (
                          // Confirmed/payment display
                          <>
                            {gross != null && (
                              <CalcRow
                                label={`${fmtNum(qty!)} কেজি × ${formatBDT(rate!)}`}
                                value={formatBDT(gross)}
                                valueClass="text-gray-700"
                              />
                            )}
                            {discount != null && discount > 0 && (
                              <CalcRow label="ছাড়" value={`− ${formatBDT(discount)}`} valueClass="text-purple-600 font-semibold" />
                            )}
                            {(gross != null || discount != null) ? (
                              <div className="border-t border-gray-200 pt-1.5 mt-1">
                                <CalcRow
                                  label="নিট পরিমাণ"
                                  value={formatBDT(net ?? (isDebit ? r.debit : r.credit))}
                                  valueClass={`font-black text-sm ${isDebit ? 'text-red-700' : 'text-green-700'}`}
                                  labelClass="font-semibold text-gray-700"
                                />
                              </div>
                            ) : (
                              <CalcRow
                                label={isDebit ? 'ডেবিট' : 'ক্রেডিট'}
                                value={formatBDT(isDebit ? r.debit : r.credit)}
                                valueClass={`font-black text-sm ${isDebit ? 'text-red-700' : 'text-green-700'}`}
                                labelClass="font-semibold text-gray-700"
                              />
                            )}
                          </>
                        )}
                      </div>

                      {/* Payment + reference row */}
                      {(det?.payment_account || r.description) && (
                        <div className="flex flex-wrap gap-1.5">
                          {det?.payment_account && (
                            <span className="text-[10px] bg-green-50 text-green-700 font-semibold px-2.5 py-1 rounded-full border border-green-100">
                              💳 {det.payment_account}
                            </span>
                          )}
                          {r.description && (
                            <span className="text-[10px] bg-orange-50 text-orange-700 px-2.5 py-1 rounded-full border border-orange-100 max-w-full truncate">
                              {r.description}
                            </span>
                          )}
                        </div>
                      )}

                      {/* ── Inline linked allocation rows (cash payment + auto advance) ── */}
                      {filter === 'all' && (linkedCashPay || linkedAutoAdv) && (() => {
                        const cashAmt = linkedCashPay ? Number(linkedCashPay.credit) : 0
                        const advAmt  = linkedAutoAdv  ? Number(linkedAutoAdv.credit)  : 0
                        const totalPaid = cashAmt + advAmt
                        return (
                          <div className="border border-green-200 rounded-xl overflow-hidden bg-green-50">
                            {/* Total payment — prominent single line */}
                            <div className="px-3 py-2.5 flex items-center justify-between bg-green-100 border-b border-green-200">
                              <div>
                                <p className="text-xs font-bold text-green-800">এই বিল নেওয়ার সময় সর্বমোট টাকা প্রদান</p>
                                {linkedCashPayDet?.payment_account && (
                                  <p className="text-[10px] text-green-600 mt-0.5">💳 {linkedCashPayDet.payment_account}</p>
                                )}
                              </div>
                              <span className="text-base font-black text-green-800">{formatBDT(totalPaid)}</span>
                            </div>
                            {/* Breakdown */}
                            <p className="text-[9px] text-green-600 font-semibold uppercase tracking-wide px-3 pt-2 pb-0.5">বিবরণ</p>
                            {linkedCashPay && (
                              <div className="px-3 pb-1.5 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs">💵</span>
                                  <p className="text-xs text-green-700">বিল পরিশোধ</p>
                                </div>
                                <span className="text-xs font-semibold text-green-700">{formatBDT(cashAmt)}</span>
                              </div>
                            )}
                            {linkedAutoAdv && (
                              <div className="px-3 pb-2 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs">💰</span>
                                  <p className="text-xs text-blue-700">অতিরিক্ত অগ্রিম</p>
                                </div>
                                <span className="text-xs font-semibold text-blue-700">{formatBDT(advAmt)}</span>
                              </div>
                            )}
                          </div>
                        )
                      })()}

                      {/* Evidence / documents */}
                      {r.id && (
                        <EvidenceViewer module="cashbook" recordId={r.id} className="mt-1" />
                      )}

                      {/* Rate finalization button (super admin only, pending purchases) */}
                      {isSuperAdmin && isPurchase && isPending && (
                        <button
                          onClick={() => openRateModal(r)}
                          className="w-full bg-amber-500 text-white text-sm font-bold py-2.5 rounded-xl active:bg-amber-600 flex items-center justify-center gap-2"
                        >
                          <span>✏️</span>
                          <span>রেট নির্ধারণ করুন</span>
                        </button>
                      )}

                      {/* Rate correction button (super admin, confirmed purchases) */}
                      {isSuperAdmin && isPurchase && !isPending && r.rate_status !== 'confirmed' && (
                        <button
                          onClick={() => openRateModal(r, true)}
                          className="w-full bg-gray-100 text-gray-500 text-xs font-semibold py-2 rounded-xl active:bg-gray-200 flex items-center justify-center gap-1.5"
                        >
                          <span>🔧</span>
                          <span>রেট সংশোধন করুন</span>
                        </button>
                      )}

                      {/* Running balance footer (hide for pending purchases) */}
                      {!isPending && (() => {
                        // For purchase cards with linked payments, show the effective balance
                        // AFTER all linked sub-rows have been applied (not just after the purchase)
                        const effectiveBal = linkedAutoAdv
                          ? linkedAutoAdv.running_balance
                          : linkedCashPay
                            ? linkedCashPay.running_balance
                            : r.running_balance
                        const effWeOwe = effectiveBal > 0
                        return (
                          <div className={`flex items-center justify-between pt-2 border-t ${effWeOwe ? 'border-red-100' : 'border-green-100'}`}>
                            <p className="text-[10px] text-gray-400">এই লেনদেনের পর ব্যালেন্স</p>
                            <div className="text-right">
                              <span className={`text-sm font-black ${effWeOwe ? 'text-red-700' : effectiveBal < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                                {effectiveBal === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(effectiveBal))}
                              </span>
                              {effectiveBal !== 0 && (
                                <span className={`ml-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${effWeOwe ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                                  {effWeOwe ? 'দেনা' : 'অগ্রিম'}
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })()}

                    </div>
                  </div>
                </div>
              )
            })}

            {/* ── Closing balance card ── */}
            <div className={`rounded-2xl p-4 mt-2 border ${
              hasPending && confirmedBalance === 0 ? 'bg-amber-50 border-amber-200' :
              confirmedBalance > 0 ? 'bg-red-50 border-red-200' :
              confirmedBalance < 0 ? 'bg-green-50 border-green-200' :
              'bg-gray-50 border-gray-200'
            }`}>
              <p className="text-xs text-gray-500 font-semibold mb-3">সমাপনী হিসাব</p>
              <div className="space-y-1.5 mb-3">
                <CalcRow label="মোট ক্রয় (নির্ধারিত)" value={formatBDT(confirmedPurchaseAmt)} valueClass="text-red-700 font-bold" />
                <CalcRow label="মোট পরিশোধ"             value={`− ${formatBDT(totalActualPayment)}`}  valueClass="text-green-700 font-semibold" />
                {totalDiscounts > 0 && <CalcRow label="ক্রয় ছাড়" value={`− ${formatBDT(totalDiscounts)}`} valueClass="text-purple-700 font-semibold" />}
                {hasPending && (
                  <div className="bg-amber-100 rounded-lg px-3 py-2 mt-1">
                    <CalcRow label={`রেট বাকি (${pendingRows.length}টি এন্ট্রি)`} value={`${fmtNum(pendingKg)} কেজি`} valueClass="text-amber-700 font-bold" labelClass="text-amber-800 font-semibold" />
                  </div>
                )}
              </div>
              <div className={`border-t pt-3 flex items-center justify-between ${
                hasPending && confirmedBalance === 0 ? 'border-amber-200' :
                confirmedBalance > 0 ? 'border-red-200' : 'border-green-200'
              }`}>
                <div>
                  <p className={`text-xl font-black ${
                    hasPending && confirmedBalance === 0 ? 'text-amber-700' :
                    confirmedBalance > 0 ? 'text-red-700' : confirmedBalance < 0 ? 'text-green-700' : 'text-gray-500'
                  }`}>
                    {hasPending && confirmedBalance === 0 ? 'রেট নির্ধারণ বাকি' :
                     confirmedBalance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(confirmedBalance))}
                  </p>
                  <p className={`text-xs font-semibold ${balanceColor.replace('text-', 'text-')}`}>{balanceLabel}</p>
                </div>
                {totalKg > 0 && (
                  <div className="text-right">
                    <p className="text-sm font-bold text-gray-700">{fmtNum(totalKg)} কেজি</p>
                    <p className="text-[10px] text-gray-400">মোট গ্রহণ</p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      )}

      {/* ── Print statement (embedded, hidden on screen) ── */}
      <div id="print-area" style={{ display: 'none' }}>
        {/* Minimal print fallback — main print goes via /print route */}
        <div style={{ textAlign: 'center', padding: 40, fontFamily: 'Arial' }}>
          <p style={{ fontSize: 20, fontWeight: 900 }}>AMA METAL — GI Wire Factory</p>
          <p style={{ fontSize: 14 }}>সাপ্লায়ার স্টেটমেন্ট: {party?.name}</p>
          <p style={{ marginTop: 20, color: '#888' }}>
            বিস্তারিত প্রিন্টের জন্য প্রিন্ট বাটনে ক্লিক করুন (নতুন ট্যাব খুলবে)
          </p>
        </div>
      </div>

      {/* ── Rate Finalization Modal ── */}
      {rateModal && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center">
          {/* Backdrop */}
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setRateModal(null)} />

          {/* Sheet */}
          <div className="relative w-full max-w-[430px] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className={`px-4 pt-5 pb-4 ${rateModal.isCorrection ? 'bg-red-700' : 'bg-amber-700'} text-white rounded-t-3xl sm:rounded-t-2xl`}>
              <div className="flex items-center justify-between mb-1">
                <p className="text-xs font-semibold opacity-70 uppercase tracking-widest">
                  {rateModal.isCorrection ? 'রেট সংশোধন' : 'রেট নির্ধারণ'}
                </p>
                <button onClick={() => setRateModal(null)} className="w-7 h-7 bg-white/20 rounded-full flex items-center justify-center text-sm active:bg-white/30">✕</button>
              </div>
              <p className="text-lg font-extrabold">{party?.name}</p>
            </div>

            <div className="px-4 py-4 space-y-3">
              {/* Transaction info */}
              <div className="bg-gray-50 rounded-2xl p-3 space-y-1.5 text-sm">
                <InfoRow label="TXN নং"    value={rateModal.txnNo} />
                <InfoRow label="তারিখ"     value={fmtDate(rateModal.entryDate)} />
                {rateModal.productName && (
                  <InfoRow label="পণ্য"
                    value={`${rateModal.productName}${rateModal.productSize ? ' · ' + rateModal.productSize : ''}`} />
                )}
                {rateModal.reference && <InfoRow label="চালান" value={rateModal.reference} />}
                <InfoRow label="পরিমাণ"   value={`${fmtNum(rateModal.qtyKg)} কেজি`} />
                {rateModal.isCorrection && rateModal.prevRate != null && (
                  <InfoRow label="আগের রেট" value={formatBDT(rateModal.prevRate) + '/কেজি'} valueClass="text-red-600" />
                )}
              </div>

              {/* Rate input */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">প্রতি কেজি রেট (৳) *</label>
                <input
                  type="number" min="0" step="0.01"
                  value={modalRate}
                  onChange={e => setModalRate(e.target.value)}
                  placeholder="যেমন: 76.50"
                  className="w-full border-2 border-amber-300 rounded-xl px-3 py-3 text-lg font-bold focus:outline-none focus:border-amber-500 text-center"
                  autoFocus
                />
              </div>

              {/* Discount */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">ছাড় / সমন্বয় (৳)</label>
                <input
                  type="number" min="0" step="0.01"
                  value={modalDisc}
                  onChange={e => setModalDisc(e.target.value)}
                  placeholder="0"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>

              {/* Live calculation */}
              {modalRateNum > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 space-y-1.5">
                  <CalcRow label={`${fmtNum(rateModal.qtyKg)} কেজি × ৳${modalRateNum}`} value={formatBDT(modalGross)} valueClass="text-gray-700" />
                  {modalDiscNum > 0 && <CalcRow label="ছাড়" value={`− ${formatBDT(modalDiscNum)}`} valueClass="text-purple-600" />}
                  <div className="border-t border-amber-300 pt-1.5">
                    <CalcRow label="মোট বিল" value={formatBDT(modalNet)} valueClass="text-xl font-black text-amber-800" labelClass="font-bold text-amber-900" />
                  </div>
                  {rateModal.isCorrection && modalPrevAmt != null && modalDiff != null && (
                    <div className="border-t border-amber-300 pt-1.5">
                      <CalcRow
                        label="পার্থক্য"
                        value={`${modalDiff >= 0 ? '+' : ''}${formatBDT(modalDiff)}`}
                        valueClass={`font-bold ${modalDiff >= 0 ? 'text-red-600' : 'text-green-600'}`}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Reason (correction only) */}
              {rateModal.isCorrection && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">সংশোধনের কারণ *</label>
                  <textarea
                    value={modalReason}
                    onChange={e => setModalReason(e.target.value)}
                    rows={2}
                    placeholder="কেন রেট পরিবর্তন করা হচ্ছে?"
                    className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
                  />
                </div>
              )}

              {saveError && (
                <p className="text-xs text-red-600 bg-red-50 rounded-xl px-3 py-2">⚠️ {saveError}</p>
              )}

              {/* Confirm button */}
              <button
                onClick={handleFinalizeRate}
                disabled={savingRate || !modalRate}
                className={`w-full py-3.5 rounded-2xl text-sm font-bold text-white transition-all disabled:opacity-50 ${
                  rateModal.isCorrection ? 'bg-red-700 active:bg-red-800' : 'bg-amber-600 active:bg-amber-700'
                }`}
              >
                {savingRate ? 'সংরক্ষণ হচ্ছে…' : rateModal.isCorrection ? '✓ সংশোধন নিশ্চিত করুন ও লক করুন' : '✓ রেট নিশ্চিত করুন ও লক করুন'}
              </button>
              <p className="text-[10px] text-center text-gray-400">
                🔒 নিশ্চিত করার পর রেট স্বয়ংক্রিয়ভাবে লক হয়ে যাবে
              </p>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

function StatTile({ label, value, sub, color = 'text-white' }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="bg-white/15 rounded-xl px-3 py-2.5">
      <p className="text-[10px] text-orange-200 mb-0.5">{label}</p>
      <p className={`text-sm font-black ${color}`}>{value}</p>
      {sub && <p className="text-[10px] text-orange-300 mt-0.5">{sub}</p>}
    </div>
  )
}

function CalcRow({ label, value, valueClass = 'text-gray-700', labelClass = 'text-gray-500' }: {
  label: string; value: string; valueClass?: string; labelClass?: string
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={`text-xs ${labelClass}`}>{label}</span>
      <span className={`text-xs text-right ${valueClass}`}>{value}</span>
    </div>
  )
}

function InfoRow({ label, value, valueClass = 'text-gray-800' }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-xs text-gray-400 flex-shrink-0">{label}</span>
      <span className={`text-xs font-semibold text-right ${valueClass}`}>{value}</span>
    </div>
  )
}
