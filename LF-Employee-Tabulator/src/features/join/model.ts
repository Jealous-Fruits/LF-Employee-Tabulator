import type { EmployeeRow } from '../../types'

type JoinPair = {
  employeeNumber: string
  anonymousNumber: string
  saved: boolean
}

type JoinCandidate = {
  employeeNumber: string
  label: string
}

function candidateLabel(row: EmployeeRow, employeeNumber: string): string {
  const name = String(row.FullName ?? '').trim()
  const details = [row.Workprogram, row.Farm, row.Role]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join(' | ')
  return `${name || 'Unnamed'} (#${employeeNumber})${details ? ` - ${details}` : ''}`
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
    .map(({ employeeNumber, anonymousNumber }) => ({
      Employee_Number: employeeNumber,
      Anonymous_Employee_Number: anonymousNumber,
    }))
}

function unsavedJoinCount(pairs: JoinPair[]): number {
  return pairs.filter((pair) => !pair.saved).length
}

export { buildJoinCandidates, buildJoinRequests, unsavedJoinCount }
export type { JoinCandidate, JoinPair }
