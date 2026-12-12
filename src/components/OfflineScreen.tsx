import { useOnline } from '../hooks/useOnline'

export default function OfflineScreen() {
  const online = useOnline()
  if (online) return null

  return (
    <div className="fixed inset-0 z-50 bg-gray-900/60 flex items-center justify-center pointer-events-none">
      <div className="bg-white rounded-3xl shadow-2xl p-8 mx-6 text-center max-w-xs pointer-events-auto">
        <div className="text-5xl mb-4 animate-pulse">📡</div>
        <h2 className="text-lg font-bold text-gray-800 mb-2">ইন্টারনেট সংযোগ নেই</h2>
        <p className="text-sm text-gray-500">
          সংযোগ পুনরুদ্ধার হলে স্বয়ংক্রিয়ভাবে চালু হবে
        </p>
        <div className="mt-5 flex justify-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-red-400 animate-bounce [animation-delay:0ms]" />
          <span className="w-2 h-2 rounded-full bg-red-400 animate-bounce [animation-delay:150ms]" />
          <span className="w-2 h-2 rounded-full bg-red-400 animate-bounce [animation-delay:300ms]" />
        </div>
      </div>
    </div>
  )
}
