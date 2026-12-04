import type {
  EmployeeRow,
  PendingAccommodationChange,
  RequestRow,
  SaveChanges,
  SaveComponentKey,
  TemporaryWorkerRow,
} from '../../types'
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
  'Status',
  'Request_Status',
  'Farm',
  'Preferred_Arrival_By',
  ...FLIGHT_FIELDS,
] as const

function requestSnapshot(row: EmployeeRow): string {
  return JSON.stringify(REQUEST_FIELDS.map((field) => row[field] ?? ''))
}

// Normalize employee and flight table records into rows displayed by Tabulator.
function buildRequestRows(
  employees: Record<string, unknown>[],
  flights: Record<string, unknown>[] = [],
): RequestRow[] {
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
      flight.Request_Status || flight.Farm || flight.Requested_Arrival,
    ) ?? {}
    const requestStatus = String(request.Request_Status ?? '')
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
      Employee_Number: employeeNumber,
      FullName: String(employee.FullName ?? employee.fullName ?? ''),
      Workprogram: String(employee.Workprogram ?? ''),
      Birthdate: dateForGrid(employee.Birthdate),
      Status: String(employee.Status ?? employee.status ?? ''),
      Request_Status: requestStatus,
      Farm: String(request.Farm ?? ''),
      Preferred_Arrival_By: dateForGrid(
        request.Requested_Arrival ?? request.Preferred_Arrival_By,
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
function toRequestPayload(row: RequestRow): Record<string, unknown> {
  return {
    Employee_Number: row.Employee_Number,
    FullName: row.FullName,
    Workprogram: row.Workprogram ?? '',
    Request_Status: row.Request_Status,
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
  const accommodationOverview = tabs.accommodationOverview &&
      typeof tabs.accommodationOverview === 'object'
    ? tabs.accommodationOverview as Record<string, unknown>
    : {}
  const tableColumns = data.tableColumns
  const role = data.role ?? data.Role
  const employeeInput = employeeRequests.employees ?? data.employees
  const employeeRows = Array.isArray(employeeInput)
    ? normalizeFormTableRows('employees', employeeInput, tableColumns)
    : employeeInput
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
          }
          : {}),
      }
    })
    : employeeRows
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
    employees,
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
): SaveChanges {
  const enabledComponents = new Set(
    buildVisibleTabs(role)
      .map((tab) => tab.saveComponent)
      .filter((component): component is SaveComponentKey => Boolean(component)),
  )
  const changes: SaveChanges = {}
  if (enabledComponents.has('employeeRequests')) {
    changes.employeeRequests = {
      requests: employeeRows.map(toRequestPayload),
    }
  }
  if (enabledComponents.has('additionalWorkers')) {
    changes.additionalWorkers = {
      requests: workers.map(buildAdditionalWorkerPayload),
    }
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
