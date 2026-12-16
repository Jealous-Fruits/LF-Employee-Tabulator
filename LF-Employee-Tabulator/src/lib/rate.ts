export function isValidOptionalRate(value: unknown): boolean {
  const text = String(value ?? '').trim()
  if (!text) return true
  const rate = Number(text)
  return Number.isFinite(rate) && rate >= 0
}

export function displayRate(value: unknown): string {
  const text = String(value ?? '')
  return /^[+-]?(?:0+\.?0*|\.0+)(?:e[+-]?\d+)?$/i.test(text.trim()) ? '' : text
}
