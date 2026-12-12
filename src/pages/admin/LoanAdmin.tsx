import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'

interface Party { id: string; name: string; type: string }

interface LoanRow {
  id: string
  reference_id: string
  loan_type: string
  principal: number
  interest_rate: number
  start_date: string | null
  status: string
  notes: string | null
  party_id: string | null
  party_name: string | null
  installments_paid: number
  outstanding: number
}

const LOAN_TYPE_BN: Record<string, string> = {
  received: 'ঋণ নেওয়া',
  given: 'ঋণ দেওয়া',
  samity: 'সমিতি',
  investor: 'বিনিয়োগকারী',
  security_deposit: 'জামানত',
}

const LOAN_TYPE_PARTY_TYPES: Record<string, string[]> = {
  received: ['lender', 'internal'],
  given: ['borrower', 'internal', 'customer', 'worker'],
  samity: ['lender', 'internal'],
  investor: ['investor'],
  security_deposit: ['lender', 'borrower', 'supplier', 'customer', 'internal'],
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

const inputCls = 'w-full h-11 border border-gray-200 rounded-2xl px-3.5 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-rose-400 focus:border-transparent focus:bg-white transition-colors'
const labelCls = 'block text-xs font-semibold text-gray-500 mb-1.5'

export default function LoanAdmin() {
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [rows, setRows] = useState<LoanRow[]>([])
  const [parties, setParties] = useState<Party[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)

  // Form state
  const [loanType, setLoanType] = useState('received')
  const [partyId, setPartyId] = useState('')
  const [referenceId, setReferenceId] = useState('')
  const [principal, setPrincipal] = useState('')
  const [interestRate, setInterestRate] = useState('0')
  const [startDate, setStartDate] = useState(todayDhaka())
  const [status, setStatus] = useState<'active' | 'closed'>('active')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    const [{ data: loanData }, { data: partyData }] = await Promise.all([
      supabase.from('v_loan_outstanding').select('*').order('start_date', { ascending: false }),
      supabase.from('parties').select('id, name, type').eq('status', 'active').order('name'),
    ])
    setRows((loanData ?? []) as LoanRow[])
    setParties((partyData ?? []) as Party[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  function openNew() {
    setEditId(null)
    setLoanType('received')
    setPartyId('')
    setReferenceId(`LOAN-${Date.now()}`)
    setPrincipal('')
    setInterestRate('0')
    setStartDate(todayDhaka())
    setStatus('active')
    setNotes('')
    setError(null)
    setShowForm(true)
  }

  function openEdit(r: LoanRow) {
    setEditId(r.id)
    setLoanType(r.loan_type)
    setPartyId(r.party_id ?? '')
    setReferenceId(r.reference_id)
    setPrincipal(String(r.principal))
    setInterestRate(String(r.interest_rate))
    setStartDate(r.start_date ?? todayDhaka())
    setStatus(r.status as 'active' | 'closed')
    setNotes(r.notes ?? '')
    setError(null)
    setShowForm(true)
  }

  async function handleSave() {
    setError(null)
    if (!referenceId.trim()) { setError('রেফারেন্স আইডি দিন।'); return }
    if (!principal || parseFloat(principal) <= 0) { setError('মূলধন পরিমাণ দিন।'); return }

    setSaving(true)
    try {
      const payload = {
        reference_id: referenceId.trim(),
        loan_type: loanType,
        party_id: partyId || null,
        principal: parseFloat(principal),
        interest_rate: parseFloat(interestRate) || 0,
        start_date: startDate || null,
        status,
        notes: notes.trim() || null,
      }

      if (editId) {
        const { error: err } = await supabase.from('loans').update(payload).eq('id', editId)
        if (err) throw err
      } else {
        const { error: err } = await supabase.from('loans').insert({ ...payload, created_at: new Date().toISOString() })
        if (err) throw err
      }

      setShowForm(false)
      await fetchData()
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ।'
      setError(msg.includes('unique') ? 'এই রেফারেন্স আইডি আগেই আছে।' : msg)
    } finally {
      setSaving(false)
    }
  }

  async function toggleStatus(r: LoanRow) {
    const newStatus = r.status === 'active' ? 'closed' : 'active'
    await supabase.from('loans').update({ status: newStatus }).eq('id', r.id)
    await fetchData()
  }

  const availableParties = parties.filter(p =>
    (LOAN_TYPE_PARTY_TYPES[loanType] ?? []).includes(p.type)
  )

  const activeLoanTotal = rows.filter(r => r.status === 'active').reduce((s, r) => s + r.outstanding, 0)

  const grouped = (['received', 'given', 'samity', 'investor', 'security_deposit'] as const)
    .map(lt => ({ type: lt, label: LOAN_TYPE_BN[lt], items: rows.filter(r => r.loan_type === lt) }))
    .filter(g => g.items.length > 0)

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-gradient-to-r from-rose-800 to-rose-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors flex-shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <h1 className="text-base font-bold flex-1">ঋণ ও বিনিয়োগ ব্যবস্থাপনা</h1>
          <button onClick={openNew} className="bg-white text-rose-700 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80 press">
            + নতুন
          </button>
        </div>
      </div>

      {/* Summary */}
      {!loading && rows.length > 0 && (
        <div className="bg-rose-50 border-b border-rose-100 px-4 py-2 flex gap-6 text-xs">
          <div>
            <span className="text-gray-400">সক্রিয় বকেয়া: </span>
            <span className="font-bold text-rose-700">{formatBDT(Math.abs(activeLoanTotal))}</span>
          </div>
          <div>
            <span className="text-gray-400">মোট: </span>
            <span className="font-bold text-gray-600">{rows.length}টি</span>
          </div>
        </div>
      )}

      {/* Form */}
      {showForm && (
        <div className="bg-white border-b border-gray-200 px-4 py-4 space-y-3">
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-sm font-bold text-gray-700">{editId ? 'ঋণ সম্পাদনা' : 'নতুন ঋণ'}</h2>
            <button onClick={() => setShowForm(false)} className="text-gray-400 text-xs">বাতিল</button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>ঋণের ধরন</label>
              <select value={loanType} onChange={e => { setLoanType(e.target.value); setPartyId('') }} className={inputCls}>
                {Object.entries(LOAN_TYPE_BN).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>পক্ষ — ঐচ্ছিক</label>
              <select value={partyId} onChange={e => setPartyId(e.target.value)} className={inputCls}>
                <option value="">— নির্বাচন করুন —</option>
                {availableParties.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelCls}>রেফারেন্স আইডি (অনন্য)</label>
            <input type="text" value={referenceId} onChange={e => setReferenceId(e.target.value)} className={inputCls} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>মূলধন (৳)</label>
              <input type="number" inputMode="decimal" value={principal} onChange={e => setPrincipal(e.target.value)} placeholder="০" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>সুদের হার (%)</label>
              <input type="number" inputMode="decimal" value={interestRate} onChange={e => setInterestRate(e.target.value)} placeholder="০" className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>শুরুর তারিখ</label>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>অবস্থা</label>
              <select value={status} onChange={e => setStatus(e.target.value as 'active' | 'closed')} className={inputCls}>
                <option value="active">সক্রিয়</option>
                <option value="closed">বন্ধ</option>
              </select>
            </div>
          </div>

          <div>
            <label className={labelCls}>নোট — ঐচ্ছিক</label>
            <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} className="w-full border border-gray-200 rounded-2xl px-3.5 py-2.5 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-rose-400 focus:border-transparent focus:bg-white transition-colors resize-none" />
          </div>

          {error && <p className="text-red-600 text-xs bg-red-50 rounded-lg px-3 py-2">{error}</p>}

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full h-11 bg-rose-700 text-white text-sm font-semibold rounded-xl disabled:opacity-60"
          >
            {saving ? 'সংরক্ষণ হচ্ছে...' : editId ? 'আপডেট করুন' : 'সংরক্ষণ করুন'}
          </button>
        </div>
      )}

      {/* List */}
      <div className="px-4 py-3 space-y-4">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-rose-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : grouped.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">💰</p>
            <p className="text-sm">কোনো ঋণ নেই। "+ নতুন" বোতামে চাপুন।</p>
          </div>
        ) : (
          grouped.map(group => (
            <div key={group.type}>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2 px-1">{group.label}</p>
              <div className="space-y-2">
                {group.items.map(r => (
                  <div key={r.id} className="bg-white rounded-2xl shadow-sm p-4">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold text-gray-800 truncate">
                            {r.party_name ?? r.reference_id}
                          </p>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                            r.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
                          }`}>
                            {r.status === 'active' ? 'সক্রিয়' : 'বন্ধ'}
                          </span>
                        </div>
                        <div className="flex gap-3 mt-1 text-xs text-gray-500 flex-wrap">
                          <span>মূলধন: {formatBDT(r.principal)}</span>
                          <span>পরিশোধ: {formatBDT(r.installments_paid)}</span>
                          {r.interest_rate > 0 && <span>সুদ: {r.interest_rate}%</span>}
                          {r.start_date && (
                            <span>{new Date(r.start_date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                          )}
                        </div>
                        {r.notes && <p className="text-xs text-gray-400 mt-1 truncate">{r.notes}</p>}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className={`text-sm font-bold ${r.outstanding > 0 ? 'text-red-700' : r.outstanding < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                          {formatBDT(Math.abs(r.outstanding))}
                        </p>
                        <p className={`text-[10px] mt-0.5 ${r.outstanding > 0 ? 'text-red-500' : r.outstanding < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                          {r.outstanding > 0 ? 'বকেয়া' : r.outstanding < 0 ? 'অতিরিক্ত' : 'পরিশোধিত'}
                        </p>
                        <div className="flex gap-1 mt-2 justify-end">
                          <button
                            onClick={() => openEdit(r)}
                            className="text-[10px] bg-blue-50 text-blue-700 px-2 py-1 rounded-lg"
                          >
                            সম্পাদনা
                          </button>
                          <button
                            onClick={() => toggleStatus(r)}
                            className={`text-[10px] px-2 py-1 rounded-lg ${
                              r.status === 'active'
                                ? 'bg-gray-100 text-gray-600'
                                : 'bg-green-50 text-green-700'
                            }`}
                          >
                            {r.status === 'active' ? 'বন্ধ করুন' : 'সক্রিয় করুন'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
