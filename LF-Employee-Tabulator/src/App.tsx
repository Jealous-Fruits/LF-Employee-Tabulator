import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { TabulatorFull as Tabulator } from 'tabulator-tables'
import type { CellComponent, ColumnDefinition, RowComponent } from 'tabulator-tables'
import 'tabulator-tables/dist/css/tabulator.min.css'
import './App.css'

// Shared data shapes for the employee grid, temporary-worker requests, and form bridge.
type EmployeeRow = Record<string, unknown> & {
  __lfRowId: string
}

type UserRole = 'HR' | 'Manager'
type SaveComponentKey =
  | 'employeeRequests'
  | 'additionalWorkers'
  | 'accommodationManagement'
  | 'rollCallAccommodations'
type SaveComponent = { requests: Record<string, unknown>[] }
type SaveChanges = Partial<Record<SaveComponentKey, SaveComponent>>
type RequestChangeSet = {
  type: 'employee-request:save'
  schemaVersion: 2
  operationId: string
  changes: SaveChanges
  requests: Record<string, unknown>[]
}
type RequestRow = EmployeeRow & {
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

type TemporaryWorkerRow = {
  __lfRowId: string
  Employee_Number: string
  Farm: string
  FullName: string
  Workprogram: string
  Referrer: string
  Position: string
  PhoneNumber: string
  Email: string
  Saved: boolean
}

type PageTab =
  | 'employee-requests'
  | 'additional-workers'
  | 'flight-entry'
  | 'accommodation-overview'
  | 'worker-accommodation'
  | 'reservations'
  | 'accommodation-management'
type PendingOperation =
  | {
    kind: 'save'
    operationId: string
    employeeRows: RequestRow[]
    workerRowIds: string[]
    accommodationChanges: PendingAccommodationChange[]
    rollCallUnitIds: string[] | null
  }
  | { kind: 'remove-worker'; workerRowId: string }

type TabDefinition = {
  id: PageTab
  label: string
  panelId: string
  description: string
  roles: readonly UserRole[]
  saveComponent?: SaveComponentKey
  category?: 'accommodation'
}

type ParsedFlightCsv = {
  headers: string[]
  rows: string[][]
}

type AccommodationRecord = Record<string, unknown>
type AccommodationDraft = {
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
type PendingAccommodationChange = {
  id: string
  action: 'create' | 'update'
  values: AccommodationDraft
}

const ACCOMMODATION_STATUS_OPTIONS = ['Active', 'Inactive']
const ACCOMMODATION_OWNERSHIP_OPTIONS = [
  'Rental',
  'Short Term Rental',
  'Owned',
  'Long Term Lease',
  'Use Agreement',
]

const ACCOMMODATION_COLUMNS: { field: string; title: string }[] = [
  { field: 'UnitID', title: 'Unit ID' },
  { field: 'Property_Name', title: 'Property Name' },
  { field: 'Accommodation_Name', title: 'Accommodation Name' },
  { field: 'Type', title: 'Type' },
  { field: 'Address', title: 'Address' },
  { field: 'Status', title: 'Status' },
  { field: 'Ownership', title: 'Ownership' },
  { field: 'Rental_Start', title: 'Rental Start' },
  { field: 'Rental_End', title: 'Rental End' },
  { field: 'Units', title: 'Units' },
  { field: 'Rooms', title: 'Rooms' },
  { field: 'Approved_Capacity', title: 'Approved Capacity' },
]

// Form fields, airline choices, and limits used across the request workflows.
const FLIGHT_FIELDS = [
  'Flight_Number',
  'Flight_Carrier',
  'Flight_Origin',
  'Flight_Destination',
  'Flight_Date',
  'Flight_Time',
] as const
const FLIGHT_DEFINITION_FIELDS = FLIGHT_FIELDS.filter((field) => field !== 'Flight_Number')
const AIRLINE_OPTIONS = [
  'Air Canada',
  'WestJet',
  'Porter Airlines',
  'Air Transat',
  'Flair Airlines',
  'Canadian North',
]
const NEW_WORKER_PROGRAM_OPTIONS = [
  'Canadian',
  'LMIA',
  '(AG-GUAT)',
  '(AG-JAM)',
  '(AG-MEX)',
  '(AG-OTHER)',
  '(SAWP-JAM)',
  '(SAWP-MEX)',
]
const NEW_WORKER_POSITION_OPTIONS = [
  'Tractor Operator',
  'Field Hand',
  'Plant Worker',
  'Forklift Operator',
]
const MAX_WORKERS_PER_ADD = 1000
const LF_SANDBOX_ORIGIN = 'https://sandbox-forms.laserfiche.ca'
const TAB_DEFINITIONS: readonly TabDefinition[] = [
  {
    id: 'employee-requests',
    label: 'Employee requests',
    panelId: 'employee-requests-panel',
    description: 'Track employee hiring, return requests, worksites, and flight details.',
    roles: ['HR', 'Manager'],
    saveComponent: 'employeeRequests',
  },
  {
    id: 'additional-workers',
    label: 'Additional workers',
    panelId: 'additional-workers-panel',
    description: 'Request additional workers for selected worksites.',
    roles: ['HR', 'Manager'],
    saveComponent: 'additionalWorkers',
  },
  {
    id: 'flight-entry',
    label: 'Flight Entry',
    panelId: 'flight-entry-panel',
    description: 'Preview worker flight data from a local CSV file.',
    roles: ['HR'],
  },
  {
    id: 'accommodation-overview',
    label: 'Accommodation Overview',
    panelId: 'accommodation-overview-panel',
    description: 'Browse accommodation details and choose which properties should receive an email roll call.',
    roles: ['HR', 'Manager'],
    category: 'accommodation',
    saveComponent: 'rollCallAccommodations',
  },
  {
    id: 'worker-accommodation',
    label: 'Worker Accommodation',
    panelId: 'worker-accommodation-panel',
    description: 'Review and manage worker accommodation assignments, including individual and batch changes.',
    roles: ['HR'],
    category: 'accommodation',
  },
  {
    id: 'reservations',
    label: 'Reservations',
    panelId: 'reservations-panel',
    description: 'Review worker reservations and prepare accommodation or room updates.',
    roles: ['HR'],
    category: 'accommodation',
  },
  {
    id: 'accommodation-management',
    label: 'Accommodation Management',
    panelId: 'accommodation-management-panel',
    description: 'Add accommodations and maintain property, capacity, rental, inspection, and supporting-document information.',
    roles: ['HR'],
    category: 'accommodation',
    saveComponent: 'accommodationManagement',
  },
]

function buildVisibleTabs(role: UserRole | null): TabDefinition[] {
  if (!role) return []
  return TAB_DEFINITIONS.filter((tab) => tab.roles.includes(role))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function displayAccommodationCell(value: unknown): string {
  if (value == null) return ''
  if (typeof value !== 'object') return String(value)
  const date = dateForGrid(value)
  if (date) return date
  const record = value as Record<string, unknown>
  const dateTime = record.dateTimeObj
  if (typeof dateTime === 'string') return dateTime.split('T')[0]
  return String(record.data ?? record.value ?? '')
}

function accommodationValue(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    return String(record.data ?? record.value ?? record.dateStr ?? record.dateTimeObj ?? '')
  }
  return String(value)
}

function accommodationDateValue(value: unknown): string {
  const date = displayAccommodationCell(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : ''
}

function accommodationDraft(record?: AccommodationRecord): AccommodationDraft {
  return {
    UnitID: accommodationValue(record?.UnitID),
    Property_Name: accommodationValue(record?.Property_Name),
    Accommodation_Name: accommodationValue(record?.Accommodation_Name),
    Type: accommodationValue(record?.Type),
    Address: accommodationValue(record?.Address),
    Status: accommodationValue(record?.Status) || 'Active',
    Ownership: accommodationValue(record?.Ownership),
    Rental_Start: accommodationDateValue(record?.Rental_Start),
    Rental_End: accommodationDateValue(record?.Rental_End),
    Units: accommodationValue(record?.Units),
    Rooms: accommodationValue(record?.Rooms),
    Approved_Capacity: accommodationValue(record?.Approved_Capacity),
  }
}

function normalizeUnitId(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function unitIdSelectionChanged(first: string[], second: string[]): boolean {
  const firstSet = new Set(first.map(normalizeUnitId).filter(Boolean))
  const secondSet = new Set(second.map(normalizeUnitId).filter(Boolean))
  return firstSet.size !== secondSet.size ||
    [...firstSet].some((unitId) => !secondSet.has(unitId))
}

function unitIdSelectionDifferenceCount(first: string[], second: string[]): number {
  const firstSet = new Set(first.map(normalizeUnitId).filter(Boolean))
  const secondSet = new Set(second.map(normalizeUnitId).filter(Boolean))
  return [...firstSet].filter((unitId) => !secondSet.has(unitId)).length +
    [...secondSet].filter((unitId) => !firstSet.has(unitId)).length
}

function createOperationId(): string {
  return globalThis.crypto?.randomUUID?.() ??
    `save-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function parseFlightCsv(text: string): ParsedFlightCsv {
  const records: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  const csv = text.replace(/^\uFEFF/, '')

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index]
    if (inQuotes) {
      if (character === '"' && csv[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (character === '"') {
        inQuotes = false
      } else {
        field += character
      }
    } else if (character === '"') {
      if (field.length > 0) throw new Error('CSV contains a quote inside an unquoted field.')
      inQuotes = true
    } else if (character === ',') {
      row.push(field)
      field = ''
    } else if (character === '\r' || character === '\n') {
      row.push(field)
      if (row.some((value) => value.trim())) records.push(row)
      row = []
      field = ''
      if (character === '\r' && csv[index + 1] === '\n') index += 1
    } else {
      field += character
    }
  }

  if (inQuotes) throw new Error('CSV has an unclosed quoted field.')
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    if (row.some((value) => value.trim())) records.push(row)
  }
  if (records.length === 0) throw new Error('CSV is empty or does not contain a header row.')

  const [headerRecord, ...dataRecords] = records
  const columnCount = Math.max(
    headerRecord.length,
    ...dataRecords.map((record) => record.length),
  )
  const headers = Array.from({ length: columnCount }, (_, index) =>
    headerRecord[index]?.trim() || `Column ${index + 1}`,
  )
  const rows = dataRecords.map((record) =>
    Array.from({ length: columnCount }, (_, index) => record[index] ?? ''),
  )
  return { headers, rows }
}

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
  return {
    role: data.role ?? data.Role,
    employees: employeeRequests.employees ?? data.employees,
    flights: employeeRequests.flights ?? data.flights,
    worksites: shared.worksites ?? data.worksites,
    accommodations: accommodationOverview.accommodations ?? data.accommodations,
    rollCallUnitIds: accommodationOverview.rollCallUnitIds ?? data.rollCallUnitIds,
  }
}

function buildAdditionalWorkerPayload(worker: TemporaryWorkerRow): Record<string, unknown> {
  return {
    Employee_Number: worker.Employee_Number,
    FullName: worker.FullName,
    Request_Status: 'Requested',
    Farm: worker.Farm,
    Workprogram: worker.Workprogram,
    Referrer: worker.Referrer,
    Position: worker.Position,
    Preferred_Arrival_By: '',
    Flight_Number: '',
    Flight_Carrier: '',
    Flight_Origin: '',
    Flight_Destination: '',
    Flight_DateTime: '',
    PhoneNumber: worker.PhoneNumber,
    Email: worker.Email,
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

// Keep reusable flight definitions and future-flight autocomplete options in sync.
function flightDefinition(row: EmployeeRow): Record<string, unknown> {
  return Object.fromEntries(
    FLIGHT_DEFINITION_FIELDS.map((field) => [field, row[field] ?? '']),
  )
}

function updateFlightAutocompleteOption(
  flightNumber: string,
  definition: Record<string, unknown>,
  options: Record<string, string>,
) {
  if (!flightNumber) return
  if (flightHasNotHappened(definition)) {
    options[flightNumber] = flightNumber
  } else {
    delete options[flightNumber]
  }
}

function refreshFlightAutocompleteOptions(
  definitions: Map<string, Record<string, unknown>>,
  options: Record<string, string>,
) {
  for (const flightNumber of Object.keys(options)) {
    delete options[flightNumber]
  }
  for (const [flightNumber, definition] of definitions) {
    updateFlightAutocompleteOption(flightNumber, definition, options)
  }
}

function updateFlightDefinition(
  flightNumber: string,
  row: EmployeeRow,
  definitions: Map<string, Record<string, unknown>>,
  options: Record<string, string>,
) {
  if (!flightNumber) return
  const definition = {
    Flight_Number: flightNumber,
    ...flightDefinition(row),
  }
  definitions.set(flightNumber, definition)
  updateFlightAutocompleteOption(flightNumber, definition, options)
}

// Convert dates and times between LFForm values and native grid editor formats.
function laserTimeToInput(value: string): string {
  const match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i)
  if (!match) return value.slice(0, 5)
  let hours = Number(match[1]) % 12
  if (match[3].toUpperCase() === 'PM') hours += 12
  return `${String(hours).padStart(2, '0')}:${match[2]}`
}

function inputTimeToLaser(value: string): string {
  const [rawHours, minutes] = value.split(':')
  if (rawHours === undefined || minutes === undefined) return ''
  const hours = Number(rawHours)
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const displayHours = hours % 12 || 12
  return `${String(displayHours).padStart(2, '0')}:${minutes}:00 ${suffix}`
}

function dateForGrid(value: unknown): string {
  if (value && typeof value === 'object' && 'dateStr' in value) {
    return String(value.dateStr ?? '')
  }
  return typeof value === 'string' ? value.split('T')[0] : ''
}

function timeForGrid(value: unknown): string {
  if (value && typeof value === 'object' && 'timeStr' in value) {
    return laserTimeToInput(String(value.timeStr ?? ''))
  }
  if (typeof value === 'string' && value.includes('T')) {
    return value.split('T')[1].slice(0, 5)
  }
  return ''
}

// Only future flights, or flights later today, are offered for autocomplete.
function flightHasNotHappened(flight: Record<string, unknown>, now = new Date()): boolean {
  const dateMatch = dateForGrid(flight.Flight_Date).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!dateMatch) return false

  const [, rawYear, rawMonth, rawDay] = dateMatch
  const year = Number(rawYear)
  const month = Number(rawMonth)
  const day = Number(rawDay)
  const parsedDate = new Date(year, month - 1, day)
  if (
    parsedDate.getFullYear() !== year ||
    parsedDate.getMonth() !== month - 1 ||
    parsedDate.getDate() !== day
  ) {
    return false
  }

  const flightDay = Date.UTC(year, month - 1, day)
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  if (flightDay !== today) return flightDay > today

  const flightTime = timeForGrid(flight.Flight_Date) ||
    laserTimeToInput(String(flight.Flight_Time ?? ''))
  const timeMatch = flightTime.match(/^(\d{2}):(\d{2})$/)
  if (!timeMatch) return false

  const flightHour = Number(timeMatch[1])
  const flightMinute = Number(timeMatch[2])
  if (flightHour > 23 || flightMinute > 59) return false
  const flightMinutes = flightHour * 60 + flightMinute
  const currentMinutes = now.getHours() * 60 + now.getMinutes()
  return flightMinutes > currentMinutes
}

// Shape grid date/time values for the form's DateTime field.
function dateTimeForLaser(date: unknown, time: unknown): Record<string, string> | '' {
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

// Build a text editor with datalist suggestions for known future flight numbers.
function flightNumberEditor(
  cell: CellComponent,
  onRendered: (callback: () => void) => void,
  success: (value: unknown) => boolean,
  cancel: (value: unknown) => void,
  options: Record<string, string>,
  definitions: Map<string, Record<string, unknown>>,
): HTMLInputElement {
  const input = document.createElement('input')
  const datalist = document.createElement('datalist')
  const listId = `flight-options-${crypto.randomUUID()}`
  let completed = false

  refreshFlightAutocompleteOptions(definitions, options)
  datalist.id = listId
  for (const [value, label] of Object.entries(options)) {
    const option = document.createElement('option')
    option.value = value
    option.label = label
    datalist.append(option)
  }
  document.body.append(datalist)

  input.type = 'text'
  input.value = String(cell.getValue() ?? '')
  input.setAttribute('list', listId)
  input.style.width = '100%'
  input.style.height = '100%'
  input.style.boxSizing = 'border-box'

  const cleanup = () => datalist.remove()
  const commit = () => {
    if (completed) return
    success(input.value)
    completed = true
    cleanup()
  }
  const cancelEdit = () => {
    if (completed) return
    completed = true
    cleanup()
    cancel(undefined)
  }

  input.addEventListener('change', commit)
  input.addEventListener('blur', commit)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit()
    if (event.key === 'Escape') cancelEdit()
  })
  onRendered(() => input.focus())
  return input
}

// Centralize role-based status transitions and determine which cells each role may edit.
const REQUEST_STATUS_TRANSITIONS: Record<UserRole, Record<string, string[]>> = {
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
const EMPTY_REQUEST_STATUS_FILTER = '__empty_request_status__'
const EMPTY_FARM_FILTER = '__empty_farm__'

function allowedRequestStatusTransitions(role: UserRole | null, status: string): string[] {
  return role ? REQUEST_STATUS_TRANSITIONS[role][status] ?? [] : []
}

function isCellEditable(
  role: UserRole | null,
  rowData: EmployeeRow,
  field: string,
  columnEditable: boolean,
): boolean {
  if (!columnEditable) return false
  const requestStatus = String(rowData.Request_Status ?? '').trim()
  const isBooked = BOOKED_REQUEST_STATUSES.has(requestStatus)
  const isFlightDefinitionField = (FLIGHT_DEFINITION_FIELDS as readonly string[]).includes(field)
  if (isFlightDefinitionField && !String(rowData.Flight_Number ?? '').trim()) {
    return false
  }
  if (field === 'Request_Status') {
    return allowedRequestStatusTransitions(role, requestStatus).length > 0
  }
  if (role === 'HR' && field === 'Flight_Number') {
    return isBooked
  }
  if (role === 'HR' && isFlightDefinitionField) {
    return isBooked
  }
  if (role !== 'Manager') return false
  if (requestStatus === 'Arrived') return false
  if (field === 'Farm') return Boolean(requestStatus)
  if (field === 'Preferred_Arrival_By') {
    return Boolean(requestStatus) && !isBooked
  }
  return false
}

// Reflect role-based edit permissions in the grid's editable-cell styling.
function updateEditableCellStyles(
  row: RowComponent,
  role: UserRole | null,
  saving = false,
) {
  const rowData = row.getData() as EmployeeRow
  for (const cell of row.getCells()) {
    const columnEditable = cell.getColumn().getDefinition().editable !== false
    cell.getElement().classList.toggle(
      'is-editable',
      !saving && isCellEditable(role, rowData, String(cell.getField()), columnEditable),
    )
  }
}

// Reusable select controls for table filters and editable request fields.
function headerSelectFilter(options: { label: string; value: string }[]) {
  return (
    cell: CellComponent,
    _onRendered: (callback: () => void) => void,
    success: (value: unknown) => boolean,
  ): HTMLSelectElement => {
    const select = document.createElement('select')
    const allOption = document.createElement('option')
    allOption.value = ''
    allOption.textContent = 'All'
    select.append(allOption)

    for (const { label, value } of options) {
      const option = document.createElement('option')
      option.value = value
      option.textContent = label
      select.append(option)
    }

    select.value = String(cell.getValue() ?? '')
    select.style.width = '100%'
    select.addEventListener('change', () => success(select.value))
    return select
  }
}

// Offer the current status and only the transitions permitted for the active role.
function requestStatusEditor(
  cell: CellComponent,
  onRendered: (callback: () => void) => void,
  success: (value: unknown) => boolean,
  cancel: (value: unknown) => void,
  role: UserRole,
): HTMLSelectElement {
  const currentStatus = String(cell.getValue() ?? '')
  const select = document.createElement('select')
  const values = [
    currentStatus,
    ...allowedRequestStatusTransitions(role, currentStatus),
  ]
  let completed = false

  for (const value of new Set(values)) {
    const option = document.createElement('option')
    option.value = value
    option.textContent = value || 'Blank'
    select.append(option)
  }

  select.value = currentStatus
  select.style.width = '100%'
  select.style.height = '100%'
  select.style.boxSizing = 'border-box'

  const commit = () => {
    if (completed) return
    success(select.value)
    completed = true
  }
  const cancelEdit = () => {
    if (completed) return
    completed = true
    cancel(undefined)
  }

  select.addEventListener('change', commit)
  select.addEventListener('blur', commit)
  select.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit()
    if (event.key === 'Escape') cancelEdit()
  })
  onRendered(() => select.focus())
  return select
}

// Restrict airline edits to the supported choices while preserving legacy values.
function airlineEditor(
  cell: CellComponent,
  onRendered: (callback: () => void) => void,
  success: (value: unknown) => boolean,
  cancel: (value: unknown) => void,
): HTMLSelectElement {
  const currentAirline = String(cell.getValue() ?? '')
  const select = document.createElement('select')
  const placeholder = document.createElement('option')
  let completed = false

  placeholder.value = ''
  placeholder.textContent = 'Select an airline'
  select.append(placeholder)

  if (currentAirline && !AIRLINE_OPTIONS.includes(currentAirline)) {
    const existingOption = document.createElement('option')
    existingOption.value = currentAirline
    existingOption.textContent = `${currentAirline} (existing)`
    select.append(existingOption)
  }

  for (const airline of AIRLINE_OPTIONS) {
    const option = document.createElement('option')
    option.value = airline
    option.textContent = airline
    select.append(option)
  }

  select.value = currentAirline
  select.style.width = '100%'
  select.style.height = '100%'
  select.style.boxSizing = 'border-box'

  const commit = () => {
    if (completed) return
    success(select.value)
    completed = true
  }
  const cancelEdit = () => {
    if (completed) return
    completed = true
    cancel(undefined)
  }

  select.addEventListener('change', commit)
  select.addEventListener('blur', commit)
  select.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit()
    if (event.key === 'Escape') cancelEdit()
  })
  onRendered(() => select.focus())
  return select
}

// Configure employee-grid columns, editors, filters, and date constraints.
function requestColumns(
  worksites: string[],
  flightOptions: Record<string, string>,
  role: UserRole,
  flightDefinitions: Map<string, Record<string, unknown>>,
  employeeRows: EmployeeRow[],
): ColumnDefinition[] {
  const statusValues = [...new Set(
    employeeRows
      .map((row) => String(row.Status ?? '').trim())
      .filter(Boolean),
  )].sort((left, right) => left.localeCompare(right))
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const minDate = [
    tomorrow.getFullYear(),
    String(tomorrow.getMonth() + 1).padStart(2, '0'),
    String(tomorrow.getDate()).padStart(2, '0'),
  ].join('-')

  return [
    { title: 'Employee number', field: 'Employee_Number', minWidth: 112, widthGrow: 1.1, editable: false },
    { title: 'Full name', field: 'FullName', minWidth: 150, widthGrow: 1.5, editable: false },
    { title: 'Work Program', field: 'Workprogram', minWidth: 130, widthGrow: 1.1, editable: false },
    ...(role === 'HR'
      ? [{ title: 'Birthdate', field: 'Birthdate', minWidth: 115, widthGrow: 0.9, editable: false }]
      : []),
    {
      title: 'Status',
      field: 'Status',
      minWidth: 100,
      widthGrow: 0.9,
      editable: false,
      headerFilter: headerSelectFilter(
        statusValues.map((status) => ({ label: status, value: status })),
      ),
      headerFilterFunc: (filterValue, rowValue) =>
        filterValue === '' || String(rowValue ?? '').trim() === filterValue,
    },
    {
      title: 'Request',
      field: 'Request_Status',
      minWidth: 135,
      widthGrow: 1.1,
      editor: (cell, onRendered, success, cancel) =>
        requestStatusEditor(cell, onRendered, success, cancel, role),
      headerFilter: headerSelectFilter([
        { label: 'Blank', value: EMPTY_REQUEST_STATUS_FILTER },
        { label: 'Requested', value: 'Requested' },
        { label: 'Arrived', value: 'Arrived' },
        { label: 'Request Return', value: 'Request Return' },
        { label: 'Flight Booked', value: 'Flight Booked' },
        { label: 'Flight Missed', value: 'Flight Missed' },
        { label: 'Return Flight Booked', value: 'Return Flight Booked' },
      ]),
      headerFilterFunc: (filterValue, rowValue) =>
        filterValue === EMPTY_REQUEST_STATUS_FILTER
          ? !String(rowValue ?? '').trim()
          : String(rowValue ?? '').trim() === filterValue,
    },
    {
      title: 'Farm',
      field: 'Farm',
      minWidth: 130,
      widthGrow: 1.1,
      editor: 'list',
      editorParams: { values: ['', ...worksites] },
      headerFilter: headerSelectFilter([
        { label: 'Blank', value: EMPTY_FARM_FILTER },
        ...worksites.map((worksite) => ({ label: worksite, value: worksite })),
      ]),
      headerFilterFunc: (filterValue, rowValue) =>
        filterValue === EMPTY_FARM_FILTER
          ? !String(rowValue ?? '').trim()
          : String(rowValue ?? '').trim() === filterValue,
    },
    {
      title: 'Req. Arrival/Departure',
      field: 'Preferred_Arrival_By',
      minWidth: 155,
      widthGrow: 1.2,
      editor: 'date',
      editorParams: { min: minDate },
      headerFilter: 'date',
      headerFilterPlaceholder: 'Filter by date',
    },
    {
      title: 'Flight number',
      field: 'Flight_Number',
      minWidth: 120,
      widthGrow: 1.1,
      editor: (cell, onRendered, success, cancel) =>
        flightNumberEditor(cell, onRendered, success, cancel, flightOptions, flightDefinitions),
    },
    {
      title: 'Airline',
      field: 'Flight_Carrier',
      minWidth: 120,
      widthGrow: 1.3,
      editor: airlineEditor,
    },
    { title: 'Origin', field: 'Flight_Origin', minWidth: 90, widthGrow: 0.8, visible: false },
    { title: 'Destination', field: 'Flight_Destination', minWidth: 110, widthGrow: 1.0 },
    {
      title: 'Flight date',
      field: 'Flight_Date',
      minWidth: 120,
      widthGrow: 1.0,
      editor: 'date',
      headerFilter: 'date',
      headerFilterPlaceholder: 'Filter by date',
    },
    { title: 'Flight time', field: 'Flight_Time', minWidth: 82, widthGrow: 0.8, editor: 'time' },
  ]
}

// Own the form connection, grid lifecycle, pending changes, and request workflows.
function App() {
  // Refs hold integration bookkeeping; state values drive the rendered interface.
  const tableElement = useRef<HTMLDivElement>(null)
  const table = useRef<Tabulator | null>(null)
  const formWindow = useRef<Window | null>(null)
  const nextTemporaryEmployeeNumber = useRef(-1)
  const savingRef = useRef(false)
  const pendingOperation = useRef<PendingOperation | null>(null)
  const retrySave = useRef<{ operationId: string; fingerprint: string } | null>(null)
  const pendingChangeCountRef = useRef(0)
  const hasUnsubmittedFormChangesRef = useRef(false)
  const role = useRef<UserRole | null>(null)
  const flightDefinitions = useRef(new Map<string, Record<string, unknown>>())
  const flightOptions = useRef<Record<string, string>>({})
  const originalRows = useRef(new Map<string, string>())
  const originalFlightRows = useRef(new Map<string, string>())
  const updatedRows = useRef(new Map<string, EmployeeRow>())
  const [columns, setColumns] = useState<ColumnDefinition[]>([])
  const [rows, setRows] = useState<EmployeeRow[]>([])
  const [worksites, setWorksites] = useState<string[]>([])
  const [accommodations, setAccommodations] = useState<AccommodationRecord[] | null>(null)
  const [accommodationDataError, setAccommodationDataError] = useState('')
  const [rollCallUnitIds, setRollCallUnitIds] = useState<string[]>([])
  const [originalRollCallUnitIds, setOriginalRollCallUnitIds] = useState<string[]>([])
  const [accommodationChanges, setAccommodationChanges] = useState<PendingAccommodationChange[]>([])
  const [accommodationFormDraft, setAccommodationFormDraft] = useState<AccommodationDraft | null>(null)
  const [editingAccommodationUnitId, setEditingAccommodationUnitId] = useState<string | null>(null)
  const [accommodationFormError, setAccommodationFormError] = useState('')
  const [activeTab, setActiveTab] = useState<PageTab>('employee-requests')
  const [userRole, setUserRole] = useState<UserRole | null>(null)
  const [temporaryWorkers, setTemporaryWorkers] = useState<TemporaryWorkerRow[]>([])
  const [flightCsvFileName, setFlightCsvFileName] = useState('')
  const [flightCsvHeaders, setFlightCsvHeaders] = useState<string[]>([])
  const [flightCsvRows, setFlightCsvRows] = useState<string[][]>([])
  const [flightCsvError, setFlightCsvError] = useState('')
  const [workerFarm, setWorkerFarm] = useState('')
  const [workerCount, setWorkerCount] = useState('1')
  const [workerError, setWorkerError] = useState('')
  const [ready, setReady] = useState(false)
  const [message, setMessage] = useState('Waiting for employee data from Laserfiche')
  const [changeCount, setChangeCount] = useState(0)
  const [rowCount, setRowCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveNotice, setSaveNotice] = useState('')
  const [hasUnsubmittedFormChanges, setHasUnsubmittedFormChanges] = useState(false)

  // Keep mutable save state synchronized with the rendered controls and grid.
  function setSavingState(value: boolean) {
    savingRef.current = value
    setSaving(value)
    table.current?.redraw(true)
  }

  function setFormChangesAwaitingSubmission(value: boolean) {
    hasUnsubmittedFormChangesRef.current = value
    setHasUnsubmittedFormChanges(value)
  }

  async function loadFlightCsv(file: File) {
    setFlightCsvFileName(file.name)
    setFlightCsvHeaders([])
    setFlightCsvRows([])
    setFlightCsvError('')
    try {
      const parsed = parseFlightCsv(await file.text())
      setFlightCsvHeaders(parsed.headers)
      setFlightCsvRows(parsed.rows)
    } catch (error) {
      setFlightCsvError(
        `Could not read ${file.name}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  function clearFlightCsv() {
    setFlightCsvFileName('')
    setFlightCsvHeaders([])
    setFlightCsvRows([])
    setFlightCsvError('')
  }

  // Track changed rows and find or update every row sharing a flight number.
  function trackUpdate(row: EmployeeRow) {
    const original = originalRows.current.get(row.__lfRowId)
    const snapshot = requestSnapshot(row)
    if (original !== undefined && original === snapshot) {
      updatedRows.current.delete(row.__lfRowId)
    } else {
      updatedRows.current.set(row.__lfRowId, row)
    }
    setSaveNotice('')
    setChangeCount(updatedRows.current.size)
  }

  function matchingFlightRows(flightNumber: string, exceptRowId?: string): RowComponent[] {
    const grid = table.current
    if (!grid || !flightNumber) return []

    return grid.getData()
      .filter((data) =>
        String(data.Flight_Number ?? '') === flightNumber && data.__lfRowId !== exceptRowId,
      )
      .map((data) => grid.getRow(data.__lfRowId))
      .filter((row): row is RowComponent => Boolean(row))
  }

  // Clear, assign, or fill flight data consistently across employee rows.
  function clearFlightDefinition(row: RowComponent) {
    row.update({
      Flight_Carrier: '',
      Flight_Origin: '',
      Flight_Destination: '',
      Flight_Date: '',
      Flight_Time: '',
    })
  }

  function clearFlightAssignment(row: RowComponent) {
    row.update({
      Flight_Number: '',
      Flight_Carrier: '',
      Flight_Origin: '',
      Flight_Destination: '',
      Flight_Date: '',
      Flight_Time: '',
    })
  }

  function fillFlightDefinition(row: RowComponent, definition: Record<string, unknown>) {
    row.update({
      Flight_Carrier: definition.Flight_Carrier ?? '',
      Flight_Origin: definition.Flight_Origin ?? '',
      Flight_Destination: definition.Flight_Destination ?? '',
      Flight_Date: dateForGrid(definition.Flight_Date),
      Flight_Time: timeForGrid(definition.Flight_Date) ||
        laserTimeToInput(String(definition.Flight_Time ?? '')),
    })
  }

  // Receive form messages, enforce the submission handshake, and initialize requests.
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const data = event.data
      if (event.origin !== LF_SANDBOX_ORIGIN) return

      // Allow form submission only when no page edits or saves are pending.
      if (data?.type === 'employee-tabulator:submission-check') {
        if (event.source !== formWindow.current) return
        const canSubmit = pendingChangeCountRef.current === 0 && !savingRef.current
        if (canSubmit) setFormChangesAwaitingSubmission(false)
        ;(event.source as Window).postMessage(
          canSubmit
            ? { type: 'employee-tabulator:submission-ready' }
            : {
                type: 'employee-tabulator:submission-blocked',
                message: 'Save or remove the pending employee request changes before submitting the form.',
              },
          LF_SANDBOX_ORIGIN,
        )
        return
      }

      // Finalize the matching save operation and update the local save baseline.
      if (data?.type === 'employee-request:saved') {
        if (event.source !== formWindow.current) return
        const operation = pendingOperation.current
        if (operation?.kind !== 'save') return
        if (data.operationId && data.operationId !== operation.operationId) return
        setSavingState(false)
        for (const row of operation.employeeRows) {
          originalRows.current.set(row.__lfRowId, requestSnapshot(row))
          originalFlightRows.current.set(row.__lfRowId, flightSnapshot(row))
        }
        const savedWorkerIds = new Set(operation.workerRowIds)
        setTemporaryWorkers((current) =>
          current.map((worker) =>
            savedWorkerIds.has(worker.__lfRowId) ? { ...worker, Saved: true } : worker,
          ),
        )
        if (operation.rollCallUnitIds) {
          setOriginalRollCallUnitIds(operation.rollCallUnitIds)
        }
        if (operation.accommodationChanges.length) {
          setAccommodationChanges((current) =>
            current.filter((change) =>
              !operation.accommodationChanges.some((saved) => saved.id === change.id),
            ),
          )
        }
        pendingOperation.current = null
        retrySave.current = null
        setChangeCount(updatedRows.current.size)
        const rowsSaved = Number(data.rowsSaved ?? 0)
        if (rowsSaved > 0) setFormChangesAwaitingSubmission(true)
        const accommodationDiscarded = Array.isArray(data.discardedComponents) &&
          data.discardedComponents.includes('accommodationManagement')
        setSaveNotice(accommodationDiscarded
          ? rowsSaved > 0
            ? 'Employee requests were saved to the Laserfiche form. Accommodation changes were transmitted but discarded and were not saved. Submit the form to finalize the employee requests.'
            : 'Accommodation changes were transmitted to the form but intentionally discarded; they were not saved.'
          : 'Saved to the Laserfiche form, not submitted. Submit the form to finalize these changes.')
        return
      }

      // Remove a saved temporary-worker row after the form confirms deletion.
      if (data?.type === 'employee-request:workers-removed') {
        if (event.source !== formWindow.current) return
        const operation = pendingOperation.current
        if (operation?.kind !== 'remove-worker') return
        setSavingState(false)
        setTemporaryWorkers((current) =>
          current.filter((worker) => worker.__lfRowId !== operation.workerRowId),
        )
        pendingOperation.current = null
        setFormChangesAwaitingSubmission(true)
        setSaveNotice('Saved worker request removed from the form. Submit the form to finalize your changes.')
        return
      }

      // Keep failed employee changes pending and surface the form's error.
      if (data?.type === 'employee-request:save-error') {
        if (event.source !== formWindow.current) return
        const operation = pendingOperation.current
        if (operation?.kind === 'save') {
          if (data.operationId && data.operationId !== operation.operationId) return
          const completedComponents = data.completedComponents &&
              typeof data.completedComponents === 'object'
            ? data.completedComponents as Record<string, number>
            : {}

          for (const row of operation.employeeRows) {
            updatedRows.current.set(row.__lfRowId, row)
          }
          if (Object.values(completedComponents).some((count) => count > 0)) {
            setFormChangesAwaitingSubmission(true)
          }
          setChangeCount(updatedRows.current.size)
        }
        pendingOperation.current = null
        setSavingState(false)
        setSaveNotice(`The form could not save employee travel rows: ${String(data.message ?? 'Unknown error')}`)
        return
      }

      // Complete the initialization handshake with the embedding form.
      if (data?.type === 'employee-tabulator:hello') {
        if (event.source) {
          formWindow.current = event.source as Window
          console.log('Replying ready to hello sender', event.origin)
          ;(event.source as Window).postMessage(
            { type: 'employee-tabulator:ready' },
            LF_SANDBOX_ORIGIN,
          )
        }
        return
      }

      if (!formWindow.current || event.source !== formWindow.current) return
      if (!data || typeof data !== 'object' || data.type !== 'employee-tabulator:init') return

      const payload = data as {
        schemaVersion?: unknown
        data?: Record<string, unknown>
      }
      if (payload.schemaVersion != null && payload.schemaVersion !== 2) {
        setReady(false)
        setMessage(`Unsupported employee data schema version: ${String(payload.schemaVersion)}.`)
        return
      }
      const initData = buildEmployeeRequestsInitData(payload.data ?? {})
      // Validate and normalize the initial form payload before enabling the grid.
      const employeeRows = initData.employees
      const receivedRole = initData.role
      if (receivedRole !== 'HR' && receivedRole !== 'Manager') {
        role.current = null
        setUserRole(null)
        setActiveTab('employee-requests')
        clearFlightCsv()
        setReady(false)
        setRowCount(0)
        setMessage('Employee data must include Role "HR" or "Manager".')
        return
      }
      const worksiteValues = initData.worksites
      const flightRows = initData.flights
      if (!Array.isArray(employeeRows) || !Array.isArray(worksiteValues) ||
        !Array.isArray(flightRows)) {
        role.current = null
        setUserRole(null)
        setActiveTab('employee-requests')
        clearFlightCsv()
        setReady(false)
        setRowCount(0)
        setMessage('Employee data must include employees, worksites, and flights.')
        return
      }

      const accommodationValues = initData.accommodations
      if (accommodationValues === undefined) {
        setAccommodations(null)
        setAccommodationDataError('The form did not include accommodation data.')
      } else if (!Array.isArray(accommodationValues) ||
        accommodationValues.some((accommodation) => !isRecord(accommodation))) {
        console.error('[Employee Tabulator] accommodation data has an invalid shape')
        setAccommodations(null)
        setAccommodationDataError('Accommodation data could not be read from the form package.')
      } else {
        setAccommodations(accommodationValues)
        setAccommodationDataError('')
      }

      const initialRollCallUnitIds = Array.isArray(initData.rollCallUnitIds)
        ? initData.rollCallUnitIds
          .map((unitId) => accommodationValue(unitId).trim())
          .filter((unitId, index, unitIds) =>
            Boolean(unitId) &&
            unitIds.findIndex((candidate) =>
              normalizeUnitId(candidate) === normalizeUnitId(unitId),
            ) === index,
          )
        : []
      setOriginalRollCallUnitIds(initialRollCallUnitIds)
      setRollCallUnitIds(initialRollCallUnitIds)

      role.current = receivedRole
      setUserRole(receivedRole)
      setActiveTab((currentTab) =>
        buildVisibleTabs(receivedRole).some((tab) => tab.id === currentTab)
          ? currentTab
          : 'employee-requests',
      )
      if (receivedRole !== 'HR') {
        clearFlightCsv()
      }
      const worksites = [...new Set(worksiteValues.map((worksite) => {
        if (typeof worksite === 'string') return worksite
        if (!worksite || typeof worksite !== 'object') return ''
        const entry = worksite as Record<string, unknown>
        return String(entry.Worksite ?? entry.Farm ?? entry.Name ?? entry.data ?? '')
      }).filter(Boolean))]
      setWorksites(worksites)
      const normalizedRows = buildRequestRows(employeeRows, flightRows)
      const definitions = new Map<string, Record<string, unknown>>()
      for (const flight of flightRows) {
        const flightNumber = String(flight.Flight_Number ?? '')
        if (flightNumber && !definitions.has(flightNumber)) {
          definitions.set(flightNumber, flight)
        }
      }

      flightDefinitions.current = definitions
      refreshFlightAutocompleteOptions(definitions, flightOptions.current)

      originalRows.current = new Map(
        normalizedRows.map((row) => [row.__lfRowId, requestSnapshot(row)]),
      )
      originalFlightRows.current = new Map(
        normalizedRows.map((row) => [row.__lfRowId, flightSnapshot(row)]),
      )
      updatedRows.current.clear()
      setChangeCount(0)
      setColumns(requestColumns(
        worksites,
        flightOptions.current,
        receivedRole,
        flightDefinitions.current,
        normalizedRows,
      ))
      setRows(normalizedRows)
      setRowCount(normalizedRows.length)
      setReady(true)
      setMessage('')
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [])

  // Create the employee grid and propagate edits to all instances of a flight.
  useEffect(() => {
    if (!ready || activeTab !== 'employee-requests' || !tableElement.current) return

    const editableColumns = columns.map((column) => ({
      ...column,
      editor: column.editor ?? 'input',
      editable: (cell: { getRow: () => RowComponent; getField: () => string }) => {
        if (savingRef.current) return false
        return isCellEditable(
          role.current,
          cell.getRow().getData() as EmployeeRow,
          cell.getField(),
          column.editable !== false,
        )
      },
      headerFilter: column.headerFilter ?? 'input',
    }))

    const grid = new Tabulator(tableElement.current, {
      data: rows,
      index: '__lfRowId',
      columns: editableColumns,
      layout: 'fitColumns',
      height: '100%',
      placeholder: 'No employee records',
      movableColumns: true,
      resizableColumnFit: true,
      reactiveData: false,
      columnDefaults: { vertAlign: 'middle', tooltip: true },
      rowFormatter: (row) =>
        updateEditableCellStyles(row, role.current, savingRef.current),
    })

    grid.on('cellEdited', (cell: CellComponent) => {
      const row = cell.getRow()
      const field = String(cell.getField())
      // Resolve an entered flight number or clear its details for manual entry.
      if (field === 'Flight_Number') {
        const flightNumber = String(cell.getValue() ?? '')
        const definition = flightDefinitions.current.get(flightNumber)
        const affectedRows = [row]
        if (!flightNumber) {
          for (const target of affectedRows) clearFlightDefinition(target)
        } else if (definition) {
          for (const target of affectedRows) fillFlightDefinition(target, definition)
          updateFlightAutocompleteOption(flightNumber, definition, flightOptions.current)
        } else {
          for (const target of affectedRows) clearFlightDefinition(target)
          updateFlightDefinition(
            flightNumber,
            row.getData() as EmployeeRow,
            flightDefinitions.current,
            flightOptions.current,
          )
        }
        for (const target of affectedRows) trackUpdate(target.getData() as EmployeeRow)
        return
      }

      // Returning an HR request to Requested removes its previous flight assignment.
      if (
        field === 'Request_Status' &&
        role.current === 'HR' &&
        String(row.getData().Request_Status ?? '').trim() === 'Requested'
      ) {
        clearFlightAssignment(row)
      }

      const rowData = row.getData() as EmployeeRow
      const flightNumber = String(rowData.Flight_Number ?? '')
      // Keep the shared flight definition and all rows using it synchronized.
      if (flightNumber && (FLIGHT_DEFINITION_FIELDS as readonly string[]).includes(field)) {
        const updates = { [field]: rowData[field] }
        for (const target of matchingFlightRows(flightNumber, rowData.__lfRowId)) {
          target.update(updates)
          trackUpdate(target.getData() as EmployeeRow)
        }
        updateFlightDefinition(
          flightNumber,
          rowData,
          flightDefinitions.current,
          flightOptions.current,
        )
      }
      trackUpdate(rowData)
    })
    grid.on('cellEdited', (cell: CellComponent) => {
      updateEditableCellStyles(cell.getRow(), role.current)
    })
    grid.on('rowAdded', () => setRowCount(grid.getDataCount()))
    grid.on('rowDeleted', () => setRowCount(grid.getDataCount()))
    table.current = grid
    return () => {
      grid.destroy()
      table.current = null
    }
  }, [activeTab, columns, ready, rows])

  // Validate pending changes and save employee and temporary-worker requests together.
  function saveChanges() {
    if (savingRef.current) return

    // Drop stale dirty entries and compare the remaining rows with their baselines.
    const changedRows = [...updatedRows.current.values()].filter((row) => {
      const original = originalRows.current.get(row.__lfRowId)
      return original === undefined || original !== requestSnapshot(row)
    })
    for (const rowId of updatedRows.current.keys()) {
      if (!changedRows.some((row) => row.__lfRowId === rowId)) {
        updatedRows.current.delete(rowId)
      }
    }
    setChangeCount(changedRows.length)

    // Prevent incomplete booked-flight assignments from being sent to the form.
    const invalidRows = changedRows.filter((row) => {
      const flightChanged = originalFlightRows.current.get(row.__lfRowId) !== flightSnapshot(row)
      const flightIsBlank = FLIGHT_FIELDS.every(
        (field) => row[field] == null || row[field] === '',
      )
      const isBooked = BOOKED_REQUEST_STATUSES.has(String(row.Request_Status ?? ''))
      return !row.Employee_Number ||
        (isBooked && !row.Flight_Number) ||
        (flightChanged && !flightIsBlank &&
          !row.Flight_Number)
    })
    if (invalidRows.length) {
      setSaveNotice('Choose an existing flight number or enter a flight number and type before saving.')
      return
    }

    const unsavedWorkers = temporaryWorkers.filter((worker) => !worker.Saved)
    const workerRowIds = unsavedWorkers.map((worker) => worker.__lfRowId)
    const rollCallSelectionChanged = unitIdSelectionChanged(
      rollCallUnitIds,
      originalRollCallUnitIds,
    )
    const rollCallAccommodations = rollCallSelectionChanged
      ? rollCallUnitIds.map((unitId) => {
        const accommodation = accommodations?.find((record) =>
          normalizeUnitId(accommodationValue(record.UnitID)) === normalizeUnitId(unitId),
        )
        return {
          UnitID: accommodation ? accommodationValue(accommodation.UnitID) : unitId,
          Accommodation_Name: accommodation
            ? accommodationValue(accommodation.Accommodation_Name)
            : '',
          Property_Name: accommodation
            ? accommodationValue(accommodation.Property_Name)
            : '',
        }
      })
      : null
    const changes = buildTabSaveChanges(
      role.current,
      changedRows as RequestRow[],
      unsavedWorkers,
      accommodationChanges,
      rollCallAccommodations,
    )
    const requests = Object.values(changes).flatMap((component) => component.requests)
    const hasRollCallChange = Boolean(changes.rollCallAccommodations)
    if (requests.length === 0 && !hasRollCallChange) return

    const fingerprint = JSON.stringify(changes)
    const operationId = retrySave.current?.fingerprint === fingerprint
      ? retrySave.current.operationId
      : createOperationId()
    retrySave.current = { operationId, fingerprint }
    const payload: RequestChangeSet = {
      type: 'employee-request:save',
      schemaVersion: 2,
      operationId,
      changes,
      requests,
    }

    if (!formWindow.current) {
      setSaveNotice('The Laserfiche form connection is not ready. Reload the form and try again.')
      return
    }

    pendingOperation.current = {
      kind: 'save',
      operationId,
      employeeRows: changedRows as RequestRow[],
      workerRowIds,
      accommodationChanges: role.current === 'HR' ? accommodationChanges : [],
      rollCallUnitIds: rollCallSelectionChanged ? [...rollCallUnitIds] : null,
    }
    updatedRows.current.clear()
    setChangeCount(0)
    setSaveNotice('Sending pending changes to the Laserfiche form...')
    setSavingState(true)
    formWindow.current.postMessage(payload, LF_SANDBOX_ORIGIN)
  }

  // Validate bulk-add input and create the requested worker rows for one farm.
  function addTemporaryWorkers() {
    const count = Number(workerCount)
    if (!workerFarm) {
      setWorkerError('Select a farm before adding workers.')
      return
    }
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_WORKERS_PER_ADD) {
      setWorkerError(`Enter a whole number between 1 and ${MAX_WORKERS_PER_ADD}.`)
      return
    }

    const newWorkers = Array.from({ length: count }, () => {
      const employeeNumber = String(nextTemporaryEmployeeNumber.current)
      nextTemporaryEmployeeNumber.current -= 1
      return {
        __lfRowId: `temporary-worker-${employeeNumber}`,
        Employee_Number: employeeNumber,
        Farm: workerFarm,
        FullName: '',
        Workprogram: '',
        Referrer: '',
        Position: '',
        PhoneNumber: '',
        Email: '',
        Saved: false,
      }
    })
    setTemporaryWorkers((current) => [...current, ...newWorkers])
    setWorkerFarm('')
    setWorkerError('')
    setSaveNotice('')
  }

  // Update the optional identity and contact fields for a new worker request.
  function updateTemporaryWorker(
    rowId: string,
    field: 'FullName' | 'Workprogram' | 'Referrer' | 'Position' | 'PhoneNumber' | 'Email',
    value: string,
  ) {
    setTemporaryWorkers((current) =>
      current.map((worker) =>
        worker.__lfRowId === rowId ? { ...worker, [field]: value } : worker,
      ),
    )
    setSaveNotice('')
  }

  function beginAccommodationCreate() {
    setEditingAccommodationUnitId(null)
    setAccommodationFormDraft(accommodationDraft())
    setAccommodationFormError('')
    setSaveNotice('')
  }

  function beginAccommodationEdit(record: AccommodationRecord) {
    const unitId = accommodationValue(record.UnitID).trim()
    if (!unitId) {
      setSaveNotice('This accommodation has no Unit ID and cannot be edited.')
      return
    }
    setEditingAccommodationUnitId(unitId)
    setAccommodationFormDraft(accommodationDraft(record))
    setAccommodationFormError('')
    setSaveNotice('')
  }

  function closeAccommodationEditor() {
    setAccommodationFormDraft(null)
    setEditingAccommodationUnitId(null)
    setAccommodationFormError('')
  }

  function saveAccommodationDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!accommodationFormDraft || !accommodations || role.current !== 'HR' || savingRef.current) {
      return
    }

    const values = {
      ...accommodationFormDraft,
      UnitID: editingAccommodationUnitId ?? accommodationFormDraft.UnitID.trim(),
    }
    const unitIdKey = normalizeUnitId(values.UnitID)
    if (!unitIdKey) {
      setAccommodationFormError('Unit ID is required.')
      return
    }
    if (!ACCOMMODATION_STATUS_OPTIONS.includes(values.Status)) {
      setAccommodationFormError('Choose Active or Inactive for Status.')
      return
    }
    if (!ACCOMMODATION_OWNERSHIP_OPTIONS.includes(values.Ownership)) {
      setAccommodationFormError('Choose a valid Ownership value.')
      return
    }
    const accommodationTypes = new Set(
      accommodations
        .map((record) => accommodationValue(record.Type).trim())
        .filter(Boolean),
    )
    if (values.Type && !accommodationTypes.has(values.Type)) {
      setAccommodationFormError('Choose a Type from the existing accommodation values.')
      return
    }
    const requiredCounts = [values.Units, values.Rooms, values.Approved_Capacity]
    if (requiredCounts.some((value) =>
      !value.trim() || !Number.isSafeInteger(Number(value)) || Number(value) < 0,
    )) {
      setAccommodationFormError('Units, Rooms, and Approved Capacity must be non-negative whole numbers.')
      return
    }

    const isDuplicateRecord = accommodations.some((record) => {
      const existingUnitId = normalizeUnitId(accommodationValue(record.UnitID))
      return existingUnitId === unitIdKey &&
        existingUnitId !== normalizeUnitId(editingAccommodationUnitId ?? '')
    })
    const isDuplicatePendingCreate = accommodationChanges.some((change) =>
      change.action === 'create' &&
      normalizeUnitId(change.values.UnitID) === unitIdKey &&
      change.id !== `create:${unitIdKey}`,
    )
    if (isDuplicateRecord || isDuplicatePendingCreate) {
      setAccommodationFormError('Unit ID must be unique.')
      return
    }

    const action = editingAccommodationUnitId ? 'update' : 'create'
    const id = `${action}:${unitIdKey}`
    setAccommodationChanges((current) => [
      ...current.filter((change) => change.id !== id),
      { id, action, values },
    ])
    closeAccommodationEditor()
    setSaveNotice('')
  }

  function removeAccommodationChange(id: string) {
    if (savingRef.current) return
    setAccommodationChanges((current) => current.filter((change) => change.id !== id))
    setSaveNotice('')
  }

  function toggleRollCall(unitIdValue: unknown) {
    if (savingRef.current) return
    const unitId = accommodationValue(unitIdValue).trim()
    const normalizedUnitId = normalizeUnitId(unitId)
    if (!normalizedUnitId) return

    setRollCallUnitIds((current) =>
      current.some((selected) => normalizeUnitId(selected) === normalizedUnitId)
        ? current.filter((selected) => normalizeUnitId(selected) !== normalizedUnitId)
        : [...current, unitId],
    )
    setSaveNotice('')
  }

  // Remove unsaved rows locally or request removal of saved rows through the form.
  function removeTemporaryWorker(rowId: string) {
    if (savingRef.current) return
    const worker = temporaryWorkers.find((entry) => entry.__lfRowId === rowId)
    if (!worker) return

    if (!worker.Saved) {
      setTemporaryWorkers((current) =>
        current.filter((entry) => entry.__lfRowId !== rowId),
      )
      setSaveNotice('')
      return
    }

    if (!formWindow.current) {
      setSaveNotice('The Laserfiche form connection is not ready. Reload the form and try again.')
      return
    }

    pendingOperation.current = { kind: 'remove-worker', workerRowId: rowId }
    setSaveNotice('Removing saved worker request...')
    setSavingState(true)
    formWindow.current.postMessage(
      {
        type: 'employee-request:remove-temporary-workers',
        employeeNumbers: [worker.Employee_Number],
      },
      LF_SANDBOX_ORIGIN,
    )
  }

  // Derive pending-save state and warn before leaving with unsubmitted form changes.
  const unsavedWorkerCount = temporaryWorkers.filter((worker) => !worker.Saved).length
  const pendingAccommodationCount = userRole === 'HR' ? accommodationChanges.length : 0
  const pendingRollCallCount = unitIdSelectionDifferenceCount(
    rollCallUnitIds,
    originalRollCallUnitIds,
  )
  const availableAccommodationTypes = [...new Set(
    (accommodations ?? [])
      .map((record) => accommodationValue(record.Type).trim())
      .filter(Boolean),
  )].sort((left, right) => left.localeCompare(right))
  const pendingChangeCount = changeCount + unsavedWorkerCount +
    pendingAccommodationCount + pendingRollCallCount
  const shouldWarnBeforeUnload = ready &&
    (pendingChangeCount > 0 || saving || hasUnsubmittedFormChanges)

  // Keep the latest pending count available to the browser unload handler.
  useEffect(() => {
    pendingChangeCountRef.current = pendingChangeCount
  }, [pendingChangeCount])

  // Ask the browser to confirm refresh or close while changes await form submission.
  useEffect(() => {
    if (!shouldWarnBeforeUnload) return

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (pendingChangeCountRef.current === 0 &&
        !savingRef.current &&
        !hasUnsubmittedFormChangesRef.current) {
        return
      }
      event.preventDefault()
      event.returnValue = ' '
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [shouldWarnBeforeUnload])

  const visibleTabs = ready ? buildVisibleTabs(userRole) : []
  const activeTabDefinition = TAB_DEFINITIONS.find((tab) => tab.id === activeTab)

  // Render the request heading, workflow tabs, active panel, and shared save controls.
  return (
    <main className="workspace">
      {/* Page identity and record count for the selected workflow. */}
      <section className="page-heading">
        <div>
          <p className="eyebrow">PEOPLE OPERATIONS <span>/</span> EMPLOYEE REQUESTS</p>
          <h1>{activeTabDefinition?.category === 'accommodation'
            ? activeTabDefinition.label
            : 'Employee Hiring and Flight Requests'}</h1>
          <p className="subheading">{activeTabDefinition?.category === 'accommodation'
            ? 'Accommodation workspace'
            : 'Track employee hiring and return requests, worksites, and flight details.'}</p>
        </div>
        {activeTabDefinition?.category !== 'accommodation' && (
          <div className="record-total">
            <strong>{activeTab === 'employee-requests'
              ? rowCount.toLocaleString()
              : activeTab === 'additional-workers'
                ? temporaryWorkers.length.toLocaleString()
                : flightCsvRows.length.toLocaleString()}</strong>
            <span>{activeTab === 'employee-requests'
              ? 'records'
              : activeTab === 'additional-workers'
                ? 'requested workers'
                : 'flight rows'}</span>
          </div>
        )}
      </section>

      {/* Show role-permitted tabs after the initial data package is validated. */}
      {visibleTabs.length > 0 && (
        <nav className="page-tabs" role="tablist" aria-label="Employee and accommodation tools">
          {visibleTabs.map((tab) => (
            <button
              key={tab.id}
              id={`${tab.id}-tab`}
              className={`page-tab${activeTab === tab.id ? ' is-active' : ''}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-controls={tab.panelId}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      )}

      {/* Show the selected workflow and its corresponding request data. */}
      <section
        className="table-section"
        aria-label={activeTab === 'employee-requests'
          ? 'Employee records'
          : activeTab === 'additional-workers'
            ? 'Additional worker requests'
            : activeTabDefinition?.label ?? 'Request tools'}
      >
        {activeTab === 'employee-requests' ? (
          <div id="employee-requests-panel" role="tabpanel" aria-labelledby="employee-requests-tab">
            {/* Employee table, loading state, and employee-change count. */}
        <div className="table-toolbar">
          <div className="table-title"><span className="section-index">01</span><h2>Employee hiring and flight requests</h2><span className="count-chip">{rowCount.toLocaleString()}</span></div>
        </div>
        {!ready ? (
          <div className="empty-state">
            <div className="empty-mark" aria-hidden="true">↘</div>
            <strong>{message}</strong>
            <span>Waiting for employee, worksite, and flight data.</span>
          </div>
        ) : (
          <div className="table-host"><div ref={tableElement} /></div>
        )}
        <footer className="table-footer">
          <span><span className="footer-dot" /> {ready ? 'Changes are held until saved' : 'No data loaded'}</span>
          <span>{changeCount ? `${changeCount} unsaved change${changeCount === 1 ? '' : 's'}` : 'No unsaved changes'}</span>
        </footer>
          </div>
        ) : activeTab === 'additional-workers' ? (
          <div id="additional-workers-panel" role="tabpanel" aria-labelledby="additional-workers-tab">
            {/* Controls and editable list for workers requested beyond current employees. */}
            <div className="table-toolbar">
              <div className="table-title"><span className="section-index">02</span><h2>Request additional workers</h2><span className="count-chip">{temporaryWorkers.length}</span></div>
            </div>
            <div className="worker-request-panel">
              <p className="worker-request-intro">Add workers for one farm at a time. Select another farm and add more workers to build a multi-farm request. Name, work program, referrer, position, and contact details are optional.</p>
              <div className="worker-request-controls">
                <label>
                  Farm
                  <select value={workerFarm} onChange={(event) => setWorkerFarm(event.target.value)} disabled={!ready || saving} required>
                    <option value="">Select a farm</option>
                    {worksites.map((worksite) => <option key={worksite} value={worksite}>{worksite}</option>)}
                  </select>
                </label>
                <label>
                  Number of workers
                  <input
                    type="number"
                    min="1"
                    max={MAX_WORKERS_PER_ADD}
                    step="1"
                    value={workerCount}
                    onChange={(event) => setWorkerCount(event.target.value)}
                    disabled={!ready || saving}
                  />
                </label>
                <button className="button button-outline" type="button" onClick={addTemporaryWorkers} disabled={!ready || saving}>
                  Add workers
                </button>
              </div>
              {workerError && <p className="form-error" role="alert">{workerError}</p>}
              {!ready ? (
                <p className="worker-empty">Waiting for the farm list from Laserfiche.</p>
              ) : temporaryWorkers.length === 0 ? (
                <p className="worker-empty">No additional workers added yet.</p>
              ) : (
                <div className="worker-list-wrap">
                  <table className="worker-list">
                    <thead>
                      <tr><th>Farm</th><th>Name (optional)</th><th>Work Program (optional)</th><th>Referrer (optional)</th><th>Position (optional)</th><th>Phone number (optional)</th><th>Email (optional)</th><th>Save status</th><th><span className="sr-only">Actions</span></th></tr>
                    </thead>
                    <tbody>
                      {temporaryWorkers.map((worker, index) => (
                        <tr key={worker.__lfRowId}>
                          <td>{worker.Farm}</td>
                          <td><input aria-label={`Name for new worker request ${index + 1}`} value={worker.FullName} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'FullName', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td>
                            <select aria-label={`Work Program for new worker request ${index + 1}`} value={worker.Workprogram} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Workprogram', event.target.value)} disabled={saving || worker.Saved}>
                              <option value="">Select a work program</option>
                              {NEW_WORKER_PROGRAM_OPTIONS.map((program) => <option key={program} value={program}>{program}</option>)}
                            </select>
                          </td>
                          <td><input aria-label={`Referrer for new worker request ${index + 1}`} value={worker.Referrer} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Referrer', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td>
                            <select aria-label={`Position for new worker request ${index + 1}`} value={worker.Position} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Position', event.target.value)} disabled={saving || worker.Saved}>
                              <option value="">Select a position</option>
                              {NEW_WORKER_POSITION_OPTIONS.map((position) => <option key={position} value={position}>{position}</option>)}
                            </select>
                          </td>
                          <td><input aria-label={`Phone number for new worker request ${index + 1}`} type="tel" value={worker.PhoneNumber} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'PhoneNumber', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td><input aria-label={`Email for new worker request ${index + 1}`} type="email" value={worker.Email} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Email', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td>{worker.Saved ? 'Saved' : 'Pending'}</td>
                          <td><button className="remove-worker" type="button" onClick={() => removeTemporaryWorker(worker.__lfRowId)} disabled={saving} aria-label={`Remove new worker request ${index + 1}`}>Remove</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <footer className="table-footer">
              <span><span className="footer-dot" /> {ready ? 'Additional requests are held until saved' : 'No data loaded'}</span>
              <span>{unsavedWorkerCount} pending, {temporaryWorkers.length - unsavedWorkerCount} saved</span>
            </footer>
          </div>
        ) : activeTab === 'flight-entry' ? (
          <div id="flight-entry-panel" role="tabpanel" aria-labelledby="flight-entry-tab">
            <div className="table-toolbar">
              <div className="table-title"><span className="section-index">03</span><h2>Flight Entry</h2><span className="count-chip">{flightCsvRows.length.toLocaleString()}</span></div>
            </div>
            <div className="flight-entry-panel">
              <p className="worker-request-intro">Upload a worker flight CSV to preview its contents. This proof of concept parses the file locally in your browser and does not send or save the data.</p>
              <label className="flight-csv-upload">
                Worker flight CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  aria-label="Upload worker flight CSV"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) void loadFlightCsv(file)
                  }}
                />
              </label>
              {flightCsvFileName && !flightCsvError && (
                <p className="flight-csv-status" aria-live="polite">
                  {flightCsvFileName}: {flightCsvRows.length.toLocaleString()} flight row{flightCsvRows.length === 1 ? '' : 's'} parsed.
                </p>
              )}
              {flightCsvError && <p className="form-error" role="alert">{flightCsvError}</p>}
              {flightCsvHeaders.length > 0 ? (
                <div className="flight-csv-table-wrap">
                  <table className="flight-csv-table">
                    <thead>
                      <tr>{flightCsvHeaders.map((header, index) => <th key={index}>{header}</th>)}</tr>
                    </thead>
                    <tbody>
                      {flightCsvRows.length > 0 ? flightCsvRows.map((csvRow, rowIndex) => (
                        <tr key={rowIndex}>
                          {csvRow.map((value, columnIndex) => <td key={columnIndex}>{value}</td>)}
                        </tr>
                      )) : (
                        <tr><td colSpan={flightCsvHeaders.length}>No flight rows found in this CSV.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : !flightCsvError ? (
                <p className="worker-empty">Choose a CSV file to preview flight rows.</p>
              ) : null}
            </div>
          </div>
        ) : activeTab === 'accommodation-overview' ? (
          <div
            id="accommodation-overview-panel"
            role="tabpanel"
            aria-labelledby="accommodation-overview-tab"
          >
            <div className="table-toolbar">
              <div className="table-title">
                <span className="section-index">04</span>
                <h2>Accommodation Overview</h2>
                {accommodations && (
                  <span className="count-chip">{accommodations.length.toLocaleString()}</span>
                )}
              </div>
            </div>
            <div className="accommodation-placeholder">
              <p className="worker-request-intro">
                {activeTabDefinition?.description ?? 'Review accommodation information.'}
              </p>
              {accommodationDataError ? (
                <p className="worker-empty" role="alert">{accommodationDataError}</p>
              ) : accommodations === null ? (
                <p className="worker-empty" role="status">Waiting for accommodation data from Laserfiche.</p>
              ) : accommodations.length === 0 ? (
                <p className="worker-empty" role="status">No accommodation records were returned.</p>
              ) : (
                <div className="flight-csv-table-wrap accommodation-table-wrap">
                  <table className="flight-csv-table accommodation-table">
                    <thead>
                      <tr>
                        {ACCOMMODATION_COLUMNS.map((column) => <th key={column.field}>{column.title}</th>)}
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {accommodations.map((accommodation, index) => {
                        const unitId = accommodationValue(accommodation.UnitID).trim()
                        const selected = rollCallUnitIds.some((selectedUnitId) =>
                          normalizeUnitId(selectedUnitId) === normalizeUnitId(unitId),
                        )
                        return (
                          <tr key={`${String(accommodation.UnitID ?? 'accommodation')}-${index}`}>
                            {ACCOMMODATION_COLUMNS.map((column) => (
                              <td key={column.field}>
                                {displayAccommodationCell(accommodation[column.field])}
                              </td>
                            ))}
                            <td>
                              <button
                                className={`button button-outline roll-call-toggle${selected ? ' is-selected' : ''}`}
                                type="button"
                                aria-pressed={selected}
                                aria-label={`${selected ? 'Remove' : 'Add'} ${unitId || 'accommodation'} ${selected ? 'from' : 'to'} email roll call`}
                                onClick={() => toggleRollCall(accommodation.UnitID)}
                                disabled={!unitId || saving}
                              >
                                {selected ? 'Email Roll Call (Selected)' : 'Email Roll Call'}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : activeTab === 'accommodation-management' ? (
          <div
            id="accommodation-management-panel"
            role="tabpanel"
            aria-labelledby="accommodation-management-tab"
          >
            <div className="table-toolbar">
              <div className="table-title">
                <h2>Accommodation Management</h2>
                <span className="count-chip">{accommodations?.length ?? 0}</span>
              </div>
              <button
                className="button button-outline"
                type="button"
                onClick={beginAccommodationCreate}
                disabled={!accommodations || saving}
              >
                Add accommodation
              </button>
            </div>
            <div className="accommodation-management-panel">
              <p className="worker-request-intro">{activeTabDefinition?.description}</p>
              <div className="accommodation-placeholder-note" role="note">
                <strong>Accommodation changes are not currently persisted.</strong>
                <span>Save will transmit queued changes to the form bridge, which intentionally discards them until a real destination is configured.</span>
              </div>
              {accommodationDataError && (
                <p className="form-error" role="alert">{accommodationDataError}</p>
              )}
              {accommodationFormDraft && (
                <form className="accommodation-editor" onSubmit={saveAccommodationDraft}>
                  <h3>{editingAccommodationUnitId ? `Edit ${editingAccommodationUnitId}` : 'New accommodation'}</h3>
                  <div className="accommodation-editor-grid">
                    <label>
                      Unit ID
                      <input
                        required
                        value={accommodationFormDraft.UnitID}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, UnitID: event.target.value })}
                        disabled={Boolean(editingAccommodationUnitId) || saving}
                      />
                    </label>
                    <label>
                      Property Name
                      <input
                        value={accommodationFormDraft.Property_Name}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Property_Name: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Accommodation Name
                      <input
                        value={accommodationFormDraft.Accommodation_Name}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Accommodation_Name: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Type
                      <select
                        value={accommodationFormDraft.Type}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Type: event.target.value })}
                        disabled={saving}
                      >
                        <option value="">Select a type (optional)</option>
                        {availableAccommodationTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                      </select>
                    </label>
                    <label className="accommodation-editor-wide">
                      Address
                      <input
                        value={accommodationFormDraft.Address}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Address: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Status
                      <select
                        required
                        value={accommodationFormDraft.Status}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Status: event.target.value })}
                        disabled={saving}
                      >
                        {ACCOMMODATION_STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status}</option>)}
                      </select>
                    </label>
                    <label>
                      Ownership
                      <select
                        required
                        value={accommodationFormDraft.Ownership}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Ownership: event.target.value })}
                        disabled={saving}
                      >
                        <option value="">Select ownership</option>
                        {ACCOMMODATION_OWNERSHIP_OPTIONS.map((ownership) => <option key={ownership} value={ownership}>{ownership}</option>)}
                      </select>
                    </label>
                    <label>
                      Rental Start
                      <input
                        type="date"
                        value={accommodationFormDraft.Rental_Start}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Rental_Start: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Rental End
                      <input
                        type="date"
                        value={accommodationFormDraft.Rental_End}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Rental_End: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Units
                      <input
                        type="number"
                        min="0"
                        step="1"
                        required
                        value={accommodationFormDraft.Units}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Units: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Rooms
                      <input
                        type="number"
                        min="0"
                        step="1"
                        required
                        value={accommodationFormDraft.Rooms}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Rooms: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Approved Capacity
                      <input
                        type="number"
                        min="0"
                        step="1"
                        required
                        value={accommodationFormDraft.Approved_Capacity}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Approved_Capacity: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                  </div>
                  {accommodationFormError && <p className="form-error" role="alert">{accommodationFormError}</p>}
                  <div className="accommodation-editor-actions">
                    <button className="button button-outline" type="button" onClick={closeAccommodationEditor} disabled={saving}>Cancel</button>
                    <button className="button button-save" type="submit" disabled={saving}>Queue {editingAccommodationUnitId ? 'update' : 'accommodation'}</button>
                  </div>
                </form>
              )}
              <section className="accommodation-change-queue" aria-label="Pending accommodation changes">
                <h3>Pending changes ({pendingAccommodationCount})</h3>
                {accommodationChanges.length ? (
                  <ul>
                    {accommodationChanges.map((change) => (
                      <li key={change.id}>
                        <span><strong>{change.action === 'create' ? 'New' : 'Update'}</strong> — {change.values.UnitID}: {change.values.Accommodation_Name || change.values.Property_Name || 'Accommodation'}</span>
                        <button className="remove-worker" type="button" onClick={() => removeAccommodationChange(change.id)} disabled={saving}>Remove</button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="worker-empty">No accommodation changes queued.</p>}
              </section>
              <h3 className="accommodation-existing-heading">Current accommodations</h3>
              {accommodations ? (
                accommodations.length ? (
                  <div className="flight-csv-table-wrap">
                    <table className="flight-csv-table accommodation-table">
                      <thead>
                        <tr>
                          {ACCOMMODATION_COLUMNS.map((column) => <th key={column.field}>{column.title}</th>)}
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {accommodations.map((accommodation, index) => (
                          <tr key={`${accommodationValue(accommodation.UnitID)}-${index}`}>
                            {ACCOMMODATION_COLUMNS.map((column) => (
                              <td key={column.field}>{displayAccommodationCell(accommodation[column.field])}</td>
                            ))}
                            <td><button className="button button-outline" type="button" onClick={() => beginAccommodationEdit(accommodation)} disabled={saving}>Edit</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="worker-empty">No accommodation records were provided.</p>
              ) : null}
            </div>
          </div>
        ) : activeTabDefinition?.category === 'accommodation' ? (
          <div
            id={activeTabDefinition.panelId}
            role="tabpanel"
            aria-labelledby={`${activeTab}-tab`}
          >
            <div className="table-toolbar">
              <div className="table-title">
                <h2>{activeTabDefinition.label}</h2>
              </div>
            </div>
            <div className="accommodation-placeholder">
              <p className="worker-request-intro">{activeTabDefinition.description}</p>
              <div className="accommodation-placeholder-note" role="status">
                <strong>Accommodation tools are being set up.</strong>
                <span>Data connections, fields, and actions will be added in a later step.</span>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Save all pending edits and show their current save/submission status. */}
      <div className="save-bar">
        <span>{saveNotice || (pendingChangeCount
          ? `${changeCount} employee change${changeCount === 1 ? '' : 's'}, ${unsavedWorkerCount} new worker request${unsavedWorkerCount === 1 ? '' : 's'}, ${pendingAccommodationCount} accommodation change${pendingAccommodationCount === 1 ? '' : 's'}, and ${pendingRollCallCount} roll call selection change${pendingRollCallCount === 1 ? '' : 's'} ready to send`
          : 'No changes to send yet')}</span>
        <button className="button button-save" type="button" onClick={saveChanges} disabled={!ready || pendingChangeCount === 0 || saving}>
          {saving ? 'Saving changes...' : 'Save for Review'} <span aria-hidden="true">↗</span>
        </button>
      </div>
    </main>
  )
}

export default App
