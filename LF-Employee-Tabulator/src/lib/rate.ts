export function isValidOptionalRate(value: unknown): boolean {
  const text = String(value ?? '').trim()
  if (!text) return true
  const rate = Number(text)
  return Number.isFinite(rate) && rate >= 0
}
