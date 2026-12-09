export type UserRole = 'HR' | 'Manager' | 'SeniorManager'

export function isManagerRole(role: unknown): boolean {
  return role === 'Manager' || role === 'SeniorManager'
}

const MANAGER_REQUEST_STATUS_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  '': ['Requested'],
  Requested: [''],
  Arrived: ['Request Return'],
  'Request Return': ['Arrived'],
}

const HR_REQUEST_STATUS_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  Requested: ['Approved', 'HR Refusal', 'Employee Refusal'],
  Approved: ['Flight Booked', 'HR Refusal', 'Employee Refusal'],
  'Flight Booked': ['Approved', 'Arrived', 'Flight Missed', 'Request Return'],
  'Flight Missed': ['Approved'],
  'Request Return': ['Approved'],
}

const BOOKED_REQUEST_STATUSES = new Set(['Flight Booked', 'Return Flight Booked'])

export function allowedRequestStatusTransitions(
  role: UserRole | null,
  status: string,
  isAdditionalWorkerRequest = false,
): readonly string[] {
  if (!role) return []
  const transitions = isManagerRole(role)
    ? MANAGER_REQUEST_STATUS_TRANSITIONS[status] ?? []
    : HR_REQUEST_STATUS_TRANSITIONS[status] ?? []
  return isManagerRole(role) &&
      isAdditionalWorkerRequest &&
      status === 'Requested'
    ? [...transitions, 'Cancel']
    : transitions
}

export function isBookedRequestStatus(status: string): boolean {
  return BOOKED_REQUEST_STATUSES.has(status)
}
