import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { formatBDT } from '../../utils/formatBDT'
import { ENTRY_TYPES, ENTRY_CATEGORIES, type EntryCategory, type EntryType } from './entryTypes'

export default function EntrySelector() {
  const navigate = useNavigate()
  const [cashBalance, setCashBalance] = useState<number | null>(null)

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

  function handleSelect(key: EntryType) {
    navigate(`/entry/cashbook?type=${key}`)
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate('/dashboard')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">এন্ট্রি নির্বাচন</h1>
        {cashBalance !== null && (
          <span className="bg-white/20 text-white text-xs font-semibold px-3 py-1 rounded-full">
            হাতে নগদ: {formatBDT(cashBalance)}
          </span>
        )}
      </div>

      <div className="px-4 py-4 space-y-5">
        {ENTRY_CATEGORIES.map(cat => {
          const types = ENTRY_TYPES.filter(t => t.category === cat.key as EntryCategory)
          return (
            <div key={cat.key}>
              <div className="flex items-center gap-2 mb-2">
                <span className={`w-6 h-6 rounded-full ${cat.badgeColor} text-white text-sm flex items-center justify-center font-bold`}>
                  {cat.icon}
                </span>
                <p className={`text-sm font-semibold ${cat.textColor}`}>{cat.label}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {types.map(t => (
                  <button
                    key={t.key}
                    onClick={() => handleSelect(t.key)}
                    className={`border-2 ${cat.color} rounded-2xl px-3 py-3 text-left active:opacity-70`}
                  >
                    <span className={`text-sm font-medium ${cat.textColor}`}>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
