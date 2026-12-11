import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { TabulatorFull as Tabulator } from 'tabulator-tables'
import type { CellComponent, ColumnDefinition, RowComponent } from 'tabulator-tables'
import { isBookedRequestStatus, isManagerRole } from './process/requestStatus'
import type { UserRole } from './process/requestStatus'
import { buildVisibleTabs, TAB_DEFINITIONS } from './config/tabs'
import { compareFormTableColumns } from './config/formTables'
import {
  ACCOMMODATION_OWNERSHIP_OPTIONS,
  ACCOMMODATION_STATUS_OPTIONS,
  accommodationDraft,
  accommodationValue,
  isRecord,
  normalizeUnitId,
  unitIdSelectionChanged,
  unitIdSelectionDifferenceCount,
} from './features/accommodations/model'
import {
  additionalWorkerValidationErrors,
  MAX_WORKERS_PER_ADD,
} from './features/additionalWorkers/model'
import {
  buildEmployeeRequestsInitData,
  buildTabSaveChanges,
  buildRequestRows,
  flightSnapshot,
  requestSnapshot,
} from './features/employeeRequests/data'
import {
  FLIGHT_DEFINITION_FIELDS,
  FLIGHT_FIELDS,
  refreshFlightAutocompleteOptions,
  updateFlightAutocompleteOption,
  updateFlightDefinition,
} from './features/employeeRequests/flight'
import { dateForGrid, laserTimeToInput, timeForGrid } from './lib/dateTime'
import {
  isCellEditable,
  requestColumns,
  updateEditableCellStyles,
} from './features/employeeRequests/columns'
import { useFlightCsv } from './features/flightEntry/useFlightCsv'
import { createOperationId } from './lib/operationId'
import { EmployeeRequestsPanel } from './features/employeeRequests/EmployeeRequestsPanel'
import { ApprovalsPanel } from './features/approvals/ApprovalsPanel'
import { AdditionalWorkersPanel } from './features/additionalWorkers/AdditionalWorkersPanel'
import { FlightEntryPanel } from './features/flightEntry/FlightEntryPanel'
import { AccommodationOverviewPanel } from './features/accommodations/AccommodationOverviewPanel'
import { AccommodationManagementPanel } from './features/accommodations/AccommodationManagementPanel'
import { AccommodationPlaceholderPanel } from './features/accommodations/AccommodationPlaceholderPanel'
import type {
  AccommodationDraft,
  AccommodationRecord,
  ApprovalDecision,
  CurrentWorkerRequest,
  EmployeeRow,
  PageTab,
  PendingAccommodationChange,
  PendingOperation,
  RequestChangeSet,
  RequestRow,
  TemporaryWorkerRow,
} from './types'
import 'tabulator-tables/dist/css/tabulator.min.css'
import './App.css'

const LF_SANDBOX_ORIGIN = 'https://sandbox-forms.laserfiche.ca'

type LoadingComponent = {
  name: string
  label: string
  loaded: boolean
  required: boolean
}

type LoadingProgress = {
  role: UserRole | null
  components: LoadingComponent[]
}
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
  const hasInitialized = useRef(false)
  const role = useRef<UserRole | null>(null)
  const userName = useRef('')
  const flightDefinitions = useRef(new Map<string, Record<string, unknown>>())
  const flightOptions = useRef<Record<string, string>>({})
  const originalRows = useRef(new Map<string, string>())
  const originalFlightRows = useRef(new Map<string, string>())
  const originalApprovalDecisions = useRef(new Map<string, ApprovalDecision | ''>())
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
  const [currentWorkerRequests, setCurrentWorkerRequests] = useState<CurrentWorkerRequest[]>([])
  const [approvalDecisions, setApprovalDecisions] = useState<
    Record<string, ApprovalDecision | ''>
  >({})
  const [approvalChangeCount, setApprovalChangeCount] = useState(0)
  const [workerWorksite, setWorkerWorksite] = useState('')
  const [workerRole, setWorkerRole] = useState('')
  const [workerCount, setWorkerCount] = useState('1')
  const [workerRate, setWorkerRate] = useState('')
  const [workerError, setWorkerError] = useState('')
  const [ready, setReady] = useState(false)
  const [message, setMessage] = useState('Waiting for employee data from Laserfiche')
  const [loadingProgress, setLoadingProgress] = useState<LoadingProgress | null>(null)
  const [changeCount, setChangeCount] = useState(0)
  const [rowCount, setRowCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveNotice, setSaveNotice] = useState('')
  const [hasUnsubmittedFormChanges, setHasUnsubmittedFormChanges] = useState(false)
  const {
    fileName: flightCsvFileName,
    headers: flightCsvHeaders,
    rows: flightCsvRows,
    error: flightCsvError,
    loadFlightCsv,
    clearFlightCsv,
  } = useFlightCsv()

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
                message: 'Save pending changes before submitting the form.',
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
        for (const [rowId, status] of Object.entries(operation.approvalDecisionSnapshots)) {
          originalApprovalDecisions.current.set(rowId, status)
        }
        setApprovalChangeCount(0)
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

      if (data?.type === 'employee-tabulator:loading-progress') {
        if (event.source !== formWindow.current) return
        const progress = data.progress
        if (
          progress &&
          Array.isArray(progress.components) &&
          progress.components.every((component: unknown) =>
            component &&
            typeof component === 'object' &&
            typeof (component as LoadingComponent).name === 'string' &&
            typeof (component as LoadingComponent).label === 'string' &&
            typeof (component as LoadingComponent).loaded === 'boolean' &&
            typeof (component as LoadingComponent).required === 'boolean',
          )
        ) {
          setLoadingProgress(progress as LoadingProgress)
        }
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
        setSaveNotice(`The form could not save the requested changes: ${String(data.message ?? 'Unknown error')}`)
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
      if (
        payload.schemaVersion != null &&
        payload.schemaVersion !== 2 &&
        payload.schemaVersion !== 3
      ) {
        setReady(false)
        setMessage(`Unsupported employee data schema version: ${String(payload.schemaVersion)}.`)
        return
      }
      ;(event.source as Window).postMessage(
        {
          type: 'employee-tabulator:table-schema-report',
          report: compareFormTableColumns(
            payload.data?.tableColumns,
            payload.data?.role ?? payload.data?.Role,
          ),
        },
        LF_SANDBOX_ORIGIN,
      )
      let initData: ReturnType<typeof buildEmployeeRequestsInitData>
      try {
        initData = buildEmployeeRequestsInitData(payload.data ?? {})
      } catch (error) {
        console.error('[Employee Tabulator] could not normalize pending worker requests', error)
        setReady(false)
        setMessage(`Pending worker requests could not be loaded: ${String(error)}`)
        return
      }
      // Validate and normalize the initial form payload before enabling the grid.
      const employeeRows = initData.employees
      const receivedRole = initData.role
      const receivedCurrentWorkerRequests = initData.currentWorkerRequests
      if (receivedRole !== 'HR' &&
        receivedRole !== 'Manager' &&
        receivedRole !== 'SeniorManager') {
        role.current = null
        setUserRole(null)
        setActiveTab('employee-requests')
        clearFlightCsv()
        setReady(false)
        setRowCount(0)
        setMessage('Employee data must include Role "HR", "Manager", or "SeniorManager".')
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
      userName.current = String(initData.userName ?? '').trim()
      setCurrentWorkerRequests(receivedCurrentWorkerRequests)
      setUserRole(receivedRole)
      setActiveTab((currentTab) => {
        if (!hasInitialized.current && receivedRole === 'SeniorManager') {
          return 'approvals'
        }
        return buildVisibleTabs(receivedRole).some((tab) => tab.id === currentTab)
          ? currentTab
          : 'employee-requests'
      })
      hasInitialized.current = true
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
      const normalizedRows = buildRequestRows(
        employeeRows,
        flightRows,
        receivedRole,
        userName.current,
        initData.doNotHireEmployeeNumbers,
      )
      const initialApprovalDecisions = Object.fromEntries(
        normalizedRows
          .filter((row) => String(row.Request_Status ?? '').trim() === 'Requested')
          .map((row) => [
            row.__lfRowId,
            initData.approvalDecisions[String(row.Employee_Number ?? '').trim()] ?? '',
          ]),
      ) as Record<string, ApprovalDecision | ''>
      originalApprovalDecisions.current = new Map(
        Object.entries(initialApprovalDecisions),
      )
      setApprovalDecisions(initialApprovalDecisions)
      setApprovalChangeCount(0)
      const lowestPendingEmployeeNumber = receivedCurrentWorkerRequests.reduce(
        (lowest, request) => Math.min(lowest, Number(request.Employee_Number)),
        0,
      )
      nextTemporaryEmployeeNumber.current = lowestPendingEmployeeNumber < 0
        ? lowestPendingEmployeeNumber - 1
        : -1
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
  }, [clearFlightCsv])

  // Create the employee grid and propagate edits to all instances of a flight.
  useEffect(() => {
    if (!ready || activeTab !== 'employee-requests' || !tableElement.current) return

    const editableColumns = columns.map((column) => ({
      ...column,
      headerWordWrap: true,
      editor: column.editor ?? 'input',
      editable: (cell: { getRow: () => RowComponent; getField: () => string }) => {
        if (savingRef.current) return false
        return isCellEditable(
          role.current,
          cell.getRow().getData() as EmployeeRow,
          cell.getField(),
          column.editable !== false,
          userName.current,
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
        updateEditableCellStyles(
          row,
          role.current,
          userName.current,
          savingRef.current,
        ),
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
      if (
        field === 'Request_Status' &&
        isManagerRole(role.current) &&
        Number(row.getData().Employee_Number) >= 0 &&
        String(row.getData().Request_Status ?? '').trim() === 'Requested'
      ) {
        row.update({ Requester: userName.current })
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
      updateEditableCellStyles(
        cell.getRow(),
        role.current,
        userName.current,
      )
    })
    grid.on('rowAdded', () => setRowCount(grid.getDataCount()))
    grid.on('rowDeleted', () => setRowCount(grid.getDataCount()))
    table.current = grid
    return () => {
      grid.destroy()
      table.current = null
    }
  }, [activeTab, columns, ready, rows])

  function getChangedApprovalDecisions(
    decisions: Record<string, ApprovalDecision | ''> = approvalDecisions,
  ) {
    return rows.flatMap((row) => {
      if (String(row.Request_Status ?? '').trim() !== 'Requested') return []
      const status = decisions[row.__lfRowId] ?? ''
      if (!status || originalApprovalDecisions.current.get(row.__lfRowId) === status) {
        return []
      }
      return [{
        rowId: row.__lfRowId,
        Employee_Number: String(row.Employee_Number ?? '').trim(),
        Status: status,
      }]
    })
  }

  // Validate pending changes and save employee, approval, and worker requests together.
  function saveChanges() {
    if (savingRef.current) return
    const changedApprovalDecisions = getChangedApprovalDecisions()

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
      const isBooked = isBookedRequestStatus(String(row.Request_Status ?? ''))
      return !row.Employee_Number ||
        (isBooked && !row.Flight_Number) ||
        (flightChanged && !flightIsBlank &&
          !row.Flight_Number)
    })
    if (invalidRows.length) {
      setSaveNotice('Choose an existing flight number or enter a flight number and type before saving.')
      return
    }

    const missingRehireRoles = changedRows.filter((row) =>
      isManagerRole(role.current) &&
      Number(row.Employee_Number) >= 0 &&
      String(row.Request_Status ?? '').trim() === 'Requested' &&
      String(row.Requester ?? '').trim() === userName.current.trim() &&
      !String(row.Role ?? '').trim(),
    )
    if (missingRehireRoles.length) {
      const missingDetails = missingRehireRoles.map((row) =>
        `${row.Employee_Number}: Role`,
      )
      setSaveNotice(
        `Complete required fields before saving returning-employee requests: ${missingDetails.join(', ')}.`,
      )
      return
    }

    const unsavedWorkers = temporaryWorkers.filter((worker) => !worker.Saved)
    const invalidWorkers = unsavedWorkers
      .map((worker) => ({
        worker,
        errors: additionalWorkerValidationErrors(worker),
      }))
      .filter(({ errors }) => errors.length > 0)
    if (invalidWorkers.length) {
      const details = invalidWorkers
        .map(({ worker, errors }) =>
          `${worker.Employee_Number}: ${errors.join(', ')}`,
        )
        .join('; ')
      setSaveNotice(`Complete required additional-worker fields before saving: ${details}.`)
      return
    }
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
      changedApprovalDecisions.map(({ Employee_Number, Status }) => ({
        Employee_Number,
        Status,
      })),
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
      schemaVersion: 3,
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
      approvalDecisionSnapshots: Object.fromEntries(
        changedApprovalDecisions.map(({ rowId, Status }) => [rowId, Status]),
      ),
      accommodationChanges: role.current === 'HR' ? accommodationChanges : [],
      rollCallUnitIds: rollCallSelectionChanged ? [...rollCallUnitIds] : null,
    }
    updatedRows.current.clear()
    setChangeCount(0)
    setSaveNotice('Sending pending changes to the Laserfiche form...')
    setSavingState(true)
    formWindow.current.postMessage(payload, LF_SANDBOX_ORIGIN)
  }

  // Validate bulk-add input and create the requested worker rows for one worksite.
  function addTemporaryWorkers() {
    const count = Number(workerCount)
    if (!workerWorksite) {
      setWorkerError('Select a worksite before adding workers.')
      return
    }
    if (!workerRole) {
      setWorkerError('Select a role before adding workers.')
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
        Worksite: workerWorksite,
        Role: workerRole,
        WorkProgram: '',
        Rate: workerRate.trim(),
        FirstName: '',
        LastName: '',
        Referrer: '',
        PhoneNumber: '',
        Email: '',
        Saved: false,
      }
    })
    setTemporaryWorkers((current) => [...current, ...newWorkers])
    setWorkerWorksite('')
    setWorkerRole('')
    setWorkerCount('1')
    setWorkerRate('')
    setWorkerError('')
    setSaveNotice('')
  }

  // Update the optional identity and contact fields for a new worker request.
  function updateTemporaryWorker(
    rowId: string,
    field: 'Worksite' | 'FirstName' | 'LastName' | 'WorkProgram' | 'Role' | 'Rate' | 'Referrer' | 'PhoneNumber' | 'Email',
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
    pendingAccommodationCount + pendingRollCallCount + approvalChangeCount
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
  const approvalRequests = rows.filter((row) =>
    String(row.Request_Status ?? '').trim() === 'Requested',
  )

  function decideApproval(row: EmployeeRow, status: ApprovalDecision) {
    const updatedDecisions = {
      ...approvalDecisions,
      [row.__lfRowId]: status,
    }
    setApprovalDecisions(updatedDecisions)
    setApprovalChangeCount(getChangedApprovalDecisions(updatedDecisions).length)
    setSaveNotice('')
  }

  // Render the request heading, workflow tabs, active panel, and shared save controls.
  return (
    <main className="workspace">
      {/* Page identity and record count for the selected workflow. */}
      <section className="page-heading">
        <div>
          <p className="eyebrow">PEOPLE OPERATIONS <span>/</span> EMPLOYEE REQUESTS</p>
          <h1>{activeTabDefinition?.category === 'accommodation'
            ? activeTabDefinition.label
            : activeTab === 'approvals'
              ? 'Approvals'
              : 'Employee Hiring and Flight Requests'}</h1>
          <p className="subheading">{activeTabDefinition?.category === 'accommodation'
            ? 'Accommodation workspace'
            : activeTab === 'approvals'
              ? 'Review requests awaiting approval.'
              : 'Track employee hiring and return requests, worksites, and flight details.'}</p>
        </div>
        {activeTabDefinition?.category !== 'accommodation' && (
          <div className="record-total">
            <strong>{activeTab === 'employee-requests'
              ? rowCount.toLocaleString()
              : activeTab === 'additional-workers'
                ? temporaryWorkers.length.toLocaleString()
                : activeTab === 'approvals'
                  ? approvalRequests.length.toLocaleString()
                : flightCsvRows.length.toLocaleString()}</strong>
            <span>{activeTab === 'employee-requests'
              ? 'records'
              : activeTab === 'additional-workers'
                ? 'requested workers'
                : activeTab === 'approvals'
                  ? 'pending requests'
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
          <EmployeeRequestsPanel
            tableElement={tableElement}
            ready={ready}
            message={message}
            rowCount={rowCount}
            changeCount={changeCount}
            role={userRole}
            loadingProgress={loadingProgress}
          />
        ) : activeTab === 'additional-workers' ? (
          <AdditionalWorkersPanel
            workerWorksite={workerWorksite}
            setWorkerWorksite={setWorkerWorksite}
            workerRole={workerRole}
            setWorkerRole={setWorkerRole}
            workerCount={workerCount}
            setWorkerCount={setWorkerCount}
            workerRate={workerRate}
            setWorkerRate={setWorkerRate}
            worksites={worksites}
            ready={ready}
            saving={saving}
            addTemporaryWorkers={addTemporaryWorkers}
            workerError={workerError}
            temporaryWorkers={temporaryWorkers}
            currentRequests={currentWorkerRequests}
            updateTemporaryWorker={updateTemporaryWorker}
            removeTemporaryWorker={removeTemporaryWorker}
            unsavedWorkerCount={unsavedWorkerCount}
          />
        ) : activeTab === 'approvals' ? (
          <ApprovalsPanel
            requests={approvalRequests}
            decisions={approvalDecisions}
            saving={saving}
            onDecision={decideApproval}
          />
        ) : activeTab === 'flight-entry' ? (
          <FlightEntryPanel
            flightCsvRows={flightCsvRows}
            flightCsvHeaders={flightCsvHeaders}
            flightCsvFileName={flightCsvFileName}
            flightCsvError={flightCsvError}
            loadFlightCsv={loadFlightCsv}
          />
        ) : activeTab === 'accommodation-overview' ? (
          <AccommodationOverviewPanel
            description={activeTabDefinition?.description ?? 'Review accommodation information.'}
            accommodations={accommodations}
            accommodationDataError={accommodationDataError}
            rollCallUnitIds={rollCallUnitIds}
            saving={saving}
            toggleRollCall={toggleRollCall}
          />
        ) : activeTab === 'accommodation-management' ? (
          <AccommodationManagementPanel
            description={activeTabDefinition?.description ?? ''}
            accommodations={accommodations}
            accommodationDataError={accommodationDataError}
            accommodationFormDraft={accommodationFormDraft}
            setAccommodationFormDraft={setAccommodationFormDraft}
            editingAccommodationUnitId={editingAccommodationUnitId}
            accommodationFormError={accommodationFormError}
            accommodationChanges={accommodationChanges}
            pendingAccommodationCount={pendingAccommodationCount}
            availableAccommodationTypes={availableAccommodationTypes}
            saving={saving}
            beginAccommodationCreate={beginAccommodationCreate}
            beginAccommodationEdit={beginAccommodationEdit}
            closeAccommodationEditor={closeAccommodationEditor}
            saveAccommodationDraft={saveAccommodationDraft}
            removeAccommodationChange={removeAccommodationChange}
          />
        ) : activeTabDefinition?.category === 'accommodation' ? (
          <AccommodationPlaceholderPanel tab={activeTabDefinition} />
        ) : null}
      </section>

      {/* Save all pending edits and show their current save/submission status. */}
      <div className="save-bar">
        <span>{saveNotice || (pendingChangeCount
          ? `${changeCount} employee change${changeCount === 1 ? '' : 's'}, ${approvalChangeCount} approval decision${approvalChangeCount === 1 ? '' : 's'}, ${unsavedWorkerCount} new worker request${unsavedWorkerCount === 1 ? '' : 's'}, ${pendingAccommodationCount} accommodation change${pendingAccommodationCount === 1 ? '' : 's'}, and ${pendingRollCallCount} roll call selection change${pendingRollCallCount === 1 ? '' : 's'} ready to send`
          : 'No changes to send yet')}</span>
        <button className="button button-save" type="button" onClick={saveChanges} disabled={!ready || pendingChangeCount === 0 || saving}>
          {saving ? 'Saving changes...' : 'Save for Review'} <span aria-hidden="true">↗</span>
        </button>
      </div>
    </main>
  )
}

export default App
