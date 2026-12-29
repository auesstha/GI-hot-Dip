import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'

interface Config {
  config_key: string
  config_value: string
  description: string
}

const CONFIG_META: Record<string, { label: string; type: 'number' | 'select'; options?: string[] }> = {
  monthly_rent:                 { label: 'মাসিক কারখানা ভাড়া (৳)', type: 'number' },
  rent_allocation_method:       { label: 'ভাড়া বরাদ্দ পদ্ধতি', type: 'select', options: ['production_kg', 'manual'] },
  electricity_allocation_method:{ label: 'বিদ্যুৎ বরাদ্দ পদ্ধতি', type: 'select', options: ['production_kg', 'manual'] },
  stale_rate_days_warning:      { label: 'পুরোনো দর সতর্কতা (দিন)', type: 'number' },
  stale_rate_days_critical:     { label: 'পুরোনো দর জরুরি সতর্কতা (দিন)', type: 'number' },
  zinc_variance_pct_warning:    { label: 'জিংক ভ্যারিয়েন্স সতর্কতা (%)', type: 'number' },
  aluminium_cycle_rule:         { label: 'এলুমিনিয়াম চক্র নিয়ম', type: 'select', options: ['purchase_to_purchase'] },
}

const METHOD_LABELS: Record<string, string> = {
  production_kg: 'উৎপাদন অনুপাতে',
  manual: 'ম্যানুয়াল',
  purchase_to_purchase: 'ক্রয়-থেকে-ক্রয়',
}

export default function CostSettings() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [configs, setConfigs] = useState<Config[]>([])
  const [editing, setEditing] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    supabase.from('costing_overhead_config')
      .select('config_key, config_value, description')
      .order('config_key')
      .then(({ data }) => {
        setConfigs(data ?? [])
        const init: Record<string, string> = {}
        ;(data ?? []).forEach((c: Config) => { init[c.config_key] = c.config_value })
        setEditing(init)
      })
  }, [])

  const handleSave = async () => {
    if (!isSuperAdmin) return
    setSaving(true)
    setSaved(false)
    try {
      for (const [key, value] of Object.entries(editing)) {
        await supabase.from('costing_overhead_config')
          .update({ config_value: value, updated_by: profile?.id, updated_at: new Date().toISOString() })
          .eq('config_key', key)
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } finally {
      setSaving(false)
    }
  }

  const changed = Object.entries(editing).some(([k, v]) => {
    const original = configs.find(c => c.config_key === k)?.config_value
    return original !== v
  })

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gray-900 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="text-gray-300 active:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold">খরচ সেটিংস</h1>
            <p className="text-gray-400 text-xs">উৎপাদন খরচ কনফিগারেশন</p>
          </div>
          {isSuperAdmin && changed && (
            <button
              onClick={handleSave}
              disabled={saving}
              className={`px-4 py-1.5 rounded-xl text-sm font-medium transition-colors ${
                saved ? 'bg-green-600' : 'bg-indigo-600 active:bg-indigo-700'
              } disabled:opacity-50`}
            >
              {saving ? '…' : saved ? '✓ সংরক্ষিত' : 'সংরক্ষণ'}
            </button>
          )}
        </div>
      </div>

      <div className="px-4 py-4 space-y-4">
        {!isSuperAdmin && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-amber-800 text-sm">
            ⚠ শুধুমাত্র Super Admin এই সেটিংস পরিবর্তন করতে পারবেন।
          </div>
        )}

        {/* Factory overhead */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-4">🏭 কারখানা ওভারহেড</h2>
          <div className="space-y-4">
            {(['monthly_rent', 'rent_allocation_method', 'electricity_allocation_method'] as const).map(key => {
              const meta = CONFIG_META[key]
              if (!meta) return null
              const value = editing[key] ?? ''

              return (
                <div key={key}>
                  <label className="text-xs font-medium text-gray-600 block mb-1">{meta.label}</label>
                  {meta.type === 'number' ? (
                    <input
                      type="number"
                      value={value}
                      onChange={e => setEditing(prev => ({ ...prev, [key]: e.target.value }))}
                      disabled={!isSuperAdmin}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:opacity-60"
                    />
                  ) : (
                    <select
                      value={value}
                      onChange={e => setEditing(prev => ({ ...prev, [key]: e.target.value }))}
                      disabled={!isSuperAdmin}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:opacity-60"
                    >
                      {meta.options?.map(opt => (
                        <option key={opt} value={opt}>{METHOD_LABELS[opt] ?? opt}</option>
                      ))}
                    </select>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Rate freshness */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-4">⏱ ক্রয়দর সতর্কতা</h2>
          <div className="space-y-4">
            {(['stale_rate_days_warning', 'stale_rate_days_critical'] as const).map(key => {
              const meta = CONFIG_META[key]
              if (!meta) return null
              return (
                <div key={key}>
                  <label className="text-xs font-medium text-gray-600 block mb-1">{meta.label}</label>
                  <input
                    type="number"
                    value={editing[key] ?? ''}
                    onChange={e => setEditing(prev => ({ ...prev, [key]: e.target.value }))}
                    disabled={!isSuperAdmin}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:opacity-60"
                  />
                </div>
              )
            })}
          </div>
        </div>

        {/* Material standards */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-4">⚗️ উপকরণ মান সেটিংস</h2>
          <div className="space-y-4">
            {(['zinc_variance_pct_warning', 'aluminium_cycle_rule'] as const).map(key => {
              const meta = CONFIG_META[key]
              if (!meta) return null
              const value = editing[key] ?? ''
              return (
                <div key={key}>
                  <label className="text-xs font-medium text-gray-600 block mb-1">{meta.label}</label>
                  {meta.type === 'number' ? (
                    <input
                      type="number"
                      value={value}
                      onChange={e => setEditing(prev => ({ ...prev, [key]: e.target.value }))}
                      disabled={!isSuperAdmin}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:opacity-60"
                    />
                  ) : (
                    <select
                      value={value}
                      onChange={e => setEditing(prev => ({ ...prev, [key]: e.target.value }))}
                      disabled={!isSuperAdmin}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:opacity-60"
                    >
                      {meta.options?.map(opt => (
                        <option key={opt} value={opt}>{METHOD_LABELS[opt] ?? opt}</option>
                      ))}
                    </select>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Zinc standards link */}
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4">
          <h2 className="text-sm font-bold text-indigo-900 mb-2">📋 সাইজ-ভিত্তিক জিংক মান</h2>
          <p className="text-xs text-indigo-700 mb-3">
            প্রতিটি তারের সাইজে অনুমোদিত জিংক স্ট্যান্ডার্ড নির্ধারণ করতে Consumption Standards ব্যবহার করুন।
          </p>
          <button
            onClick={() => navigate('/admin/consumption-standards')}
            className="w-full bg-indigo-700 text-white text-sm py-2.5 rounded-xl font-medium active:bg-indigo-800"
          >
            Consumption Standards → খুলুন
          </button>
        </div>

        {/* Info */}
        <div className="bg-gray-50 rounded-2xl p-4 text-xs text-gray-500">
          <p className="font-medium text-gray-700 mb-2">📌 গুরুত্বপূর্ণ নোট:</p>
          <ul className="space-y-1">
            <li>• মাসিক ভাড়া ডিফল্ট: ৳30,000</li>
            <li>• ভাড়া বরাদ্দ: উৎপাদন অনুপাতে (মাসিক ভাড়া ÷ 4.33 = সাপ্তাহিক অনুমান)</li>
            <li>• বিদ্যুৎ: utilities_rent ক্যাটাগরির খরচ থেকে নেওয়া হয়</li>
            <li>• পরিবর্তন পরবর্তী হিসাব থেকে কার্যকর হবে</li>
          </ul>
        </div>
      </div>
    </MobileLayout>
  )
}
