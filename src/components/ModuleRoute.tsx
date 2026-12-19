import { Navigate } from 'react-router'
import { ReactNode } from 'react'
import { useAuth } from '../contexts/AuthContext'

interface Props {
  /** One or more module keys — user needs hasAnyPermission for at least one */
  modules: string | string[]
  children: ReactNode
}

/**
 * Guards a route so that only users with the required module permission can access it.
 * Super Admin always passes. Admin and Staff must have hasAnyPermission for at least one
 * of the listed modules — admin role does NOT auto-bypass.
 * Unauthenticated / inactive users are handled by ProtectedRoute (wraps this in App.tsx).
 */
export default function ModuleRoute({ modules, children }: Props) {
  const { isSuperAdmin, loading, hasAnyPermission } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-blue-50">
        <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  // Only super_admin bypasses module checks
  if (isSuperAdmin) return <>{children}</>

  const moduleList = Array.isArray(modules) ? modules : [modules]
  const allowed = moduleList.some(m => hasAnyPermission(m))

  if (!allowed) return <Navigate to="/dashboard" replace />

  return <>{children}</>
}
