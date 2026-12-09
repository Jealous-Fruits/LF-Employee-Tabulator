export type UserRole = 'HR' | 'Manager'

const REQUEST_STATUS_TRANSITIONS: Readonly<
  Record<UserRole, Readonly<Record<string, readonly string[]>>>
> = {
  Manager: {
    '': ['Requested'],
    Requested: [''],
    Arrived: ['Request Return'],
    'Request Return': ['Arrived'],
  },
  HR: {
    Requested: ['Flight Booked'],
    'Flight Booked': ['Requested', 'Arrived', 'Flight Missed', 'Request Return'],
    'Flight Missed': ['Flight Booked'],
    'Request Return': ['Flight Booked'],
  },
}

const BOOKED_REQUEST_STATUSES = new Set(['Flight Booked', 'Return Flight Booked'])

export function allowedRequestStatusTransitions(
  role: UserRole | null,
  status: string,
  isAdditionalWorkerRequest = false,
): readonly string[] {
  if (!role) return []
  const transitions = REQUEST_STATUS_TRANSITIONS[role][status] ?? []
  return role === 'Manager' &&
      isAdditionalWorkerRequest &&
      status === 'Requested'
    ? [...transitions, 'Cancel']
    : transitions
}

export function isBookedRequestStatus(status: string): boolean {
  return BOOKED_REQUEST_STATUSES.has(status)
}
