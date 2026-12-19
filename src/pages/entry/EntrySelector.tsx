import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'
import { ENTRY_TYPES, ENTRY_CATEGORIES, type EntryCategory, type EntryType } from './entryTypes'

// Map entry type keys → permission module required (can_create)
const ENTRY_MODULE: Partial<Record<EntryType, string>> = {
  sale:                     'customers',
  customer_collection:      'customers',
  customer_advance:         'customers',
  sales_discount:           'customers',
  sales_return:             'customers',
  purchase:                 'suppliers',
  purchase_payment:         'suppliers',
  supplier_advance:         'suppliers',
  purchase_discount:        'suppliers',
  wage_payment:             'workers_payroll',
  worker_advance:           'workers_payroll',
  worker_bonus:             'workers_payroll',
  worker_donation:          'workers_payroll',
  worker_advance_adjustment:'workers_payroll',
  outside_labour_payment:   'outside_labour',
  outside_labour_advance:   'outside_labour',
  expense:                  'cashbook',
  maintenance_expense:      'cashbook',
  other_expense:            'cashbook',
  other_payment:            'cashbook',
  other_receipt:            'cashbook',
  other_income:             'cashbook',
  opening_balance:          'cashbook',
  loan_received:            'loans',
  loan_installment:         'loans',
  material_issue:           'stock',
  job_work_payment:         'cashbook',
  job_work_issue:           'production',
  job_work_return:          'production',
}

export default function EntrySelector() {
  const navigate = useNavigate()
  const { profile, hasPermission } = useAuth()
  const [cashBalance, setCashBalance] = useState<number | null>(null)

  const isSuperOrAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  useEffect(() => {
    supabase
      .from('v_cash_position')
      .select('balance')
      .ilike('name', '%cash%')
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setCashBalance((data as { balance: number }).balance ?? null)
      })
  }, [])

  function canUseEntry(key: EntryType): boolean {
    if (isSuperOrAdmin) return true
    const mod = ENTRY_MODULE[key] ?? 'cashbook'
    return hasPermission(mod, 'can_create')
  }

  function handleSelect(key: EntryType) {
    navigate(`/entry/cashbook?type=${key}`)
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-gradient-to-r from-green-700 to-green-600 text-white px-4 pt-5 pb-5 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button
            onClick={() => navigate('/dashboard')}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors flex-shrink-0"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-lg font-bold flex-1">এন্ট্রি নির্বাচন</h1>
        </div>
        {/* Cash balance chip */}
        {cashBalance !== null && (
          <div className={`rounded-2xl px-4 py-2.5 flex items-center justify-between ${cashBalance < 0 ? 'bg-red-500/30' : 'bg-white/15'}`}>
            <div>
              <span className="text-xs text-green-100">হাতে নগদ</span>
              {cashBalance < 0 && <p className="text-[10px] text-red-300">নগদ ঘাটতি</p>}
            </div>
            <span className={`text-sm font-bold ${cashBalance < 0 ? 'text-red-300' : ''}`}>{formatBDT(cashBalance)}</span>
          </div>
        )}
      </div>

      <div className="px-4 py-4 space-y-5 pb-8">

        {/* ── Smart Sales — unified single + multi product sales ── */}
        {(isSuperOrAdmin || hasPermission('customers', 'can_create')) && (
          <div>
            <div className="flex items-center gap-2.5 mb-2.5">
              <div className="w-7 h-7 rounded-xl bg-green-700 flex items-center justify-center text-white font-bold flex-shrink-0 text-base">🛍️</div>
              <p className="text-sm font-bold text-green-700">পণ্য বিক্রয়</p>
            </div>
            <button
              onClick={() => navigate('/entry/sales')}
              className="w-full bg-green-700 rounded-2xl px-4 py-4 text-left shadow-md active:bg-green-800"
            >
              <p className="text-base font-black text-white">পণ্য বিক্রয় — Smart Sales</p>
              <p className="text-xs text-green-200 mt-1">একক বা একাধিক পণ্য · বান্ডেল/KG · লাইভ স্টক · সরাসরি বা অর্ডার থেকে</p>
            </button>
          </div>
        )}

        {/* ── Other entry types (excluding 'sale' — handled above) ── */}
        {ENTRY_CATEGORIES.map(cat => {
          // 'sale' is now unified in SmartSalesForm — exclude from this grid
          const types = ENTRY_TYPES.filter(t =>
            t.category === cat.key as EntryCategory &&
            t.key !== 'sale' &&
            t.key !== 'purchase' &&
            canUseEntry(t.key)
          )
          if (types.length === 0) return null
          return (
            <div key={cat.key}>
              <div className="flex items-center gap-2.5 mb-2.5">
                <div className={`w-7 h-7 rounded-xl ${cat.badgeColor} flex items-center justify-center text-white text-sm font-bold flex-shrink-0`}>
                  {cat.icon}
                </div>
                <p className={`text-sm font-bold ${cat.textColor}`}>{cat.label}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {types.map(t => (
                  <button
                    key={t.key}
                    onClick={() => handleSelect(t.key)}
                    className="bg-white border border-gray-100 rounded-2xl px-3 py-3.5 text-left shadow-sm press"
                  >
                    <span className={`text-sm font-semibold ${cat.textColor}`}>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )
        })}

        {/* Smart Purchase — unified single + multi product purchase */}
        {(isSuperOrAdmin || hasPermission('suppliers', 'can_create')) && (
          <div>
            <div className="flex items-center gap-2.5 mb-2.5">
              <div className="w-7 h-7 rounded-xl bg-red-700 flex items-center justify-center text-white font-bold flex-shrink-0 text-base">🛒</div>
              <p className="text-sm font-bold text-red-700">পণ্য ক্রয়</p>
            </div>
            <button
              onClick={() => navigate('/entry/purchase')}
              className="w-full bg-red-700 rounded-2xl px-4 py-4 text-left shadow-md active:bg-red-800"
            >
              <p className="text-base font-black text-white">পণ্য ক্রয় — Smart Purchase</p>
              <p className="text-xs text-red-200 mt-1">একক বা একাধিক পণ্য · বান্ডেল/KG · সরবরাহকারী লেজার · অগ্রিম সমন্বয়</p>
            </button>
          </div>
        )}

        {/* Market Orders — customers permission */}
        {(isSuperOrAdmin || hasPermission('customers', 'can_create')) && (
          <div>
            <div className="flex items-center gap-2.5 mb-2.5">
              <div className="w-7 h-7 rounded-xl bg-indigo-600 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">📋</div>
              <p className="text-sm font-bold text-indigo-700">মার্কেট অর্ডার</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'নতুন অর্ডার', path: '/orders/new' },
                { label: 'অর্ডার তালিকা', path: '/orders' },
              ].map(item => (
                <button
                  key={item.path}
                  onClick={() => navigate(item.path)}
                  className="bg-indigo-50 border border-indigo-100 rounded-2xl px-3 py-3.5 text-left shadow-sm press"
                >
                  <span className="text-sm font-semibold text-indigo-700">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Other / production — production & workers_payroll permissions */}
        {(() => {
          const otherItems = [
            { label: 'উৎপাদন',          path: '/entry/production',         module: 'production' },
            { label: 'দৈনিক হাজিরা',    path: '/entry/daily-attendance',   module: 'workers_payroll' },
            { label: 'মজুরি বিল',        path: '/payroll/wage-bill',        module: 'workers_payroll' },
            { label: 'বাইরের শ্রমিক',   path: '/entry/outside-labour',     module: 'outside_labour' },
            { label: 'ট্রিপ রেজিস্টার', path: '/entry/trip',               module: 'trips' },
            { label: 'বাটি পাঠানো/আনা', path: '/entry/bhatti',             module: 'bhatti' },
            { label: 'ফিজিক্যাল স্টক গণনা', path: '/entry/physical-count', module: 'stock' },
          ].filter(item => isSuperOrAdmin || hasPermission(item.module, 'can_create'))

          if (otherItems.length === 0) return null
          return (
            <div>
              <div className="flex items-center gap-2.5 mb-2.5">
                <div className="w-7 h-7 rounded-xl bg-slate-600 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">🏭</div>
                <p className="text-sm font-bold text-slate-700">অন্যান্য</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {otherItems.map(item => (
                  <button
                    key={item.path}
                    onClick={() => navigate(item.path)}
                    className="bg-white border border-slate-100 rounded-2xl px-3 py-3.5 text-left shadow-sm press"
                  >
                    <span className="text-sm font-semibold text-slate-700">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )
        })()}
      </div>
    </div>
  )
}
