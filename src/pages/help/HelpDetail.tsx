import { useParams, useNavigate } from 'react-router-dom';
import { HELP_CATEGORIES } from '../../data/helpContent';

const COLOR_MAP: Record<string, { header: string; stepBg: string; stepNum: string }> = {
  green:  { header: 'from-green-700 to-green-500',   stepBg: 'bg-green-50',  stepNum: 'bg-green-600' },
  blue:   { header: 'from-blue-800 to-blue-600',     stepBg: 'bg-blue-50',   stepNum: 'bg-blue-700'  },
  purple: { header: 'from-purple-700 to-purple-500', stepBg: 'bg-purple-50', stepNum: 'bg-purple-600' },
  red:    { header: 'from-rose-700 to-rose-500',     stepBg: 'bg-rose-50',   stepNum: 'bg-rose-600'  },
};

export default function HelpDetail() {
  const { topicId } = useParams<{ topicId: string }>();
  const navigate = useNavigate();

  let topic = null;
  let color = 'blue';

  for (const cat of HELP_CATEGORIES) {
    const found = cat.topics.find(t => t.id === topicId);
    if (found) {
      topic = found;
      color = cat.color;
      break;
    }
  }

  if (!topic) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-500 mb-4">বিষয়টি পাওয়া যায়নি</p>
          <button onClick={() => navigate('/help')} className="text-blue-600 font-medium">
            ফিরে যান
          </button>
        </div>
      </div>
    );
  }

  const c = COLOR_MAP[color] ?? COLOR_MAP.blue;

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className={`bg-gradient-to-br ${c.header} px-4 pt-14 pb-8`}>
        <div className="flex items-center gap-3 mb-4">
          <button
            onClick={() => navigate('/help')}
            className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center press"
          >
            <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
          <span className="text-white/70 text-sm">ব্যবহার নির্দেশিকা</span>
        </div>
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center text-3xl">
            {topic.icon}
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">{topic.title}</h1>
            <p className="text-white/75 text-sm mt-1">{topic.summary}</p>
          </div>
        </div>
      </div>

      {/* Steps */}
      <div className="px-4 py-5 space-y-3 pb-28">
        <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-4">
          ধাপে ধাপে নির্দেশনা
        </h2>
        {topic.steps.map((step, idx) => (
          <div key={idx} className={`${c.stepBg} rounded-2xl px-4 py-4`}>
            <div className="flex items-start gap-3">
              <div className={`w-7 h-7 ${c.stepNum} rounded-full flex items-center justify-center flex-shrink-0 mt-0.5`}>
                <span className="text-white text-xs font-bold">{idx + 1}</span>
              </div>
              <div className="flex-1">
                <div className="font-semibold text-gray-800 text-sm mb-1">{step.title}</div>
                <p className="text-gray-600 text-sm leading-relaxed whitespace-pre-line">{step.body}</p>
              </div>
            </div>
          </div>
        ))}

        {/* Navigation hint */}
        <div className="bg-white rounded-2xl px-4 py-4 mt-4 shadow-sm">
          <p className="text-gray-500 text-sm text-center">আরও বিষয় দেখতে নির্দেশিকা তালিকায় ফিরে যান</p>
          <button
            onClick={() => navigate('/help')}
            className="w-full mt-3 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium text-sm press"
          >
            ← সব বিষয় দেখুন
          </button>
        </div>
      </div>
    </div>
  );
}
