import type { CellComponent, ColumnDefinition, RowComponent } from 'tabulator-tables'
import {
  HOME_REQUEST_STATUS,
  TRANSFER_REQUEST_STATUSES,
  allowedRequestStatusTransitions,
  isEditableWorkProgram,
  isHomeOrBlankRequestStatus,
  isHrEditableRequestStatus,
  isBookedRequestStatus,
  isManagerRole,
  requestStatusLabel,
} from '../../process/requestStatus'
import type { UserRole } from '../../process/requestStatus'
import type { EmployeeRow } from '../../types'
import { WORKER_ROLE_OPTIONS } from '../../config/workerRoles'
import { displayRate } from '../../lib/rate'
import {
  AIRLINE_OPTIONS,
  FLIGHT_DEFINITION_FIELDS,
  refreshFlightAutocompleteOptions,
} from './flight'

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

const EMPTY_REQUEST_STATUS_FILTER = '__empty_request_status__'
const EMPTY_FARM_FILTER = '__empty_farm__'

const CONTENT_SIZED_FIELDS = new Set([
  'Requester', 'Referrer', 'Rate', 'Role', 'Farm', 'Gender', 'Status', 'Request_Status', 'Workprogram',
])
const CONTENT_COLUMN_MIN_WIDTH = 40
const CONTENT_COLUMN_DEFAULT_MIN_WIDTH = 60
const CONTENT_COLUMN_DEFAULT_MAX_WIDTH = 180

function workProgramLabel(value: unknown): string {
  return String(value ?? '').replace(' (', '\n(')
}

function createRequestTextMeasurer(host: HTMLElement): (text: string, header: boolean) => number {
  const probe = document.createElement('div')
  probe.className = 'tabulator'
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none'
  const cell = document.createElement('div')
  cell.className = 'tabulator-cell'
  const header = document.createElement('div')
  header.className = 'tabulator-header'
  probe.append(cell, header)
  host.append(probe)
  const cellFont = getComputedStyle(cell).font
  const headerFont = getComputedStyle(header).font
  probe.remove()

  const context = document.createElement('canvas').getContext('2d')
  if (!context) throw new Error('Unable to measure employee request column widths.')
  return (text, isHeader) => {
    context.font = isHeader ? headerFont : cellFont
    return text.split(/\r?\n/).reduce(
      (width, line) => Math.max(width, context.measureText(line).width),
      0,
    )
  }
}

function sizeRequestColumns(
  columns: ColumnDefinition[],
  rows: EmployeeRow[],
  measure: (text: string, header: boolean) => number,
): ColumnDefinition[] {
  return columns.map((column) => {
    const field = column.field
    if (!field || !CONTENT_SIZED_FIELDS.has(field)) return column
    const title = String(column.title ?? '')
    const measuredTitle = field === 'Workprogram' ? title.replace(' ', '\n') : title
    let width = Math.max(CONTENT_COLUMN_DEFAULT_MIN_WIDTH, measure(measuredTitle, true) + 32)
    const padding = field === 'Farm' || field === 'Request_Status' ? 30 : 16
    for (const row of rows) {
      if (width >= CONTENT_COLUMN_DEFAULT_MAX_WIDTH) break
      const value = field === 'Request_Status'
        ? requestStatusLabel(row[field])
        : field === 'Workprogram'
          ? workProgramLabel(row[field])
          : field === 'Rate'
            ? displayRate(row[field])
            : String(row[field] ?? '')
      width = Math.max(width, measure(value, false) + padding)
    }
    return {
      ...column,
      width: Math.min(CONTENT_COLUMN_DEFAULT_MAX_WIDTH, Math.ceil(width)),
      minWidth: CONTENT_COLUMN_MIN_WIDTH,
      variableHeight: true,
      cssClass: 'content-sized-cell',
    }
  })
}

function requestStatusDisplay(cell: CellComponent): HTMLElement {
  const label = document.createElement('span')
  label.textContent = requestStatusLabel(cell.getValue())
  return label
}

function rateDisplay(cell: CellComponent): HTMLElement {
  const label = document.createElement('span')
  label.textContent = displayRate(cell.getValue())
  return label
}

function rateEditor(
  cell: CellComponent,
  onRendered: (callback: () => void) => void,
  success: (value: unknown) => boolean,
  cancel: (value: unknown) => void,
): HTMLInputElement {
  const original = cell.getValue()
  const initial = displayRate(original)
  const input = document.createElement('input')
  input.type = 'text'
  input.inputMode = 'decimal'
  input.value = initial
  input.style.width = '100%'
  input.style.height = '100%'
  input.style.boxSizing = 'border-box'
  let completed = false
  const commit = () => {
    if (completed) return
    completed = true
    success(input.value === initial ? original : input.value)
  }
  input.addEventListener('change', commit)
  input.addEventListener('blur', commit)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit()
    if (event.key === 'Escape' && !completed) {
      completed = true
      cancel(undefined)
    }
  })
  onRendered(() => input.focus())
  return input
}

function isCellEditable(
  role: UserRole | null,
  rowData: EmployeeRow,
  field: string,
  columnEditable: boolean,
  userName: string,
): boolean {
  if (!columnEditable) return false
  if (field === 'Request_Status' && rowData.Do_Not_Hire === true) return false
  const requestStatus = String(rowData.Request_Status ?? '').trim()
  const savedRequestStatus = String(
    rowData.__originalRequestStatus ?? requestStatus,
  ).trim()
  if (!isEditableWorkProgram(rowData.Workprogram)) return false
  const canSeniorManagerRefuseApprovedRequest =
    role === 'SeniorManager' &&
    field === 'Request_Status' &&
    savedRequestStatus === 'Approved'
  if (
    isManagerRole(role) &&
    (requestStatus === 'Approved' || savedRequestStatus === 'Approved') &&
    !canSeniorManagerRefuseApprovedRequest
  ) {
    return false
  }
  const isAdditionalWorkerRequest = Number(rowData.Employee_Number) < 0
  const isManagerReturningRequest = isManagerRole(role) &&
    !isAdditionalWorkerRequest &&
    requestStatus === 'Requested' &&
    (field === 'Rate' || field === 'Role')
  const canStartReturningEmployeeRequest =
    isManagerRole(role) &&
    field === 'Request_Status' &&
    !isAdditionalWorkerRequest &&
    (isHomeOrBlankRequestStatus(requestStatus) || requestStatus === 'Management Refusal')
  if (
    isManagerRole(role) &&
    (!userName.trim() ||
      (String(rowData.Requester ?? '').trim() !== userName.trim() &&
        !canStartReturningEmployeeRequest))
  ) {
    return false
  }
  if (isManagerReturningRequest) return true
  const isBooked = isBookedRequestStatus(requestStatus)
  const isFlightDefinitionField = (FLIGHT_DEFINITION_FIELDS as readonly string[]).includes(field)
  if (isFlightDefinitionField && !String(rowData.Flight_Number ?? '').trim()) {
    return false
  }
  if (field === 'Request_Status') {
    if (role === 'HR' && !isHrEditableRequestStatus(savedRequestStatus)) {
      return false
    }
    return allowedRequestStatusTransitions(
      role,
      savedRequestStatus,
      isAdditionalWorkerRequest,
      String(rowData.Status ?? '').trim(),
    ).length > 0
  }
  if (role === 'HR' && field === 'Gender') {
    return Number(rowData.Employee_Number) < 0
  }
  if (role === 'HR' && field === 'Flight_Number') {
    return isBooked
  }
  if (role === 'HR' && isFlightDefinitionField) {
    return isBooked
  }
  if (!isManagerRole(role)) return false
  if (field === 'Farm' || field === 'Preferred_Arrival_By') return requestStatus === 'Requested'
  return false
}

// Reflect role-based edit permissions in the grid's editable-cell styling.
function updateEditableCellStyles(
  row: RowComponent,
  role: UserRole | null,
  userName: string,
  saving = false,
) {
  const rowData = row.getData() as EmployeeRow
  for (const cell of row.getCells()) {
    const columnEditable = cell.getColumn().getDefinition().editable !== false
    cell.getElement().classList.toggle(
      'is-editable',
      !saving && isCellEditable(
        role,
        rowData,
        String(cell.getField()),
        columnEditable,
        userName,
      ),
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
  const rowData = cell.getRow().getData() as EmployeeRow
  const savedStatus = String(
    rowData.__originalRequestStatus ?? currentStatus,
  ).trim()
  const select = document.createElement('select')
  const values = [
    currentStatus,
    ...allowedRequestStatusTransitions(
      role,
      savedStatus,
      Number(rowData.Employee_Number) < 0,
      String(rowData.Status ?? '').trim(),
    ),
    ...(currentStatus !== savedStatus ? [savedStatus] : []),
  ]
  let completed = false

  for (const value of new Set(values)) {
    const option = document.createElement('option')
    option.value = value
    option.textContent = requestStatusLabel(value) || 'Blank'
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
  const workProgramValues = [...new Set(
    employeeRows
      .map((row) => String(row.Workprogram ?? '').trim())
      .filter(Boolean),
  )].sort((left, right) => left.localeCompare(right))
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
  const rateColumn: ColumnDefinition = {
    title: 'Rate',
    field: 'Rate',
    formatter: rateDisplay,
    tooltip: (_event, cell) => rateDisplay(cell),
    headerFilterFunc: (filterValue, rowValue) =>
      displayRate(rowValue).toLowerCase().includes(String(filterValue ?? '').toLowerCase()),
  }
  const flightTypeColumn: ColumnDefinition = {
    title: 'Flight Type',
    field: 'Flight_Type',
    minWidth: 100,
    editable: false,
    headerFilter: headerSelectFilter([
      { label: 'Arrival', value: 'Arrival' },
      { label: 'Departure', value: 'Departure' },
    ]),
    headerFilterFunc: (filterValue, rowValue) =>
      filterValue === '' || String(rowValue ?? '') === filterValue,
  }
  const hrRequestColumns: ColumnDefinition[] = role === 'HR'
    ? [
      {
        title: 'Requester',
        field: 'Requester',
        editable: false,
      },
      {
        title: 'Referrer',
        field: 'Referrer',
        editable: false,
        visible: false,
      },
      {
        ...rateColumn,
        editable: false,
      },
      {
        title: 'Role',
        field: 'Role',
        editable: false,
      },
    ]
    : []
  const managerRequestColumns: ColumnDefinition[] = isManagerRole(role)
    ? [
      {
        title: 'Requester',
        field: 'Requester',
        editable: false,
      },
      {
        title: 'Role',
        field: 'Role',
        editor: 'list',
        editorParams: { values: WORKER_ROLE_OPTIONS, clearable: true },
        headerFilter: headerSelectFilter(
          WORKER_ROLE_OPTIONS.map((workerRole) => ({
            label: workerRole,
            value: workerRole,
          })),
        ),
        headerFilterFunc: (filterValue, rowValue) =>
          filterValue === '' || String(rowValue ?? '').trim() === filterValue,
      },
      {
        ...rateColumn,
        editor: rateEditor,
      },
    ]
    : []
  const flightColumns: ColumnDefinition[] = role === 'HR'
    ? [
      {
        title: 'Flight number',
        field: 'Flight_Number',
        minWidth: 95,
        widthGrow: 0.8,
        editor: (cell, onRendered, success, cancel) =>
          flightNumberEditor(cell, onRendered, success, cancel, flightOptions, flightDefinitions),
      },
      {
        title: 'Airline',
        field: 'Flight_Carrier',
        minWidth: 115,
        widthGrow: 1,
        editor: airlineEditor,
      },
      flightTypeColumn,
      { title: 'Origin', field: 'Flight_Origin', minWidth: 90, widthGrow: 0.8, visible: false },
      { title: 'Airport', field: 'Flight_Destination', minWidth: 140, widthGrow: 1.3 },
      {
        title: 'Flight date',
        field: 'Flight_Date',
        minWidth: 95,
        widthGrow: 0.8,
        editor: 'date',
        headerFilter: 'date',
        headerFilterPlaceholder: 'Filter by date',
      },
      { title: 'Flight time', field: 'Flight_Time', minWidth: 70, widthGrow: 0.6, editor: 'time' },
    ]
    : [
      {
        title: 'Origin',
        field: 'Flight_Origin',
        minWidth: 110,
        widthGrow: 1,
        editable: false,
      },
      flightTypeColumn,
      {
        title: 'Airport',
        field: 'Flight_Destination',
        minWidth: 140,
        widthGrow: 1.3,
        editable: false,
      },
      {
        title: 'Flight date',
        field: 'Flight_Date',
        minWidth: 100,
        widthGrow: 0.9,
        editable: false,
      },
      {
        title: 'Flight time',
        field: 'Flight_Time',
        minWidth: 80,
        widthGrow: 0.7,
        editable: false,
      },
    ]

  const employeeInfoColumns: ColumnDefinition[] = role === 'HR'
    ? [
      { title: 'Birthdate', field: 'Birthdate', minWidth: 100, widthGrow: 0.8, editable: false },
      {
        title: 'Gender',
        field: 'Gender',
        editor: 'list',
        editorParams: { values: ['M', 'F'], clearable: false },
      },
    ]
    : []

  return [
    { title: 'Employee number', field: 'Employee_Number', minWidth: 90, widthGrow: 0.7, editable: false },
    {
      title: 'Full name',
      field: 'FullName',
      minWidth: 120,
      widthGrow: 1,
      editable: false,
      cssClass: 'wrapped-full-name',
      variableHeight: true,
      formatter: (cell: CellComponent) => {
        const name = document.createElement('span')
        name.textContent = String(cell.getValue() ?? '').replace(/,\s*/, ',\n')
        return name
      },
    },
    {
      title: 'Work Program',
      field: 'Workprogram',
      editable: false,
      formatter: (cell) => {
        const label = document.createElement('span')
        label.textContent = workProgramLabel(cell.getValue())
        return label
      },
      headerFilter: headerSelectFilter(
        workProgramValues.map((workProgram) => ({
          label: workProgram,
          value: workProgram,
        })),
      ),
      headerFilterFunc: (filterValue, rowValue) =>
        filterValue === '' || String(rowValue ?? '').trim() === filterValue,
    },
    ...employeeInfoColumns,
    {
      title: 'Status',
      field: 'Status',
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
      formatter: requestStatusDisplay,
      tooltip: (_event, cell) => requestStatusDisplay(cell),
      editor: (cell, onRendered, success, cancel) =>
        requestStatusEditor(cell, onRendered, success, cancel, role),
      headerFilter: headerSelectFilter([
        { label: 'Blank', value: EMPTY_REQUEST_STATUS_FILTER },
        { label: HOME_REQUEST_STATUS, value: HOME_REQUEST_STATUS },
        { label: 'Requested', value: 'Requested' },
        { label: 'Approved', value: 'Approved' },
        { label: 'HR Refusal', value: 'HR Refusal' },
        { label: 'Employee Refusal', value: 'Employee Refusal' },
        { label: requestStatusLabel('Management Refusal'), value: 'Management Refusal' },
        { label: 'Do Not Hire', value: 'Do Not Hire' },
        { label: 'Cancel', value: 'Cancel' },
        { label: 'Arrived', value: 'Arrived' },
        { label: 'Request Return', value: 'Request Return' },
        { label: 'Flight Booked', value: 'Flight Booked' },
        { label: 'Flight Missed', value: 'Flight Missed' },
        { label: 'Return Flight Booked', value: 'Return Flight Booked' },
        ...TRANSFER_REQUEST_STATUSES.map((status) => ({
          label: status,
          value: status,
        })),
      ]),
      headerFilterFunc: (filterValue, rowValue) =>
        filterValue === EMPTY_REQUEST_STATUS_FILTER
          ? !String(rowValue ?? '').trim()
          : String(rowValue ?? '').trim() === filterValue,
    },
    ...hrRequestColumns,
    ...managerRequestColumns,
    {
      title: 'Worksite',
      field: 'Farm',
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
      title: 'Requested date',
      field: 'Preferred_Arrival_By',
      minWidth: 95,
      widthGrow: 0.8,
      editor: 'date',
      editorParams: { min: minDate },
      headerFilter: 'date',
      headerFilterPlaceholder: 'Filter by date',
    },
    ...flightColumns,
  ]
}

// Own the form connection, grid lifecycle, pending changes, and request workflows.
export {
  createRequestTextMeasurer,
  isCellEditable,
  requestColumns,
  sizeRequestColumns,
  updateEditableCellStyles,
}
