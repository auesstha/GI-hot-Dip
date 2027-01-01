// Costing utility functions for the AI Production Cost & Factory Intelligence module
// সাপ্তাহিক উৎপাদন খরচ ও স্মার্ট কারখানা বিশ্লেষণ

import { supabase } from '../supabase'

// ── Week Utilities ────────────────────────────────────────────────────────────
// AMA Metal week: Saturday → Friday (Asia/Dhaka)

export function getWeekBounds(date: Date = new Date()): { weekStart: string; weekEnd: string } {
  // Convert to Asia/Dhaka date string
  const dhakaStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date)

  const d = new Date(dhakaStr + 'T00:00:00')
  const day = d.getDay() // 0=Sun, 1=Mon ... 6=Sat

  // Days since the most recent Saturday
  const daysFromSat = day === 6 ? 0 : day + 1

  const saturday = new Date(d)
  saturday.setDate(d.getDate() - daysFromSat)
  const friday = new Date(saturday)
  friday.setDate(saturday.getDate() + 6)

  return {
    weekStart: formatDateStr(saturday),
    weekEnd: formatDateStr(friday),
  }
}

export function getPrevWeekBounds(weekStart: string): { weekStart: string; weekEnd: string } {
  const d = new Date(weekStart + 'T00:00:00')
  d.setDate(d.getDate() - 7)
  const prevStart = formatDateStr(d)
  const e = new Date(d)
  e.setDate(d.getDate() + 6)
  return { weekStart: prevStart, weekEnd: formatDateStr(e) }
}

export function getWeeksBack(n: number): Array<{ weekStart: string; weekEnd: string; label: string }> {
  const weeks: Array<{ weekStart: string; weekEnd: string; label: string }> = []
  let current = getWeekBounds()
  for (let i = 0; i < n; i++) {
    weeks.push({ ...current, label: i === 0 ? 'চলতি সপ্তাহ' : `${i} সপ্তাহ আগে` })
    current = getPrevWeekBounds(current.weekStart)
  }
  return weeks
}

export function formatDateStr(d: Date): string {
  // Use local-time getters — toISOString() returns UTC which is off by 1 day for UTC+6
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatWeekLabel(weekStart: string, weekEnd: string): string {
  const s = new Date(weekStart + 'T00:00:00')
  const e = new Date(weekEnd + 'T00:00:00')
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }
  return `${s.toLocaleDateString('bn-BD', opts)} – ${e.toLocaleDateString('bn-BD', opts)}`
}

export function isCurrentWeek(weekStart: string): boolean {
  return getWeekBounds().weekStart === weekStart
}

// ── Number Formatting ────────────────────────────────────────────────────────
export function fmtBDT(n: number, decimals = 0): string {
  if (!isFinite(n)) return '—'
  return '৳' + n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

export function fmtKg(n: number, decimals = 1): string {
  if (!isFinite(n)) return '—'
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }) + ' KG'
}

export function fmtRate(n: number): string {
  if (!isFinite(n) || n === 0) return '—'
  return '৳' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function fmtPct(n: number): string {
  if (!isFinite(n)) return '—'
  const sign = n > 0 ? '+' : ''
  return sign + n.toFixed(1) + '%'
}

// ── Weighted Average Calculation ─────────────────────────────────────────────
export function weightedAvgRate(items: Array<{ qty: number; rate: number }>): number {
  const totalQty = items.reduce((s, i) => s + i.qty, 0)
  const totalVal = items.reduce((s, i) => s + i.qty * i.rate, 0)
  if (totalQty === 0) return 0
  return totalVal / totalQty
}

// ── Rate Source Badge ────────────────────────────────────────────────────────
export function rateSourceLabel(source: string): { label: string; color: string } {
  switch (source) {
    case 'current_week': return { label: 'চলতি সপ্তাহ', color: 'bg-green-100 text-green-800' }
    case 'prev_week':    return { label: 'গত সপ্তাহ', color: 'bg-yellow-100 text-yellow-800' }
    case 'historical':   return { label: 'পুরোনো দর', color: 'bg-orange-100 text-orange-800' }
    case 'manual_ref':   return { label: 'অনুমোদিত রেট', color: 'bg-blue-100 text-blue-800' }
    case 'missing':      return { label: 'পাওয়া যায়নি', color: 'bg-red-100 text-red-800' }
    default:             return { label: source, color: 'bg-gray-100 text-gray-700' }
  }
}

// ── Purchase Data Fetcher ────────────────────────────────────────────────────
export interface PurchaseRateRow {
  itemType: 'product' | 'material'
  itemId: string
  itemName: string
  itemSize?: string
  purchaseCount: number
  totalQtyKg: number
  totalValue: number
  weightedRate: number
  minRate: number
  maxRate: number
  latestRate: number
  rateSource: string
  rateSourceWeek?: string
  ageDays?: number
}

export async function fetchWeeklyPurchaseRates(
  weekStart: string,
  weekEnd: string
): Promise<PurchaseRateRow[]> {
  const { data, error } = await supabase.rpc('rpc_weekly_purchase_rates', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  return (data ?? []).map((r: any) => ({
    itemType: r.item_type,
    itemId: r.item_id,
    itemName: r.item_name,
    itemSize: r.item_size,
    purchaseCount: Number(r.purchase_count ?? 0),
    totalQtyKg: Number(r.total_qty_kg ?? 0),
    totalValue: Number(r.total_value ?? 0),
    weightedRate: Number(r.weighted_rate ?? 0),
    minRate: Number(r.min_rate ?? 0),
    maxRate: Number(r.max_rate ?? 0),
    latestRate: Number(r.latest_rate ?? 0),
    rateSource: r.rate_source ?? 'missing',
    rateSourceWeek: r.rate_source_week,
    ageDays: r.age_days,
  }))
}

// ── Size-wise Cost Fetcher ────────────────────────────────────────────────────
export interface SizeWiseCostRow {
  wireSize: string
  productId: string
  productName: string
  outputKg: number
  bwConsumedKg: number
  bwPurchaseRate: number
  bwRateSource: string
  bwCost: number
  zincKg: number
  zincPurchaseRate: number
  zincRateSource: string
  zincCost: number
  zincStandardGrams: number
  zincStandardRefKg: number
  zincStandardCost: number
  leadKg: number
  leadCost: number
  salaYards: number
  salaCost: number
  juteKg: number
  juteCost: number
  hontorCount: number      // from production_items.hontor_count
  scrapKg: number
  bundleCount: number
  // Electricity — machine-hour weighted, from RPC
  estimatedMachineHours: number
  electricityKwh: number
  electricityCost: number
  electricitySource: string
  hasCapacityStd: boolean
  // Computed on frontend
  labourCost: number
  rentCost: number
  rentMachineHours: number      // machine hours used for rent allocation
  rentMachineHourPct: number    // this size's share of total eligible machine hours
  rentIsKgFallback: boolean     // true = no capacity std, fell back to KG allocation
  transportCost: number
  adminCost: number
  otherCost: number          // maintenance/repairs
  acidCost: number           // from acid cycle allocations
  acidIsProvisional: boolean
  // Universal material cycle costs (aluminium, NH4Cl, etc.)
  materialCycleCosts: Record<string, number>           // materialName → cost
  materialCycleProvisional: Record<string, boolean>    // materialName → isProvisional
  manufacturingCost: number
  fullyLoadedCost: number
  costPerKg: number
  fullyLoadedPerKg: number
  costStatus: 'complete' | 'partial' | 'minimal'
}

export async function fetchSizeWiseCost(
  weekStart: string,
  weekEnd: string
): Promise<SizeWiseCostRow[]> {
  const { data, error } = await supabase.rpc('rpc_size_wise_production_cost', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  return (data ?? []).map((r: any) => ({
    wireSize: r.wire_size ?? '',
    productId: r.product_id ?? '',
    productName: r.product_name ?? '',
    outputKg: Number(r.output_kg ?? 0),
    bwConsumedKg: Number(r.bw_consumed_kg ?? 0),
    bwPurchaseRate: Number(r.bw_purchase_rate ?? 0),
    bwRateSource: r.bw_rate_source ?? 'missing',
    bwCost: Number(r.bw_cost ?? 0),
    zincKg: Number(r.zinc_kg ?? 0),
    zincPurchaseRate: Number(r.zinc_purchase_rate ?? 0),
    zincRateSource: r.zinc_rate_source ?? 'missing',
    zincCost: Number(r.zinc_cost ?? 0),
    zincStandardGrams: Number(r.zinc_standard_grams ?? 0),
    zincStandardRefKg: Number(r.zinc_standard_ref_kg ?? 50),
    zincStandardCost: Number(r.zinc_standard_cost ?? 0),
    leadKg: Number(r.lead_kg ?? 0),
    leadCost: Number(r.lead_cost ?? 0),
    salaYards: Number(r.sala_yards ?? 0),
    salaCost: Number(r.sala_cost ?? 0),
    juteKg: Number(r.jute_kg ?? 0),
    juteCost: Number(r.jute_cost ?? 0),
    hontorCount: Number(r.hontor_count ?? 0),
    scrapKg: Number(r.scrap_kg ?? 0),
    bundleCount: Number(r.bundle_count ?? 0),
    // Electricity — machine-hour weighted from RPC
    estimatedMachineHours: Number(r.est_machine_hours ?? 0),
    electricityKwh: Number(r.electricity_kwh ?? 0),
    electricityCost: Number(r.electricity_cost ?? 0),
    electricitySource: r.electricity_source ?? 'missing',
    hasCapacityStd: Boolean(r.has_capacity_std ?? false),
    // Overhead: computed by caller
    labourCost: 0,
    rentCost: 0,
    rentMachineHours: 0,
    rentMachineHourPct: 0,
    rentIsKgFallback: false,
    transportCost: 0,
    adminCost: 0,
    otherCost: 0,
    acidCost: 0,
    acidIsProvisional: false,
    materialCycleCosts: {},
    materialCycleProvisional: {},
    manufacturingCost: 0,
    fullyLoadedCost: 0,
    costPerKg: 0,
    fullyLoadedPerKg: 0,
    costStatus: 'minimal' as const,
  }))
}

// ── Overhead Allocation ───────────────────────────────────────────────────────
// Allocates a total overhead amount proportionally across rows by their output_kg
export function allocateByProductionKg<T extends { outputKg: number }>(
  rows: T[],
  totalOverhead: number,
  field: keyof T
): T[] {
  const totalKg = rows.reduce((s, r) => s + r.outputKg, 0)
  if (totalKg === 0) return rows
  return rows.map(r => ({
    ...r,
    [field]: (r.outputKg / totalKg) * totalOverhead,
  }))
}

// ── Machine-Time Rent Allocation ─────────────────────────────────────────────
// Allocates factory rent proportionally by estimated machine hours.
// Rows with estimatedMachineHours = 0 (no capacity standard) fall back to KG.
// Uses the same machine-hour data already computed by the electricity RPC,
// derived from electricity_capacity_standards.
export function allocateByMachineTime(
  rows: SizeWiseCostRow[],
  rentPool: number
): SizeWiseCostRow[] {
  if (rentPool === 0) return rows

  const eligibleRows  = rows.filter(r => r.estimatedMachineHours > 0)
  const fallbackRows  = rows.filter(r => r.estimatedMachineHours === 0)

  const totalMachineHours = eligibleRows.reduce((s, r) => s + r.estimatedMachineHours, 0)

  // If no machine-hour data at all, fall back entirely to KG allocation
  if (totalMachineHours === 0) {
    const totalKg = rows.reduce((s, r) => s + r.outputKg, 0)
    if (totalKg === 0) return rows
    return rows.map(r => ({
      ...r,
      rentCost: (r.outputKg / totalKg) * rentPool,
      rentMachineHours: 0,
      rentMachineHourPct: 0,
      rentIsKgFallback: true,
    }))
  }

  // Split rent pool: machine-hour eligible share vs KG fallback share
  const totalKgAll       = rows.reduce((s, r) => s + r.outputKg, 0)
  const fallbackKg       = fallbackRows.reduce((s, r) => s + r.outputKg, 0)
  const fallbackPoolShare = totalKgAll > 0 ? fallbackKg / totalKgAll : 0
  const eligiblePool     = rentPool * (1 - fallbackPoolShare)
  const fallbackPool     = rentPool * fallbackPoolShare

  return rows.map(r => {
    if (r.estimatedMachineHours > 0) {
      const pct  = r.estimatedMachineHours / totalMachineHours
      return {
        ...r,
        rentCost: eligiblePool * pct,
        rentMachineHours: r.estimatedMachineHours,
        rentMachineHourPct: pct * 100,
        rentIsKgFallback: false,
      }
    } else {
      // KG fallback for sizes without capacity standard
      const fallbackKgTotal = fallbackRows.reduce((s, fb) => s + fb.outputKg, 0)
      return {
        ...r,
        rentCost: fallbackKgTotal > 0 ? (r.outputKg / fallbackKgTotal) * fallbackPool : 0,
        rentMachineHours: 0,
        rentMachineHourPct: 0,
        rentIsKgFallback: true,
      }
    }
  })
}

// ── Cost Doctor Alert ─────────────────────────────────────────────────────────
export interface CostAlert {
  severity: 'critical' | 'warning' | 'info'
  category: string
  alertCode: string
  titleBn: string
  detailBn: string
  affectedItem: string
  recommended: string
}

export async function fetchCostDoctorAlerts(
  weekStart: string,
  weekEnd: string
): Promise<CostAlert[]> {
  const { data, error } = await supabase.rpc('rpc_cost_doctor_alerts', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  return (data ?? []).map((r: any) => ({
    severity: r.severity,
    category: r.category,
    alertCode: r.alert_code,
    titleBn: r.title_bn,
    detailBn: r.detail_bn,
    affectedItem: r.affected_item,
    recommended: r.recommended,
  }))
}

// ── Labour Cost Fetcher ───────────────────────────────────────────────────────
export interface LabourCostSummary {
  totalEarned: number
  totalPaid: number
  workerCount: number
  overtimeCost: number
  advanceGiven: number
}

export async function fetchLabourCost(
  weekStart: string,
  weekEnd: string
): Promise<LabourCostSummary> {
  const { data, error } = await supabase.rpc('rpc_weekly_labour_cost', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  const r = (data ?? [])[0] ?? {}
  return {
    totalEarned: Number(r.total_earned ?? 0),
    totalPaid: Number(r.total_paid ?? 0),
    workerCount: Number(r.worker_count ?? 0),
    overtimeCost: Number(r.overtime_cost ?? 0),
    advanceGiven: Number(r.advance_given ?? 0),
  }
}

// ── Expense Category Fetcher ──────────────────────────────────────────────────
export interface ExpenseCategoryRow {
  plGroup: string
  totalAmount: number
  txnCount: number
}

export async function fetchWeeklyExpenses(
  weekStart: string,
  weekEnd: string
): Promise<ExpenseCategoryRow[]> {
  const { data, error } = await supabase.rpc('rpc_weekly_expenses_by_category', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  return (data ?? []).map((r: any) => ({
    plGroup: r.pl_group ?? '',
    totalAmount: Number(r.total_amount ?? 0),
    txnCount: Number(r.txn_count ?? 0),
  }))
}

export async function fetchMonthlyProductionKg(weekStart: string): Promise<number> {
  const { data, error } = await supabase.rpc('rpc_monthly_production_kg', { p_date: weekStart })
  if (error) throw error
  return Number(data ?? 0)
}

export async function fetchWeeklyTripCost(
  weekStart: string,
  weekEnd: string
): Promise<number> {
  const { data, error } = await supabase.rpc('rpc_weekly_trip_cost', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  return Number((data ?? [])[0]?.total_fare ?? 0)
}

// P&L group → Bengali label
export const PL_GROUP_BN: Record<string, string> = {
  repairs_spares: 'মেরামত ও যন্ত্রাংশ',
  utilities_rent: 'ইউটিলিটি ও ভাড়া',
  food: 'খাওয়া-দাওয়া',
  local_transport: 'স্থানীয় পরিবহন',
  truck: 'ট্রাক পরিবহন',
  wages_expense: 'মজুরি খরচ',
  office_other: 'অফিস ও অন্যান্য',
  finance: 'ফিনান্স খরচ',
}

// P&L group → costing category mapping (default)
export const DEFAULT_COSTING_CATEGORY: Record<string, string> = {
  repairs_spares: 'manufacturing',
  utilities_rent: 'manufacturing',
  food: 'admin',
  local_transport: 'admin',
  truck: 'admin',
  wages_expense: 'manufacturing',
  office_other: 'admin',
  finance: 'finance',
}

// ── Aluminium Cycle Helpers ───────────────────────────────────────────────────
export interface AluminiumCycle {
  id: string
  materialId: string
  cycleNo: number
  cycleStart: string
  cycleEnd?: string
  totalPurchaseKg: number
  totalPurchaseValue: number
  eligibleProductionKg?: number
  costPerKg?: number
  status: string
  notes?: string
}

export async function fetchAluminiumCycles(materialId: string): Promise<AluminiumCycle[]> {
  const { data, error } = await supabase
    .from('costing_aluminium_cycles')
    .select('*')
    .eq('material_id', materialId)
    .order('cycle_start', { ascending: false })

  if (error) throw error
  return (data ?? []).map((r: any) => ({
    id: r.id,
    materialId: r.material_id,
    cycleNo: r.cycle_no,
    cycleStart: r.cycle_start,
    cycleEnd: r.cycle_end,
    totalPurchaseKg: Number(r.total_purchase_kg ?? 0),
    totalPurchaseValue: Number(r.total_purchase_value ?? 0),
    eligibleProductionKg: r.eligible_production_kg ? Number(r.eligible_production_kg) : undefined,
    costPerKg: r.cost_per_kg ? Number(r.cost_per_kg) : undefined,
    status: r.status ?? 'active',
    notes: r.notes,
  }))
}

// ── Acid Cost By Size ─────────────────────────────────────────────────────────
export interface AcidCostBySizeRow {
  wireSize: string
  acidCost: number
  isProvisional: boolean
  cycleCount: number
}

export async function fetchAcidCostBySize(
  weekStart: string,
  weekEnd: string
): Promise<AcidCostBySizeRow[]> {
  const { data, error } = await supabase.rpc('rpc_weekly_acid_cost_by_size', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  return (data ?? []).map((r: any) => ({
    wireSize: r.wire_size ?? '',
    acidCost: Number(r.acid_cost ?? 0),
    isProvisional: Boolean(r.is_provisional),
    cycleCount: Number(r.cycle_count ?? 0),
  }))
}

// ── Universal Material Cycle Cost ────────────────────────────────────────────
export interface MaterialCycleSizeRow {
  materialId: string
  materialName: string
  wireSize: string
  productId: string
  allocatedCost: number
  isProvisional: boolean
  costSource: string
}

export async function fetchMaterialCycleCostBySize(
  weekStart: string,
  weekEnd: string
): Promise<MaterialCycleSizeRow[]> {
  const { data, error } = await supabase.rpc('rpc_material_cycle_cost_by_size', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  return (data ?? []).map((r: any) => ({
    materialId: r.material_id ?? '',
    materialName: r.material_name ?? '',
    wireSize: r.wire_size ?? '',
    productId: r.product_id ?? '',
    allocatedCost: Number(r.allocated_cost ?? 0),
    isProvisional: Boolean(r.is_provisional),
    costSource: r.cost_source ?? 'missing',
  }))
}

// ── Electricity Weekly Cost (with fallback) ───────────────────────────────────
export interface ElectricityWeeklyResult {
  totalAmount: number
  totalKwh: number
  source: 'electricity_module' | 'auto_readings' | 'auto_interpolated' | 'partial_data' | 'provisional_production' | 'cashbook_utilities' | 'missing'
}

export async function fetchElectricityWeekly(
  weekStart: string,
  weekEnd: string
): Promise<ElectricityWeeklyResult> {
  const { data, error } = await supabase.rpc('rpc_electricity_weekly_with_fallback', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  const r = (data ?? [])[0] ?? {}
  return {
    totalAmount: Number(r.total_amount ?? 0),
    totalKwh: Number(r.total_kwh ?? 0),
    source: (r.source ?? 'missing') as ElectricityWeeklyResult['source'],
  }
}

// ── Cost Completeness ─────────────────────────────────────────────────────────
export interface CostCompletenessItem {
  component: string
  componentBn: string
  status: 'ok' | 'missing' | 'estimated' | 'pending'
  amount: number
  source: string
  noteBn: string
}

export async function fetchCostCompleteness(
  weekStart: string,
  weekEnd: string
): Promise<CostCompletenessItem[]> {
  const { data, error } = await supabase.rpc('rpc_cost_completeness', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  return (data ?? []).map((r: any) => ({
    component: r.component ?? '',
    componentBn: r.component_bn ?? '',
    status: (r.status ?? 'missing') as CostCompletenessItem['status'],
    amount: Number(r.amount ?? 0),
    source: r.source ?? '',
    noteBn: r.note_bn ?? '',
  }))
}

// ── Unmapped Expenses ─────────────────────────────────────────────────────────
export interface UnmappedExpenseRow {
  txnId: string
  txnNo: string
  entryDate: string
  partyName: string
  expenseName: string
  plGroup: string
  amount: number
  hasClassification: boolean
  costingCategory: string
  suggestedCategory: string
}

export async function fetchUnmappedExpenses(
  weekStart: string,
  weekEnd: string
): Promise<UnmappedExpenseRow[]> {
  const { data, error } = await supabase.rpc('rpc_unmapped_expenses', {
    p_week_start: weekStart,
    p_week_end: weekEnd,
  })
  if (error) throw error
  return (data ?? []).map((r: any) => ({
    txnId: r.txn_id ?? '',
    txnNo: r.txn_no ?? '',
    entryDate: r.entry_date ?? '',
    partyName: r.party_name ?? '—',
    expenseName: r.expense_name ?? '—',
    plGroup: r.pl_group ?? '',
    amount: Number(r.amount ?? 0),
    hasClassification: Boolean(r.has_classification),
    costingCategory: r.costing_category ?? '',
    suggestedCategory: r.suggested_category ?? 'unknown',
  }))
}

// ── Material Cycle Helpers ────────────────────────────────────────────────────
export interface MaterialCycleRow {
  id: string
  materialId: string
  cycleNo: number
  cycleType: string
  cycleStart: string
  cycleEnd?: string
  totalPurchaseKg: number
  totalPurchaseValue: number
  consumedKg?: number
  consumedValue?: number
  remainingKg: number
  eligibleProductionKg?: number
  costPerKg?: number
  allocationMethod: string
  status: string
  notes?: string
}

export async function fetchMaterialCycles(materialId?: string): Promise<MaterialCycleRow[]> {
  let q = supabase
    .from('costing_material_cycles')
    .select('*')
    .order('cycle_start', { ascending: false })

  if (materialId) q = q.eq('material_id', materialId)

  const { data, error } = await q
  if (error) throw error
  return (data ?? []).map((r: any) => ({
    id: r.id,
    materialId: r.material_id,
    cycleNo: r.cycle_no,
    cycleType: r.cycle_type ?? 'purchase_to_purchase',
    cycleStart: r.cycle_start,
    cycleEnd: r.cycle_end,
    totalPurchaseKg: Number(r.total_purchase_kg ?? 0),
    totalPurchaseValue: Number(r.total_purchase_value ?? 0),
    consumedKg: r.consumed_kg ? Number(r.consumed_kg) : undefined,
    consumedValue: r.consumed_value ? Number(r.consumed_value) : undefined,
    remainingKg: Number(r.remaining_kg ?? 0),
    eligibleProductionKg: r.eligible_production_kg ? Number(r.eligible_production_kg) : undefined,
    costPerKg: r.cost_per_kg ? Number(r.cost_per_kg) : undefined,
    allocationMethod: r.allocation_method ?? 'production_kg',
    status: r.status ?? 'open',
    notes: r.notes,
  }))
}
