import { BrowserRouter, Routes, Route, Navigate } from 'react-router'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import Pending from './pages/auth/Pending'
import Dashboard from './pages/Dashboard'
import UserPanel from './pages/admin/UserPanel'
import EntrySelector from './pages/entry/EntrySelector'
import CashbookForm from './pages/entry/CashbookForm'
import CashbookList from './pages/entry/CashbookList'

// Must be inside AuthProvider to call useAuth
function RootRedirect() {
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
  return <Navigate to="/dashboard" replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* Public */}
          <Route path="/"         element={<RootRedirect />} />
          <Route path="/login"    element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/pending"  element={<Pending />} />

          {/* App */}
          <Route path="/dashboard"      element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/entry"          element={<ProtectedRoute><EntrySelector /></ProtectedRoute>} />
          <Route path="/entry/cashbook" element={<ProtectedRoute><CashbookForm /></ProtectedRoute>} />
          <Route path="/ledger/cashbook" element={<ProtectedRoute><CashbookList /></ProtectedRoute>} />

          {/* Admin */}
          <Route path="/admin/users" element={<AdminRoute><UserPanel /></AdminRoute>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
