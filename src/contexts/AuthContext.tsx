import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { User } from '@supabase/supabase-js'
import { supabase } from '../supabase'

export interface Profile {
  id: string
  email: string
  full_name: string | null
  role: 'super_admin' | 'admin' | 'staff' | null
  status: 'pending' | 'active' | 'inactive' | 'deleted'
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [permissions, setPermissions] = useState<UserPermission[]>([])
  const [loading, setLoading] = useState(true)

  async function loadUser(u: User) {
    const [prof, perms] = await Promise.all([fetchProfile(u.id), fetchPermissions(u.id)])
    setProfile(prof)
    setPermissions(perms)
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
  }

  function hasPermission(module: string, action: keyof Omit<UserPermission, 'module'> = 'can_view'): boolean {
    if (profile?.role === 'super_admin' || profile?.role === 'admin') return true
    const perm = permissions.find(p => p.module === module)
    if (!perm) return false
    return perm[action]
  }

  function hasAnyPermission(module: string): boolean {
    if (profile?.role === 'super_admin' || profile?.role === 'admin') return true
    const perm = permissions.find(p => p.module === module)
    if (!perm) return false
    return perm.can_view || perm.can_create || perm.can_edit || perm.can_delete || perm.can_backdate || perm.can_export
  }

  return (
    <AuthContext.Provider value={{ user, profile, permissions, loading, signOut, hasPermission, hasAnyPermission }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
