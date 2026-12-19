import { useState, useEffect } from 'react'
import { supabase } from '../../supabase'
import {
  MODULES, ACTIONS, emptyPermissions, permissionsFromArray,
  type ProfileWithPerms, type PermissionsMap,
} from './types'
import GrantEditor from './GrantEditor'

interface Props {
  user: ProfileWithPerms
  mode: 'approve' | 'edit'
  currentAdminId: string
  onClose: () => void
  onSuccess: (msg: string) => void
  onError: (msg: string) => void
}

export default function ApproveModal({ user, mode, currentAdminId, onClose, onSuccess, onError }: Props) {
  // user is always non-null (parent renders only when modalUser is set)
  const [role, setRole] = useState<'admin' | 'staff'>('staff')
  const [perms, setPerms] = useState<PermissionsMap>(emptyPermissions())
  const [saving, setSaving] = useState(false)
  const [showGrantEditor, setShowGrantEditor] = useState(false)

  // Pre-fill when editing
  useEffect(() => {
    if (!user) return
    setRole((user.role === 'admin' ? 'admin' : 'staff'))
    setPerms(user.permissions ? permissionsFromArray(user.permissions) : emptyPermissions())
  }, [user])

  // Lock body scroll while open
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  function togglePerm(module: string, action: string) {
    setPerms(prev => ({
      ...prev,
      [module]: { ...prev[module], [action]: !prev[module][action] },
    }))
  }

  function toggleRow(module: string, value: boolean) {
    setPerms(prev => ({
      ...prev,
      [module]: Object.fromEntries(ACTIONS.map(a => [a.key, value])),
    }))
  }

  async function handleSave() {
    setSaving(true)
    try {
      const permRows = MODULES.map(m => ({
        module: m.key,
        ...perms[m.key],
      }))

      const { error: rpcErr } = await supabase.rpc('approve_user_by_admin', {
        p_user_id: user.id,
        p_role: role,
        p_permissions: permRows,
        p_admin_id: currentAdminId,
      })
      if (rpcErr) throw rpcErr

      await supabase.from('audit_log').insert({
        performed_by: currentAdminId,
        action: mode === 'approve' ? 'approve_user' : 'update_permission',
        target_table: 'profiles',
        target_id: user.id,
        new_value: { role, status: 'active', permissions: perms },
        note: `${user.full_name ?? user.email} ${mode === 'approve' ? 'অনুমোদিত' : 'অনুমতি আপডেট'}`,
      })

      onSuccess(mode === 'approve' ? 'ব্যবহারকারী অনুমোদিত হয়েছেন ✓' : 'অনুমতি আপডেট হয়েছে ✓')
      onClose()
    } catch (err) {
      console.error('handleSave error:', err)
      onError('Error: ' + (err instanceof Error ? err.message : JSON.stringify(err)))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/50 z-40" onClick={onClose} />

      {/* Bottom sheet */}
      <div className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl z-50 max-h-[92vh] flex flex-col">
        {/* Handle */}
        <div className="flex justify-center pt-3 pb-1 flex-shrink-0">
          <div className="w-10 h-1 bg-gray-300 rounded-full" />
        </div>

        {/* Header */}
        <div className="px-4 py-3 border-b border-gray-100 flex-shrink-0">
          <h2 className="text-base font-bold text-gray-800">
            {mode === 'approve' ? 'ব্যবহারকারী অনুমোদন' : 'অনুমতি সম্পাদনা'}
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            {user.full_name ?? user.email}
          </p>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {/* Role selection */}
          <p className="text-sm font-semibold text-gray-700 mb-3">ভূমিকা নির্বাচন করুন</p>
          <div className="flex gap-3 mb-5">
            {(['admin', 'staff'] as const).map(r => (
              <label key={r} className={`flex-1 flex items-center gap-2 border-2 rounded-xl px-4 py-3 cursor-pointer transition-colors ${
                role === r ? 'border-blue-700 bg-blue-50' : 'border-gray-200'
              }`}>
                <input
                  type="radio"
                  name="role"
                  value={r}
                  checked={role === r}
                  onChange={() => setRole(r)}
                  className="accent-blue-700"
                />
                <span className="text-sm font-medium text-gray-700">
                  {r === 'admin' ? 'অ্যাডমিন' : 'স্টাফ'}
                </span>
              </label>
            ))}
          </div>

          {/* Permissions grid */}
          <p className="text-sm font-semibold text-gray-700 mb-2">মডিউল অনুমতি</p>

          {/* Header row */}
          <div className="grid grid-cols-8 gap-1 mb-1 px-1">
            <div className="col-span-2" />
            {ACTIONS.map(a => (
              <div key={a.key} className="text-center text-[10px] text-gray-500 leading-tight">
                {a.label}
              </div>
            ))}
          </div>

          {/* Module rows */}
          <div className="space-y-1">
            {MODULES.map(m => {
              const rowPerms = perms[m.key]
              const allChecked = ACTIONS.every(a => rowPerms[a.key])
              return (
                <div key={m.key} className="grid grid-cols-8 gap-1 items-center bg-gray-50 rounded-xl px-2 py-2">
                  <button
                    onClick={() => toggleRow(m.key, !allChecked)}
                    className="col-span-2 text-left"
                    title="সব টগল"
                  >
                    <span className={`text-xs font-medium leading-tight ${allChecked ? 'text-blue-700' : 'text-gray-700'}`}>
                      {m.label}
                    </span>
                  </button>
                  {ACTIONS.map(a => (
                    <div key={a.key} className="flex justify-center">
                      <input
                        type="checkbox"
                        checked={!!rowPerms[a.key]}
                        onChange={() => togglePerm(m.key, a.key)}
                        className="w-4 h-4 accent-blue-700 cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </div>

        {/* Granular permissions toggle */}
        <div className="px-4 mt-4 border-t border-gray-100 pt-4">
          <button
            onClick={() => setShowGrantEditor(true)}
            className="w-full border-2 border-blue-200 text-blue-700 text-sm font-semibold rounded-xl py-2.5 active:bg-blue-50"
          >
            গ্র্যানুলার অনুমতি সম্পাদনা করুন →
          </button>
        </div>

        {/* Sticky save button */}
        <div className="px-4 py-4 border-t border-gray-100 flex-shrink-0 bg-white">
          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full h-12 bg-blue-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {saving
              ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : 'সংরক্ষণ করুন'
            }
          </button>
        </div>
      </div>
      {showGrantEditor && (
        <div className="fixed inset-0 z-60">
          <GrantEditor
            userId={user.id}
            userName={user.full_name ?? user.email}
            onClose={() => setShowGrantEditor(false)}
            onSaved={() => setShowGrantEditor(false)}
          />
        </div>
      )}
    </>
  )
}
