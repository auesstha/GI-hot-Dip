import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../../supabase'
import { PERMISSION_MODULES } from '../../data/permissionKeys'

interface Props {
  userId: string
  userName: string
  onClose: () => void
  onSaved: () => void
}

interface Template {
  name: string
  label_bn: string
  keys: string[]
}

export default function GrantEditor({ userId, userName, onClose, onSaved }: Props) {
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [templates, setTemplates] = useState<Template[]>([])
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmTemplate, setConfirmTemplate] = useState<Template | null>(null)

  // Lock body scroll
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  // Fetch current grants and templates
  useEffect(() => {
    async function load() {
      setLoading(true)
      setError(null)
      try {
        // Try RPC first; fall back to direct table query if RPC not yet deployed
        let grantKeys: string[] = []
        const grantsRpc = await supabase.rpc('get_grants_for_user', { p_user_id: userId })
        if (!grantsRpc.error) {
          grantKeys = (grantsRpc.data as { permission_key: string }[]).map(r => r.permission_key)
        } else {
          const { data: directData } = await supabase
            .from('permission_grants')
            .select('permission_key')
            .eq('user_id', userId)
          grantKeys = (directData ?? []).map((r: { permission_key: string }) => r.permission_key)
        }

        // Load templates (empty array if table not yet created)
        const templatesRes = await supabase.from('permission_templates').select('name, label_bn, keys')
        const keys = new Set<string>(grantKeys)
        setSelectedKeys(keys)
        setTemplates((templatesRes.data as Template[]) ?? [])
      } catch (err) {
        const msg = err instanceof Error ? err.message
          : (typeof err === 'object' && err !== null && 'message' in err)
            ? String((err as { message: unknown }).message)
            : JSON.stringify(err)
        setError('লোড করতে সমস্যা হয়েছে: ' + msg)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [userId])

  function toggleKey(key: string) {
    setSelectedKeys(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function clearAll() {
    setSelectedKeys(new Set())
  }

  function applyTemplate(template: Template) {
    setSelectedKeys(new Set(template.keys))
    setConfirmTemplate(null)
  }

  function toggleModule(moduleKey: string) {
    setExpandedModules(prev => {
      const next = new Set(prev)
      if (next.has(moduleKey)) next.delete(moduleKey)
      else next.add(moduleKey)
      return next
    })
  }

  async function handleSave() {
    setSaving(true)
    setError(null)
    try {
      const keysArray = Array.from(selectedKeys)
      // Try RPC first; fall back to manual upsert if RPC not yet deployed
      const rpcRes = await supabase.rpc('set_user_grants', {
        p_user_id: userId,
        p_keys: keysArray,
      })
      if (rpcRes.error) {
        // Fallback: delete + insert directly (requires pg_delete_superadmin + pg_insert_superadmin policies)
        await supabase.from('permission_grants').delete().eq('user_id', userId)
        if (keysArray.length > 0) {
          await supabase.from('permission_grants').insert(
            keysArray.map(k => ({ user_id: userId, permission_key: k }))
          )
        }
      }
      onSaved()
    } catch (err) {
      const msg = err instanceof Error ? err.message
        : (typeof err === 'object' && err !== null && 'message' in err)
          ? String((err as { message: unknown }).message)
          : JSON.stringify(err)
      setError('সংরক্ষণ করতে সমস্যা হয়েছে: ' + msg)
    } finally {
      setSaving(false)
    }
  }

  // Filter modules/permissions by search
  const filteredModules = useMemo(() => {
    if (!search.trim()) return PERMISSION_MODULES
    const q = search.toLowerCase()
    return PERMISSION_MODULES
      .map(mod => ({
        ...mod,
        permissions: mod.permissions.filter(p =>
          p.labelBn.toLowerCase().includes(q) || p.key.toLowerCase().includes(q)
        ),
      }))
      .filter(mod => mod.permissions.length > 0 || mod.labelBn.toLowerCase().includes(q))
  }, [search])

  const GROUP_ORDER = ['দেখা', 'এন্ট্রি', 'সম্পাদনা', 'আর্থিক', 'অনুমোদন', 'রিপোর্ট'] as const

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/60 z-60" onClick={onClose} />

      {/* Sheet */}
      <div className="fixed inset-0 z-60 flex flex-col bg-white overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 bg-blue-700 flex-shrink-0">
          <button onClick={onClose} className="text-white/80 hover:text-white p-1 -ml-1">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-bold text-white leading-tight">গ্র্যানুলার অনুমতি</h2>
            <p className="text-xs text-blue-200 truncate">{userName}</p>
          </div>
          <span className="text-xs text-blue-200 flex-shrink-0">{selectedKeys.size} টি</span>
        </div>

        {/* Search + Clear */}
        <div className="px-4 py-3 border-b border-gray-100 flex gap-2 flex-shrink-0">
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="অনুমতি খুঁজুন..."
            className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
          />
          <button
            onClick={clearAll}
            className="text-xs text-red-600 font-semibold border border-red-200 rounded-xl px-3 py-2 active:bg-red-50 flex-shrink-0"
          >
            সব বন্ধ
          </button>
        </div>

        {/* Templates */}
        {templates.length > 0 && (
          <div className="px-4 py-2 border-b border-gray-100 flex-shrink-0">
            <p className="text-xs text-gray-500 mb-2">টেমপ্লেট প্রয়োগ করুন:</p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {templates.map(t => (
                <button
                  key={t.name}
                  onClick={() => setConfirmTemplate(t)}
                  className="flex-shrink-0 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded-full px-3 py-1.5 active:bg-blue-100"
                >
                  {t.label_bn}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <div className="w-7 h-7 border-3 border-blue-700 border-t-transparent rounded-full animate-spin" />
              <span className="ml-3 text-sm text-gray-500">লোড হচ্ছে...</span>
            </div>
          ) : error ? (
            <div className="p-4 m-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">{error}</div>
          ) : (
            <div className="divide-y divide-gray-100">
              {filteredModules.map(mod => {
                const modPerms = mod.permissions
                const checkedCount = modPerms.filter(p => selectedKeys.has(p.key)).length
                const isExpanded = expandedModules.has(mod.key) || !!search.trim()

                // Group permissions
                const groups = GROUP_ORDER
                  .map(g => ({ group: g, perms: modPerms.filter(p => p.group === g) }))
                  .filter(g => g.perms.length > 0)

                return (
                  <div key={mod.key}>
                    {/* Module header */}
                    <button
                      onClick={() => toggleModule(mod.key)}
                      className="w-full flex items-center gap-3 px-4 py-3 active:bg-gray-50"
                    >
                      <span className="flex-1 text-sm font-semibold text-gray-800 text-left">{mod.labelBn}</span>
                      <span className="text-xs text-blue-700 font-medium bg-blue-50 px-2 py-0.5 rounded-full">
                        {toBengaliDigits(checkedCount)}/{toBengaliDigits(modPerms.length)} অনুমতি
                      </span>
                      <svg
                        className={`w-4 h-4 text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        fill="none" stroke="currentColor" viewBox="0 0 24 24"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>

                    {/* Expanded permissions */}
                    {isExpanded && (
                      <div className="bg-gray-50 pb-2">
                        {groups.map(({ group, perms }) => (
                          <div key={group} className="px-4 pt-2">
                            <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">{group}</p>
                            <div className="space-y-1">
                              {perms.map(p => (
                                <label
                                  key={p.key}
                                  className="flex items-center gap-3 py-2 px-3 bg-white rounded-xl border border-gray-100 cursor-pointer active:bg-blue-50"
                                >
                                  <input
                                    type="checkbox"
                                    checked={selectedKeys.has(p.key)}
                                    onChange={() => toggleKey(p.key)}
                                    className="w-4 h-4 accent-blue-700 cursor-pointer flex-shrink-0"
                                  />
                                  <span className="text-sm text-gray-700">{p.labelBn}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Sticky save */}
        <div className="px-4 py-4 border-t border-gray-100 flex-shrink-0 bg-white">
          {error && !loading && (
            <p className="text-xs text-red-600 mb-2 text-center">{error}</p>
          )}
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="w-full h-12 bg-blue-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {saving
              ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : 'সংরক্ষণ করুন'
            }
          </button>
        </div>
      </div>

      {/* Template confirm dialog */}
      {confirmTemplate && (
        <>
          <div className="fixed inset-0 bg-black/60 z-70" onClick={() => setConfirmTemplate(null)} />
          <div className="fixed inset-x-6 top-1/2 -translate-y-1/2 bg-white rounded-2xl z-70 p-5 shadow-xl">
            <h3 className="text-base font-bold text-gray-800 mb-2">টেমপ্লেট প্রয়োগ করুন?</h3>
            <p className="text-sm text-gray-600 mb-4">
              <span className="font-semibold text-blue-700">{confirmTemplate.label_bn}</span> টেমপ্লেট প্রয়োগ করলে বর্তমান নির্বাচন মুছে যাবে।
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmTemplate(null)}
                className="flex-1 h-10 border-2 border-gray-200 rounded-xl text-sm font-semibold text-gray-600"
              >
                বাতিল
              </button>
              <button
                onClick={() => applyTemplate(confirmTemplate)}
                className="flex-1 h-10 bg-blue-700 text-white rounded-xl text-sm font-semibold"
              >
                প্রয়োগ করুন
              </button>
            </div>
          </div>
        </>
      )}
    </>
  )
}

function toBengaliDigits(n: number): string {
  return String(n).replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[+d])
}
