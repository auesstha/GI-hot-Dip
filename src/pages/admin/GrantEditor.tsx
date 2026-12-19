import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '../../supabase'
import { PERMISSION_MODULES, PERMISSION_TEMPLATES } from '../../data/permissionKeys'
import { MODULES, emptyPermissions, permissionsFromArray } from './types'
import type { ProfileWithPerms, PermissionsMap } from './types'

interface Props {
  user: ProfileWithPerms
  mode: 'approve' | 'edit'
  currentAdminId: string
  onClose: () => void
  onSuccess: (msg: string) => void
  onError: (msg: string) => void
}

type ConfirmTemplate = { labelBn: string; keys: string[] } | null

const GROUP_ORDER = ['দেখা', 'এন্ট্রি', 'সম্পাদনা', 'আর্থিক', 'অনুমোদন', 'রিপোর্ট'] as const

function toBn(n: number) {
  return String(n).replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[+d])
}

/** Map granular grant keys → module-level PermissionsMap for the approve_user_by_admin RPC */
function grantKeysToPermMap(keys: Set<string>): PermissionsMap {
  const map = emptyPermissions()
  for (const k of keys) {
    const [mod, action] = k.split('.')
    const legacy: Record<string, string> = {
      view: 'can_view', create: 'can_create', edit: 'can_edit',
      delete: 'can_delete', backdate: 'can_backdate', export: 'can_export',
    }
    if (map[mod] && legacy[action]) {
      map[mod][legacy[action]] = true
    }
  }
  return map
}

export default function GrantEditor({
  user, mode, currentAdminId, onClose, onSuccess, onError,
}: Props) {
  const [role, setRole] = useState<'admin' | 'staff'>(
    user.role === 'admin' ? 'admin' : 'staff'
  )
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [originalKeys, setOriginalKeys] = useState<Set<string>>(new Set())
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set())
  const [activeModule, setActiveModule] = useState<string>(PERMISSION_MODULES[0].key)
  const [search, setSearch] = useState('')
  const [filterGranted, setFilterGranted] = useState<'all' | 'granted' | 'denied'>('all')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [confirmTemplate, setConfirmTemplate] = useState<ConfirmTemplate>(null)
  const [showReview, setShowReview] = useState(false)
  const [isWide, setIsWide] = useState(window.innerWidth >= 1024)

  // Lock body scroll
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  useEffect(() => {
    const fn = () => setIsWide(window.innerWidth >= 1024)
    window.addEventListener('resize', fn)
    return () => window.removeEventListener('resize', fn)
  }, [])

  // Load existing grants
  useEffect(() => {
    async function load() {
      setLoading(true)
      let keys: string[] = []
      // Try permission_grants table (granular)
      const { data, error } = await supabase
        .from('permission_grants')
        .select('permission_key')
        .eq('user_id', user.id)
      if (!error && data) {
        keys = data.map((r: { permission_key: string }) => r.permission_key)
      } else if (user.permissions) {
        // Fall back: derive from legacy permissions table
        const map = permissionsFromArray(user.permissions)
        for (const mod of PERMISSION_MODULES) {
          for (const perm of mod.permissions) {
            const [, action] = perm.key.split('.')
            const legacyMap: Record<string, string> = {
              view: 'can_view', create: 'can_create', edit: 'can_edit',
              delete: 'can_delete', backdate: 'can_backdate', export: 'can_export',
            }
            if (legacyMap[action] && map[mod.key]?.[legacyMap[action]]) {
              keys.push(perm.key)
            }
          }
        }
      }
      const s = new Set<string>(keys)
      setSelectedKeys(s)
      setOriginalKeys(new Set(s))
      setLoading(false)
    }
    load()
  }, [user])

  const toggleKey = useCallback((key: string) => {
    setSelectedKeys(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  function selectAll() {
    setSelectedKeys(new Set(PERMISSION_MODULES.flatMap(m => m.permissions.map(p => p.key))))
  }
  function clearAll() { setSelectedKeys(new Set()) }

  function toggleModuleExpand(key: string) {
    setExpandedModules(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function applyTemplate(keys: string[]) {
    setSelectedKeys(new Set(keys))
    setConfirmTemplate(null)
  }

  // Filter modules/permissions
  const filteredModules = useMemo(() => {
    return PERMISSION_MODULES.map(mod => ({
      ...mod,
      permissions: mod.permissions.filter(p => {
        const matchSearch = !search.trim() ||
          p.labelBn.includes(search) || p.key.includes(search.toLowerCase())
        const matchFilter =
          filterGranted === 'all' ||
          (filterGranted === 'granted' && selectedKeys.has(p.key)) ||
          (filterGranted === 'denied' && !selectedKeys.has(p.key))
        return matchSearch && matchFilter
      }),
    })).filter(mod => mod.permissions.length > 0)
  }, [search, filterGranted, selectedKeys])

  // Stats
  const totalKeys = PERMISSION_MODULES.reduce((acc, m) => acc + m.permissions.length, 0)
  const grantedCount = selectedKeys.size

  // Changes summary
  const added = [...selectedKeys].filter(k => !originalKeys.has(k))
  const removed = [...originalKeys].filter(k => !selectedKeys.has(k))
  const hasChanges = added.length > 0 || removed.length > 0 || role !== (user.role === 'admin' ? 'admin' : 'staff')

  async function handleSave() {
    setSaving(true)
    try {
      const keysArray = Array.from(selectedKeys)
      const permMap = grantKeysToPermMap(selectedKeys)
      const permRows = MODULES.map(m => ({ module: m.key, ...permMap[m.key] }))

      // 1. Update profile role + module-level permissions via RPC (SECURITY DEFINER)
      const { error: rpcErr } = await supabase.rpc('approve_user_by_admin', {
        p_user_id: user.id,
        p_role: role,
        p_permissions: permRows,
        p_admin_id: currentAdminId,
      })
      if (rpcErr) throw new Error('ভূমিকা/অনুমতি আপডেট ব্যর্থ: ' + rpcErr.message)

      // 2. Atomically replace granular grants via SECURITY DEFINER RPC
      //    This is the authoritative write — it deletes all existing grants for
      //    the user and inserts exactly the selected keys. An empty array correctly
      //    saves zero permissions (all denied).
      const { error: grantsErr } = await supabase.rpc('set_user_grants', {
        p_user_id: user.id,
        p_keys: keysArray,
      })
      if (grantsErr) throw new Error('গ্র্যান্ট সংরক্ষণ ব্যর্থ: ' + grantsErr.message)

      // 3. Read-back verification — confirm DB matches what we submitted
      const { data: savedGrants, error: readErr } = await supabase
        .from('permission_grants')
        .select('permission_key')
        .eq('user_id', user.id)
      if (readErr) throw new Error('যাচাইকরণ পড়তে ব্যর্থ: ' + readErr.message)

      const savedSet = new Set((savedGrants ?? []).map((r: { permission_key: string }) => r.permission_key))
      const mismatch = keysArray.some(k => !savedSet.has(k)) || savedSet.size !== keysArray.length
      if (mismatch) {
        throw new Error(`যাচাইকরণ ব্যর্থ: DB-তে ${savedSet.size}টি সংরক্ষিত, ${keysArray.length}টি প্রত্যাশিত`)
      }

      onSuccess(mode === 'approve' ? 'ব্যবহারকারী অনুমোদিত হয়েছেন ✓' : 'অনুমতি আপডেট হয়েছে ✓')
      onClose()
    } catch (err) {
      onError((err instanceof Error ? err.message : JSON.stringify(err)))
    } finally {
      setSaving(false)
    }
  }

  // ── Shared sub-components ───────────────────────────────────────────────

  function RoleSelector() {
    return (
      <div className="flex gap-3 px-4 py-3 border-b border-gray-100 bg-gray-50 flex-shrink-0">
        <span className="text-sm font-semibold text-gray-700 self-center mr-1">ভূমিকা:</span>
        {(['admin', 'staff'] as const).map(r => (
          <label key={r} className={`flex items-center gap-1.5 border-2 rounded-xl px-3 py-1.5 cursor-pointer transition-colors text-sm font-medium ${
            role === r ? 'border-blue-700 bg-blue-50 text-blue-800' : 'border-gray-200 text-gray-600'
          }`}>
            <input type="radio" name="role" value={r} checked={role === r}
              onChange={() => setRole(r)} className="accent-blue-700 w-3.5 h-3.5" />
            {r === 'admin' ? 'অ্যাডমিন' : 'স্টাফ'}
          </label>
        ))}
        <div className="ml-auto flex gap-3 text-xs font-medium self-center">
          <span className="text-green-700 bg-green-50 rounded-full px-2 py-0.5 border border-green-200">
            {toBn(grantedCount)} দেওয়া
          </span>
          <span className="text-gray-500 bg-gray-100 rounded-full px-2 py-0.5">
            {toBn(totalKeys - grantedCount)} বন্ধ
          </span>
        </div>
      </div>
    )
  }

  function SearchBar() {
    return (
      <div className="flex gap-2 px-4 py-2.5 border-b border-gray-100 flex-shrink-0 bg-white">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="অনুমতি খুঁজুন..."
          className="flex-1 border border-gray-200 rounded-xl px-3 py-1.5 text-sm focus:outline-none focus:border-blue-400"
        />
        <select
          value={filterGranted}
          onChange={e => setFilterGranted(e.target.value as 'all' | 'granted' | 'denied')}
          className="border border-gray-200 rounded-xl px-2 py-1.5 text-xs text-gray-600 focus:outline-none"
        >
          <option value="all">সব</option>
          <option value="granted">দেওয়া</option>
          <option value="denied">বন্ধ</option>
        </select>
      </div>
    )
  }

  function TemplateBar() {
    return (
      <div className="px-4 py-2 border-b border-gray-100 flex-shrink-0 bg-white">
        <div className="flex gap-2 overflow-x-auto pb-1 items-center">
          <span className="text-[11px] text-gray-400 flex-shrink-0">টেমপ্লেট:</span>
          {PERMISSION_TEMPLATES.map(t => (
            <button
              key={t.name}
              onClick={() => setConfirmTemplate({ labelBn: t.labelBn, keys: t.keys })}
              title={t.description}
              className="flex-shrink-0 text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-full px-3 py-1 active:bg-indigo-100 hover:bg-indigo-100"
            >
              {t.labelBn}
            </button>
          ))}
          <div className="ml-auto flex gap-1.5 flex-shrink-0">
            <button onClick={selectAll} className="text-xs text-blue-700 border border-blue-200 rounded-lg px-2 py-1 hover:bg-blue-50">সব চালু</button>
            <button onClick={clearAll} className="text-xs text-red-600 border border-red-200 rounded-lg px-2 py-1 hover:bg-red-50">সব বন্ধ</button>
          </div>
        </div>
      </div>
    )
  }

  function PermissionPanel({ moduleKey }: { moduleKey: string }) {
    const mod = filteredModules.find(m => m.key === moduleKey)
    if (!mod) return <div className="p-6 text-center text-sm text-gray-400">কোনো ফলাফল নেই</div>
    const groups = GROUP_ORDER
      .map(g => ({ g, perms: mod.permissions.filter(p => p.group === g) }))
      .filter(x => x.perms.length > 0)
    const checkedCount = mod.permissions.filter(p => selectedKeys.has(p.key)).length
    const allChecked = checkedCount === mod.permissions.length
    return (
      <div className="p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-gray-800">{mod.icon} {mod.labelBn}</h3>
          <button
            onClick={() => {
              if (allChecked) {
                setSelectedKeys(prev => {
                  const next = new Set(prev)
                  mod.permissions.forEach(p => next.delete(p.key))
                  return next
                })
              } else {
                setSelectedKeys(prev => {
                  const next = new Set(prev)
                  mod.permissions.forEach(p => next.add(p.key))
                  return next
                })
              }
            }}
            className={`text-xs font-semibold px-3 py-1 rounded-lg border ${
              allChecked ? 'border-blue-300 text-blue-700 bg-blue-50' : 'border-gray-200 text-gray-600'
            }`}
          >
            {allChecked ? 'সব বন্ধ করুন' : 'সব চালু করুন'}
          </button>
        </div>
        {groups.map(({ g, perms }) => (
          <div key={g} className="mb-4">
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">{g}</p>
            <div className="space-y-1.5">
              {perms.map(p => (
                <label
                  key={p.key}
                  className={`flex items-center gap-3 py-2.5 px-3 rounded-xl border cursor-pointer transition-colors ${
                    selectedKeys.has(p.key)
                      ? 'bg-blue-50 border-blue-200'
                      : 'bg-white border-gray-100 hover:border-gray-200'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedKeys.has(p.key)}
                    onChange={() => toggleKey(p.key)}
                    className="w-4 h-4 accent-blue-700 cursor-pointer flex-shrink-0"
                  />
                  <span className="text-sm text-gray-700">{p.labelBn}</span>
                  {selectedKeys.has(p.key) && (
                    <span className="ml-auto text-[10px] text-blue-600 font-semibold">✓</span>
                  )}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    )
  }

  function MobileAccordion() {
    return (
      <div className="divide-y divide-gray-100">
        {filteredModules.map(mod => {
          const checkedCount = mod.permissions.filter(p => selectedKeys.has(p.key)).length
          const isExpanded = expandedModules.has(mod.key) || !!search.trim()
          const groups = GROUP_ORDER
            .map(g => ({ g, perms: mod.permissions.filter(p => p.group === g) }))
            .filter(x => x.perms.length > 0)
          return (
            <div key={mod.key}>
              <button
                onClick={() => toggleModuleExpand(mod.key)}
                className="w-full flex items-center gap-3 px-4 py-3 active:bg-gray-50"
              >
                <span className="text-base">{mod.icon}</span>
                <span className="flex-1 text-sm font-semibold text-gray-800 text-left">{mod.labelBn}</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                  checkedCount > 0 ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-500'
                }`}>
                  {toBn(checkedCount)}/{toBn(mod.permissions.length)}
                </span>
                <svg className={`w-4 h-4 text-gray-400 transition-transform flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`}
                  fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              {isExpanded && (
                <div className="bg-gray-50 pb-2">
                  {groups.map(({ g, perms }) => (
                    <div key={g} className="px-4 pt-2">
                      <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">{g}</p>
                      <div className="space-y-1">
                        {perms.map(p => (
                          <label key={p.key} className={`flex items-center gap-3 py-2 px-3 rounded-xl border cursor-pointer transition-colors ${
                            selectedKeys.has(p.key) ? 'bg-blue-50 border-blue-200' : 'bg-white border-gray-100'
                          }`}>
                            <input type="checkbox" checked={selectedKeys.has(p.key)}
                              onChange={() => toggleKey(p.key)}
                              className="w-4 h-4 accent-blue-700 cursor-pointer flex-shrink-0" />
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
    )
  }

  function ReviewPanel() {
    return (
      <div className="fixed inset-0 bg-black/60 z-70 flex items-end lg:items-center justify-center">
        <div className="bg-white w-full max-w-lg rounded-t-2xl lg:rounded-2xl max-h-[80vh] flex flex-col shadow-2xl">
          <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100">
            <span className="text-base font-bold text-gray-800 flex-1">পরিবর্তন পর্যালোচনা</span>
            <button onClick={() => setShowReview(false)} className="text-gray-400 hover:text-gray-600">✕</button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {added.length === 0 && removed.length === 0 && role === (user.role === 'admin' ? 'admin' : 'staff') ? (
              <p className="text-sm text-gray-500 text-center py-4">কোনো পরিবর্তন নেই</p>
            ) : (
              <>
                {role !== (user.role === 'admin' ? 'admin' : 'staff') && (
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-sm text-indigo-700">
                    ভূমিকা পরিবর্তন: <strong>{user.role === 'admin' ? 'অ্যাডমিন' : 'স্টাফ'}</strong> → <strong>{role === 'admin' ? 'অ্যাডমিন' : 'স্টাফ'}</strong>
                  </div>
                )}
                {added.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-green-700 mb-2">+{toBn(added.length)} টি নতুন অনুমতি</p>
                    <div className="space-y-1">
                      {added.map(k => {
                        const mod = PERMISSION_MODULES.find(m => m.permissions.some(p => p.key === k))
                        const perm = mod?.permissions.find(p => p.key === k)
                        return (
                          <div key={k} className="flex items-center gap-2 text-xs py-1.5 px-2 bg-green-50 rounded-lg border border-green-100">
                            <span className="text-green-600">+</span>
                            <span className="text-gray-500">{mod?.labelBn} →</span>
                            <span className="text-gray-800 font-medium">{perm?.labelBn}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
                {removed.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-red-600 mb-2">−{toBn(removed.length)} টি অনুমতি বাতিল</p>
                    <div className="space-y-1">
                      {removed.map(k => {
                        const mod = PERMISSION_MODULES.find(m => m.permissions.some(p => p.key === k))
                        const perm = mod?.permissions.find(p => p.key === k)
                        return (
                          <div key={k} className="flex items-center gap-2 text-xs py-1.5 px-2 bg-red-50 rounded-lg border border-red-100">
                            <span className="text-red-500">−</span>
                            <span className="text-gray-500">{mod?.labelBn} →</span>
                            <span className="text-gray-800 font-medium">{perm?.labelBn}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          <div className="p-4 border-t border-gray-100 flex gap-3">
            <button onClick={() => setShowReview(false)}
              className="flex-1 h-11 border-2 border-gray-200 rounded-xl text-sm font-semibold text-gray-600">
              পরিবর্তন করুন
            </button>
            <button onClick={handleSave} disabled={saving}
              className="flex-1 h-11 bg-blue-700 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
              {saving
                ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                : 'সংরক্ষণ করুন'
              }
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/60 z-50" onClick={onClose} />

      {/* Full-screen panel */}
      <div className="fixed inset-0 z-50 flex flex-col bg-white overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 bg-blue-700 flex-shrink-0">
          <button onClick={onClose} className="text-white/80 hover:text-white p-1 -ml-1">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-bold text-white leading-tight">
              {mode === 'approve' ? 'ব্যবহারকারী অনুমোদন' : 'অনুমতি সম্পাদনা'}
            </h2>
            <p className="text-xs text-blue-200 truncate">{user.full_name ?? user.email}</p>
          </div>
          {hasChanges && (
            <span className="text-xs bg-yellow-400 text-yellow-900 font-bold px-2 py-0.5 rounded-full flex-shrink-0">
              পরিবর্তিত
            </span>
          )}
        </div>

        {/* Role + stats */}
        <RoleSelector />

        {/* Search + filter */}
        <SearchBar />

        {/* Templates + bulk actions */}
        <TemplateBar />

        {/* Body */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="w-7 h-7 border-3 border-blue-700 border-t-transparent rounded-full animate-spin" />
            <span className="ml-3 text-sm text-gray-500">লোড হচ্ছে...</span>
          </div>
        ) : isWide ? (
          /* ── Desktop: sidebar + detail panel ── */
          <div className="flex-1 flex overflow-hidden">
            {/* Left nav */}
            <div className="w-[220px] border-r border-gray-100 overflow-y-auto flex-shrink-0 bg-gray-50">
              {PERMISSION_MODULES.map(mod => {
                const checkedCount = mod.permissions.filter(p => selectedKeys.has(p.key)).length
                const isActive = activeModule === mod.key
                return (
                  <button
                    key={mod.key}
                    onClick={() => setActiveModule(mod.key)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-colors ${
                      isActive ? 'bg-blue-50 border-r-2 border-blue-700' : 'hover:bg-white'
                    }`}
                  >
                    <span className="text-base">{mod.icon}</span>
                    <span className={`flex-1 text-xs font-medium ${isActive ? 'text-blue-800' : 'text-gray-700'}`}>
                      {mod.labelBn}
                    </span>
                    {checkedCount > 0 && (
                      <span className="text-[10px] font-bold text-blue-600 bg-blue-100 rounded-full px-1.5 py-0.5">
                        {toBn(checkedCount)}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            {/* Right detail */}
            <div className="flex-1 overflow-y-auto">
              <PermissionPanel moduleKey={activeModule} />
            </div>
          </div>
        ) : (
          /* ── Mobile: accordion ── */
          <div className="flex-1 overflow-y-auto">
            <MobileAccordion />
          </div>
        )}

        {/* Sticky footer */}
        <div className="px-4 py-3 border-t border-gray-100 flex-shrink-0 bg-white flex gap-3">
          <button
            onClick={() => setShowReview(true)}
            className={`flex-1 h-11 border-2 rounded-xl text-sm font-semibold transition-colors ${
              hasChanges
                ? 'border-yellow-400 text-yellow-700 bg-yellow-50 hover:bg-yellow-100'
                : 'border-gray-200 text-gray-500'
            }`}
          >
            {hasChanges ? `পর্যালোচনা (${toBn(added.length + removed.length)})` : 'পর্যালোচনা'}
          </button>
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="flex-1 h-11 bg-blue-700 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {saving
              ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : 'সংরক্ষণ করুন'
            }
          </button>
        </div>
      </div>

      {/* Template confirm dialog */}
      {confirmTemplate && (
        <>
          <div className="fixed inset-0 bg-black/60 z-70" onClick={() => setConfirmTemplate(null)} />
          <div className="fixed inset-x-6 top-1/2 -translate-y-1/2 bg-white rounded-2xl z-70 p-5 shadow-xl max-w-sm mx-auto">
            <h3 className="text-base font-bold text-gray-800 mb-2">টেমপ্লেট প্রয়োগ করুন?</h3>
            <p className="text-sm text-gray-600 mb-4">
              <span className="font-semibold text-blue-700">{confirmTemplate.labelBn}</span> টেমপ্লেট প্রয়োগ করলে বর্তমান নির্বাচন মুছে যাবে।
              <br />
              <span className="text-xs text-gray-400">{toBn(confirmTemplate.keys.length)} টি অনুমতি নির্বাচিত হবে।</span>
            </p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmTemplate(null)}
                className="flex-1 h-10 border-2 border-gray-200 rounded-xl text-sm font-semibold text-gray-600">
                বাতিল
              </button>
              <button onClick={() => applyTemplate(confirmTemplate.keys)}
                className="flex-1 h-10 bg-blue-700 text-white rounded-xl text-sm font-semibold">
                প্রয়োগ করুন
              </button>
            </div>
          </div>
        </>
      )}

      {/* Review panel */}
      {showReview && <ReviewPanel />}
    </>
  )
}
