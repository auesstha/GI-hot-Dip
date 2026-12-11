import { useState } from 'react'
import type { ProfileWithPerms } from './types'

interface Props {
  user: ProfileWithPerms
  variant: 'pending' | 'active' | 'inactive'
  onApprove?: (u: ProfileWithPerms) => void
  onEdit?: (u: ProfileWithPerms) => void
  onDeactivate?: (u: ProfileWithPerms) => void
  onReactivate?: (u: ProfileWithPerms) => void
  onReject?: (u: ProfileWithPerms) => void
}

function initials(name: string | null, email: string): string {
  if (name) return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
  return email.slice(0, 2).toUpperCase()
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('bn-BD', {
    day: 'numeric', month: 'short', year: 'numeric',
  })
}

export default function UserCard({ user, variant, onApprove, onEdit, onDeactivate, onReactivate, onReject }: Props) {
  const [confirmAction, setConfirmAction] = useState<'reject' | 'deactivate' | null>(null)

  function roleBadge() {
    if (variant === 'pending') return <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">অপেক্ষমাণ</span>
    if (user.role === 'admin') return <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">অ্যাডমিন</span>
    if (user.role === 'staff') return <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">স্টাফ</span>
    return null
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 mb-3">
      {/* Top row */}
      <div className="flex items-start gap-3 mb-3">
        <div className="w-10 h-10 rounded-full bg-blue-700 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">
          {initials(user.full_name, user.email)}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-gray-800 truncate">
              {user.full_name ?? '—'}
            </span>
            {roleBadge()}
          </div>
          <p className="text-xs text-gray-500 truncate">{user.email}</p>
          <p className="text-xs text-gray-400 mt-0.5">নিবন্ধন: {formatDate(user.created_at)}</p>
        </div>
      </div>

      {/* Confirm row */}
      {confirmAction && (
        <div className="flex items-center gap-2 mb-3 bg-red-50 rounded-xl px-3 py-2">
          <span className="text-sm text-red-700 flex-1">
            {confirmAction === 'reject' ? 'প্রত্যাখ্যান নিশ্চিত করুন?' : 'নিষ্ক্রিয় করুন নিশ্চিত?'}
          </span>
          <button
            onClick={() => {
              if (confirmAction === 'reject') onReject?.(user)
              if (confirmAction === 'deactivate') onDeactivate?.(user)
              setConfirmAction(null)
            }}
            className="text-sm bg-red-600 text-white px-3 py-1 rounded-lg"
          >
            হ্যাঁ
          </button>
          <button
            onClick={() => setConfirmAction(null)}
            className="text-sm border border-gray-300 text-gray-600 px-3 py-1 rounded-lg"
          >
            না
          </button>
        </div>
      )}

      {/* Action buttons */}
      {!confirmAction && (
        <div className="flex gap-2 flex-wrap">
          {variant === 'pending' && (
            <>
              <button
                onClick={() => onApprove?.(user)}
                className="flex-1 h-10 bg-blue-700 text-white rounded-xl text-sm font-medium"
              >
                অনুমোদন করুন
              </button>
              <button
                onClick={() => setConfirmAction('reject')}
                className="flex-1 h-10 bg-red-50 text-red-600 border border-red-200 rounded-xl text-sm font-medium"
              >
                প্রত্যাখ্যান
              </button>
            </>
          )}

          {variant === 'active' && (
            <>
              <button
                onClick={() => onEdit?.(user)}
                className="flex-1 h-10 bg-gray-100 text-gray-700 rounded-xl text-sm font-medium"
              >
                অনুমতি সম্পাদনা
              </button>
              <button
                onClick={() => setConfirmAction('deactivate')}
                className="h-10 bg-orange-50 text-orange-600 border border-orange-200 rounded-xl px-3 text-sm font-medium"
              >
                নিষ্ক্রিয়
              </button>
            </>
          )}

          {variant === 'inactive' && (
            <button
              onClick={() => onReactivate?.(user)}
              className="flex-1 h-10 bg-green-50 text-green-700 border border-green-200 rounded-xl text-sm font-medium"
            >
              পুনরায় সক্রিয় করুন
            </button>
          )}
        </div>
      )}
    </div>
  )
}
