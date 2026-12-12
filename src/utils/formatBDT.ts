export function formatBDT(amount: number): string {
  if (isNaN(amount)) return '৳০'
  return '৳' + Math.abs(amount).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
