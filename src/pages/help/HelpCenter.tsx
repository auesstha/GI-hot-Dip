import { useNavigate } from 'react-router-dom';
import { HELP_CATEGORIES } from '../../data/helpContent';

const COLOR_MAP: Record<string, { header: string; badge: string; icon: string }> = {
  green:  { header: 'from-green-700 to-green-500',  badge: 'bg-green-100 text-green-700',  icon: 'bg-green-50' },
  blue:   { header: 'from-blue-800 to-blue-600',    badge: 'bg-blue-100 text-blue-700',    icon: 'bg-blue-50'  },
  purple: { header: 'from-purple-700 to-purple-500', badge: 'bg-purple-100 text-purple-700', icon: 'bg-purple-50' },
  red:    { header: 'from-rose-700 to-rose-500',    badge: 'bg-rose-100 text-rose-700',    icon: 'bg-rose-50'  },
};

export default function HelpCenter() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-gradient-to-br from-indigo-800 to-indigo-600 px-4 pt-14 pb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center press"
          >
            <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
          <div>
            <h1 className="text-xl font-bold text-white">ব্যবহার নির্দেশিকা</h1>
            <p className="text-indigo-200 text-sm">সব ফিচারের ধাপে ধাপে গাইড</p>
          </div>
        </div>
      </div>

      {/* Categories */}
      <div className="px-4 py-4 space-y-6 pb-28">
        {HELP_CATEGORIES.map(cat => {
          const c = COLOR_MAP[cat.color] ?? COLOR_MAP.blue;
          return (
            <div key={cat.id}>
              <div className="flex items-center gap-2 mb-3">
                <span className={`text-xs font-semibold px-3 py-1 rounded-full ${c.badge}`}>
                  {cat.title}
                </span>
              </div>
              <div className="space-y-2">
                {cat.topics.map(topic => (
                  <button
                    key={topic.id}
                    onClick={() => navigate(`/help/${topic.id}`)}
                    className="w-full bg-white rounded-2xl px-4 py-3.5 flex items-center gap-3 shadow-sm press text-left"
                  >
                    <div className={`w-11 h-11 rounded-xl ${c.icon} flex items-center justify-center text-xl flex-shrink-0`}>
                      {topic.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-gray-800 text-sm">{topic.title}</div>
                      <div className="text-xs text-gray-500 mt-0.5 line-clamp-1">{topic.summary}</div>
                    </div>
                    <svg className="w-4 h-4 text-gray-400 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          );
        })}

        {/* Footer note */}
        <div className="bg-indigo-50 rounded-2xl px-4 py-4 text-center">
          <p className="text-indigo-700 text-sm font-medium">সমস্যা হলে অ্যাডমিনের সাথে যোগাযোগ করুন</p>
          <p className="text-indigo-500 text-xs mt-1">সুপার অ্যাডমিন: au.esstha@gmail.com</p>
        </div>
      </div>
    </div>
  );
}
