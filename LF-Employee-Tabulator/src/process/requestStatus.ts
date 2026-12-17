export type UserRole = 'HR' | 'Manager' | 'SeniorManager'

export const HOME_REQUEST_STATUS = 'Home'
export const TRANSFER_REQUEST_STATUSES = [
  'Transfer - Returning',
  'Transfer - Not Returning',
] as const

export function requestStatusLabel(status: unknown): string {
  const value = String(status ?? '')
  return value.trim() === 'Management Refusal' ? 'Mgmt. Refusal' : value
}

export function isManagerRole(role: unknown): boolean {
  return role === 'Manager' || role === 'SeniorManager'
}

export function requestStatusForSave(role: UserRole | null, status: unknown): unknown {
  return role === 'SeniorManager' &&
      String(status ?? '').trim() === 'Requested'
    ? 'Approved'
    : status
}

export function isHomeOrBlankRequestStatus(status: string): boolean {
  const normalized = status.trim()
  return normalized === '' || normalized === HOME_REQUEST_STATUS
}

const MANAGER_REQUEST_STATUS_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  '': ['Requested'],
  Requested: [''],
  Arrived: ['Request Return'],
  'Request Return': ['Arrived'],
}

const HR_REQUEST_STATUS_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  Approved: ['Flight Booked', 'Arrived', 'HR Refusal', 'Employee Refusal'],
  'Flight Booked': ['Approved', 'Arrived', 'Flight Missed'],
  'Flight Missed': [
    'Approved',
    'Flight Booked',
    'HR Refusal',
    'Employee Refusal',
  ],
  'Request Return': ['Return Flight Booked'],
  'Return Flight Booked': ['Request Return', HOME_REQUEST_STATUS],
}

const TRANSFER_REQUEST_STATUS_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  Arrived: [...TRANSFER_REQUEST_STATUSES],
  [TRANSFER_REQUEST_STATUSES[0]]: ['Arrived', TRANSFER_REQUEST_STATUSES[1]],
  Approved: ['Arrived'],
}

const BOOKED_REQUEST_STATUSES = new Set(['Flight Booked', 'Return Flight Booked'])
const HR_EDITABLE_REQUEST_STATUSES = new Set([
  'Approved',
  'Flight Booked',
  'Flight Missed',
  'Request Return',
  'Return Flight Booked',
])

export function isEditableWorkProgram(workProgram: unknown): boolean {
  const normalized = String(workProgram ?? '').trim().toLowerCase()
  return normalized === 'lmia' ||
    normalized === 'seasonal' ||
    normalized.includes('temporary')
}

export function isHrEditableRequestStatus(status: string): boolean {
  return HR_EDITABLE_REQUEST_STATUSES.has(status)
}

export function isTransferEligibleWorkProgram(workProgram: unknown): boolean {
  const normalized = String(workProgram ?? '').trim().toLowerCase()
  return isEditableWorkProgram(normalized) && normalized.includes('sawp')
}

// Candidates are for the future Transfers tab; it must enforce completion and approval requirements.
export function transferStatusCandidates(
  role: UserRole | null,
  savedStatus: string,
  workProgram: unknown,
): readonly string[] {
  if (role !== 'HR' || !isTransferEligibleWorkProgram(workProgram)) return []
  return TRANSFER_REQUEST_STATUS_TRANSITIONS[savedStatus.trim()] ?? []
}

export function allowedRequestStatusTransitions(
  role: UserRole | null,
  savedStatus: string,
  isAdditionalWorkerRequest = false,
  employeeStatus = '',
): readonly string[] {
  if (!role) return []
  const normalizedSavedStatus = savedStatus.trim()
  const requestStatusForTransitions = isHomeOrBlankRequestStatus(normalizedSavedStatus)
    ? ''
    : normalizedSavedStatus
  const isActiveEmployeeWithoutRequest = !isAdditionalWorkerRequest &&
    isHomeOrBlankRequestStatus(normalizedSavedStatus) &&
    employeeStatus.trim() === 'Active'
  const transitions = isManagerRole(role)
    ? isActiveEmployeeWithoutRequest
      ? ['Request Return']
      : role === 'SeniorManager' && requestStatusForTransitions === 'Approved'
        ? ['Management Refusal']
        : requestStatusForTransitions === 'Management Refusal' && !isAdditionalWorkerRequest
          ? ['Requested']
          : MANAGER_REQUEST_STATUS_TRANSITIONS[requestStatusForTransitions] ?? []
    : HR_REQUEST_STATUS_TRANSITIONS[requestStatusForTransitions] ?? []
  return isManagerRole(role) &&
      isAdditionalWorkerRequest &&
      requestStatusForTransitions === 'Requested'
    ? [...transitions, 'Cancel']
    : transitions
}

export function isBookedRequestStatus(status: string): boolean {
  return BOOKED_REQUEST_STATUSES.has(status)
}
