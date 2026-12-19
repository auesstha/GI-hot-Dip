import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useNavigate } from 'react-router'
import MobileLayout from '../components/layout/MobileLayout'
import { supabase } from '../supabase'
import { formatBDT } from '../utils/formatBDT'

// ── Types ──────────────────────────────────────────────────────────────────────
interface DashData {
  cash_in_hand: number
  bank_total: number
  today_sales: number
  today_collections: number
  today_expenses: number
  today_production_kg: number
  pending_rate_count: number
  pending_approval_count: number
  kg_at_bhatti: number
  wire_stock_value: number
  raw_stock_value: number
  receivables_total: number
  payables_total: number
  pl_net_profit_mtd: number
  integrity_issue_count: number
  total_wire_kg: number
}

interface CashAccount { name: string; type: string; balance: number }

// ── Helpers ────────────────────────────────────────────────────────────────────
function dhakaDateFull() {
  return new Date().toLocaleDateString('bn-BD', {
    timeZone: 'Asia/Dhaka', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
}

function dhakaTime() {
  return new Date().toLocaleTimeString('bn-BD', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' })
}

function greeting(name: string) {
  const h = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' })).getHours()
  const prefix = h < 12 ? 'সুপ্রভাত' : h < 17 ? 'শুভ অপরাহ্ন' : 'শুভ সন্ধ্যা'
  return `${prefix}, ${name}`
}

function roleBn(role: string) {
  if (role === 'super_admin') return 'সুপার অ্যাডমিন'
  if (role === 'admin') return 'অ্যাডমিন'
  return 'স্টাফ'
}

// ── Sub-components ─────────────────────────────────────────────────────────────
function ChevronRight() {
  return (
    <svg className="w-4 h-4 text-gray-300 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  )
}

function SkeletonAmt() {
  return <div className="h-5 w-20 bg-white/20 rounded animate-pulse" />
}

function SkeletonAmtGray() {
  return <div className="h-5 w-20 bg-gray-100 rounded animate-pulse" />
}

interface StatCardProps {
  label: string; value: React.ReactNode; onClick?: () => void; accent?: string; sub?: string
}
function StatCard({ label, value, onClick, accent = 'text-gray-800', sub }: StatCardProps) {
  return (
    <button onClick={onClick} className="bg-white rounded-2xl p-3.5 shadow-sm border border-gray-100 press text-left w-full">
      <p className="text-[11px] text-gray-400 mb-1 leading-tight">{label}</p>
      <div className={`text-sm font-bold ${accent}`}>{value}</div>
      {sub && <p className="text-[10px] text-gray-400 mt-0.5">{sub}</p>}
    </button>
  )
}

interface AlertProps {
  icon: string; title: string; sub: string; badge?: string | number
  color: string; onClick: () => void
}
function AlertBanner({ icon, title, sub, badge, color, onClick }: AlertProps) {
  return (
    <button onClick={onClick} className={`w-full ${color} rounded-2xl px-4 py-3 flex items-center gap-3 press shadow-sm`}>
      <div className="w-8 h-8 bg-white/40 rounded-xl flex items-center justify-center flex-shrink-0 text-base">{icon}</div>
      <div className="flex-1 text-left min-w-0">
        <p className="text-xs font-bold leading-tight">{title}</p>
        <p className="text-[11px] opacity-70 leading-tight mt-0.5">{sub}</p>
      </div>
      {badge !== undefined && (
        <span className="bg-white/30 text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0">{badge}</span>
      )}
    </button>
  )
}

interface NavRowProps {
  icon: string; label: string; sub?: string; onClick: () => void; iconBg?: string
}
function NavRow({ icon, label, sub, onClick, iconBg = 'bg-gray-100' }: NavRowProps) {
  return (
    <button onClick={onClick} className="w-full px-4 py-3.5 flex items-center gap-3 active:bg-gray-50 text-left">
      <div className={`w-9 h-9 ${iconBg} rounded-xl flex items-center justify-center flex-shrink-0 text-lg`}>{icon}</div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-800">{label}</p>
        {sub && <p className="text-xs text-gray-400">{sub}</p>}
      </div>
      <ChevronRight />
    </button>
  )
}

// ── Main Dashboard ─────────────────────────────────────────────────────────────
export default function Dashboard() {
  const { profile, signOut, hasPermission, hasAnyPermission } = useAuth()
  const navigate = useNavigate()

  const isSuperAdmin = profile?.role === 'super_admin'
  const isAdmin      = isSuperAdmin || profile?.role === 'admin'
  const firstName    = (profile?.full_name ?? profile?.email ?? '').split(' ')[0]

  const [dash, setDash]           = useState<DashData | null>(null)
  const [cashAccts, setCashAccts] = useState<CashAccount[]>([])
  const [pendingRateCount, setPendingRateCount] = useState<number | null>(null)
  const [pendingOrderCount, setPendingOrderCount] = useState<number | null>(null)
  const [myTaskCount, setMyTaskCount] = useState<number | null>(null)
  const [loading, setLoading]     = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [lastRefreshed, setLastRefreshed] = useState<string | null>(null)
  const [openSections, setOpenSections]   = useState<Set<string>>(new Set(['finance','ops','actions']))

  function toggleSection(id: string) {
    setOpenSections(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const loadDashboard = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      function q(builder: any): Promise<unknown> { return Promise.resolve(builder) }

      const queries: Promise<unknown>[] = [
        q(supabase.from('v_dashboard').select('*').maybeSingle()),
        q(supabase.from('v_cash_position').select('name,type,balance').order('type')),
        q(supabase.from('v_pending_rates').select('id', { count: 'exact', head: true })),
        q(supabase.from('v_supplier_summary').select('balance').gt('balance', 0)),
        q(supabase.from('v_customer_summary').select('balance').gt('balance', 0)),
        q(supabase.from('v_product_stock').select('factory_stock,at_bhatti').eq('status', 'active')),
      ]

      if (hasAnyPermission('customers')) {
        queries.push(q(supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'pending')))
      }

      if (profile?.id) {
        queries.push(q(
          supabase.from('tasks').select('id', { count: 'exact', head: true })
            .eq('assigned_to', profile.id).eq('status', 'pending')
        ))
      }

      const results = await Promise.allSettled(queries)

      const dashRes  = results[0] as PromiseSettledResult<{ data: Record<string, unknown> | null; error: Error | null }>
      const cashRes  = results[1] as PromiseSettledResult<{ data: CashAccount[] | null; error: Error | null }>
      const rateRes  = results[2] as PromiseSettledResult<{ count: number | null; error: Error | null }>
      const suppRes  = results[3] as PromiseSettledResult<{ data: { balance: number }[] | null }>
      const custRes  = results[4] as PromiseSettledResult<{ data: { balance: number }[] | null }>
      const stockRes = results[5] as PromiseSettledResult<{ data: { factory_stock: number; at_bhatti: number }[] | null }>

      // Cash accounts
      if (cashRes.status === 'fulfilled' && cashRes.value.data) {
        setCashAccts(cashRes.value.data)
      }

      // Pending rates
      if (rateRes.status === 'fulfilled') {
        setPendingRateCount(rateRes.value.count ?? 0)
      }

      // Pending orders
      if (results[6]?.status === 'fulfilled') {
        const r = results[6] as PromiseSettledResult<{ count: number | null }>
        if (r.status === 'fulfilled') setPendingOrderCount(r.value.count ?? 0)
      }

      // My tasks
      const taskResult = results[profile?.id ? 7 : 6]
      if (taskResult?.status === 'fulfilled') {
        const r = taskResult as PromiseSettledResult<{ count: number | null }>
        if (r.status === 'fulfilled') setMyTaskCount(r.value.count ?? 0)
      }

      // Check dashboard error
      if (dashRes.status === 'fulfilled' && dashRes.value.error) {
        setLoadError(dashRes.value.error.message ?? 'ড্যাশবোর্ড লোড ব্যর্থ')
        setLoading(false)
        return
      }

      const suppData  = suppRes.status === 'fulfilled' ? (suppRes.value.data ?? []) : []
      const custData  = custRes.status === 'fulfilled' ? (custRes.value.data ?? []) : []
      const stockRows = stockRes.status === 'fulfilled' ? (stockRes.value.data ?? []) : []

      const payables    = suppData.reduce((s, r) => s + Number(r.balance ?? 0), 0)
      const receivables = custData.reduce((s, r) => s + Number(r.balance ?? 0), 0)
      const totalWireKg = stockRows.reduce((s, r) => s + Number(r.factory_stock ?? 0) + Number(r.at_bhatti ?? 0), 0)
      const kgAtBhatti  = stockRows.reduce((s, r) => s + Number(r.at_bhatti ?? 0), 0)

      const d = dashRes.status === 'fulfilled' ? dashRes.value.data : null
      if (d) {
        setDash({
          cash_in_hand:          Number(d.cash_in_hand            ?? 0),
          bank_total:            Number(d.bank_balance            ?? d.bank_total              ?? 0),
          today_sales:           Number(d.today_sales_amount      ?? d.today_sales             ?? 0),
          today_collections:     Number(d.today_collections       ?? 0),
          today_expenses:        Number(d.today_expenses          ?? 0),
          today_production_kg:   Number(d.today_production_kg     ?? 0),
          pending_rate_count:    Number(d.pending_rate_count      ?? 0),
          pending_approval_count:Number(d.pending_approval_count  ?? 0),
          kg_at_bhatti:          kgAtBhatti,
          wire_stock_value:      Number(d.wire_stock_value        ?? 0),
          raw_stock_value:       Number(d.raw_stock_value         ?? 0),
          receivables_total:     receivables,
          payables_total:        payables,
          pl_net_profit_mtd:     Number(d.monthly_profit          ?? d.pl_net_profit_mtd       ?? 0),
          integrity_issue_count: Number(d.integrity_issue_count   ?? 0),
          total_wire_kg:         totalWireKg,
        })
      }

      setLastRefreshed(dhakaTime())
    } catch (err) {
      console.error('[Dashboard]', err)
      setLoadError('সংযোগ ব্যর্থ হয়েছে। পুনরায় চেষ্টা করুন।')
    } finally {
      setLoading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { loadDashboard() }, [loadDashboard])

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  // Convenience permission checks
  const canCashbook   = isAdmin || hasPermission('cashbook',        'can_view')
  const canSuppliers  = isAdmin || hasPermission('suppliers',       'can_view')
  const canCustomers  = isAdmin || hasPermission('customers',       'can_view')
  const canProduction = isAdmin || hasPermission('production',      'can_view')
  const canStock      = isAdmin || hasPermission('stock',           'can_view')
  const canWorkers    = isAdmin || hasPermission('workers_payroll', 'can_view')
  const canLoans      = isAdmin || hasPermission('loans',           'can_view')
  const canReports    = isAdmin || hasPermission('reports',         'can_view')
  const canBhatti     = isAdmin || hasPermission('bhatti',          'can_view')
  const canTrips      = isAdmin || hasPermission('trips',           'can_view')
  const canOutside    = isAdmin || hasPermission('outside_labour',  'can_view')
  const canAssets     = isAdmin || hasPermission('assets',          'can_view')

  const cashBal  = cashAccts.filter(a => a.type === 'cash').reduce((s, a) => s + a.balance, 0)
  const bankBal  = cashAccts.filter(a => a.type === 'bank').reduce((s, a) => s + a.balance, 0)
  const hasCashData = cashAccts.length > 0

  // ── Section toggle row ──────────────────────────────────────────────────────
  function SectionHeader({ id, label, icon }: { id: string; label: string; icon: string }) {
    const isOpen = openSections.has(id)
    return (
      <button onClick={() => toggleSection(id)}
        className="w-full flex items-center gap-2 px-0.5 mb-2 active:opacity-70">
        <span className="text-base">{icon}</span>
        <span className="text-xs font-bold text-gray-500 uppercase tracking-wider flex-1 text-left">{label}</span>
        <svg className={`w-3.5 h-3.5 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
    )
  }

  return (
    <MobileLayout>
      {/* ── HEADER ────────────────────────────────────────────────────────── */}
      <div className="bg-green-800 text-white px-4 pt-5 pb-5">
        {/* Top row */}
        <div className="flex items-start justify-between mb-1">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 bg-white/20 rounded-2xl flex items-center justify-center font-black text-lg flex-shrink-0">🏭</div>
            <div>
              <p className="text-[10px] text-green-300 leading-none">AMA Metal GI Wire</p>
              <p className="text-sm font-black leading-tight">বিজনেস কন্ট্রোল সেন্টার</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={loadDashboard} disabled={loading}
              className="w-8 h-8 bg-white/15 rounded-xl flex items-center justify-center active:bg-white/30 disabled:opacity-40 text-sm">
              {loading ? '⏳' : '↻'}
            </button>
            <button onClick={handleSignOut}
              className="w-8 h-8 bg-white/15 rounded-xl flex items-center justify-center active:bg-white/30">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </button>
          </div>
        </div>

        {/* Greeting */}
        <div className="mt-3 mb-3">
          <p className="text-base font-bold">{greeting(firstName)}</p>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-[11px] text-green-300">{roleBn(profile?.role ?? '')}</span>
            <span className="text-green-500 text-[10px]">·</span>
            <span className="text-[11px] text-green-300">{dhakaDateFull()}</span>
          </div>
          {lastRefreshed && !loading && (
            <p className="text-[10px] text-green-400 mt-0.5">শেষ আপডেট: {lastRefreshed}</p>
          )}
        </div>

        {/* Cash + Bank */}
        {canCashbook && (
          <div className="grid grid-cols-2 gap-2">
            {/* Cash accounts */}
            {cashAccts.filter(a => a.type === 'cash').map(a => (
              <button key={a.name} onClick={() => navigate('/ledger/cashbook')}
                className={`rounded-xl px-3 py-2.5 text-left press ${a.balance < 0 ? 'bg-red-600/40' : 'bg-white/15'}`}>
                <p className="text-[10px] text-green-200 leading-none truncate">{a.name}</p>
                <p className={`text-base font-black mt-0.5 ${a.balance < 0 ? 'text-red-200' : 'text-white'}`}>
                  {loading ? '—' : formatBDT(a.balance)}
                </p>
                {a.balance < 0 && <p className="text-[9px] text-red-300">নগদ ঘাটতি</p>}
              </button>
            ))}
            {/* Bank accounts */}
            {cashAccts.filter(a => a.type === 'bank').map(a => (
              <button key={a.name} onClick={() => navigate('/ledger/cashbook')}
                className={`rounded-xl px-3 py-2.5 text-left press ${a.balance < 0 ? 'bg-red-600/40' : 'bg-white/15'}`}>
                <p className="text-[10px] text-green-200 leading-none truncate">{a.name}</p>
                <p className={`text-base font-black mt-0.5 ${a.balance < 0 ? 'text-red-200' : 'text-white'}`}>
                  {loading ? '—' : formatBDT(a.balance)}
                </p>
                {a.balance < 0 && <p className="text-[9px] text-red-300">ব্যাংক ঘাটতি</p>}
              </button>
            ))}
            {/* Fallback: use dashboard totals if v_cash_position failed */}
            {!hasCashData && !loading && (
              <>
                <button onClick={() => navigate('/ledger/cashbook')}
                  className={`rounded-xl px-3 py-2.5 text-left press ${(dash?.cash_in_hand ?? 0) < 0 ? 'bg-red-600/40' : 'bg-white/15'}`}>
                  <p className="text-[10px] text-green-200 leading-none">হাতে নগদ</p>
                  <p className={`text-base font-black mt-0.5 ${(dash?.cash_in_hand ?? 0) < 0 ? 'text-red-200' : 'text-white'}`}>
                    {formatBDT(dash?.cash_in_hand ?? 0)}
                  </p>
                </button>
                <button onClick={() => navigate('/ledger/cashbook')}
                  className="rounded-xl px-3 py-2.5 text-left press bg-white/15">
                  <p className="text-[10px] text-green-200 leading-none">ব্যাংক</p>
                  <p className="text-base font-black mt-0.5 text-white">{formatBDT(dash?.bank_total ?? 0)}</p>
                </button>
              </>
            )}
            {loading && !hasCashData && (
              <>
                <div className="bg-white/15 rounded-xl px-3 py-2.5"><SkeletonAmt /></div>
                <div className="bg-white/15 rounded-xl px-3 py-2.5"><SkeletonAmt /></div>
              </>
            )}
          </div>
        )}
      </div>

      {/* ── ALERTS ────────────────────────────────────────────────────────── */}
      <div className="px-4 pt-3 space-y-2">

        {/* Error */}
        {loadError && (
          <div className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3 flex items-start gap-3">
            <span className="text-lg flex-shrink-0">⚠️</span>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-red-800">ডেটা লোড ব্যর্থ হয়েছে</p>
              <p className="text-[11px] text-red-500 mt-0.5 break-words">{loadError}</p>
            </div>
            <button onClick={loadDashboard}
              className="flex-shrink-0 bg-red-600 text-white text-xs font-bold px-3 py-1.5 rounded-xl active:bg-red-700">
              পুনরায়
            </button>
          </div>
        )}

        {/* Integrity issues — super_admin */}
        {isSuperAdmin && dash && dash.integrity_issue_count > 0 && (
          <AlertBanner icon="⚠️" title={`${dash.integrity_issue_count}টি ডেটা সমস্যা পাওয়া গেছে`}
            sub="ইন্টিগ্রিটি চেক দেখুন" badge="!" color="bg-red-100 text-red-800 border border-red-200"
            onClick={() => navigate('/admin/integrity')} />
        )}

        {/* Pending approvals — super_admin only */}
        {isSuperAdmin && dash && dash.pending_approval_count > 0 && (
          <AlertBanner icon="🔔" title={`${dash.pending_approval_count}টি এন্ট্রি অনুমোদনের অপেক্ষায়`}
            sub="অনুমোদন কেন্দ্রে যান" badge={dash.pending_approval_count}
            color="bg-amber-100 text-amber-800 border border-amber-200"
            onClick={() => navigate('/admin/approvals')} />
        )}

        {/* Pending rates */}
        {canCashbook && pendingRateCount !== null && pendingRateCount > 0 && (
          <AlertBanner icon="⏳" title={`${pendingRateCount}টি এন্ট্রির রেট বাকি`}
            sub="এখনই নিশ্চিত করুন" badge={pendingRateCount}
            color="bg-orange-100 text-orange-800 border border-orange-200"
            onClick={() => navigate('/stock/pending-rates')} />
        )}

        {/* My tasks */}
        {myTaskCount !== null && myTaskCount > 0 && (
          <AlertBanner icon="✅" title={`${myTaskCount}টি কাজ বাকি আছে`}
            sub="কাজের তালিকা দেখুন" badge={myTaskCount}
            color="bg-blue-100 text-blue-800 border border-blue-200"
            onClick={() => navigate('/tasks')} />
        )}

        {/* Pending orders */}
        {canCustomers && pendingOrderCount !== null && pendingOrderCount > 0 && (
          <AlertBanner icon="📋" title={`${pendingOrderCount}টি অর্ডার সম্পন্ন হয়নি`}
            sub="অর্ডার তালিকা দেখুন" badge={pendingOrderCount}
            color="bg-indigo-100 text-indigo-800 border border-indigo-200"
            onClick={() => navigate('/orders')} />
        )}
      </div>

      {/* ── BODY ──────────────────────────────────────────────────────────── */}
      <div className="px-4 py-4 space-y-5 pb-8">

        {/* ── Financial Overview ────────────────────────────────────────── */}
        {isAdmin && (
          <section>
            <SectionHeader id="finance" label="আর্থিক সারসংক্ষেপ" icon="💰" />
            {openSections.has('finance') && (
              <div className="space-y-2.5">
                {/* Trade position */}
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="grid grid-cols-3 divide-x divide-gray-100">
                    {[
                      { label: 'পাওনা (ক্রেতা)', value: dash?.receivables_total ?? 0, accent: 'text-teal-700', path: '/ledger/customers' },
                      { label: 'দেনা (সরবরাহ)', value: dash?.payables_total ?? 0,    accent: 'text-rose-700', path: '/ledger/suppliers' },
                      { label: 'নেট পজিশন',      value: (dash?.receivables_total ?? 0) - (dash?.payables_total ?? 0), accent: 'text-indigo-700', path: '' },
                    ].map(item => (
                      <button key={item.label} onClick={() => item.path && navigate(item.path)}
                        className={`px-3 py-3 text-center ${item.path ? 'active:bg-gray-50' : ''}`}>
                        <p className="text-[10px] text-gray-400 mb-0.5 leading-tight">{item.label}</p>
                        {loading ? <SkeletonAmtGray /> : (
                          <p className={`text-sm font-bold ${item.accent}`}>{formatBDT(item.value)}</p>
                        )}
                      </button>
                    ))}
                  </div>
                  {/* MTD Profit */}
                  <div className="border-t border-gray-100 px-4 py-2.5 flex items-center justify-between">
                    <p className="text-xs text-gray-400">এই মাসের মুনাফা (MTD)</p>
                    <button onClick={() => navigate('/reports/pl')} className="active:opacity-70">
                      {loading ? <SkeletonAmtGray /> : (
                        <p className={`text-sm font-bold ${(dash?.pl_net_profit_mtd ?? 0) >= 0 ? 'text-green-700' : 'text-red-700'}`}>
                          {formatBDT(dash?.pl_net_profit_mtd ?? 0)}
                        </p>
                      )}
                    </button>
                  </div>
                  {/* Cash + Bank totals row */}
                  {(hasCashData || !loading) && (
                    <div className="border-t border-gray-100 grid grid-cols-2 divide-x divide-gray-100">
                      <button onClick={() => navigate('/ledger/cashbook')} className="px-3 py-2.5 text-center active:bg-gray-50">
                        <p className="text-[10px] text-gray-400 mb-0.5">মোট নগদ</p>
                        <p className={`text-sm font-bold ${cashBal < 0 ? 'text-red-700' : 'text-gray-800'}`}>
                          {loading ? '—' : formatBDT(hasCashData ? cashBal : (dash?.cash_in_hand ?? 0))}
                        </p>
                      </button>
                      <button onClick={() => navigate('/ledger/cashbook')} className="px-3 py-2.5 text-center active:bg-gray-50">
                        <p className="text-[10px] text-gray-400 mb-0.5">মোট ব্যাংক</p>
                        <p className={`text-sm font-bold ${bankBal < 0 ? 'text-red-700' : 'text-gray-800'}`}>
                          {loading ? '—' : formatBDT(hasCashData ? bankBal : (dash?.bank_total ?? 0))}
                        </p>
                      </button>
                    </div>
                  )}
                </div>

                {/* Stock values */}
                {canStock && (
                  <div className="grid grid-cols-2 gap-2">
                    <StatCard label="তারের স্টক মূল্য" onClick={() => navigate('/stock/products')}
                      value={loading ? <SkeletonAmtGray /> : formatBDT(dash?.wire_stock_value ?? 0)}
                      sub={loading ? '' : `${(dash?.total_wire_kg ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} KG`}
                      accent="text-orange-700" />
                    <StatCard label="কাঁচামাল মূল্য" onClick={() => navigate('/stock/materials')}
                      value={loading ? <SkeletonAmtGray /> : formatBDT(dash?.raw_stock_value ?? 0)}
                      accent="text-blue-700" />
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* ── Today's Operations ────────────────────────────────────────── */}
        {(() => {
          const cards = [
            canCashbook && { label: 'আজকের বিক্রয়', value: loading ? <SkeletonAmtGray /> : formatBDT(dash?.today_sales ?? 0), accent: 'text-teal-700', onClick: () => navigate('/ledger/cashbook') },
            canProduction && { label: 'আজকের উৎপাদন', value: loading ? <SkeletonAmtGray /> : `${(dash?.today_production_kg ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} KG`, accent: 'text-indigo-700', onClick: () => navigate('/stock/production') },
            canCashbook && isAdmin && { label: 'আজকের আদায়', value: loading ? <SkeletonAmtGray /> : formatBDT(dash?.today_collections ?? 0), accent: 'text-green-700', onClick: () => navigate('/ledger/cashbook') },
            canCashbook && isAdmin && { label: 'আজকের খরচ', value: loading ? <SkeletonAmtGray /> : formatBDT(dash?.today_expenses ?? 0), accent: 'text-red-700', onClick: () => navigate('/ledger/cashbook') },
            canBhatti && { label: 'ভাটিতে মাল', value: loading ? <SkeletonAmtGray /> : `${(dash?.kg_at_bhatti ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} KG`, accent: 'text-purple-700', onClick: () => navigate('/stock/products') },
            canStock && { label: 'তারের স্টক', value: loading ? <SkeletonAmtGray /> : `${(dash?.total_wire_kg ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} KG`, accent: 'text-orange-700', onClick: () => navigate('/stock/products') },
          ].filter(Boolean) as { label: string; value: React.ReactNode; accent: string; onClick: () => void }[]

          if (cards.length === 0) return null
          return (
            <section>
              <SectionHeader id="ops" label="আজকের অপারেশন" icon="📊" />
              {openSections.has('ops') && (
                <div className="grid grid-cols-2 gap-2.5">
                  {cards.map(c => (
                    <StatCard key={c.label} label={c.label} value={c.value} accent={c.accent} onClick={c.onClick} />
                  ))}
                </div>
              )}
            </section>
          )
        })()}

        {/* ── Quick Actions ─────────────────────────────────────────────── */}
        {(() => {
          const actions = [
            { key: 'entry',     icon: '➕', label: 'এন্ট্রি সেন্টার', path: '/entry',                    cond: true,          bg: 'bg-green-700' },
            { key: 'sales',     icon: '🛍️', label: 'বিক্রয়',          path: '/entry/sales',               cond: canCustomers,  bg: 'bg-teal-700' },
            { key: 'purchase',  icon: '🛒', label: 'ক্রয়',             path: '/entry/purchase',            cond: canSuppliers,  bg: 'bg-red-700' },
            { key: 'collect',   icon: '💵', label: 'ক্রেতা আদায়',     path: '/entry/cashbook?type=customer_collection', cond: canCustomers,  bg: 'bg-emerald-700' },
            { key: 'suppay',    icon: '💸', label: 'সরবরাহ পরিশোধ',   path: '/entry/cashbook?type=purchase_payment',    cond: canSuppliers,  bg: 'bg-orange-700' },
            { key: 'expense',   icon: '📤', label: 'ব্যয়',             path: '/entry/cashbook?type=expense', cond: canCashbook,  bg: 'bg-rose-700' },
            { key: 'prod',      icon: '🏭', label: 'উৎপাদন',           path: '/entry/production',           cond: canProduction, bg: 'bg-indigo-700' },
            { key: 'attend',    icon: '📅', label: 'দৈনিক হাজিরা',    path: '/entry/daily-attendance',     cond: canWorkers,    bg: 'bg-blue-700' },
            { key: 'wagebill',  icon: '📊', label: 'মজুরি বিল',        path: '/payroll/wage-bill',          cond: canWorkers,    bg: 'bg-slate-700' },
            { key: 'trip',      icon: '🚛', label: 'ট্রিপ',             path: '/entry/trip',                 cond: canTrips,      bg: 'bg-amber-700' },
            { key: 'order',     icon: '📋', label: 'নতুন অর্ডার',      path: '/orders/new',                 cond: canCustomers,  bg: 'bg-purple-700' },
            { key: 'tasks',     icon: '✅', label: 'কাজের তালিকা',     path: '/tasks',                      cond: true,          bg: 'bg-sky-700' },
          ].filter(a => a.cond)

          if (actions.length === 0) return null
          return (
            <section>
              <SectionHeader id="actions" label="দ্রুত এক্সেস" icon="⚡" />
              {openSections.has('actions') && (
                <div className="grid grid-cols-3 gap-2">
                  {actions.map(a => (
                    <button key={a.key} onClick={() => navigate(a.path)}
                      className={`${a.bg} rounded-2xl px-2 py-3.5 flex flex-col items-center gap-1.5 shadow-sm active:opacity-85 press`}>
                      <span className="text-2xl leading-none">{a.icon}</span>
                      <span className="text-[11px] font-bold text-white leading-tight text-center">{a.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )
        })()}

        {/* ── Module Navigation Groups ──────────────────────────────────── */}
        {(() => {
          interface NavGroup { id: string; icon: string; label: string; iconBg: string; cond: boolean; rows: { icon: string; label: string; sub: string; path: string; iconBg: string }[] }
          const groups: NavGroup[] = [
            {
              id: 'ledger', icon: '📒', label: 'হিসাব ও লেজার', iconBg: 'bg-green-50', cond: canCashbook || canSuppliers || canCustomers || canLoans,
              rows: [
                canCashbook   && { icon: '📒', label: 'ক্যাশবুক',           sub: 'সকল এন্ট্রি ও ব্যালেন্স',   path: '/ledger/cashbook',    iconBg: 'bg-green-100' },
                canSuppliers  && { icon: '🏪', label: 'সরবরাহকারী লেজার',   sub: 'দেনা ও পরিশোধ',             path: '/ledger/suppliers',   iconBg: 'bg-orange-100' },
                canCustomers  && { icon: '🛒', label: 'ক্রেতা লেজার',        sub: 'পাওনা ও আদায়',              path: '/ledger/customers',   iconBg: 'bg-teal-100' },
                canLoans      && { icon: '💰', label: 'ঋণ ও বিনিয়োগ',       sub: 'ঋণ, কিস্তি ও বিনিয়োগকারী', path: '/finance',            iconBg: 'bg-rose-100' },
              ].filter(Boolean) as NavGroup['rows'],
            },
            {
              id: 'production_stock', icon: '🏭', label: 'উৎপাদন ও স্টক', iconBg: 'bg-indigo-50', cond: canProduction || canStock || canBhatti,
              rows: [
                canProduction && { icon: '🏭', label: 'উৎপাদন লগ',       sub: 'দৈনিক উৎপাদন',          path: '/stock/production',  iconBg: 'bg-indigo-100' },
                canStock      && { icon: '📦', label: 'পণ্য স্টক',        sub: 'GI তার ও পণ্য',          path: '/stock/products',    iconBg: 'bg-orange-100' },
                canStock      && { icon: '🧪', label: 'কাঁচামাল স্টক',   sub: 'জিংক, তার ও প্যাকেজিং', path: '/stock/materials',   iconBg: 'bg-blue-100' },
                canBhatti     && { icon: '🔥', label: 'বাটি (ভাটি) লগ',  sub: 'পাঠানো ও ফেরত',         path: '/ledger/bhatti-owners', iconBg: 'bg-red-100' },
              ].filter(Boolean) as NavGroup['rows'],
            },
            {
              id: 'workers', icon: '👷', label: 'শ্রমিক ও মজুরি', iconBg: 'bg-blue-50', cond: canWorkers || canOutside || canTrips,
              rows: [
                canWorkers  && { icon: '👷', label: 'শ্রমিক তালিকা',    sub: 'লেজার ও ব্যালেন্স',   path: '/ledger/workers',         iconBg: 'bg-blue-100' },
                canWorkers  && { icon: '📊', label: 'মজুরি বিল',        sub: 'সাপ্তাহিক পেরোল',    path: '/payroll/wage-bill',       iconBg: 'bg-slate-100' },
                canOutside  && { icon: '🏗️', label: 'বাইরের শ্রমিক',   sub: 'বিল ও পরিশোধ',        path: '/ledger/outside-labour',  iconBg: 'bg-purple-100' },
                canTrips    && { icon: '🚛', label: 'ট্রিপ ও ড্রাইভার', sub: 'ভাড়া ও পরিশোধ',     path: '/ledger/drivers',         iconBg: 'bg-amber-100' },
              ].filter(Boolean) as NavGroup['rows'],
            },
            {
              id: 'customers_orders', icon: '🛒', label: 'বিক্রয় ও অর্ডার', iconBg: 'bg-teal-50', cond: canCustomers,
              rows: [
                { icon: '📋', label: 'অর্ডার তালিকা', sub: 'বাজার অর্ডার',     path: '/orders',         iconBg: 'bg-teal-100' },
                { icon: '📈', label: 'পেন্ডিং রেট',   sub: 'রেট নিশ্চিত করুন', path: '/stock/pending-rates', iconBg: 'bg-orange-100' },
              ] as NavGroup['rows'],
            },
            {
              id: 'reports', icon: '📊', label: 'রিপোর্ট ও মিটিং', iconBg: 'bg-purple-50', cond: canReports || isAdmin,
              rows: [
                canReports && { icon: '📊', label: 'P&L রিপোর্ট',       sub: 'লাভ-ক্ষতি',          path: '/reports/pl',              iconBg: 'bg-purple-100' },
                canReports && { icon: '🏭', label: 'উৎপাদন রিপোর্ট',   sub: 'মাসিক উৎপাদন',      path: '/reports/production',       iconBg: 'bg-indigo-100' },
                canReports && { icon: '👷', label: 'পেরোল রিপোর্ট',    sub: 'মজুরি সারসংক্ষেপ',   path: '/reports/payroll',          iconBg: 'bg-blue-100' },
                isAdmin    && { icon: '📅', label: 'মাসিক মিটিং রিপোর্ট', sub: 'ব্যবস্থাপনা সভা', path: '/reports/monthly-meeting',  iconBg: 'bg-green-100' },
                canCashbook && { icon: '📒', label: 'ক্যাশবুক রিপোর্ট', sub: 'বিস্তারিত প্রিন্ট', path: '/ledger/cashbook-report',   iconBg: 'bg-gray-100' },
                canAssets  && { icon: '🏗️', label: 'সম্পদ রেজিস্টার',  sub: 'মেশিন ও সম্পদ',      path: '/reports/assets',           iconBg: 'bg-amber-100' },
              ].filter(Boolean) as NavGroup['rows'],
            },
            {
              id: 'admin', icon: '⚙️', label: 'সিস্টেম ব্যবস্থাপনা', iconBg: 'bg-gray-50', cond: isSuperAdmin,
              rows: [
                { icon: '🗂', label: 'মাস্টার ডেটা',         sub: 'পণ্য, পার্টি, অ্যাকাউন্ট',      path: '/admin/master',       iconBg: 'bg-gray-100' },
                { icon: '📋', label: 'এন্ট্রি ব্যবস্থাপনা', sub: 'সম্পাদনা, মুছুন, রেট',           path: '/admin/transactions', iconBg: 'bg-gray-100' },
                isSuperAdmin && { icon: '👥', label: 'ব্যবহারকারী',      sub: 'অনুমোদন ও অনুমতি',               path: '/admin/users',        iconBg: 'bg-gray-100' },
                isSuperAdmin && { icon: '🔍', label: 'ইন্টিগ্রিটি চেক', sub: 'ডেটা যাচাই',                     path: '/admin/integrity',    iconBg: 'bg-gray-100' },
                isSuperAdmin && { icon: '📜', label: 'অডিট লগ',          sub: 'সকল পরিবর্তনের ইতিহাস',          path: '/admin/audit-log',    iconBg: 'bg-gray-100' },
                isSuperAdmin && { icon: '📥', label: 'ব্যাকআপ',          sub: 'ডেটা ডাউনলোড ও এক্সপোর্ট',    path: '/admin/backup',       iconBg: 'bg-gray-100' },
                isSuperAdmin && { icon: '📅', label: 'বই বন্ধ তারিখ',   sub: 'বুকস ক্লোজড ব্যবস্থাপনা',       path: '/admin/books-closed', iconBg: 'bg-gray-100' },
              ].filter(Boolean) as NavGroup['rows'],
            },
          ]

          return groups
            .filter(g => g.cond && g.rows.length > 0)
            .map(g => (
              <section key={g.id}>
                <SectionHeader id={g.id} label={g.label} icon={g.icon} />
                {openSections.has(g.id) && (
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden divide-y divide-gray-50">
                    {g.rows.map(r => (
                      <NavRow key={r.path} icon={r.icon} label={r.label} sub={r.sub} iconBg={r.iconBg} onClick={() => navigate(r.path)} />
                    ))}
                  </div>
                )}
              </section>
            ))
        })()}

        {/* Help (super_admin) */}
        {isSuperAdmin && (
          <button onClick={() => navigate('/help')}
            className="w-full bg-indigo-50 rounded-2xl px-4 py-3.5 flex items-center gap-3 press border border-indigo-100">
            <span className="text-2xl">📖</span>
            <div className="flex-1 text-left">
              <p className="text-sm font-semibold text-indigo-800">ব্যবহার নির্দেশিকা</p>
              <p className="text-xs text-indigo-500">সব ফিচারের ধাপে ধাপে গাইড</p>
            </div>
            <ChevronRight />
          </button>
        )}

        {/* Footer */}
        <div className="flex items-center justify-center pt-2 pb-2">
          <span className="text-[10px] text-gray-300">
            {roleBn(profile?.role ?? '')} · AMA Metal GI Wire Factory
            {lastRefreshed && ` · ${lastRefreshed}`}
          </span>
        </div>
      </div>
    </MobileLayout>
  )
}
