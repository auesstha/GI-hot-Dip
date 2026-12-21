/**
 * SupplierPrint — Dedicated print-ready supplier ledger.
 * Opened in a new tab via window.open(), no MobileLayout chrome.
 * Uses its own inline print styles — no dependency on index.css print hacks.
 */
import { useState, useEffect, useCallback } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { supabase } from '../../supabase'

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

const ENTRY_TYPE_BN: Record<string, string> = {
  purchase:              'ক্রয়',
  material_purchase:     'কাঁচামাল ক্রয়',
  purchase_payment:      'পরিশোধ',
  cash_purchase_payment: 'নগদ পরিশোধ',
  supplier_advance:      'অগ্রিম',
  purchase_discount:     'ক্রয় ছাড়',
  purchase_return:       'ক্রয় ফেরত',
  opening_balance:       'প্রারম্ভিক',
  opening_due:           'প্রারম্ভিক',
}

function fmt(n: number | null | undefined, dec = 0) {
  if (n == null) return '—'
  return n.toLocaleString('en-BD', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}
function fmtDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtDateShort(iso: string | null) {
  if (!iso) return '—'
  const d = new Date(iso)
  return `${d.getDate()}/${d.getMonth() + 1}`
}
function numToWords(amount: number): string {
  // Simple Bangla number-to-words for integer BDT
  if (amount === 0) return 'শূন্য'
  const ones = ['', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়',
    'দশ', 'এগারো', 'বারো', 'তেরো', 'চোদ্দ', 'পনেরো', 'ষোলো', 'সতেরো', 'আঠারো', 'উনিশ']
  const tens = ['', '', 'বিশ', 'ত্রিশ', 'চল্লিশ', 'পঞ্চাশ', 'ষাট', 'সত্তর', 'আশি', 'নব্বই']
  function twoDigits(n: number): string {
    if (n < 20) return ones[n]
    return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '')
  }
  let result = ''
  const cr = Math.floor(amount / 10000000); amount %= 10000000
  const lakh = Math.floor(amount / 100000); amount %= 100000
  const hazar = Math.floor(amount / 1000); amount %= 1000
  const sho = Math.floor(amount / 100); amount %= 100
  if (cr) result += twoDigits(cr) + ' কোটি '
  if (lakh) result += twoDigits(lakh) + ' লাখ '
  if (hazar) result += twoDigits(hazar) + ' হাজার '
  if (sho) result += twoDigits(sho) + ' শত '
  if (amount) result += twoDigits(amount)
  return result.trim() + ' টাকা মাত্র'
}

export default function SupplierPrint() {
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const dateFrom = searchParams.get('from') ?? ''
  const dateTo   = searchParams.get('to')   ?? ''

  const [party,   setParty]   = useState<PartyInfo | null>(null)
  const [rows,    setRows]    = useState<LedgerRow[]>([])
  const [details, setDetails] = useState<Record<string, TxnDetail>>({})
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)

    const [{ data: partyData, error: pe }, { data: ledgerData, error: le }] = await Promise.all([
      supabase.from('parties').select('name, phone, address, opening_due').eq('id', id).single(),
      supabase
        .from('v_supplier_ledger')
        .select('id, txn_no, entry_date, entry_type, description, rate_status, debit, credit')
        .eq('party_id', id)
        .order('entry_date', { ascending: true, nullsFirst: true })  // NULL (opening_due) comes first
        .order('txn_no',     { ascending: true, nullsFirst: true })
        .limit(10000),   // fetch entire ledger history — no truncation
    ])

    if (pe || le) { setError((pe ?? le)!.message); setLoading(false); return }
    setParty(partyData as PartyInfo)

    let allRows = (ledgerData ?? []) as LedgerRow[]

    // Apply date filter to non-opening rows (opening_due always included)
    const periodRows = allRows.filter(r => {
      if (r.entry_type === 'opening_due' || r.entry_type === 'opening_balance') return true
      if (dateFrom && r.entry_date < dateFrom) return false
      if (dateTo   && r.entry_date > dateTo)   return false
      return true
    })
    setRows(periodRows)

    // Fetch transaction details
    const txnIds = periodRows.map(r => r.id).filter((x): x is string => !!x)
    if (txnIds.length > 0) {
      const { data: txnData } = await supabase
        .from('transactions')
        .select('id, qty_in_kg, rate, discount, bundle_count, reference, payment_accounts(name), products(name,code,size), materials(name)')
        .in('id', txnIds)
        .limit(10000)
      if (txnData) {
        const map: Record<string, TxnDetail> = {}
        for (const d of txnData as unknown as {
          id: string; qty_in_kg: number | null; rate: number | null; discount: number | null;
          bundle_count: number | null; reference: string | null;
          payment_accounts: { name: string } | null;
          products: { name: string; code: string; size: string | null } | null;
          materials: { name: string } | null;
        }[]) {
          // material_purchase rows store item in material_id → materials join
          const itemName = d.products?.name ?? d.materials?.name ?? null
          map[d.id] = {
            qty_in_kg:       d.qty_in_kg,
            rate:            d.rate,
            discount:        d.discount,
            bundle_count:    d.bundle_count,
            reference:       d.reference,
            payment_account: d.payment_accounts?.name ?? null,
            product_name:    itemName,
            product_code:    d.products?.code ?? null,
            product_size:    d.products?.size ?? null,
          }
        }
        setDetails(map)
      }
    }
    setLoading(false)
  }, [id, dateFrom, dateTo])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Computed totals ──────────────────────────────────────────────────────────
  let running = 0
  const rowsWithBalance = rows.map(r => {
    running += Number(r.debit ?? 0) - Number(r.credit ?? 0)
    return { ...r, running_balance: running }
  })

  const purchaseRows  = rows.filter(r => r.entry_type === 'purchase' || r.entry_type === 'material_purchase')
  const pendingRows   = purchaseRows.filter(r => r.rate_status === 'pending')
  const confirmedRows = purchaseRows.filter(r => r.rate_status !== 'pending')

  const totalKg         = purchaseRows.reduce((s, r) => s + Number(details[r.id]?.qty_in_kg ?? 0), 0)
  const confirmedDebit  = rows.filter(r => r.rate_status !== 'pending').reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const totalCredit     = rows.reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalActualPayment = rows
    .filter(r => ['purchase_payment', 'cash_purchase_payment', 'supplier_advance'].includes(r.entry_type))
    .reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalDiscounts  = rows.filter(r => r.entry_type === 'purchase_discount').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const confirmedBalance = confirmedDebit - totalCredit
  const confirmedPurchaseAmt = confirmedRows.reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const pendingKg = pendingRows.reduce((s, r) => {
    const det = details[r.id]
    return s + Number(det?.qty_in_kg ?? 0)
  }, 0)

  const cashPaymentById = new Map<string, typeof rowsWithBalance[0]>()
  const autoAdvanceByParentTxnNo = new Map<string, typeof rowsWithBalance[0]>()
  rowsWithBalance.forEach(r => {
    if (r.entry_type === 'cash_purchase_payment') cashPaymentById.set(r.id, r)
    if (r.entry_type === 'supplier_advance' && r.description) {
      const m = r.description.match(/\(([A-Z]+-\d{8}-\d{4})\s+এর\s+বিপরীতে\)/)
      if (m) autoAdvanceByParentTxnNo.set(m[1], r)
    }
  })
  function isGroupedSubRow(r: typeof rowsWithBalance[0]): boolean {
    if (r.entry_type === 'cash_purchase_payment') return true
    if (r.entry_type === 'supplier_advance' && r.description) return /Auto:.*এর বিপরীতে/.test(r.description)
    return false
  }
  const logicalTxnCount = rowsWithBalance.filter(r => !isGroupedSubRow(r) && r.entry_type !== 'opening_due' && r.entry_type !== 'opening_balance').length

  const datedRows = rows.filter(r => r.entry_type !== 'opening_balance' && r.entry_type !== 'opening_due')
  const firstDate = datedRows[0]?.entry_date ?? null
  const lastDate  = datedRows[datedRows.length - 1]?.entry_date ?? null

  const printDate = new Date().toLocaleDateString('bn-BD', {
    day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  })

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', fontFamily: 'Arial' }}>
        <div>
          <div style={{ textAlign: 'center', marginBottom: 12, fontSize: 18 }}>লোড হচ্ছে…</div>
          <div style={{ width: 40, height: 40, border: '4px solid #c97d16', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto' }} />
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    )
  }

  if (error) {
    return (
      <div style={{ padding: 32, textAlign: 'center', fontFamily: 'Arial' }}>
        <div style={{ fontSize: 36, marginBottom: 12 }}>⚠️</div>
        <div style={{ color: '#dc2626', marginBottom: 16 }}>{error}</div>
        <button onClick={fetchData} style={{ padding: '8px 20px', background: '#c97d16', color: 'white', border: 'none', borderRadius: 8, cursor: 'pointer' }}>
          আবার চেষ্টা করুন
        </button>
      </div>
    )
  }

  return (
    <>
      {/* ── Inline print styles ── */}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: 'Hind Siliguri', 'Noto Sans Bengali', Arial, sans-serif; background: #f0f0f0; }
        .screen-only { display: block; }
        .page {
          width: 297mm; min-height: 210mm;
          background: white;
          margin: 20px auto;
          padding: 14mm 14mm 14mm 14mm;
          box-shadow: 0 4px 32px rgba(0,0,0,0.12);
          font-size: 9pt; color: #1a1a1a; line-height: 1.4;
        }
        @media print {
          @page { size: A4 landscape; margin: 10mm 12mm; }
          body { background: white; }
          /* Override global index.css rule that hides body>#root * */
          body > #root, body > #root * { visibility: visible !important; }
          .screen-only { display: none !important; }
          .page { margin: 0; box-shadow: none; padding: 10mm 12mm; width: 100%; }
        }
        /* Header */
        .co-name { font-size: 18pt; font-weight: 900; text-align: center; letter-spacing: -0.5px; }
        .co-sub  { font-size: 10pt; text-align: center; color: #555; }
        .doc-title { font-size: 13pt; font-weight: 800; text-align: center; margin: 4px 0; border-bottom: 2px solid #1a1a1a; padding-bottom: 6px; }
        .doc-note  { font-size: 7.5pt; text-align: center; color: #aaa; margin-bottom: 8px; }
        /* Party block */
        .party-block { display: flex; justify-content: space-between; align-items: flex-start; background: #f5f5f5; border-left: 4px solid #1a1a1a; padding: 6px 10px; border-radius: 0 4px 4px 0; margin-bottom: 10px; }
        .party-name { font-size: 13pt; font-weight: 800; }
        .party-detail { font-size: 8pt; color: #555; margin-top: 2px; }
        .meta-right { text-align: right; font-size: 7.5pt; color: #666; line-height: 1.8; }
        /* Summary grid */
        .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #ccc; border-radius: 4px; overflow: hidden; margin-bottom: 10px; }
        .summary-cell { padding: 5px 8px; border-right: 1px solid #ddd; background: #fafafa; }
        .summary-cell:last-child { border-right: none; }
        .summary-cell.highlight { background: #1a1a1a; color: white; }
        .summary-cell.highlight .sc-label, .summary-cell.highlight .sc-value { color: white; }
        .summary-cell.pending { background: #fffbeb; }
        .sc-label { font-size: 7pt; color: #888; font-weight: 500; margin-bottom: 2px; }
        .sc-value { font-size: 10pt; font-weight: 800; color: #1a1a1a; }
        /* Table */
        table { width: 100%; border-collapse: collapse; font-size: 7.5pt; margin-bottom: 10px; }
        thead tr { background: #1a1a1a; color: white; }
        th { padding: 4px 4px; font-weight: 700; border: 1px solid #333; white-space: nowrap; text-align: left; }
        td { padding: 3px 4px; border: 1px solid #ddd; vertical-align: top; }
        tr:nth-child(even) td { background: #f9f9f9; }
        .month-row td { background: #e8e8e8; font-weight: 700; font-size: 7pt; letter-spacing: 0.5px; }
        .footer-row td { background: #1a1a1a; color: white; font-weight: 800; border-color: #333; }
        .pending-badge { background: #fef3c7; color: #92400e; font-size: 6.5pt; font-weight: 700; padding: 1px 4px; border-radius: 3px; }
        .locked-badge  { background: #d1fae5; color: #065f46; font-size: 6.5pt; font-weight: 700; padding: 1px 4px; border-radius: 3px; }
        /* Closing block */
        .closing { border-top: 2px solid #1a1a1a; padding-top: 10px; margin-top: 6px; display: flex; justify-content: space-between; align-items: flex-start; }
        .closing-label { font-size: 11pt; font-weight: 700; }
        .closing-amount { font-size: 16pt; font-weight: 900; }
        .words { font-size: 7.5pt; color: #555; margin-top: 4px; }
        /* Signatures */
        .sig-block { margin-top: 20px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; page-break-inside: avoid; }
        .sig-box { border-top: 1px solid #999; padding-top: 4px; font-size: 7.5pt; color: #666; text-align: center; }
        .footer-note { margin-top: 8px; font-size: 7pt; color: #aaa; text-align: center; border-top: 1px solid #eee; padding-top: 6px; }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; }
      `}</style>

      {/* ── Screen toolbar (hidden on print) ── */}
      <div className="screen-only" style={{ background: '#1a1a1a', color: 'white', padding: '10px 20px', display: 'flex', alignItems: 'center', gap: 12, position: 'sticky', top: 0, zIndex: 100 }}>
        <span style={{ fontFamily: 'Arial', fontWeight: 700, fontSize: 14 }}>📄 সাপ্লায়ার লেজার প্রিন্ট</span>
        <span style={{ flex: 1 }} />
        {party && <span style={{ fontSize: 13, fontFamily: 'Arial' }}>{party.name}</span>}
        <button
          onClick={() => window.print()}
          style={{ background: '#c97d16', color: 'white', border: 'none', borderRadius: 8, padding: '8px 20px', cursor: 'pointer', fontWeight: 700, fontSize: 14 }}
        >
          🖨 প্রিন্ট করুন
        </button>
        <button
          onClick={() => window.close()}
          style={{ background: '#555', color: 'white', border: 'none', borderRadius: 8, padding: '8px 16px', cursor: 'pointer', fontSize: 14 }}
        >
          ✕ বন্ধ
        </button>
      </div>

      {/* ── A4 page ── */}
      <div className="page">

        {/* Company header */}
        <div className="co-name">AMA METAL</div>
        <div className="co-sub">GI Wire Factory</div>
        <div className="doc-title">সাপ্লায়ারের বিস্তারিত হিসাব বিবরণী</div>
        <div className="doc-note">নমুনা প্রিন্ট কপি</div>

        {/* Party block */}
        <div className="party-block">
          <div>
            <div className="party-name">সাপ্লায়ার: {party?.name}</div>
            {party?.phone   && <div className="party-detail">📞 {party.phone}</div>}
            {party?.address && <div className="party-detail">📍 {party.address}</div>}
            <div className="party-detail">
              হিসাবের সময়কাল: {firstDate ? fmtDate(firstDate) : '—'} — {lastDate ? fmtDate(lastDate) : '—'}
            </div>
          </div>
          <div className="meta-right">
            <div>মুদ্রণ তারিখ: {printDate}</div>
            <div>মোট এন্ট্রি: {logicalTxnCount}টি</div>
          </div>
        </div>

        {/* Summary grid */}
        <div className="summary-grid">
          <div className="summary-cell">
            <div className="sc-label">প্রারম্ভিক বকেয়া</div>
            <div className="sc-value">৳ {fmt(party?.opening_due ?? 0)}</div>
          </div>
          <div className="summary-cell">
            <div className="sc-label">মোট মাল গ্রহণ</div>
            <div className="sc-value">{fmt(totalKg, 1)} KG</div>
          </div>
          <div className="summary-cell">
            <div className="sc-label">মোট ক্রয় বিল</div>
            <div className="sc-value">৳ {fmt(confirmedPurchaseAmt)}</div>
          </div>
          <div className="summary-cell">
            <div className="sc-label">মোট পরিশোধ</div>
            <div className="sc-value">৳ {fmt(totalActualPayment)}</div>
          </div>
          {pendingKg > 0 && (
            <div className="summary-cell pending" style={{ gridColumn: '1 / 3' }}>
              <div className="sc-label">রেট নির্ধারণ বাকি (পরিমাণ)</div>
              <div className="sc-value" style={{ color: '#92400e' }}>{fmt(pendingKg, 1)} KG · {pendingRows.length}টি এন্ট্রি</div>
            </div>
          )}
          <div className="summary-cell highlight" style={{ gridColumn: pendingKg > 0 ? '3 / 5' : '3 / 5' }}>
            <div className="sc-label">
              {confirmedBalance < 0 ? 'বর্তমান অগ্রিম' : confirmedBalance === 0 ? 'সম্পূর্ণ পরিশোধিত' : 'বর্তমান দেনা'}
            </div>
            <div className="sc-value">৳ {fmt(Math.abs(confirmedBalance))}</div>
          </div>
        </div>

        {/* Ledger table */}
        <table>
          <thead>
            <tr>
              <th style={{ width: '3%',  textAlign: 'center' }}>ক্র.</th>
              <th style={{ width: '7%'  }}>তারিখ</th>
              <th style={{ width: '9%'  }}>TXN নং</th>
              <th style={{ width: '8%'  }}>ধরন</th>
              <th style={{ width: '11%' }}>পণ্য / বিবরণ</th>
              <th style={{ width: '7%',  textAlign: 'right' }}>KG</th>
              <th style={{ width: '7%',  textAlign: 'right' }}>রেট</th>
              <th style={{ width: '9%',  textAlign: 'right' }}>ক্রয় ৳</th>
              <th style={{ width: '9%',  textAlign: 'right' }}>পরিশোধ ৳</th>
              <th style={{ width: '7%',  textAlign: 'right' }}>ছাড় ৳</th>
              <th style={{ width: '9%',  textAlign: 'right' }}>ব্যালেন্স ৳</th>
              <th style={{ width: '14%' }}>মন্তব্য</th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              let serial = 0
              let prevMonth = ''
              return rowsWithBalance.map((r, idx) => {
                // Skip grouped sub-rows — shown inline in parent purchase row
                if (isGroupedSubRow(r)) return null

                const isOpening  = r.entry_type === 'opening_balance' || r.entry_type === 'opening_due'
                const isPending  = r.rate_status === 'pending'
                const isPurchase = r.entry_type === 'purchase' || r.entry_type === 'material_purchase'
                const det        = details[r.id]
                const qty        = det?.qty_in_kg ?? null
                const rate       = det?.rate ?? null
                const disc       = det?.discount ?? null
                const isDebit    = Number(r.debit) > 0
                const bal        = r.running_balance

                // Linked sub-rows for purchase rows
                const linkedCashPay = isPurchase ? cashPaymentById.get(r.id) : null
                const linkedAutoAdv = isPurchase ? autoAdvanceByParentTxnNo.get(r.txn_no) : null
                // Combined actual payment = cash payment + auto-advance (both cash outflows)
                const linkedPaymentTotal = (linkedCashPay ? Number(linkedCashPay.credit ?? 0) : 0)
                                         + (linkedAutoAdv ? Number(linkedAutoAdv.credit ?? 0) : 0)
                // Effective closing balance after all linked sub-rows applied
                const effectiveBal = isPurchase && linkedPaymentTotal > 0
                  ? bal - linkedPaymentTotal
                  : bal

                if (!isOpening) serial++

                const month = r.entry_date ? new Date(r.entry_date).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' }) : ''
                const showMonth = !isOpening && month !== prevMonth
                if (!isOpening) prevMonth = month

                // Build inline remarks: breakdown of purchase vs advance
                const linkedParts: string[] = []
                if (linkedCashPay && linkedAutoAdv)
                  linkedParts.push(`ক্রয়: ৳${fmt(linkedCashPay.credit)} + অগ্রিম: ৳${fmt(linkedAutoAdv.credit)}`)
                else if (linkedCashPay)
                  linkedParts.push(`নগদ পরিশোধ: ৳${fmt(linkedCashPay.credit)}`)
                else if (linkedAutoAdv)
                  linkedParts.push(`অগ্রিম: ৳${fmt(linkedAutoAdv.credit)}`)
                const linkedRemark = linkedParts.length > 0 ? linkedParts.join(' | ') : null

                return [
                  showMonth && (
                    <tr key={`m-${idx}`} className="month-row">
                      <td colSpan={12} style={{ padding: '3px 5px' }}>{month}</td>
                    </tr>
                  ),
                  <tr key={r.id ?? idx}>
                    <td style={{ textAlign: 'center' }}>{isOpening ? '—' : serial}</td>
                    <td>{isOpening ? 'প্রারম্ভিক' : fmtDateShort(r.entry_date)}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: '7pt' }}>{r.txn_no ?? '—'}</td>
                    <td>{ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}</td>
                    <td>
                      {det?.product_name
                        ? `${det.product_name}${det.product_size ? ' · ' + det.product_size : ''}${det.product_code ? ` (${det.product_code})` : ''}`
                        : r.description ?? '—'}
                      {det?.reference && <span style={{ display: 'block', fontSize: '6.5pt', color: '#666' }}>চালান: {det.reference}</span>}
                    </td>
                    <td style={{ textAlign: 'right' }}>{qty != null && qty > 0 ? fmt(qty, 1) : '—'}</td>
                    <td style={{ textAlign: 'right' }}>
                      {isPurchase && isPending
                        ? <span className="pending-badge">বাকি</span>
                        : rate != null ? fmt(rate, 1) : '—'}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: isDebit ? 700 : 400 }}>
                      {isPurchase && isPending
                        ? <span className="pending-badge">অনির্ধারিত</span>
                        : isDebit ? fmt(r.debit) : '—'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {/* Payment column: show linked actual payment for grouped purchase rows */}
                      {isPurchase && linkedPaymentTotal > 0
                        ? <strong>{fmt(linkedPaymentTotal)}</strong>
                        : !isDebit && Number(r.credit) > 0 ? fmt(r.credit) : '—'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {disc != null && disc > 0 ? fmt(disc) : '—'}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700,
                      color: effectiveBal < 0 ? '#059669' : effectiveBal > 0 ? '#dc2626' : '#1a1a1a' }}>
                      {isPurchase && isPending
                        ? <span className="pending-badge">অনির্ধারিত</span>
                        : effectiveBal < 0
                          ? `${fmt(Math.abs(effectiveBal))} অগ্রিম`
                          : fmt(Math.abs(effectiveBal))}
                    </td>
                    <td style={{ fontSize: '6.5pt' }}>
                      {isPurchase && isPending
                        ? <><span className="pending-badge">রেট বাকি</span>{r.description ? ' ' + r.description : ''}</>
                        : linkedRemark
                          ? <><span style={{ color: '#065f46' }}>{linkedRemark}</span>{r.description ? <><br />{r.description}</> : null}</>
                          : r.description || null}
                    </td>
                  </tr>
                ].filter(Boolean)
              })
            })()}
          </tbody>
          <tfoot>
            <tr className="footer-row">
              <td colSpan={5} style={{ textAlign: 'right' }}>মোট</td>
              <td style={{ textAlign: 'right' }}>{fmt(totalKg, 1)}</td>
              <td />
              <td style={{ textAlign: 'right' }}>{fmt(confirmedPurchaseAmt)}</td>
              <td style={{ textAlign: 'right' }}>{fmt(totalActualPayment)}</td>
              <td style={{ textAlign: 'right' }}>{totalDiscounts > 0 ? fmt(totalDiscounts) : '—'}</td>
              <td style={{ textAlign: 'right' }}>{fmt(Math.abs(confirmedBalance))}</td>
              <td />
            </tr>
          </tfoot>
        </table>

        {/* Pending rate summary */}
        {pendingRows.length > 0 && (
          <div style={{ background: '#fffbeb', border: '1px solid #f59e0b', borderRadius: 4, padding: '6px 10px', marginBottom: 10, fontSize: '8pt' }}>
            <strong>⏳ রেট নির্ধারণ বাকি:</strong> {pendingRows.length}টি এন্ট্রি · {fmt(pendingKg, 1)} KG (পরিমাণ নিশ্চিত, মূল্য অনির্ধারিত)
          </div>
        )}

        {/* Closing balance */}
        <div className="closing">
          <div>
            <div className="closing-label">
              {confirmedBalance < 0 ? 'বর্তমান অগ্রিম' : confirmedBalance === 0 ? 'সম্পূর্ণ পরিশোধিত' : 'বর্তমান দেনা'}
            </div>
            {pendingKg > 0 && <div style={{ fontSize: '7.5pt', color: '#92400e', marginTop: 2 }}>রেট নির্ধারণ বাকি: {fmt(pendingKg, 1)} কেজি</div>}
            {confirmedBalance === 0 && pendingKg === 0 && <div style={{ fontSize: '7.5pt', color: '#059669' }}>✅ সম্পূর্ণ পরিশোধিত</div>}
            {confirmedBalance !== 0 && (
              <div className="words">{numToWords(Math.round(Math.abs(confirmedBalance)))}</div>
            )}
          </div>
          <div className="closing-amount" style={{ color: confirmedBalance > 0 ? '#dc2626' : confirmedBalance < 0 ? '#059669' : '#1a1a1a' }}>
            {confirmedBalance === 0 && pendingKg === 0
              ? '—'
              : `৳ ${fmt(Math.abs(confirmedBalance))}`}
          </div>
        </div>

        {/* Signatures */}
        <div className="sig-block">
          <div className="sig-box">হিসাবরক্ষক</div>
          <div className="sig-box">অনুমোদনকারী</div>
          <div className="sig-box">সাপ্লায়ারের স্বাক্ষর</div>
          <div className="sig-box">তারিখ</div>
        </div>

        <div className="footer-note">
          AMA Metal ERP · Page 1 of 1
        </div>
      </div>
    </>
  )
}
