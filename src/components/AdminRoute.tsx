import { Navigate } from 'react-router'
import { ReactNode } from 'react'
import { useAuth } from '../contexts/AuthContext'

export default function AdminRoute({ children }: { children: ReactNode }) {
  const { user, profile, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-blue-50">
        <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) return <Navigate to="/login" replace />
  if (!profile || profile.status !== 'active') return <Navigate to="/pending" replace />
  if (profile.role !== 'super_admin') return <Navigate to="/dashboard" replace />

  return <>{children}</>
}
