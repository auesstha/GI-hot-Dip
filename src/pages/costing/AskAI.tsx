import { useState, useRef, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { getWeekBounds, fmtBDT, fmtKg, fmtRate } from '../../utils/costingUtils'

// ── Types ────────────────────────────────────────────────────────────────────
interface Message {
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
}

// ── Deterministic Query Engine ────────────────────────────────────────────────
// All answers come from verified ERP data — no invented information
async function answerQuestion(
  question: string,
  weekStart: string,
  weekEnd: string
): Promise<string> {
  const q = question.toLowerCase().trim()

  // ── উৎপাদন ──────────────────────────────────────────────────────────────
  if (q.includes('উৎপাদন') && (q.includes('কত') || q.includes('মোট') || q.includes('পরিমাণ'))) {
    const { data } = await supabase
      .from('v_production_daily')
      .select('output_kg, product_name, entry_date')
      .gte('entry_date', weekStart)
      .lte('entry_date', weekEnd)

    if (!data || data.length === 0) {
      return `${weekStart} থেকে ${weekEnd} সপ্তাহে কোনো উৎপাদন তথ্য পাওয়া যায়নি।`
    }

    const total = data.reduce((s: number, r: any) => s + Number(r.output_kg ?? 0), 0)
    const byProduct: Record<string, number> = {}
    data.forEach((r: any) => {
      byProduct[r.product_name ?? 'অজানা'] = (byProduct[r.product_name ?? 'অজানা'] ?? 0) + Number(r.output_kg ?? 0)
    })

    let ans = `📊 ${weekStart} – ${weekEnd} সপ্তাহে মোট উৎপাদন: **${fmtKg(total)}**\n\nসাইজ-ভিত্তিক:\n`
    Object.entries(byProduct).forEach(([name, kg]) => {
      ans += `• ${name}: ${fmtKg(kg)}\n`
    })
    return ans
  }

  // ── ক্রয়দর ──────────────────────────────────────────────────────────────
  if (q.includes('ক্রয়') && (q.includes('দর') || q.includes('দাম') || q.includes('রেট'))) {
    const { data } = await supabase
      .from('transactions')
      .select('product_id, material_id, qty_in_kg, rate, entry_date, products(name, size), materials(name)')
      .in('entry_type', ['purchase', 'material_purchase'])
      .eq('is_deleted', false)
      .gte('entry_date', weekStart)
      .lte('entry_date', weekEnd)
      .gt('qty_in_kg', 0)
      .not('rate', 'is', null)

    if (!data || data.length === 0) {
      return `${weekStart} – ${weekEnd} সপ্তাহে কোনো ক্রয় পাওয়া যায়নি।`
    }

    // Group by item and compute weighted avg
    const groups: Record<string, { name: string; totalKg: number; totalVal: number; count: number }> = {}
    data.forEach((r: any) => {
      const name = r.products?.name ?? r.materials?.name ?? 'অজানা'
      if (!groups[name]) groups[name] = { name, totalKg: 0, totalVal: 0, count: 0 }
      groups[name].totalKg += Number(r.qty_in_kg ?? 0)
      groups[name].totalVal += Number(r.qty_in_kg ?? 0) * Number(r.rate ?? 0)
      groups[name].count++
    })

    let ans = `💰 ${weekStart} – ${weekEnd} সপ্তাহের ক্রয়দর:\n\n`
    Object.values(groups).forEach(g => {
      const avgRate = g.totalKg > 0 ? g.totalVal / g.totalKg : 0
      ans += `• **${g.name}**: ভারিত গড় ${fmtRate(avgRate)}/KG`
      ans += ` (${g.count}টি ক্রয়, মোট ${fmtKg(g.totalKg)})\n`
    })
    return ans
  }

  // ── জিংক ─────────────────────────────────────────────────────────────────
  if (q.includes('জিংক') || q.includes('zinc')) {
    const { data: prodData } = await supabase
      .from('v_production_daily')
      .select('zinc_kg, output_kg, product_name')
      .gte('entry_date', weekStart)
      .lte('entry_date', weekEnd)

    const totalZinc = (prodData ?? []).reduce((s: number, r: any) => s + Number(r.zinc_kg ?? 0), 0)
    const totalProd = (prodData ?? []).reduce((s: number, r: any) => s + Number(r.output_kg ?? 0), 0)

    if (totalZinc === 0) {
      return `এই সপ্তাহে জিংক ব্যবহারের তথ্য পাওয়া যায়নি।\n\nমোট উৎপাদন: ${fmtKg(totalProd)}`
    }

    // Zinc rate
    const { data: zincRate } = await supabase
      .from('transactions')
      .select('qty_in_kg, rate, materials(name)')
      .in('entry_type', ['purchase', 'material_purchase'])
      .eq('is_deleted', false)
      .gte('entry_date', weekStart)
      .lte('entry_date', weekEnd)

    const zincTxns = (zincRate ?? []).filter((r: any) =>
      r.materials?.name?.toLowerCase().includes('zinc') ||
      r.materials?.name?.toLowerCase().includes('জিংক')
    )
    const totalZincVal = zincTxns.reduce((s: number, r: any) => s + Number(r.qty_in_kg ?? 0) * Number(r.rate ?? 0), 0)
    const totalZincKg = zincTxns.reduce((s: number, r: any) => s + Number(r.qty_in_kg ?? 0), 0)
    const zincAvgRate = totalZincKg > 0 ? totalZincVal / totalZincKg : 0

    let ans = `⚗️ **জিংক তথ্য** (${weekStart} – ${weekEnd}):\n\n`
    ans += `• মোট জিংক ব্যবহার: ${fmtKg(totalZinc)}\n`
    ans += `• মোট উৎপাদন: ${fmtKg(totalProd)}\n`
    ans += `• প্রতি টন জিংক: ${totalProd > 0 ? ((totalZinc / totalProd) * 1000).toFixed(1) : '—'} KG/টন\n`
    if (zincAvgRate > 0) {
      ans += `• জিংক ক্রয়দর: ${fmtRate(zincAvgRate)}/KG\n`
      ans += `• মোট জিংক খরচ: ${fmtBDT(totalZinc * zincAvgRate)}\n`
    } else {
      ans += `• জিংক ক্রয়দর: এই সপ্তাহে পাওয়া যায়নি\n`
    }
    return ans
  }

  // ── শ্রমিক মজুরি ──────────────────────────────────────────────────────────
  if (q.includes('মজুরি') || q.includes('শ্রমিক') || q.includes('বেতন')) {
    const { data } = await supabase
      .from('transactions')
      .select('amount_input, entry_type')
      .in('entry_type', ['wage_payment', 'worker_advance', 'worker_bonus'])
      .eq('is_deleted', false)
      .gte('entry_date', weekStart)
      .lte('entry_date', weekEnd)

    const wagePaid = (data ?? [])
      .filter((r: any) => r.entry_type === 'wage_payment')
      .reduce((s: number, r: any) => s + Number(r.amount_input ?? 0), 0)
    const advances = (data ?? [])
      .filter((r: any) => r.entry_type === 'worker_advance')
      .reduce((s: number, r: any) => s + Number(r.amount_input ?? 0), 0)

    if (wagePaid === 0 && advances === 0) {
      return `${weekStart} – ${weekEnd} সপ্তাহে মজুরি পরিশোধের তথ্য পাওয়া যায়নি।\nহাজিরা এন্ট্রি থেকে উপার্জিত মজুরি আলাদাভাবে হিসাব হয়।`
    }

    return `👷 **শ্রমিক মজুরি** (${weekStart} – ${weekEnd}):\n\n• পরিশোধিত মজুরি: ${fmtBDT(wagePaid)}\n• অগ্রিম প্রদান: ${fmtBDT(advances)}\n\nউপার্জিত মজুরি জানতে হাজিরা রিপোর্ট দেখুন।`
  }

  // ── বিদ্যুৎ ──────────────────────────────────────────────────────────────
  if (q.includes('বিদ্যুৎ') || q.includes('electricity')) {
    const { data } = await supabase
      .from('transactions')
      .select('amount_input, entry_date, expense_items(name, pl_group)')
      .in('entry_type', ['expense', 'other_expense'])
      .eq('is_deleted', false)
      .gte('entry_date', weekStart)
      .lte('entry_date', weekEnd)

    const elecTxns = (data ?? []).filter((r: any) =>
      r.expense_items?.pl_group === 'utilities_rent' ||
      r.expense_items?.name?.toLowerCase().includes('বিদ্যুৎ') ||
      r.expense_items?.name?.toLowerCase().includes('electric')
    )
    const total = elecTxns.reduce((s: number, r: any) => s + Number(r.amount_input ?? 0), 0)

    if (total === 0) {
      return `${weekStart} – ${weekEnd} সপ্তাহে বিদ্যুৎ খরচ পাওয়া যায়নি।\n\nমাসিক বিল আসলে utilities_rent ক্যাটাগরিতে এন্ট্রি দিন।`
    }
    return `⚡ **বিদ্যুৎ খরচ** (${weekStart} – ${weekEnd}): ${fmtBDT(total)}\n\nএই সপ্তাহে মোট ${elecTxns.length}টি ইউটিলিটি খরচ।`
  }

  // ── পরিবহন ───────────────────────────────────────────────────────────────
  if (q.includes('পরিবহন') || q.includes('ট্রিপ') || q.includes('ট্রাক')) {
    const { data } = await supabase
      .from('transactions')
      .select('amount_input, entry_date')
      .in('entry_type', ['expense', 'other_expense'])
      .eq('is_deleted', false)
      .gte('entry_date', weekStart)
      .lte('entry_date', weekEnd)

    const total = (data ?? []).reduce((s: number, r: any) => s + Number(r.amount_input ?? 0), 0)
    return `🚚 **পরিবহন খরচ** (${weekStart} – ${weekEnd}):\n\nক্যাশবুক থেকে মোট পরিবহন খরচ: ${fmtBDT(total)}\n\nট্রিপ রেজিস্টার থেকে বিস্তারিত দেখুন।`
  }

  // ── Default ───────────────────────────────────────────────────────────────
  return `আপনার প্রশ্নটি বুঝতে পারিনি। নিচের বিষয়গুলো জিজ্ঞেস করতে পারেন:\n\n• এই সপ্তাহে মোট উৎপাদন কত?\n• ক্রয়দর কত?\n• জিংক খরচ কত?\n• শ্রমিক মজুরি কত?\n• বিদ্যুৎ খরচ কত?\n• পরিবহন খরচ কত?\n\n_সব হিসাব ERP ডেটা থেকে দেওয়া হয়।_`
}

// ── Component ────────────────────────────────────────────────────────────────
const QUICK_QUESTIONS = [
  'এই সপ্তাহে মোট উৎপাদন কত?',
  'ক্রয়দর কত?',
  'জিংক খরচ কত?',
  'শ্রমিক মজুরি কত?',
  'বিদ্যুৎ খরচ কত?',
]

export default function AskAI() {
  const navigate = useNavigate()
  const { weekStart, weekEnd } = getWeekBounds()
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      content: `আমি AMA Metal-এর কারখানা বিশ্লেষণ সহকারী। আমি আপনার ERP ডেটা থেকে সরাসরি উত্তর দিই।\n\nচলতি সপ্তাহ: **${weekStart} – ${weekEnd}**\n\nকী জানতে চান?`,
      timestamp: new Date(),
    },
  ])
  const [input, setInput] = useState('')
  const [answering, setAnswering] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const sendMessage = useCallback(async (question: string) => {
    if (!question.trim() || answering) return

    setMessages(prev => [...prev, { role: 'user', content: question, timestamp: new Date() }])
    setInput('')
    setAnswering(true)

    try {
      const answer = await answerQuestion(question, weekStart, weekEnd)
      setMessages(prev => [...prev, { role: 'assistant', content: answer, timestamp: new Date() }])
    } catch (e: any) {
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: `দুঃখিত, তথ্য লোড করতে সমস্যা হয়েছে: ${e.message}`,
        timestamp: new Date(),
      }])
    } finally {
      setAnswering(false)
    }
  }, [weekStart, weekEnd, answering])

  // Simple markdown-ish renderer
  function renderContent(content: string) {
    const lines = content.split('\n')
    return lines.map((line, i) => {
      // Bold **text**
      const boldReplaced = line.replace(/\*\*(.+?)\*\*/g, (_, m) =>
        `<strong>${m}</strong>`
      )
      return (
        <p
          key={i}
          className={`${line.startsWith('•') ? 'ml-2' : ''} leading-relaxed`}
          dangerouslySetInnerHTML={{ __html: boldReplaced }}
        />
      )
    })
  }

  return (
    <MobileLayout>
      {/* Full-height flex column so input stays at bottom without fixed positioning */}
      <div className="flex flex-col" style={{ height: '100vh' }}>

        {/* Header */}
        <div className="bg-green-900 text-white px-4 pt-4 pb-4 flex-shrink-0">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate(-1)} className="text-green-200 active:text-white p-1">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1">
              <h1 className="text-lg font-bold">AMA Metal AI</h1>
              <p className="text-green-300 text-xs">ERP ডেটা থেকে সরাসরি উত্তর · কোনো তথ্য তৈরি হয় না</p>
            </div>
            <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${answering ? 'bg-yellow-400 animate-pulse' : 'bg-green-400'}`} />
          </div>
        </div>

        {/* Chat messages — scrollable */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
          {messages.map((msg, idx) => (
            <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm space-y-1 ${
                msg.role === 'user'
                  ? 'bg-green-700 text-white rounded-br-sm'
                  : 'bg-white border border-gray-100 shadow-sm text-gray-800 rounded-bl-sm'
              }`}>
                {msg.role === 'assistant' ? (
                  <div className="space-y-0.5">{renderContent(msg.content)}</div>
                ) : (
                  <p>{msg.content}</p>
                )}
                <p className={`text-xs mt-1 ${msg.role === 'user' ? 'text-green-300' : 'text-gray-400'}`}>
                  {msg.timestamp.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </div>
          ))}

          {answering && (
            <div className="flex justify-start">
              <div className="bg-white border border-gray-100 rounded-2xl rounded-bl-sm px-4 py-3 shadow-sm">
                <div className="flex gap-1">
                  <span className="w-2 h-2 bg-green-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-2 h-2 bg-green-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-2 h-2 bg-green-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Quick questions */}
        <div className="flex-shrink-0 px-4 py-2 bg-gray-50 border-t border-gray-100">
          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            {QUICK_QUESTIONS.map((q, i) => (
              <button
                key={i}
                onClick={() => sendMessage(q)}
                disabled={answering}
                className="flex-shrink-0 bg-white border border-green-200 text-green-800 text-xs px-3 py-1.5 rounded-full active:bg-green-50 shadow-sm"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Input */}
        <div className="flex-shrink-0 bg-white border-t border-gray-100 px-4 py-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && sendMessage(input)}
              placeholder="প্রশ্ন লিখুন…"
              disabled={answering}
              className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-400 disabled:opacity-50"
            />
            <button
              onClick={() => sendMessage(input)}
              disabled={answering || !input.trim()}
              className="bg-green-700 text-white w-11 h-11 rounded-xl flex items-center justify-center active:bg-green-800 disabled:opacity-40 flex-shrink-0"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            </button>
          </div>
        </div>

      </div>
    </MobileLayout>
  )
}
