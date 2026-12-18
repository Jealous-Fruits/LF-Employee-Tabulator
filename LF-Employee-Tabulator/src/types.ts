import type { UserRole } from './process/requestStatus'

export type EmployeeRow = Record<string, unknown> & {
  __lfRowId: string
  __originalRequestStatus?: string
  __originalRequester?: string
  __joinFlight?: Record<string, unknown>
}

export type RequestRow = EmployeeRow & {
  Request_Status: string
  Farm: string
  Preferred_Arrival_By: string
  Flight_Number: string
  Flight_Type: 'Arrival' | 'Departure' | ''
  Flight_Carrier: string
  Flight_Origin: string
  Flight_Destination: string
  Flight_Date: string
  Flight_Time: string
}

export type TemporaryWorkerRow = {
  __lfRowId: string
  Employee_Number: string
  Worksite: string
  Role: string
  WorkProgram: string
  Rate: string
  FirstName: string
  LastName: string
  Referrer: string
  PhoneNumber: string
  Email: string
  Saved: boolean
}

export type CurrentWorkerRequest = {
  Employee_Number: string
  FullName: string
  Requester: string
  Worksite: string
  Role: string
  WorkProgram: string
  Rate: string
  FirstName: string
  LastName: string
  Status: string
  Gender: string
  Referrer: string
  PhoneNumber: string
  Email: string
}

export type ApprovalDecision = 'Approved' | 'Management Refusal'

export type SaveComponentKey =
  | 'employeeRequests'
  | 'additionalWorkers'
  | 'approvals'
  | 'transfers'
  | 'join'

export type SaveComponent = { requests: Record<string, unknown>[] }
export type TransferSaveComponent = {
  requests: []
  groups: {
    TransferGroupID: string
    TransferType: 'Spring' | 'Season End'
    Business: string
    Slots: number
    StartDate: string
    EndDate: string
  }[]
  assignments: {
    Employee_Number: string
    TransferGroupID: string
  }[]
}
export type SaveChanges =
  Partial<Record<Exclude<SaveComponentKey, 'transfers'>, SaveComponent>> &
  Partial<Record<'transfers', TransferSaveComponent>>

export type RequestChangeSet = {
  type: 'employee-request:save'
  schemaVersion: 3
  operationId: string
  changes: SaveChanges
  requests: Record<string, unknown>[]
}

export type PageTab =
  | 'employee-requests'
  | 'additional-workers'
  | 'approvals'
  | 'transfers'
  | 'join'
  | 'flight-entry'

export type TabDefinition = {
  id: PageTab
  label: string
  panelId: string
  description: string
  roles: readonly UserRole[]
  saveComponent?: SaveComponentKey
}

export type PendingOperation =
  | {
    kind: 'save'
    operationId: string
    employeeRows: RequestRow[]
    workerRowIds: string[]
    approvalDecisionSnapshots: Record<string, ApprovalDecision>
    approvalRateSnapshots: Record<string, string>
    transferGroups?: import('./features/transfers/model').TransferGroup[]
    joinAnonymousNumbers?: string[]
  }
  | { kind: 'remove-worker'; workerRowId: string }

export type ParsedFlightCsv = {
  headers: string[]
  rows: string[][]
}
