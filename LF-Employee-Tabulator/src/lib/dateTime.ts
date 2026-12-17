// Convert dates and times between LFForm values and native input formats.
export function laserTimeToInput(value: string): string {
  const match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i)
  if (!match) return value.slice(0, 5)
  let hours = Number(match[1]) % 12
  if (match[3].toUpperCase() === 'PM') hours += 12
  return `${String(hours).padStart(2, '0')}:${match[2]}`
}

export function inputTimeToLaser(value: string): string {
  const [rawHours, minutes] = value.split(':')
  if (rawHours === undefined || minutes === undefined) return ''
  const hours = Number(rawHours)
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const displayHours = hours % 12 || 12
  return `${String(displayHours).padStart(2, '0')}:${minutes}:00 ${suffix}`
}

// Laserfiche cannot null a DateTime, so 1900-01-01 is its blank placeholder.
function isBlankPlaceholder(value: unknown): boolean {
  const date = value && typeof value === 'object' && 'dateStr' in value
    ? value.dateStr
    : value
  return typeof date === 'string' && /^1900-01-01(?:$|[T ])/.test(date.trim())
}

export function dateForGrid(value: unknown): string {
  if (isBlankPlaceholder(value)) return ''
  if (value && typeof value === 'object' && 'dateStr' in value) {
    return String(value.dateStr ?? '')
  }
  return typeof value === 'string' ? value.split('T')[0] : ''
}

export function timeForGrid(value: unknown): string {
  if (isBlankPlaceholder(value)) return ''
  if (value && typeof value === 'object' && 'timeStr' in value) {
    return laserTimeToInput(String(value.timeStr ?? ''))
  }
  if (typeof value === 'string' && value.includes('T')) {
    return value.split('T')[1].slice(0, 5)
  }
  return ''
}

export function dateTimeForLaser(date: unknown, time: unknown): Record<string, string> | '' {
  const dateValue = date && typeof date === 'object' && 'dateStr' in date
    ? date.dateStr
    : date
  const timeValue = String(
    date && typeof date === 'object' && 'timeStr' in date
      ? date.timeStr ?? time ?? ''
      : time ?? '',
  )
  const dateStr = String(dateValue ?? '')
  if (!dateStr) return ''
  return {
    dateStr,
    ...(timeValue ? { timeStr: inputTimeToLaser(timeValue) } : {}),
  }
}
