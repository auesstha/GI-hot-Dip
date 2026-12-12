import { useOnline } from '../hooks/useOnline'

export default function OfflineBanner() {
  const online = useOnline()
  if (online) return null
  return (
    <div className="fixed top-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-[60]">
      <div className="mx-3 mt-2 bg-red-600 text-white text-xs font-semibold text-center py-2 px-4 rounded-2xl shadow-lg flex items-center justify-center gap-2">
        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
        ইন্টারনেট সংযোগ নেই — এন্ট্রি করা যাবে না
      </div>
    </div>
  )
}
