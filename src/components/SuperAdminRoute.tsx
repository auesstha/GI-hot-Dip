import { Navigate } from 'react-router'
import { ReactNode } from 'react'
import { useAuth } from '../contexts/AuthContext'

/** Guards a route so only super_admin can access it. Everyone else is redirected to /dashboard. */
export default function SuperAdminRoute({ children }: { children: ReactNode }) {
  const { isSuperAdmin, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-blue-50">
        <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!isSuperAdmin) return <Navigate to="/dashboard" replace />

  return <>{children}</>
}
