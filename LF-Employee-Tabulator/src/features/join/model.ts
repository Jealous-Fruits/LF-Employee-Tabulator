import type { EmployeeRow } from '../../types'

type JoinPair = {
  employeeNumber: string
  anonymousNumber: string
  mergeSources?: Record<string, JoinMergeSource>
  saved: boolean
}

type JoinCandidate = {
  employeeNumber: string
  label: string
}

type JoinMergeField = {
  field: string
  label: string
}

type JoinMergePreview = {
  field: string
  label: string
  currentValue: string
  anonymousValue: string
  mergedValue: string
  source: JoinMergeSource
  locked?: boolean
}

type JoinMergeSource = 'employee' | 'anonymous'

const JOIN_MERGE_FIELDS: JoinMergeField[] = [
  { field: 'Requester', label: 'Requester' },
  { field: 'Referrer', label: 'Referrer' },
  { field: 'Requested_WorkProgram', label: 'Work program' },
  { field: 'Farm', label: 'Farm' },
  { field: 'Role', label: 'Role' },
  { field: 'Rate', label: 'Rate' },
  { field: 'Requested_Arrival', label: 'Requested arrival' },
  { field: 'Phone_Number', label: 'Phone number' },
  { field: 'Email', label: 'Email' },
  { field: 'Flight_Number', label: 'Flight number' },
  { field: 'Flight_Carrier', label: 'Flight carrier' },
  { field: 'Flight_Origin', label: 'Flight origin' },
  { field: 'Flight_Destination', label: 'Flight destination' },
  { field: 'Flight_Date', label: 'Flight date' },
  { field: 'TransferGroupID', label: 'Transfer group' },
  { field: 'Gender', label: 'Gender' },
]

function displayJoinValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value !== 'object') return String(value).trim()
  const dateValue = value as Record<string, unknown>
  const date = String(dateValue.dateStr ?? '').trim()
  const time = String(dateValue.timeStr ?? '').trim()
  return [date, time].filter(Boolean).join(' ')
}

function isBlankJoinValue(value: unknown): boolean {
  const text = displayJoinValue(value)
  return !text || /^1900-01-01(?:$|[T ])/i.test(text)
}

function defaultJoinMergeSource(field: string): JoinMergeSource {
  return field === 'Requested_WorkProgram' ||
    field === 'Phone_Number' || field === 'Email' || field === 'Gender'
    ? 'employee'
    : 'anonymous'
}

function joinFieldValue(row: EmployeeRow | undefined, field: string): unknown {
  if (field === 'Requested_WorkProgram') {
    return [row?.Requested_WorkProgram, row?.Workprogram, row?.WorkProgram]
      .find((value) => !isBlankJoinValue(value))
  }
  const value = field.startsWith('Flight_')
    ? row?.__joinFlight?.[field] ?? row?.[field]
    : row?.[field]
  if (field === 'Flight_Date' && typeof value === 'string') {
    return {
      dateStr: value,
      timeStr: row?.__joinFlight?.Flight_Time ?? row?.Flight_Time,
    }
  }
  return value
}

function buildJoinMergePreview(
  rows: EmployeeRow[],
  pair: JoinPair,
): JoinMergePreview[] {
  const employee = rows.find(
    (row) => String(row.Employee_Number ?? '').trim() === pair.employeeNumber,
  )
  const anonymous = rows.find(
    (row) => String(row.Employee_Number ?? '').trim() === pair.anonymousNumber,
  )
  if (!anonymous) return []

  return JOIN_MERGE_FIELDS.flatMap(({ field, label }) => {
    const anonymousValue = joinFieldValue(anonymous, field)
    const employeeValue = joinFieldValue(employee, field)
    const anonymousBlank = isBlankJoinValue(anonymousValue)
    const employeeBlank = isBlankJoinValue(employeeValue)
    const locked = field === 'Requested_WorkProgram'
    if (anonymousBlank && employeeBlank && !locked) return []
    const incoming = anonymousBlank ? '' : displayJoinValue(anonymousValue)
    const current = employeeBlank ? '' : displayJoinValue(employeeValue)
    const requestedSource = pair.mergeSources?.[field] ?? defaultJoinMergeSource(field)
    const source = locked || anonymousBlank
      ? 'employee'
      : employeeBlank
        ? 'anonymous'
        : requestedSource
    const mergedValue = source === 'employee' ? current : incoming
    return [{
      field,
      label,
      currentValue: current,
      anonymousValue: incoming,
      mergedValue,
      source,
      ...(locked ? { locked: true } : {}),
    }]
  })
}

function joinCandidateName(row: EmployeeRow): string {
  return String(row.FullName ?? '').trim() ||
    [
      row.FirstName || row.First_Name,
      row.LastName || row.Last_Name,
    ].map((value) => String(value ?? '').trim()).filter(Boolean).join(' ')
}

function candidateLabel(row: EmployeeRow, employeeNumber: string): string {
  const name = joinCandidateName(row)
  const details = [row.Workprogram, row.Farm, row.Role]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join(' | ')
  return `${name || 'Unnamed'} (#${employeeNumber})${details ? ` - ${details}` : ''}`
}

function normalizeJoinSearch(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}-]+/gu, ' ').trim()
}

function searchJoinCandidates(candidates: JoinCandidate[], query: string): JoinCandidate[] {
  const search = normalizeJoinSearch(query)
  if (!search) return candidates
  const words = search.split(/\s+/)
  const matches = candidates.filter((candidate) => {
    const label = normalizeJoinSearch(candidate.label)
    return words.every((word) => label.includes(word))
  })
  return matches.sort((a, b) => {
    const exactNumber = (candidate: JoinCandidate) =>
      candidate.employeeNumber === search ||
      (!search.startsWith('-') && candidate.employeeNumber === `-${search}`)
    return Number(exactNumber(b)) - Number(exactNumber(a))
  })
}

function buildJoinCandidates(rows: EmployeeRow[], pairs: JoinPair[]) {
  const usedNumbers = new Set(
    pairs.flatMap(({ employeeNumber, anonymousNumber }) => [
      employeeNumber,
      anonymousNumber,
    ]),
  )
  const employees: JoinCandidate[] = []
  const anonymous: JoinCandidate[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    const employeeNumber = String(row.Employee_Number ?? '').trim()
    if (!employeeNumber || usedNumbers.has(employeeNumber) || seen.has(employeeNumber)) {
      continue
    }
    seen.add(employeeNumber)
    if (/^-\d+$/.test(employeeNumber)) {
      if (String(row.Request_Status ?? '').trim() === 'Cancel') continue
      anonymous.push({ employeeNumber, label: candidateLabel(row, employeeNumber) })
    } else if (/^\d+$/.test(employeeNumber)) {
      employees.push({ employeeNumber, label: candidateLabel(row, employeeNumber) })
    }
  }
  return { employees, anonymous }
}

function buildJoinRequests(pairs: JoinPair[]) {
  return pairs
    .filter((pair) => !pair.saved)
    .map(({ employeeNumber, anonymousNumber, mergeSources }) => ({
      Employee_Number: employeeNumber,
      Anonymous_Employee_Number: anonymousNumber,
      Merge_Field_Sources: Object.fromEntries(
        JOIN_MERGE_FIELDS.map(({ field }) => [
          field === 'Flight_Date' ? 'Flight_DateTime' : field,
          field === 'Requested_WorkProgram'
            ? 'employee'
            : mergeSources?.[field] ?? defaultJoinMergeSource(field),
        ]),
      ),
    }))
}

function unsavedJoinCount(pairs: JoinPair[]): number {
  return pairs.filter((pair) => !pair.saved).length
}

export {
  buildJoinCandidates,
  buildJoinMergePreview,
  buildJoinRequests,
  defaultJoinMergeSource,
  joinCandidateName,
  searchJoinCandidates,
  JOIN_MERGE_FIELDS,
  unsavedJoinCount,
}
export type {
  JoinCandidate,
  JoinMergeField,
  JoinMergePreview,
  JoinMergeSource,
  JoinPair,
}
