export type FormTableColumnMetadata = {
  label: string
  attributeName: string
  componentType: string
  fieldId: number | null
}

type FormTableColumn = {
  field: string
  labels?: string[]
  optional?: boolean
}

type FormTableSchema = {
  name: string
  columns: FormTableColumn[]
  roles?: readonly string[]
}

const FORM_TABLE_SCHEMAS = {
  employees: {
    name: 'employee table',
    columns: [
      { field: 'Employee_Number', labels: ['EmployeeNumber'] },
      { field: 'FullName' },
      { field: 'Status' },
    ],
  },
  doNotHireList: {
    name: 'Do Not Hire List',
    columns: [{ field: 'Employee_Number', labels: ['EmployeeNumber'] }],
  },
  employeePii: {
    name: 'employee PII table',
    columns: [
      { field: 'Employee_Number', labels: ['EmployeeNumber'] },
      { field: 'Birthdate', labels: ['BirthDate'] },
      { field: 'Gender' },
    ],
    roles: ['HR'],
  },
  employeeWorkprograms: {
    name: 'employee work-program table',
    columns: [
      { field: 'Employee_Number', labels: ['EmployeeNumber'] },
      { field: 'Workprogram', labels: ['WorkProgram'] },
    ],
  },
  managementInput: {
    name: 'employee management input set',
    columns: [
      { field: 'Employee_Number', labels: ['EmployeeNumber'] },
      { field: 'Request_Status', labels: ['RequestStatus'] },
      { field: 'Requester' },
      { field: 'Referrer' },
      { field: 'Requested_WorkProgram', labels: ['Requested_WorkProgra'] },
      { field: 'Farm' },
      { field: 'Role' },
      { field: 'Rate' },
      { field: 'Requested_Arrival', labels: ['RequestedArrival'] },
      { field: 'First_Name' },
      { field: 'Last_Name' },
      { field: 'Phone_Number' },
      { field: 'Email' },
      { field: 'Flight_Number' },
      { field: 'Flight_Carrier' },
      { field: 'Flight_Origin' },
      { field: 'Flight_Destination' },
      { field: 'Flight_Date' },
      { field: 'TransferGroupID' },
      { field: 'Gender' },
    ],
  },
  flights: {
    name: 'flight table',
    columns: [
      { field: 'Employee_Number', labels: ['EmployeeNumber'] },
      { field: 'Flight_Number', labels: ['FlightNumber', 'Number'] },
      { field: 'Flight_Carrier', labels: ['FlightCarrier', 'Carrier'] },
      { field: 'Flight_Origin', labels: ['FlightOrigin', 'Origin'] },
      {
        field: 'Flight_Destination',
        labels: ['FlightDestination', 'Destination'],
      },
      { field: 'Flight_Date', labels: ['FlightDate', 'Date'] },
      { field: 'Flight_Time', labels: ['FlightTime', 'Time'], optional: true },
      { field: 'Request_Status', labels: ['RequestStatus'] },
      { field: 'Farm' },
      { field: 'Requested_Arrival', labels: ['RequestedArrival'] },
      { field: 'Role', optional: true },
      { field: 'Requester', optional: true },
      { field: 'Rate', optional: true },
      {
        field: 'Requested_WorkProgram',
        labels: ['Requested_WorkProgra'],
        optional: true,
      },
    ],
  },
  worksites: {
    name: 'worksites table',
    columns: [
      {
        field: 'Worksite',
        labels: ['Farm', 'Farm_Name', 'Name', 'WorksiteName'],
      },
    ],
  },
  transferGroups: {
    name: 'transfer groups table',
    columns: [
      { field: 'TransferGroupID' },
      { field: 'TransferType' },
      { field: 'Business' },
      { field: 'Slots' },
      { field: 'StartDate' },
      { field: 'EndDate' },
    ],
    roles: ['HR'],
  },
  pendingWorkerRequests: {
    name: 'pending worker request table',
    columns: [
      { field: 'Employee_Number', labels: ['EmployeeNumber'] },
      { field: 'Requester' },
      { field: 'Worksite', labels: ['Farm'] },
      { field: 'Role' },
      { field: 'WorkProgram', labels: ['Requested_WorkProgram', 'Requested_WorkProgra'] },
      { field: 'Rate' },
      { field: 'FirstName' },
      { field: 'LastName' },
      { field: 'Status', labels: ['Request_Status'] },
      { field: 'Gender', optional: true },
      { field: 'Referrer' },
      { field: 'PhoneNumber' },
      { field: 'Email' },
    ],
  },
} satisfies Record<string, FormTableSchema>

export type FormTableKey = keyof typeof FORM_TABLE_SCHEMAS
type FormTableReportEntry = {
  rowCount: number
  columns: FormTableColumnMetadata[]
}

type TableColumnReport = Partial<Record<FormTableKey, FormTableReportEntry>>

function normalizeColumnName(name: unknown): string {
  return String(name ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase()
}

function aliasesForColumn(column: FormTableColumn): string[] {
  return [column.field, ...(column.labels ?? [])]
}

function fieldAliases(schema: FormTableSchema): Map<string, string> {
  const aliases = new Map<string, string>()
  for (const column of schema.columns) {
    for (const name of aliasesForColumn(column)) {
      aliases.set(normalizeColumnName(name), column.field)
    }
  }
  return aliases
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isColumnMetadata(value: unknown): value is FormTableColumnMetadata {
  return isRecord(value) &&
    typeof value.label === 'string' &&
    typeof value.attributeName === 'string' &&
    typeof value.componentType === 'string' &&
    (typeof value.fieldId === 'number' || value.fieldId === null)
}

function normalizeFormTableRows(
  table: FormTableKey,
  input: unknown,
  reportValue?: unknown,
): Record<string, unknown>[] {
  const schema = FORM_TABLE_SCHEMAS[table]
  const aliases = fieldAliases(schema)
  const report = isRecord(reportValue) ? reportValue as TableColumnReport : undefined
  const attributeNamesByLabel = new Map(
    (report?.[table]?.columns ?? [])
      .filter(isColumnMetadata)
      .map(({ label, attributeName }) => [
        normalizeColumnName(label),
        attributeName,
      ]),
  )
  const records = Array.isArray(input) ? input : []

  return records.map((record) => {
    const row: Record<string, unknown> = {}
    if (isRecord(record)) {
      for (const [name, value] of Object.entries(record)) {
        const attributeName = attributeNamesByLabel.get(normalizeColumnName(name))
        const field = aliases.get(normalizeColumnName(name)) ??
          aliases.get(normalizeColumnName(attributeName)) ??
          name
        row[field] = value
      }
    }
    for (const column of schema.columns) {
      if (!Object.hasOwn(row, column.field)) row[column.field] = ''
    }
    return row
  })
}

function compareFormTableColumns(
  reportValue: unknown,
  role: unknown,
) {
  if (!isRecord(reportValue)) {
    return { metadataMissing: true, tables: [], unverifiedTables: [] }
  }

  const report = reportValue as TableColumnReport
  const unverifiedTables: string[] = []
  const tables = (Object.entries(FORM_TABLE_SCHEMAS) as [
    FormTableKey,
    FormTableSchema,
  ][])
    .filter(([, schema]) => !schema.roles || schema.roles.includes(String(role)))
    .filter(([key]) => report.managementInput
      ? key !== 'flights' && key !== 'pendingWorkerRequests'
      : key !== 'managementInput')
    .flatMap(([key, schema]) => {
      const receivedValue = report[key]
      if (
        receivedValue &&
        typeof receivedValue.rowCount === 'number' &&
        receivedValue.rowCount === 0
      ) {
        unverifiedTables.push(schema.name)
        return []
      }
      const receivedColumns = receivedValue &&
          Array.isArray(receivedValue.columns)
        ? receivedValue.columns.filter(isColumnMetadata)
        : null
      const receivedLabels = new Set((receivedColumns ?? []).map(
        ({ label }) => normalizeColumnName(label),
      ))
      const expectedLabels = new Set(
        schema.columns.flatMap(aliasesForColumn).map(normalizeColumnName),
      )
      const missingColumns = schema.columns
        .filter((column) =>
          column.optional !== true &&
          !aliasesForColumn(column).some((label) =>
            receivedLabels.has(normalizeColumnName(label)),
          ),
        )
        .map(({ field }) => field)
      const unexpectedColumns = (receivedColumns ?? [])
        .filter(({ label }) =>
          !expectedLabels.has(normalizeColumnName(label)),
        )
        .map(({ label, componentType }) => ({ label, componentType }))

      if (receivedColumns === null || missingColumns.length || unexpectedColumns.length) {
        return [{
          table: schema.name,
          missingColumns: receivedColumns !== null ? missingColumns : schema.columns
            .filter((column) => column.optional !== true)
            .map(({ field }) => field),
          unexpectedColumns,
        }]
      }
      return []
    })

  return { metadataMissing: false, tables, unverifiedTables }
}

export {
  FORM_TABLE_SCHEMAS,
  compareFormTableColumns,
  normalizeFormTableRows,
}
