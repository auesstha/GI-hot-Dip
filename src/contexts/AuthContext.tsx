import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { User } from '@supabase/supabase-js'
import { supabase } from '../supabase'

export interface Profile {
  id: string
  email: string
  full_name: string | null
  role: 'super_admin' | 'admin' | 'staff' | 'partner' | null
  status: 'pending' | 'active' | 'inactive' | 'suspended' | 'archived' | 'deleted'
  created_at: string
  updated_at: string
}

export interface UserPermission {
  module: string
  can_view: boolean
  can_create: boolean
  can_edit: boolean
  can_delete: boolean
  can_backdate: boolean
  can_export: boolean
}

interface AuthContextValue {
  user: User | null
  profile: Profile | null
  permissions: UserPermission[]
  loading: boolean
  signOut: () => Promise<void>
  hasPermission: (module: string, action?: keyof Omit<UserPermission, 'module'>) => boolean
  hasAnyPermission: (module: string) => boolean
  /** True only for super_admin — use for exclusive super-admin UI/actions. */
  isSuperAdmin: boolean
  // Granular grant-based access
  grants: string[]
  hasGrant: (key: string) => boolean
  // Preview-as-user (super_admin only)
  previewingAs: string | null
  previewProfile: Profile | null
  previewGrants: string[]
  startPreview: (userId: string) => Promise<void>
  stopPreview: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single()
  if (error || !data) return null
  return data as Profile
}

async function fetchPermissions(userId: string): Promise<UserPermission[]> {
  const { data } = await supabase
    .from('permissions')
    .select('*')
    .eq('user_id', userId)
  return (data ?? []) as UserPermission[]
}

async function fetchGrants(userId: string): Promise<string[]> {
  const { data } = await supabase
    .from('permission_grants')
    .select('permission_key')
    .eq('user_id', userId)
  return (data ?? []).map((row: { permission_key: string }) => row.permission_key)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [permissions, setPermissions] = useState<UserPermission[]>([])
  const [grants, setGrants] = useState<string[]>([])
  const [loading, setLoading] = useState(true)

  // Preview state — only meaningful when current user is super_admin
  const [previewingAs, setPreviewingAs] = useState<string | null>(null)
  const [previewProfile, setPreviewProfile] = useState<Profile | null>(null)
  const [previewGrants, setPreviewGrants] = useState<string[]>([])

  async function loadUser(u: User) {
    const [prof, perms, grantKeys] = await Promise.all([
      fetchProfile(u.id),
      fetchPermissions(u.id),
      fetchGrants(u.id),
    ])
    setProfile(prof)
    setPermissions(perms)
    setGrants(grantKeys)
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session?.user) {
        setUser(session.user)
        await loadUser(session.user)
      }
      setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        if (session?.user) {
          setUser(session.user)
          await loadUser(session.user)
        } else {
          setUser(null)
          setProfile(null)
          setPermissions([])
          setGrants([])
          setPreviewingAs(null)
          setPreviewProfile(null)
          setPreviewGrants([])
        }
        setLoading(false)
      }
    )

    return () => subscription.unsubscribe()
  }, [])

  async function signOut() {
    await supabase.auth.signOut()
    setUser(null)
    setProfile(null)
    setPermissions([])
    setGrants([])
    setPreviewingAs(null)
    setPreviewProfile(null)
    setPreviewGrants([])
  }

  /**
   * hasPermission — DENY-by-default permission check.
   * - super_admin: always granted.
   * - admin/staff: requires an explicit row in the permissions table with the
   *   requested action set to true.
   * - admin role does NOT auto-bypass; it must have explicit grants like staff.
   */
  function hasPermission(module: string, action: keyof Omit<UserPermission, 'module'> = 'can_view'): boolean {
    if (profile?.role === 'super_admin') return true
    const perm = permissions.find(p => p.module === module)
    if (!perm) return false
    return perm[action] === true
  }

  /**
   * hasAnyPermission — returns true if the user has ANY access to the module.
   * Used for nav visibility: a user can see the nav item if they can at least view.
   */
  function hasAnyPermission(module: string): boolean {
    if (profile?.role === 'super_admin') return true
    const perm = permissions.find(p => p.module === module)
    if (!perm) return false
    return perm.can_view === true || perm.can_create === true || perm.can_edit === true ||
           perm.can_delete === true || perm.can_backdate === true || perm.can_export === true
  }

  /**
   * Check a granular permission key (e.g. "cashbook.view_balance").
   * - super_admin always returns true.
   * - When a super_admin is previewing another user, evaluates against
   *   that user's grants and role instead of the super_admin's own grants.
   * - admin role does NOT auto-bypass.
   */
  function hasGrant(key: string): boolean {
    // When previewing, evaluate as the previewed user
    if (previewingAs !== null && profile?.role === 'super_admin') {
      if (previewProfile?.role === 'super_admin') return true
      return previewGrants.includes(key)
    }
    // Normal evaluation: only super_admin auto-passes
    if (profile?.role === 'super_admin') return true
    return grants.includes(key)
  }

  /**
   * Load another user's profile and grants for preview mode.
   * Only works if the current user is super_admin.
   */
  async function startPreview(userId: string): Promise<void> {
    if (profile?.role !== 'super_admin') return
    const [prof, grantKeys] = await Promise.all([
      fetchProfile(userId),
      fetchGrants(userId),
    ])
    setPreviewingAs(userId)
    setPreviewProfile(prof)
    setPreviewGrants(grantKeys)
  }

  function stopPreview(): void {
    setPreviewingAs(null)
    setPreviewProfile(null)
    setPreviewGrants([])
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        permissions,
        loading,
        signOut,
        hasPermission,
        hasAnyPermission,
        isSuperAdmin: profile?.role === 'super_admin',
        grants,
        hasGrant,
        previewingAs,
        previewProfile,
        previewGrants,
        startPreview,
        stopPreview,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
