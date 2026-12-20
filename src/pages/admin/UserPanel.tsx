import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import UserCard from './UserCard'
import ApproveModal from './ApproveModal'
import type { ProfileWithPerms } from './types'
import { CHANGELOG } from '../../data/changelog'

type Tab = 'pending' | 'active' | 'inactive'

interface Toast { message: string; type: 'success' | 'error' }

export default function UserPanel() {
  const { profile: currentProfile } = useAuth()
  const navigate = useNavigate()

  const [tab, setTab] = useState<Tab>('pending')
  const [pending, setPending] = useState<ProfileWithPerms[]>([])
  const [active, setActive] = useState<ProfileWithPerms[]>([])
  const [inactive, setInactive] = useState<ProfileWithPerms[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<Toast | null>(null)
  const [modalUser, setModalUser] = useState<ProfileWithPerms | null>(null)
  const [modalMode, setModalMode] = useState<'approve' | 'edit'>('approve')

  function showToast(message: string, type: Toast['type']) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchAll = useCallback(async () => {
    setLoading(true)
    // Use RPC to bypass RLS — direct table queries can fail if policies aren't applied
    const { data: allProfiles, error } = await supabase.rpc('get_profiles_for_admin')
    if (error) {
      console.error('get_profiles_for_admin error:', error)
      // Fallback to direct query
      const [pendRes, actRes, inactRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('status', 'pending').neq('role', 'super_admin').order('created_at'),
        supabase.from('profiles').select('*, permissions(*)').eq('status', 'active').neq('role', 'super_admin').order('full_name'),
        supabase.from('profiles').select('*').in('status', ['inactive', 'suspended', 'archived', 'deleted']).neq('role', 'super_admin').order('updated_at', { ascending: false }),
      ])
      setPending((pendRes.data ?? []) as ProfileWithPerms[])
      setActive((actRes.data ?? []) as ProfileWithPerms[])
      setInactive((inactRes.data ?? []) as ProfileWithPerms[])
    } else {
      const all = (allProfiles ?? []) as ProfileWithPerms[]
      // Fetch permissions for active users via RPC (bypasses RLS)
      const activeIds = all.filter(p => p.status === 'active' && p.role !== 'super_admin').map(p => p.id)
      let permsMap: Record<string, ProfileWithPerms['permissions']> = {}
      if (activeIds.length > 0) {
        const { data: perms } = await supabase.rpc('get_permissions_for_admin', { p_user_ids: activeIds })
        for (const perm of (perms ?? []) as { user_id: string }[]) {
          if (!permsMap[perm.user_id]) permsMap[perm.user_id] = []
          ;(permsMap[perm.user_id] as unknown[]).push(perm)
        }
      }
      setPending(all.filter(p => p.status === 'pending' && p.role !== 'super_admin'))
      setActive(all.filter(p => p.status === 'active' && p.role !== 'super_admin').map(p => ({
        ...p, permissions: permsMap[p.id] ?? []
      })))
      setInactive(all.filter(p => (['inactive', 'suspended', 'archived', 'deleted'].includes(p.status)) && p.role !== 'super_admin'))
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    fetchAll()
    const channel = supabase
      .channel('admin-profiles-watch')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, fetchAll)
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [fetchAll])

  async function handleReject(user: ProfileWithPerms) {
    const { error } = await supabase.from('profiles').update({ status: 'deleted' }).eq('id', user.id)
    if (error) { showToast('প্রত্যাখ্যান ব্যর্থ হয়েছে।', 'error'); return }
    await supabase.from('audit_log').insert({
      performed_by: currentProfile!.id,
      action: 'reject_user',
      target_table: 'profiles',
      target_id: user.id,
      new_value: { status: 'deleted' },
      note: `${user.full_name ?? user.email} প্রত্যাখ্যান করা হয়েছে`,
    })
    showToast('প্রত্যাখ্যান করা হয়েছে।', 'success')
    fetchAll()
  }

  async function handleDeactivate(user: ProfileWithPerms) {
    const { error } = await supabase.from('profiles').update({ status: 'inactive' }).eq('id', user.id)
    if (error) { showToast('নিষ্ক্রিয় করা ব্যর্থ হয়েছে।', 'error'); return }
    await supabase.from('audit_log').insert({
      performed_by: currentProfile!.id,
      action: 'deactivate_user',
      target_table: 'profiles',
      target_id: user.id,
      new_value: { status: 'inactive' },
      note: `${user.full_name ?? user.email} নিষ্ক্রিয় করা হয়েছে`,
    })
    showToast('ব্যবহারকারীর অ্যাক্সেস বন্ধ করা হয়েছে। প্রতিষ্ঠানের সকল ডেটা অক্ষত রয়েছে।', 'success')
    fetchAll()
  }

  async function handleSuspend(user: ProfileWithPerms) {
    const { error } = await supabase.from('profiles').update({ status: 'suspended' }).eq('id', user.id)
    if (error) { showToast('সাময়িক বন্ধ করা ব্যর্থ হয়েছে।', 'error'); return }
    await supabase.from('audit_log').insert({
      performed_by: currentProfile!.id,
      action: 'suspend_user',
      target_table: 'profiles',
      target_id: user.id,
      new_value: { status: 'suspended' },
      note: `${user.full_name ?? user.email} সাময়িক বন্ধ করা হয়েছে`,
    })
    showToast('ব্যবহারকারীর অ্যাক্সেস বন্ধ করা হয়েছে। প্রতিষ্ঠানের সকল ডেটা অক্ষত রয়েছে।', 'success')
    fetchAll()
  }

  async function handleArchive(user: ProfileWithPerms) {
    const { error } = await supabase.from('profiles').update({ status: 'archived' }).eq('id', user.id)
    if (error) { showToast('আর্কাইভ করা ব্যর্থ হয়েছে।', 'error'); return }
    await supabase.from('audit_log').insert({
      performed_by: currentProfile!.id,
      action: 'archive_user',
      target_table: 'profiles',
      target_id: user.id,
      new_value: { status: 'archived' },
      note: `${user.full_name ?? user.email} আর্কাইভ করা হয়েছে`,
    })
    showToast('ব্যবহারকারীর অ্যাক্সেস বন্ধ করা হয়েছে। প্রতিষ্ঠানের সকল ডেটা অক্ষত রয়েছে।', 'success')
    fetchAll()
  }

  async function handleReactivate(user: ProfileWithPerms) {
    const { error } = await supabase.from('profiles').update({ status: 'active' }).eq('id', user.id)
    if (error) { showToast('পুনরায় সক্রিয় করা ব্যর্থ হয়েছে।', 'error'); return }
    await supabase.from('audit_log').insert({
      performed_by: currentProfile!.id,
      action: 'reactivate_user',
      target_table: 'profiles',
      target_id: user.id,
      new_value: { status: 'active' },
      note: `${user.full_name ?? user.email} পুনরায় সক্রিয় করা হয়েছে`,
    })
    showToast('পুনরায় সক্রিয় করা হয়েছে ✓', 'success')
    fetchAll()
  }

  function handleViewHistory(user: ProfileWithPerms) {
    navigate(`/admin/audit-log?user=${user.id}`)
  }

  const tabs: { key: Tab; label: string; count: number; color: string }[] = [
    { key: 'pending',  label: 'অপেক্ষমাণ', count: pending.length,  color: 'bg-orange-500' },
    { key: 'active',   label: 'সক্রিয়',    count: active.length,   color: 'bg-green-500' },
    { key: 'inactive', label: 'নিষ্ক্রিয়', count: inactive.length, color: 'bg-gray-400' },
  ]

  const currentList = tab === 'pending' ? pending : tab === 'active' ? active : inactive

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Toast */}
      {toast && (
        <div className={`fixed top-4 left-4 right-4 z-50 px-4 py-3 rounded-xl text-white text-sm font-medium shadow-lg ${
          toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'
        }`}>
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate('/dashboard')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">ব্যবহারকারী ব্যবস্থাপনা</h1>
        {currentProfile?.role === 'super_admin' && (
          <button
            onClick={() => navigate('/admin/approvals')}
            className="flex items-center gap-1.5 bg-orange-500/80 hover:bg-orange-500 px-3 py-1.5 rounded-full text-xs font-bold active:bg-orange-600 transition-colors mr-1">
            অনুমোদন
          </button>
        )}
        {currentProfile?.role === 'super_admin' && (
          <button
            onClick={() => navigate('/admin/version')}
            className="flex items-center gap-1.5 bg-white/15 hover:bg-white/25 px-3 py-1.5 rounded-full text-xs font-bold active:bg-white/30 transition-colors">
            <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
            {CHANGELOG[0].version}
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex bg-white border-b border-gray-200 sticky top-0 z-10">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex-1 py-3 text-sm font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              tab === t.key
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-gray-500'
            }`}
          >
            {t.label}
            {t.count > 0 && (
              <span className={`${t.color} text-white text-xs px-1.5 py-0.5 rounded-full min-w-[20px] text-center`}>
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="px-4 py-4">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : currentList.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো ব্যবহারকারী নেই</p>
          </div>
        ) : (
          currentList.map(u => (
            <UserCard
              key={u.id}
              user={u}
              variant={tab}
              onApprove={u2 => { setModalUser(u2); setModalMode('approve') }}
              onEdit={u2 => { setModalUser(u2); setModalMode('edit') }}
              onReject={handleReject}
              onDeactivate={handleDeactivate}
              onSuspend={handleSuspend}
              onArchive={handleArchive}
              onReactivate={handleReactivate}
              onViewHistory={handleViewHistory}
            />
          ))
        )}
      </div>

      {/* Approve / Edit modal */}
      {modalUser && (
        <ApproveModal
          user={modalUser}
          mode={modalMode}
          currentAdminId={currentProfile!.id}
          onClose={() => setModalUser(null)}
          onSuccess={msg => { showToast(msg, 'success'); fetchAll() }}
          onError={msg => showToast(msg, 'error')}
        />
      )}
    </div>
  )
}
