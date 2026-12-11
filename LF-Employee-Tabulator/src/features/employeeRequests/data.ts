import type {
  EmployeeRow,
  ApprovalDecision,
  CurrentWorkerRequest,
  PendingAccommodationChange,
  RequestRow,
  SaveChanges,
  SaveComponentKey,
  TemporaryWorkerRow,
} from '../../types'
import { isManagerRole } from '../../process/requestStatus'
import type { UserRole } from '../../process/requestStatus'
import { buildVisibleTabs } from '../../config/tabs'
import { normalizeFormTableRows } from '../../config/formTables'
import { buildAdditionalWorkerPayload } from '../additionalWorkers/model'
import { FLIGHT_FIELDS } from './flight'
import {
  dateForGrid,
  dateTimeForLaser,
  laserTimeToInput,
  timeForGrid,
} from '../../lib/dateTime'

// Snapshots provide stable comparisons for flight-wide and per-request edits.
function flightSnapshot(row: EmployeeRow): string {
  return JSON.stringify(FLIGHT_FIELDS.map((field) => row[field] ?? ''))
}

const REQUEST_FIELDS = [
  'Employee_Number',
  'FullName',
  'Requester',
  'Gender',
  'Status',
  'Request_Status',
  'Farm',
  'Preferred_Arrival_By',
  'Role',
  'Rate',
  'WorkProgram',
  'FirstName',
  'LastName',
  'Referrer',
  'PhoneNumber',
  'Email',
  ...FLIGHT_FIELDS,
] as const

function requestSnapshot(row: EmployeeRow): string {
  return JSON.stringify(REQUEST_FIELDS.map((field) => row[field] ?? ''))
}

// Normalize employee and flight table records into rows displayed by Tabulator.
function buildRequestRows(
  employees: Record<string, unknown>[],
  flights: Record<string, unknown>[] = [],
  role: UserRole | null = null,
  userName = '',
  doNotHireEmployeeNumbers: string[] = [],
): RequestRow[] {
  const doNotHireEmployeeNumberSet = new Set(
    doNotHireEmployeeNumbers.map((employeeNumber) => employeeNumber.trim()),
  )
  const flightsByEmployee = new Map<string, Record<string, unknown>[]>()
  for (const flight of flights) {
    const employeeNumber = String(flight.Employee_Number ?? '')
    if (!employeeNumber) continue
    const matches = flightsByEmployee.get(employeeNumber) ?? []
    matches.push(flight)
    flightsByEmployee.set(employeeNumber, matches)
  }
  const flightByNumber = new Map(
    flights
      .filter((flight) => flight.Flight_Number)
      .map((flight) => [String(flight.Flight_Number), flight]),
  )

  return employees.map((employee, index) => {
    const employeeNumber = String(
      employee.Employee_Number ?? employee.EmployeeNumber ?? employee.employeeNumber ?? '',
    )
    const employeeFlights = flightsByEmployee.get(employeeNumber) ?? []
    const request = employeeFlights.find((flight) =>
      flight.Request_Status || flight.Farm || flight.Requested_Arrival ||
      flight.Requester || flight.Rate || flight.Role,
    ) ?? employee
    const requester = String(request.Requester ?? employee.Requester ?? '')
    const isCurrentUserRequest = Boolean(userName.trim()) &&
      requester.trim() === userName.trim()
    const isDoNotHire = doNotHireEmployeeNumberSet.has(employeeNumber.trim())
    const rate = isManagerRole(role) && !isCurrentUserRequest
      ? ''
      : String(request.Rate ?? employee.Rate ?? '')
    const requestStatus = isDoNotHire
      ? 'Do Not Hire'
      : String(request.Request_Status ?? employee.Request_Status ?? '')
    const activeFlight = employeeFlights.find((flight) =>
      [
        flight.Flight_Number,
        flight.Flight_Carrier,
        flight.Flight_Origin,
        flight.Flight_Destination,
        dateForGrid(flight.Flight_Date),
        timeForGrid(flight.Flight_Date),
        flight.Flight_Time,
      ].some((value) => String(value ?? '').trim()),
    ) ?? {}
    const flightNumber = String(activeFlight.Flight_Number ?? '')
    const flight = flightByNumber.get(flightNumber) ?? activeFlight
    const flightDate = flight.Flight_Date
    return {
      ...employee,
      Employee_Number: employeeNumber,
      FullName: String(
        employee.FullName ??
          employee.fullName ??
          [employee.FirstName, employee.LastName].filter(Boolean).join(' '),
      ),
      Requester: requester,
      Role: String(request.Role ?? employee.Role ?? ''),
      Rate: rate,
      Workprogram: String(employee.Workprogram ?? ''),
      Birthdate: dateForGrid(employee.Birthdate),
      Gender: String(employee.Gender ?? ''),
      Status: String(employee.Status ?? employee.status ?? ''),
      Request_Status: requestStatus,
      Do_Not_Hire: isDoNotHire,
      Farm: String(
        request.Farm ??
          request.Worksite ??
          employee.Farm ??
          employee.Worksite ??
          '',
      ),
      Preferred_Arrival_By: dateForGrid(
        request.Requested_Arrival ??
          request.Preferred_Arrival_By ??
          employee.Requested_Arrival ??
          employee.Preferred_Arrival_By,
      ),
      Flight_Number: flightNumber,
      Flight_Carrier: String(flight.Flight_Carrier ?? ''),
      Flight_Origin: String(flight.Flight_Origin ?? ''),
      Flight_Destination: String(flight.Flight_Destination ?? ''),
      Flight_Date: dateForGrid(flightDate),
      Flight_Time: timeForGrid(flightDate) ||
        laserTimeToInput(String(flight.Flight_Time ?? '')),
      __lfRowId: `request-${index}`,
    }
  })
}

// Convert a displayed row into the payload expected by the Laserfiche form bridge.
function toRequestPayload(
  row: RequestRow,
  role: UserRole | null = null,
): Record<string, unknown> {
  const isPendingWorker = Number(row.Employee_Number) < 0
  const requestStatus = role === 'SeniorManager' &&
      String(row.Request_Status ?? '').trim() === 'Requested'
    ? 'Approved'
    : row.Request_Status
  return {
    Employee_Number: row.Employee_Number,
    FullName: row.FullName,
    Gender: row.Gender ?? '',
    Workprogram: row.Workprogram ?? '',
    Worksite: isPendingWorker ? row.Farm : row.Worksite ?? row.Farm,
    ...(isPendingWorker
      ? {
        Status: ['Approved', 'Management Refusal', 'Cancel'].includes(
          String(requestStatus ?? ''),
        )
          ? requestStatus
          : row.WorkerRequestStatus ?? 'Pending',
      }
      : {}),
    Role: row.Role ?? '',
    Rate: row.Rate ?? '',
    WorkProgram: row.Workprogram ?? row.WorkProgram ?? '',
    FirstName: row.FirstName ?? '',
    LastName: row.LastName ?? '',
    Referrer: row.Referrer ?? '',
    Request_Status: requestStatus,
    Farm: row.Farm,
    Preferred_Arrival_By: dateTimeForLaser(row.Preferred_Arrival_By, ''),
    Flight_Number: row.Flight_Number,
    Flight_Carrier: row.Flight_Carrier,
    Flight_Origin: row.Flight_Origin,
    Flight_Destination: row.Flight_Destination,
    Flight_DateTime: dateTimeForLaser(row.Flight_Date, row.Flight_Time),
    PhoneNumber: row.PhoneNumber ?? '',
    Email: row.Email ?? '',
  }
}

function buildEmployeeRequestsInitData(data: Record<string, unknown>) {
  const tabs = data.tabs && typeof data.tabs === 'object'
    ? data.tabs as Record<string, unknown>
    : {}
  const shared = data.shared && typeof data.shared === 'object'
    ? data.shared as Record<string, unknown>
    : {}
  const employeeRequests = tabs.employeeRequests &&
      typeof tabs.employeeRequests === 'object'
    ? tabs.employeeRequests as Record<string, unknown>
    : {}
  const additionalWorkers = tabs.additionalWorkers &&
      typeof tabs.additionalWorkers === 'object'
    ? tabs.additionalWorkers as Record<string, unknown>
    : {}
  const accommodationOverview = tabs.accommodationOverview &&
      typeof tabs.accommodationOverview === 'object'
    ? tabs.accommodationOverview as Record<string, unknown>
    : {}
  const approvals = tabs.approvals && typeof tabs.approvals === 'object'
    ? tabs.approvals as Record<string, unknown>
    : {}
  const tableColumns = data.tableColumns
  const role = data.role ?? data.Role
  const userName = String(data.userName ?? '').trim()
  const approvalDecisionInput = approvals.decisions
  const approvalDecisions: Record<string, ApprovalDecision> = {}
  if (approvalDecisionInput != null) {
    if (typeof approvalDecisionInput !== 'object' ||
      Array.isArray(approvalDecisionInput)) {
      throw new Error('Approval decisions must be an employee-number map.')
    }
    for (const [employeeNumber, status] of Object.entries(
      approvalDecisionInput as Record<string, unknown>,
    )) {
      if (status !== 'Approved' && status !== 'Management Refusal') {
        throw new Error(`Approval decision for employee ${employeeNumber} has an invalid status.`)
      }
      approvalDecisions[employeeNumber] = status
    }
  }
  const employeeInput = employeeRequests.employees ?? data.employees
  const employeeRows = Array.isArray(employeeInput)
    ? normalizeFormTableRows('employees', employeeInput, tableColumns)
    : employeeInput
  const doNotHireInput = employeeRequests.doNotHireEmployeeNumbers ??
    data.doNotHireEmployeeNumbers
  if (doNotHireInput != null && !Array.isArray(doNotHireInput)) {
    throw new Error('Do Not Hire employee numbers must be an array.')
  }
  const doNotHireValues: unknown[] = Array.isArray(doNotHireInput)
    ? doNotHireInput
    : []
  const doNotHireEmployeeNumbers = [...new Set(
    doNotHireValues
      .map((value) => {
        if (typeof value !== 'string' && typeof value !== 'number') {
          throw new Error('Do Not Hire employee numbers must be strings or numbers.')
        }
        return String(value).trim()
      })
      .filter(Boolean),
  )]
  const pendingWorkerRequestInput = employeeRequests.pendingWorkerRequests ??
    additionalWorkers.currentRequests ??
    data.pendingWorkerRequests
  const currentWorkerRequests = Array.isArray(pendingWorkerRequestInput)
    ? normalizeFormTableRows(
      'pendingWorkerRequests',
      pendingWorkerRequestInput,
      tableColumns,
    ).map((request): CurrentWorkerRequest => {
      const firstName = String(request.FirstName ?? '').trim()
      const lastName = String(request.LastName ?? '').trim()
      const requester = String(request.Requester ?? '')
      const isVisibleToManager = !isManagerRole(role) ||
        (Boolean(userName) && requester.trim() === userName)
      return {
        Employee_Number: String(request.Employee_Number ?? '').trim(),
        Worksite: isVisibleToManager ? String(request.Worksite ?? '') : '',
        Requester: requester,
        Role: isVisibleToManager ? String(request.Role ?? '') : '',
        WorkProgram: isVisibleToManager ? String(request.WorkProgram ?? '') : '',
        Rate: isVisibleToManager ? String(request.Rate ?? '') : '',
        FirstName: isVisibleToManager ? String(request.FirstName ?? '') : '',
        LastName: isVisibleToManager ? String(request.LastName ?? '') : '',
        FullName: String(
          isVisibleToManager
            ? request.FullName ??
              (firstName || lastName ? `${lastName}, ${firstName}` : '')
            : '',
        ),
        Status: String(request.Status ?? ''),
        Referrer: isVisibleToManager ? String(request.Referrer ?? '') : '',
        PhoneNumber: isVisibleToManager ? String(request.PhoneNumber ?? '') : '',
        Email: isVisibleToManager ? String(request.Email ?? '') : '',
      }
    })
    : []
  const pendingRequestNumbers = new Set<string>()
  for (const [index, request] of currentWorkerRequests.entries()) {
    const employeeNumber = Number(request.Employee_Number)
    if (!request.Employee_Number || !Number.isInteger(employeeNumber) || employeeNumber >= 0) {
      const receivedNumber = request.Employee_Number || '(blank)'
      throw new Error(
        `Pending worker request row ${index + 1} has invalid EmployeeNumber "${receivedNumber}"; expected a negative integer.`,
      )
    }
    if (pendingRequestNumbers.has(request.Employee_Number)) {
      throw new Error(`Pending worker request EmployeeNumber ${request.Employee_Number} is duplicated.`)
    }
    pendingRequestNumbers.add(request.Employee_Number)
  }
  const employeePiiRows = role === 'HR'
    ? normalizeFormTableRows(
      'employeePii',
      employeeRequests.employeePii,
      tableColumns,
    )
    : []
  const workprogramRows = normalizeFormTableRows(
    'employeeWorkprograms',
    employeeRequests.employeeWorkprograms,
    tableColumns,
  )
  const workprogramsByEmployee = new Map<string, string>(
    workprogramRows
      .map((row): [string, string] => [
        String(row.Employee_Number ?? '').trim(),
        String(row.Workprogram ?? ''),
      ])
      .filter(([employeeNumber, workprogram]) =>
        Boolean(employeeNumber) && Boolean(workprogram.trim()),
      ),
  )
  const birthdatesByEmployee = new Map<string, unknown>(
    employeePiiRows
      .map((row): [string, unknown] => [
        String(row.Employee_Number ?? '').trim(),
        row.Birthdate,
      ])
      .filter(([employeeNumber]) => Boolean(employeeNumber)),
  )
  const gendersByEmployee = new Map<string, string>(
    employeePiiRows
      .map((row): [string, string] => [
        String(row.Employee_Number ?? '').trim(),
        String(row.Gender ?? ''),
      ])
      .filter(([employeeNumber]) => Boolean(employeeNumber)),
  )
  const employees = Array.isArray(employeeRows)
    ? employeeRows.map((employee) => {
      const employeeNumber = String(employee.Employee_Number ?? '').trim()
      return {
        ...employee,
        Workprogram: workprogramsByEmployee.get(employeeNumber) ??
          employee.Workprogram ?? '',
        ...(role === 'HR'
          ? {
            Birthdate: birthdatesByEmployee.get(employeeNumber) ??
              employee.Birthdate ?? '',
            Gender: gendersByEmployee.get(employeeNumber) ??
              String(employee.Gender ?? ''),
          }
          : {}),
      }
    })
    : employeeRows
  const employeesWithPendingRequests = Array.isArray(employees)
    ? [
      ...employees,
      ...currentWorkerRequests.map((request) => ({
        ...request,
        WorkerRequestStatus: request.Status,
        FullName: request.FullName,
        Workprogram: request.WorkProgram,
        Birthdate: '',
        Gender: '',
        Status: '',
        Request_Status: 'Requested',
        Farm: request.Worksite,
        Preferred_Arrival_By: '',
      })),
    ]
    : employees
  const worksiteInput = shared.worksites ?? data.worksites
  const worksites = Array.isArray(worksiteInput) &&
      worksiteInput.every((worksite) => typeof worksite === 'string')
    ? worksiteInput
    : Array.isArray(worksiteInput)
      ? normalizeFormTableRows('worksites', worksiteInput, tableColumns)
        .map((row) => String(row.Worksite ?? '').trim())
        .filter(Boolean)
      : worksiteInput
  const accommodationInput = accommodationOverview.accommodations ??
    data.accommodations
  const accommodationRows = Array.isArray(accommodationInput)
    ? normalizeFormTableRows('accommodations', accommodationInput, tableColumns)
    : accommodationInput
  return {
    role,
    employees: employeesWithPendingRequests,
    doNotHireEmployeeNumbers,
    currentWorkerRequests,
    approvalDecisions,
    userName,
    flights: Array.isArray(employeeRequests.flights ?? data.flights)
      ? normalizeFormTableRows(
        'flights',
        employeeRequests.flights ?? data.flights,
        tableColumns,
      )
      : employeeRequests.flights ?? data.flights,
    worksites,
    accommodations: accommodationRows,
    rollCallUnitIds: accommodationOverview.rollCallUnitIds ?? data.rollCallUnitIds,
  }
}

function buildTabSaveChanges(
  role: UserRole | null,
  employeeRows: RequestRow[],
  workers: TemporaryWorkerRow[],
  accommodationChanges: PendingAccommodationChange[],
  rollCallAccommodations: Record<string, unknown>[] | null,
  approvalRequests: Record<string, unknown>[] = [],
): SaveChanges {
  const enabledComponents = new Set(
    buildVisibleTabs(role)
      .map((tab) => tab.saveComponent)
      .filter((component): component is SaveComponentKey => Boolean(component)),
  )
  const changes: SaveChanges = {}
  if (enabledComponents.has('employeeRequests')) {
    changes.employeeRequests = {
      requests: employeeRows.map((row) => toRequestPayload(row, role)),
    }
  }
  if (enabledComponents.has('additionalWorkers')) {
    changes.additionalWorkers = {
      requests: workers.map((worker) => ({
        ...buildAdditionalWorkerPayload(worker),
        Status: role === 'SeniorManager' ? 'Approved' : 'Pending',
      })),
    }
  }
  if (enabledComponents.has('approvals')) {
    changes.approvals = { requests: approvalRequests }
  }
  if (enabledComponents.has('accommodationManagement')) {
    changes.accommodationManagement = {
      requests: accommodationChanges.map(({ action, values }) => ({ Action: action, ...values })),
    }
  }
  if (enabledComponents.has('rollCallAccommodations') && rollCallAccommodations) {
    changes.rollCallAccommodations = { requests: rollCallAccommodations }
  }
  return changes
}

export { flightSnapshot, requestSnapshot, buildRequestRows, toRequestPayload, buildEmployeeRequestsInitData, buildTabSaveChanges }
