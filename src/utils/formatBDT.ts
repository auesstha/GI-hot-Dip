export function formatBDT(amount: number): string {
  if (isNaN(amount)) return '৳০'
  const abs = Math.abs(amount)
  const formatted = abs.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
  return amount < 0 ? '-৳' + formatted : '৳' + formatted
}
