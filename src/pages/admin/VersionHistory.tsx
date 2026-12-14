import { useNavigate } from 'react-router'
import { useAuth } from '../../contexts/AuthContext'
import { CHANGELOG } from '../../data/changelog'
import { Navigate } from 'react-router'

const TYPE_CONFIG = {
  fix:         { label: 'বাগ ফিক্স',    bg: 'bg-red-100',    text: 'text-red-700',    dot: 'bg-red-500' },
  feature:     { label: 'নতুন ফিচার',   bg: 'bg-blue-100',   text: 'text-blue-700',   dot: 'bg-blue-500' },
  improvement: { label: 'উন্নতি',        bg: 'bg-amber-100',  text: 'text-amber-700',  dot: 'bg-amber-500' },
  security:    { label: 'নিরাপত্তা',     bg: 'bg-purple-100', text: 'text-purple-700', dot: 'bg-purple-500' },
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })
}

export default function VersionHistory() {
  const navigate = useNavigate()
  const { profile } = useAuth()

  // Strictly super_admin only
  if (profile?.role !== 'super_admin') {
    return <Navigate to="/dashboard" replace />
  }

  const latest = CHANGELOG[0]

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-800 to-indigo-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-lg font-bold">ভার্সন ইতিহাস</h1>
            <p className="text-xs text-indigo-200">শুধুমাত্র সুপার অ্যাডমিন</p>
          </div>
        </div>
      </div>

      <div className="px-4 py-4 space-y-4 pb-10">

        {/* Current version badge */}
        <div className="bg-indigo-700 text-white rounded-2xl p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-xs text-indigo-300 font-medium">বর্তমান ভার্সন</p>
            <p className="text-2xl font-black tracking-tight">{latest.version}</p>
            <p className="text-xs text-indigo-200 mt-0.5">{formatDate(latest.date)}</p>
          </div>
          <div className="text-5xl opacity-20 font-black select-none">AMA</div>
        </div>

        {/* Changelog entries */}
        {CHANGELOG.map((entry, idx) => (
          <div key={entry.version} className="bg-white rounded-2xl shadow-sm overflow-hidden border border-gray-100">
            {/* Version header */}
            <div className={`px-4 py-3 flex items-center justify-between ${idx === 0 ? 'bg-indigo-50 border-b border-indigo-100' : 'border-b border-gray-100'}`}>
              <div className="flex items-center gap-2">
                <span className={`font-black text-base ${idx === 0 ? 'text-indigo-700' : 'text-gray-700'}`}>
                  {entry.version}
                </span>
                {idx === 0 && (
                  <span className="bg-indigo-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">সর্বশেষ</span>
                )}
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-gray-700">{entry.title}</p>
                <p className="text-xs text-gray-400">{formatDate(entry.date)}</p>
              </div>
            </div>

            {/* Changes list */}
            <div className="divide-y divide-gray-50">
              {entry.changes.map((change, cidx) => {
                const cfg = TYPE_CONFIG[change.type]
                return (
                  <div key={cidx} className="px-4 py-3 flex items-start gap-3">
                    <div className={`mt-1 flex-shrink-0 w-2 h-2 rounded-full ${cfg.dot}`} />
                    <div className="flex-1 min-w-0">
                      <span className={`inline-block text-xs font-bold px-1.5 py-0.5 rounded-md mr-2 ${cfg.bg} ${cfg.text}`}>
                        {cfg.label}
                      </span>
                      <span className="text-sm text-gray-700">{change.text}</span>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Footer: change count */}
            <div className="px-4 py-2 bg-gray-50 border-t border-gray-100">
              <p className="text-xs text-gray-400">{entry.changes.length}টি পরিবর্তন</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
