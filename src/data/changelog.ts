export interface ChangeEntry {
  version: string        // e.g. "v1.4.2"
  date: string           // ISO date "2026-12-14"
  title: string          // short Bengali title
  changes: {
    type: 'fix' | 'feature' | 'improvement' | 'security'
    text: string
  }[]
}

export const CHANGELOG: ChangeEntry[] = [
  {
    version: 'v1.9.0',
    date: '2026-12-17',
    title: 'স্বয়ংক্রিয় সাপ্তাহিক মজুরি বিল সিস্টেম',
    changes: [
      { type: 'feature', text: 'দৈনিক হাজিরা এন্ট্রি — একসাথে সব শ্রমিকের হাজিরা দিন' },
      { type: 'feature', text: 'সাপ্তাহিক মজুরি বিল — স্বয়ংক্রিয় হিসাব, ওভারটাইম, অগ্রিম কর্তন' },
      { type: 'feature', text: 'বিভাগভিত্তিক ফিল্টার — GI উৎপাদন ও ভাট্টি আলাদা' },
      { type: 'feature', text: 'Excel ও প্রিন্ট এক্সপোর্ট সাপোর্ট' },
      { type: 'fix',     text: 'Cloudflare deploy সমস্যা সমাধান — সঠিক worker-এ deploy হচ্ছে' },
      { type: 'fix',     text: 'দৈনিক হাজিরা বাটন কাজ করছে — /entry/daily-attendance রুট সংযুক্ত' },
    ],
  },
  {
    version: 'v1.8.0',
    date: '2026-12-15',
    title: 'কাজের তালিকা, লেজার ফিক্স ও একাধিক পণ্য ক্রয়',
    changes: [
      { type: 'feature',     text: 'ড্যাশবোর্ডে "কাজের তালিকা" শর্টকাট যোগ করা হয়েছে দ্রুত এক্সেস বিভাগে' },
      { type: 'fix',         text: 'সরবরাহকারী ও ক্রেতা লেজারে এন্ট্রি না দেখানোর সমস্যা সমাধান — v_supplier_ledger ও v_customer_ledger ভিউ পুনর্নির্মাণ' },
      { type: 'fix',         text: 'P&L ফাংশনে pl_group কলাম না পাওয়ার ত্রুটি সমাধান' },
      { type: 'feature',     text: 'একাধিক পণ্য ক্রয় ফর্ম যোগ করা হয়েছে — একজন সরবরাহকারী থেকে একসাথে একাধিক সাইজ কেনা যাবে' },
      { type: 'feature',     text: 'উৎপাদন লগে ডুপ্লিকেট এন্ট্রি প্রতিরোধ — একই তারিখে একই পণ্য দুইবার দেওয়া যাবে না' },
      { type: 'improvement', text: 'ব্ল্যাক ওয়্যার → এমএস ওয়্যার নাম পরিবর্তন করা হয়েছে সকল স্ক্রিনে' },
      { type: 'feature',     text: 'সরবরাহকারী তালিকায় ৮টি নতুন সরবরাহকারী যোগ করা হয়েছে' },
      { type: 'fix',         text: 'মার্কেট অর্ডারে লাইভ স্টক লোড না হওয়ার সমস্যা সমাধান (v_market_stock_live ভিউ তৈরি)' },
    ],
  },
  {
    version: 'v1.6.0',
    date: '2026-12-14',
    title: 'ওয়্যার টাইপ সিলেক্টর ও পার্টি সেভ ফিক্স',
    changes: [
      { type: 'feature',     text: 'অর্ডার এন্ট্রিতে জিআই ওয়্যার / ব্ল্যাক ওয়্যার টগল যোগ করা হয়েছে — জিআই সিলেক্ট করলে শুধু সাইজ (SWG) দেখাবে' },
      { type: 'fix',         text: 'পার্টি সেভ ব্যর্থ হত "permission denied for table parties" — Supabase RLS ও GRANT পারমিশন ঠিক করা হয়েছে' },
      { type: 'improvement', text: 'Master data (parties, products, materials ইত্যাদি) এখন admin রোলেও সেভ করা যাবে, শুধু super_admin নয়' },
      { type: 'feature',     text: 'ভার্সন ইতিহাস পেজ যোগ করা হয়েছে — সাইডবারে super admin নামের নিচে ভার্সন নম্বর দেখাবে' },
    ],
  },
  {
    version: 'v1.5.0',
    date: '2026-12-14',
    title: 'বাগ ফিক্স ও কালেকশন বাটন',
    changes: [
      { type: 'fix',     text: 'অর্ডারে বাকি পিস সংখ্যা ভুল দেখাত — প্রতিটি আইটেমের kg_per_piece দিয়ে আলাদাভাবে হিসাব করা হচ্ছে এখন' },
      { type: 'fix',     text: 'ডেলিভারি ইতিহাসে পিস সংখ্যা হার্ডকোডেড ৫০ দিয়ে ভাগ হত — ঠিক করা হয়েছে' },
      { type: 'fix',     text: 'ডেলিভারি রেকর্ড করলে স্টক ঘাটতি স্ট্যাটাস মুছে যেত — এখন সংরক্ষিত থাকে' },
      { type: 'fix',     text: 'মাসিক হাজিরায় অনুপস্থিতি কাটার হিসাব ~৪ গুণ বেশি ছিল — সংশোধিত (÷৪.৩৩ সপ্তাহ)' },
      { type: 'fix',     text: 'P&L রিপোর্টে গ্রস প্রফিট SQL ভিউ থেকে সরাসরি নেওয়া হচ্ছে' },
      { type: 'fix',     text: 'পার্টি সেভ ব্যর্থ হত created_by মিসিং — ঠিক করা হয়েছে' },
      { type: 'feature', text: 'অর্ডার কার্ডে সরাসরি কালেকশন বাটন যোগ করা হয়েছে' },
      { type: 'feature', text: 'অর্ডার ডিটেইলের শীর্ষে কালেকশন এন্ট্রি বাটন যোগ করা হয়েছে' },
    ],
  },
  {
    version: 'v1.4.0',
    date: '2026-12-12',
    title: 'ড্যাশবোর্ড পেন্ডিং অর্ডার ও সাপ্লায়ার/কাস্টমার কার্ড',
    changes: [
      { type: 'feature', text: 'ড্যাশবোর্ডে পেন্ডিং অর্ডার উইজেট যোগ করা হয়েছে' },
      { type: 'feature', text: 'সাপ্লায়ার ও কাস্টমার লিস্ট কার্ড আপডেট করা হয়েছে' },
    ],
  },
  {
    version: 'v1.3.0',
    date: '2026-12-11',
    title: 'PWA ফিক্স ও নতুন অর্ডার পেজ',
    changes: [
      { type: 'fix',     text: 'PWA standalone মোডে URL বার দেখাত — ঠিক করা হয়েছে' },
      { type: 'fix',     text: 'Service Worker রেজিস্ট্রেশন সমস্যা সমাধান' },
      { type: 'feature', text: 'মার্কেট অর্ডার তৈরির নতুন পেজ ও ডেটাবেস স্কিমা যোগ করা হয়েছে' },
    ],
  },
  {
    version: 'v1.2.0',
    date: '2026-12-10',
    title: 'ইন্টেগ্রিটি চেক ও অডিট লগ',
    changes: [
      { type: 'feature', text: 'ইন্টেগ্রিটি চেক পেজ যোগ করা হয়েছে' },
      { type: 'feature', text: 'অডিট লগ পেজ যোগ করা হয়েছে' },
    ],
  },
  {
    version: 'v1.1.0',
    date: '2026-12-08',
    title: 'প্রারম্ভিক রিলিজ',
    changes: [
      { type: 'feature', text: 'Auth, Master Data, ক্যাশবুক, স্টক, লেজার, রিপোর্ট' },
      { type: 'feature', text: 'প্রোডাকশন লগ, বাইরের ভাটি, শ্রমিক হাজিরা' },
      { type: 'feature', text: 'Admin প্যানেল: ইউজার অ্যাপ্রুভাল, পারমিশন ম্যাট্রিক্স' },
    ],
  },
]
