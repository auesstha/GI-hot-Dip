import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

interface Tariff {
  id: string
  tariff_name: string
  tariff_type: string
  rate_per_kwh: number
  vat_pct: number
  effective_from: string
  status: string
  approved_by: string | null
  approved_at: string | null
  created_at: string
}

interface Profile {
  role: string
}

type TariffStatus = 'draft' | 'active' | 'superseded'
type TariffType = 'peak' | 'off_peak' | 'flat'

const STATUS_LABELS: Record<TariffStatus, string> = {
  draft: 'খসড়া',
  active: 'সক্রিয়',
  superseded: 'বাতিল',
}

const STATUS_COLORS: Record<TariffStatus, string> = {
  draft: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  active: 'bg-green-100 text-green-700 border-green-200',
  superseded: 'bg-gray-100 text-gray-500 border-gray-200',
}

const TYPE_LABELS: Record<TariffType, string> = {
  peak: 'পিক',
  off_peak: 'অফ-পিক',
  flat: 'ফ্ল্যাট',
}

function formatDate(dateStr: string) {
  if (!dateStr) return '—'
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

export default function TariffSettings() {
  const navigate = useNavigate()
  const [tariffs, setTariffs] = useState<Tariff[]>([])
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [approving, setApproving] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [showAddForm, setShowAddForm] = useState(false)

  // Form state
  const [formType, setFormType] = useState<TariffType>('peak')
  const [formName, setFormName] = useState('')
  const [formRate, setFormRate] = useState('')
  const [formVat, setFormVat] = useState('15')
  const [formEffectiveFrom, setFormEffectiveFrom] = useState(todayDhaka())
  const [formError, setFormError] = useState('')

  useEffect(() => {
    fetchAll()
  }, [])

  async function fetchAll() {
    setLoading(true)
    setError('')
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { data: profileData } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single()
        setProfile(profileData)
      }

      const { data: tariffData, error: tariffErr } = await supabase
        .from('electricity_tariffs')
        .select('id, tariff_name, tariff_type, rate_per_kwh, vat_pct, effective_from, status, approved_by, approved_at, created_at')
        .order('effective_from', { ascending: false })
        .order('created_at', { ascending: false })

      if (tariffErr) throw tariffErr
      setTariffs(tariffData || [])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'ডেটা লোড করতে সমস্যা হয়েছে')
    } finally {
      setLoading(false)
    }
  }

  async function handleApprove(tariffId: string) {
    setApproving(tariffId)
    setError('')
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { error: updateErr } = await supabase
        .from('electricity_tariffs')
        .update({
          status: 'active',
          approved_by: user?.id ?? null,
          approved_at: new Date().toISOString(),
        })
        .eq('id', tariffId)

      if (updateErr) throw updateErr
      await fetchAll()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'অনুমোদন করতে সমস্যা হয়েছে')
    } finally {
      setApproving(null)
    }
  }

  async function handleAddTariff(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')
    if (!formName.trim()) {
      setFormError('ট্যারিফের নাম দিন')
      return
    }
    if (!formRate || isNaN(parseFloat(formRate)) || parseFloat(formRate) <= 0) {
      setFormError('সঠিক রেট দিন')
      return
    }

    setSaving(true)
    try {
      const { error: insertErr } = await supabase
        .from('electricity_tariffs')
        .insert({
          tariff_name: formName.trim(),
          tariff_type: formType,
          rate_per_kwh: parseFloat(formRate),
          vat_pct: parseFloat(formVat) || 0,
          effective_from: formEffectiveFrom,
          status: 'draft',
        })

      if (insertErr) throw insertErr

      setShowAddForm(false)
      setFormName('')
      setFormRate('')
      setFormVat('15')
      setFormEffectiveFrom(todayDhaka())
      await fetchAll()
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে')
    } finally {
      setSaving(false)
    }
  }

  const isSuperAdmin = profile?.role === 'super_admin'
  const activeTariffs = tariffs.filter((t) => t.status === 'active')
  const draftTariffs = tariffs.filter((t) => t.status === 'draft')

  return (
    <MobileLayout>
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/electricity')}
            className="text-gray-500 hover:text-gray-700 p-1"
          >
            ←
          </button>
          <div className="flex-1">
            <h1 className="text-xl font-bold text-gray-900">ট্যারিফ সেটিং</h1>
            <p className="text-xs text-gray-500">Tariff Configuration</p>
          </div>
          {isSuperAdmin && (
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="bg-blue-600 text-white text-xs font-medium px-3 py-2 rounded-lg"
            >
              {showAddForm ? 'বাতিল' : '+ নতুন'}
            </button>
          )}
        </div>
      </div>

      <div className="p-4 space-y-4 pb-24">
        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">{error}</div>
        )}

        {/* Add New Tariff Form */}
        {showAddForm && isSuperAdmin && (
          <div className="bg-white rounded-xl shadow-sm border border-blue-200 p-4">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">নতুন ট্যারিফ</h2>
            <form onSubmit={handleAddTariff} className="space-y-3">
              {formError && (
                <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">{formError}</div>
              )}

              {/* Type */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">ধরন</label>
                <div className="flex gap-2">
                  {(Object.keys(TYPE_LABELS) as TariffType[]).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setFormType(type)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                        formType === type
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-gray-600 border-gray-300'
                      }`}
                    >
                      {TYPE_LABELS[type]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Name */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  নাম <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="যেমন: Peak Tariff 2025"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Rate */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    রেট (৳/kWh) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formRate}
                    onChange={(e) => setFormRate(e.target.value)}
                    placeholder="0.00"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">VAT (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={formVat}
                    onChange={(e) => setFormVat(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Effective From */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  কার্যকর তারিখ <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  value={formEffectiveFrom}
                  onChange={(e) => setFormEffectiveFrom(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Preview */}
              {formRate && !isNaN(parseFloat(formRate)) && (
                <div className="bg-gray-50 rounded-lg p-3">
                  <p className="text-xs text-gray-500">VAT সহ মোট রেট</p>
                  <p className="font-bold text-gray-800">
                    ৳{(parseFloat(formRate) * (1 + (parseFloat(formVat) || 0) / 100)).toFixed(4)}/kWh
                  </p>
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3 rounded-xl bg-blue-600 text-white font-semibold text-sm disabled:opacity-50"
              >
                {saving ? 'সেভ হচ্ছে...' : 'খসড়া সেভ করুন'}
              </button>
            </form>
          </div>
        )}

        {/* Draft Tariffs — pending approval */}
        {draftTariffs.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-yellow-200 p-4">
            <h2 className="text-lg font-semibold text-gray-800 mb-3">
              অনুমোদনের অপেক্ষায়
              <span className="ml-2 text-sm bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full">
                {draftTariffs.length}
              </span>
            </h2>
            <div className="space-y-3">
              {draftTariffs.map((t) => (
                <div
                  key={t.id}
                  className="border border-yellow-200 rounded-lg p-3 bg-yellow-50"
                >
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <p className="font-semibold text-gray-800 text-sm">{t.tariff_name}</p>
                      <p className="text-xs text-gray-500">
                        {TYPE_LABELS[t.tariff_type as TariffType] || t.tariff_type} · কার্যকর: {formatDate(t.effective_from)}
                      </p>
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${STATUS_COLORS.draft}`}>
                      {STATUS_LABELS.draft}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-gray-800">৳{t.rate_per_kwh.toFixed(4)}/kWh</p>
                      <p className="text-xs text-gray-500">
                        +{t.vat_pct}% VAT = ৳{(t.rate_per_kwh * (1 + t.vat_pct / 100)).toFixed(4)}/kWh
                      </p>
                    </div>
                    {isSuperAdmin && (
                      <button
                        onClick={() => handleApprove(t.id)}
                        disabled={approving === t.id}
                        className="bg-green-600 text-white text-xs font-semibold px-3 py-2 rounded-lg disabled:opacity-50"
                      >
                        {approving === t.id ? 'হচ্ছে...' : 'অনুমোদন করুন'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Active Tariffs */}
        {!loading && activeTariffs.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
            <h2 className="text-lg font-semibold text-gray-800 mb-3">সক্রিয় ট্যারিফ</h2>
            <div className="space-y-3">
              {activeTariffs.map((t) => (
                <div key={t.id} className="border border-green-200 rounded-lg p-3 bg-green-50">
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <p className="font-semibold text-gray-800 text-sm">{t.tariff_name}</p>
                      <p className="text-xs text-gray-500">
                        {TYPE_LABELS[t.tariff_type as TariffType] || t.tariff_type} · কার্যকর: {formatDate(t.effective_from)}
                      </p>
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${STATUS_COLORS.active}`}>
                      {STATUS_LABELS.active}
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-bold text-gray-800">৳{t.rate_per_kwh.toFixed(4)}/kWh</p>
                    <p className="text-xs text-gray-500">
                      +{t.vat_pct}% VAT = ৳{(t.rate_per_kwh * (1 + t.vat_pct / 100)).toFixed(4)}/kWh
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Full Tariff History */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-lg font-semibold text-gray-800 mb-3">ট্যারিফ ইতিহাস</h2>
          {loading ? (
            <div className="text-center py-4 text-gray-500 text-sm">লোড হচ্ছে...</div>
          ) : tariffs.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-4">কোনো ট্যারিফ নেই</p>
          ) : (
            <div className="space-y-2">
              {tariffs.map((t) => {
                const status = t.status as TariffStatus
                return (
                  <div
                    key={t.id}
                    className="flex items-center justify-between py-2 border-b border-gray-100 last:border-0"
                  >
                    <div className="flex-1 min-w-0 mr-2">
                      <p className="text-sm font-medium text-gray-700 truncate">{t.tariff_name}</p>
                      <p className="text-xs text-gray-500">
                        {TYPE_LABELS[t.tariff_type as TariffType] || t.tariff_type} · {formatDate(t.effective_from)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <div className="text-right">
                        <p className="text-xs font-semibold text-gray-700">
                          ৳{t.rate_per_kwh.toFixed(2)}
                        </p>
                        <p className="text-xs text-gray-400">+{t.vat_pct}% VAT</p>
                      </div>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full border font-medium ${
                          STATUS_COLORS[status] || 'bg-gray-100 text-gray-500 border-gray-200'
                        }`}
                      >
                        {STATUS_LABELS[status] || status}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
    </MobileLayout>
  )
}
