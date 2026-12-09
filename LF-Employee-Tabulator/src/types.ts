import type { UserRole } from './process/requestStatus'

export type EmployeeRow = Record<string, unknown> & {
  __lfRowId: string
}

export type RequestRow = EmployeeRow & {
  Request_Status: string
  Farm: string
  Preferred_Arrival_By: string
  Flight_Number: string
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
  Referrer: string
  PhoneNumber: string
  Email: string
}

export type ApprovalDecision = 'Approved' | 'Management Refusal'

export type SaveComponentKey =
  | 'employeeRequests'
  | 'additionalWorkers'
  | 'approvals'
  | 'accommodationManagement'
  | 'rollCallAccommodations'

export type SaveComponent = { requests: Record<string, unknown>[] }
export type SaveChanges = Partial<Record<SaveComponentKey, SaveComponent>>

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
  | 'flight-entry'
  | 'accommodation-overview'
  | 'worker-accommodation'
  | 'accommodation-management'

export type TabDefinition = {
  id: PageTab
  label: string
  panelId: string
  description: string
  roles: readonly UserRole[]
  saveComponent?: SaveComponentKey
  category?: 'accommodation'
}

export type PendingOperation =
  | {
    kind: 'save'
    operationId: string
    employeeRows: RequestRow[]
    workerRowIds: string[]
    approvalDecisionSnapshots: Record<string, ApprovalDecision>
    accommodationChanges: PendingAccommodationChange[]
    rollCallUnitIds: string[] | null
  }
  | { kind: 'remove-worker'; workerRowId: string }

export type ParsedFlightCsv = {
  headers: string[]
  rows: string[][]
}

export type AccommodationRecord = Record<string, unknown>

export type AccommodationDraft = {
  UnitID: string
  Property_Name: string
  Accommodation_Name: string
  Type: string
  Address: string
  Status: string
  Ownership: string
  Rental_Start: string
  Rental_End: string
  Units: string
  Rooms: string
  Approved_Capacity: string
}

export type PendingAccommodationChange = {
  id: string
  action: 'create' | 'update'
  values: AccommodationDraft
}
