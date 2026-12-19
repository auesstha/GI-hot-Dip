/**
 * GlobalSearch — permission-aware universal search overlay
 *
 * Searches in parallel:
 *   • transactions  (txn_no, description)
 *   • parties       (name) — filtered by user's visible types
 *   • products      (name, code)
 *
 * Super-admin identity is never exposed through search results.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../supabase'
import { useAuth } from '../contexts/AuthContext'

interface SearchResult {
  id: string
  group: 'লেনদেন' | 'পার্টি' | 'পণ্য'
  title: string
  subtitle: string
  path: string
  icon: string
}

interface Props {
  open: boolean
  onClose: () => void
}

export default function GlobalSearch({ open, onClose }: Props) {
  const { profile, hasAnyPermission } = useAuth()
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  // Focus input when opened
  useEffect(() => {
    if (open) {
      setQuery('')
      setResults([])
      setTimeout(() => inputRef.current?.focus(), 100)
    }
  }, [open])

  const search = useCallback(async (q: string) => {
    if (!q.trim() || q.trim().length < 2) { setResults([]); return }
    setLoading(true)

    const term = q.trim()
    const newResults: SearchResult[] = []

    await Promise.allSettled([
      // ── Transactions ───────────────────────────────────────────────
      (async () => {
        if (!hasAnyPermission('cashbook')) return
        const { data } = await supabase
          .from('transactions')
          .select('id, txn_no, entry_type, description, entry_date, parties(name)')
          .eq('is_deleted', false)
          .or(`txn_no.ilike.%${term}%,description.ilike.%${term}%`)
          .order('entry_date', { ascending: false })
          .limit(5)

        for (const row of (data ?? [])) {
          const r = row as Record<string, unknown>
          const party = r.parties as { name: string } | null
          newResults.push({
            id: `txn_${r.id}`,
            group: 'লেনদেন',
            title: String(r.txn_no ?? ''),
            subtitle: [party?.name, r.entry_date, r.description].filter(Boolean).join(' · '),
            path: `/ledger/cashbook`,
            icon: '💵',
          })
        }
      })(),

      // ── Parties ────────────────────────────────────────────────────
      (async () => {
        const { data } = await supabase
          .from('parties')
          .select('id, name, type')
          .ilike('name', `%${term}%`)
          .eq('status', 'active')
          .limit(6)

        for (const row of (data ?? [])) {
          const r = row as { id: string; name: string; type: string }
          let path = '/ledger/suppliers'
          let icon = '🏪'
          if (r.type === 'customer')       { path = '/ledger/customers'; icon = '🛒' }
          else if (r.type === 'worker')    { path = '/ledger/workers';   icon = '👷' }
          else if (r.type === 'driver')    { path = '/ledger/drivers';   icon = '🚚' }
          else if (r.type === 'outside_labour') { path = '/ledger/outside-labour'; icon = '🔧' }
          else if (r.type === 'bhatti_owner') { path = '/ledger/bhatti-owners'; icon = '🔥' }

          // Check if user has permission to view this party type
          const moduleMap: Record<string, string> = {
            customer: 'customers', supplier: 'suppliers',
            worker: 'workers_payroll', driver: 'trips',
            outside_labour: 'outside_labour', bhatti_owner: 'bhatti',
          }
          const mod = moduleMap[r.type]
          if (mod && !isAdmin && !hasAnyPermission(mod)) continue

          newResults.push({
            id: `party_${r.id}`,
            group: 'পার্টি',
            title: r.name,
            subtitle: r.type,
            path: `${path}/${r.id}`,
            icon,
          })
        }
      })(),

      // ── Products ───────────────────────────────────────────────────
      (async () => {
        if (!hasAnyPermission('stock') && !isAdmin) return
        const { data } = await supabase
          .from('products')
          .select('id, code, name, type')
          .or(`name.ilike.%${term}%,code.ilike.%${term}%`)
          .eq('status', 'active')
          .limit(4)

        for (const row of (data ?? [])) {
          const r = row as { id: string; code: string; name: string; type: string }
          newResults.push({
            id: `prod_${r.id}`,
            group: 'পণ্য',
            title: r.name,
            subtitle: `${r.code} · ${r.type}`,
            path: '/stock/products',
            icon: '📦',
          })
        }
      })(),
    ])

    setResults(newResults)
    setLoading(false)
  }, [hasAnyPermission, isAdmin])

  // Debounce search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => search(query), 300)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [query, search])

  function handleSelect(result: SearchResult) {
    onClose()
    navigate(result.path)
  }

  if (!open) return null

  // Group results
  const groups = Array.from(new Set(results.map(r => r.group)))

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/50 z-[70]" onClick={onClose} />

      {/* Panel */}
      <div className="fixed top-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-[75] bg-white dark:bg-gray-900 shadow-2xl flex flex-col"
        style={{ maxHeight: '90vh' }}>

        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-200 dark:border-gray-700">
          <svg className="w-5 h-5 text-gray-400 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 15.803a7.5 7.5 0 0010.607 0z" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="লেনদেন, পার্টি, পণ্য খুঁজুন…"
            className="flex-1 text-sm bg-transparent outline-none text-gray-800 dark:text-white placeholder-gray-400"
          />
          {loading && (
            <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin flex-shrink-0" />
          )}
          <button
            onClick={onClose}
            className="text-xs text-gray-500 dark:text-gray-400 font-medium flex-shrink-0"
          >
            বাতিল
          </button>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto">
          {!query.trim() && (
            <div className="text-center py-10 text-gray-400 dark:text-gray-500">
              <svg className="w-10 h-10 mx-auto mb-3 opacity-30" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 15.803a7.5 7.5 0 0010.607 0z" />
              </svg>
              <p className="text-sm">টিএক্সএন নম্বর, পার্টির নাম বা পণ্য লিখুন</p>
            </div>
          )}

          {query.trim().length === 1 && (
            <p className="text-center text-xs text-gray-400 py-4">আরও অক্ষর লিখুন…</p>
          )}

          {query.trim().length >= 2 && !loading && results.length === 0 && (
            <div className="text-center py-10">
              <p className="text-2xl mb-2">🔍</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">"{query}" এর জন্য কিছু পাওয়া যায়নি</p>
            </div>
          )}

          {groups.map(group => (
            <div key={group}>
              <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800">
                <p className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{group}</p>
              </div>
              {results.filter(r => r.group === group).map(result => (
                <button
                  key={result.id}
                  onClick={() => handleSelect(result)}
                  className="w-full flex items-center gap-3 px-4 py-3.5 border-b border-gray-100 dark:border-gray-700 text-left active:bg-gray-50 dark:active:bg-gray-800 press"
                >
                  <span className="text-xl w-8 text-center flex-shrink-0">{result.icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800 dark:text-white truncate">{result.title}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">{result.subtitle}</p>
                  </div>
                  <svg className="w-4 h-4 text-gray-300 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                  </svg>
                </button>
              ))}
            </div>
          ))}
          <div className="h-4" />
        </div>
      </div>
    </>
  )
}
