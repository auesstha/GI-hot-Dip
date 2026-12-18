export const TASK_TYPES = [
  // Business
  { value: 'payment_collection',  label: 'পেমেন্ট সংগ্রহ',         icon: '💰', group: 'ব্যবসা',      partyType: 'customer' },
  { value: 'outstanding_followup',label: 'বকেয়া ফলো-আপ',           icon: '📋', group: 'ব্যবসা',      partyType: 'customer' },
  { value: 'order_collection',    label: 'অর্ডার সংগ্রহ',           icon: '📦', group: 'ব্যবসা',      partyType: 'customer' },
  { value: 'sales_followup',      label: 'বিক্রয় ফলো-আপ',          icon: '📞', group: 'ব্যবসা',      partyType: 'customer' },
  // Market
  { value: 'market_visit',        label: 'মার্কেট ভিজিট',           icon: '🗺️', group: 'বাজার',       partyType: null },
  { value: 'customer_visit',      label: 'ক্রেতা ভিজিট',            icon: '🏪', group: 'বাজার',       partyType: 'customer' },
  { value: 'new_customer_visit',  label: 'নতুন ক্রেতা ভিজিট',       icon: '🆕', group: 'বাজার',       partyType: null },
  { value: 'delivery_followup',   label: 'ডেলিভারি ফলো-আপ',         icon: '🚚', group: 'বাজার',       partyType: 'customer' },
  // Operations
  { value: 'gi_production',       label: 'জিআই উৎপাদন',             icon: '⚙️', group: 'উৎপাদন',      partyType: null },
  { value: 'bhatti_production',   label: 'ভাট্টি নির্দেশনা',         icon: '🔥', group: 'উৎপাদন',      partyType: null },
  { value: 'supplier_followup',   label: 'সরবরাহকারী ফলো-আপ',       icon: '🏭', group: 'উৎপাদন',      partyType: 'supplier' },
  // Admin
  { value: 'customer_complaint',  label: 'ক্রেতার অভিযোগ',          icon: '❗', group: 'অন্যান্য',    partyType: 'customer' },
  { value: 'quality_complaint',   label: 'মানের অভিযোগ',             icon: '⚠️', group: 'অন্যান্য',    partyType: null },
  { value: 'general_instruction', label: 'সাধারণ নির্দেশনা',         icon: '📝', group: 'অন্যান্য',    partyType: null },
  { value: 'office_work',         label: 'অফিস কাজ',                 icon: '🏢', group: 'অন্যান্য',    partyType: null },
  { value: 'reminder',            label: 'রিমাইন্ডার',               icon: '🔔', group: 'অন্যান্য',    partyType: null },
  { value: 'custom',              label: 'কাস্টম',                   icon: '🎯', group: 'অন্যান্য',    partyType: null },
  // Legacy (backward compat)
  { value: 'general',             label: 'সাধারণ',                   icon: '📝', group: 'অন্যান্য',    partyType: null },
  { value: 'shop_visit',          label: 'শপ ভিজিট',                 icon: '🏪', group: 'বাজার',       partyType: 'customer' },
  { value: 'follow_up',           label: 'ফলো-আপ',                   icon: '📞', group: 'ব্যবসা',      partyType: 'customer' },
]

export const TYPE_MAP = Object.fromEntries(TASK_TYPES.map(t => [t.value, t]))

export const PRIORITIES = [
  { value: 'low',    label: 'কম',     color: 'bg-gray-100 text-gray-600 border-gray-300' },
  { value: 'normal', label: 'সাধারণ', color: 'bg-blue-100 text-blue-700 border-blue-300' },
  { value: 'high',   label: 'উচ্চ',   color: 'bg-orange-100 text-orange-700 border-orange-300' },
  { value: 'urgent', label: 'জরুরি',  color: 'bg-red-100 text-red-700 border-red-300' },
]

export const STATUSES: Record<string, { label: string; color: string }> = {
  assigned:           { label: 'নির্ধারিত',         color: 'bg-gray-100 text-gray-600' },
  pending:            { label: 'নির্ধারিত',         color: 'bg-gray-100 text-gray-600' },
  acknowledged:       { label: 'স্বীকৃত',           color: 'bg-blue-100 text-blue-700' },
  in_progress:        { label: 'চলছে',              color: 'bg-indigo-100 text-indigo-700' },
  submitted:          { label: 'জমা দেওয়া হয়েছে',  color: 'bg-purple-100 text-purple-700' },
  completed:          { label: 'সম্পন্ন',           color: 'bg-green-100 text-green-700' },
  done:               { label: 'সম্পন্ন',           color: 'bg-green-100 text-green-700' },
  follow_up_required: { label: 'ফলো-আপ দরকার',      color: 'bg-yellow-100 text-yellow-700' },
  overdue:            { label: 'বিলম্বিত',          color: 'bg-red-100 text-red-700' },
  unable_to_complete: { label: 'সম্পন্ন সম্ভব নয়', color: 'bg-orange-100 text-orange-700' },
  reopened:           { label: 'পুনরায় খোলা',       color: 'bg-cyan-100 text-cyan-700' },
  cancelled:          { label: 'বাতিল',             color: 'bg-gray-100 text-gray-400' },
}

export const VISIT_RESULTS = [
  { value: 'visited',                label: 'সফলভাবে ভিজিট করা হয়েছে' },
  { value: 'payment_collected',      label: 'পেমেন্ট সংগ্রহ হয়েছে' },
  { value: 'partial_payment',        label: 'আংশিক পেমেন্ট পাওয়া গেছে' },
  { value: 'payment_promised',       label: 'পেমেন্টের প্রতিশ্রুতি দিয়েছে' },
  { value: 'payment_refused',        label: 'পেমেন্ট দিতে অস্বীকার করেছে' },
  { value: 'order_received',         label: 'নতুন অর্ডার পাওয়া গেছে' },
  { value: 'customer_unavailable',   label: 'ক্রেতা পাওয়া যায়নি' },
  { value: 'shop_closed',            label: 'দোকান বন্ধ ছিল' },
  { value: 'customer_interested',    label: 'ক্রেতা আগ্রহী' },
  { value: 'customer_not_interested',label: 'ক্রেতা আগ্রহী নয়' },
  { value: 'complaint_received',     label: 'অভিযোগ পাওয়া গেছে' },
  { value: 'follow_up_required',     label: 'আবার ফলো-আপ দরকার' },
  { value: 'unable_to_complete',     label: 'সম্পন্ন করা সম্ভব হয়নি' },
]

// Which task types need a customer party
export const CUSTOMER_TASK_TYPES = new Set([
  'payment_collection','outstanding_followup','order_collection',
  'sales_followup','customer_visit','delivery_followup',
  'customer_complaint','shop_visit','follow_up',
])

// Which task types need a supplier party
export const SUPPLIER_TASK_TYPES = new Set(['supplier_followup'])

// Which task types show collection fields
export const COLLECTION_TASK_TYPES = new Set(['payment_collection','outstanding_followup'])

// Which task types show order fields
export const ORDER_TASK_TYPES = new Set(['order_collection','sales_followup','delivery_followup','customer_visit'])

export function isActive(status: string) {
  return ['assigned','pending','acknowledged','in_progress','submitted','follow_up_required','reopened','overdue'].includes(status)
}

export function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

export function formatDate(iso: string) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

export function formatBDT(n: number) {
  return '৳' + Math.round(n).toLocaleString()
}
