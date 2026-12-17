import { useEffect, useMemo, useRef, useState } from 'react'
import { TabulatorFull as Tabulator } from 'tabulator-tables'
import type { CellComponent, ColumnDefinition, RowComponent } from 'tabulator-tables'
import {
  isBookedRequestStatus,
  isHomeOrBlankRequestStatus,
  isManagerRole,
  isTransferEligibleWorkProgram,
  requestStatusForSave,
} from './process/requestStatus'
import type { UserRole } from './process/requestStatus'
import { buildVisibleTabs, TAB_DEFINITIONS } from './config/tabs'
import { compareFormTableColumns } from './config/formTables'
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
  clearsFlightOnSave,
  EMPTY_FLIGHT_FIELDS,
  FLIGHT_DEFINITION_FIELDS,
  FLIGHT_FIELDS,
  flightType,
  refreshFlightAutocompleteOptions,
  updateFlightAutocompleteOption,
  updateFlightDefinition,
} from './features/employeeRequests/flight'
import { dateForGrid, laserTimeToInput, timeForGrid } from './lib/dateTime'
import { isValidOptionalRate } from './lib/rate'
import {
  createRequestTextMeasurer,
  isCellEditable,
  requestColumns,
  sizeRequestColumns,
  updateEditableCellStyles,
} from './features/employeeRequests/columns'
import { useFlightCsv } from './features/flightEntry/useFlightCsv'
import { createOperationId } from './lib/operationId'
import { EmployeeRequestsPanel } from './features/employeeRequests/EmployeeRequestsPanel'
import { ApprovalsPanel } from './features/approvals/ApprovalsPanel'
import { AdditionalWorkersPanel } from './features/additionalWorkers/AdditionalWorkersPanel'
import { FlightEntryPanel } from './features/flightEntry/FlightEntryPanel'
import { TransfersPanel } from './features/transfers/TransfersPanel'
import { JoinPanel } from './features/join/JoinPanel'
import { buildJoinRequests, unsavedJoinCount } from './features/join/model'
import type { JoinPair } from './features/join/model'
import {
  buildTransferAssignmentChanges,
  buildTransferGroups,
  getArrivedTransferWorkers,
  transferAssignmentsForGroups,
  transferGroupSnapshot,
} from './features/transfers/model'
import type { TransferGroup } from './features/transfers/model'
import type {
  ApprovalDecision,
  CurrentWorkerRequest,
  EmployeeRow,
  PageTab,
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
  const originalApprovalRates = useRef(new Map<string, string>())
  const originalTransferAssignments = useRef(new Map<string, string>())
  const updatedRows = useRef(new Map<string, EmployeeRow>())
  const [columns, setColumns] = useState<ColumnDefinition[]>([])
  const [rows, setRows] = useState<EmployeeRow[]>([])
  const [transferSourceRows, setTransferSourceRows] = useState<EmployeeRow[]>([])
  const [worksites, setWorksites] = useState<string[]>([])
  const [activeTab, setActiveTab] = useState<PageTab>('employee-requests')
  const [userRole, setUserRole] = useState<UserRole | null>(null)
  const [temporaryWorkers, setTemporaryWorkers] = useState<TemporaryWorkerRow[]>([])
  const [currentWorkerRequests, setCurrentWorkerRequests] = useState<CurrentWorkerRequest[]>([])
  const [transferGroups, setTransferGroups] = useState<TransferGroup[]>([])
  const [transferBaselineSnapshot, setTransferBaselineSnapshot] = useState('')
  const [joinPairs, setJoinPairs] = useState<JoinPair[]>([])
  const [approvalDecisions, setApprovalDecisions] = useState<
    Record<string, ApprovalDecision | ''>
  >({})
  const [approvalRates, setApprovalRates] = useState<Record<string, string>>({})
  const [approvalReferrers, setApprovalReferrers] = useState<Record<string, string>>({})
  const [approvalChangeCount, setApprovalChangeCount] = useState(0)
  const [workerWorksite, setWorkerWorksite] = useState('')
  const [workerRole, setWorkerRole] = useState('')
  const [workerWorkProgram, setWorkerWorkProgram] = useState('')
  const [workerCount, setWorkerCount] = useState('1')
  const [workerRate, setWorkerRate] = useState('')
  const [workerError, setWorkerError] = useState('')
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState(false)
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
    setTransferSourceRows((currentRows) => {
      const currentRow = currentRows.find(
        (candidate) => candidate.__lfRowId === row.__lfRowId,
      )
      if (
        !currentRow ||
        String(currentRow.Request_Status ?? '').trim() ===
          String(row.Request_Status ?? '').trim()
      ) {
        return currentRows
      }
      return currentRows.map((candidate) =>
        candidate.__lfRowId === row.__lfRowId
          ? { ...candidate, ...row }
          : candidate,
      )
    })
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
    row.update(EMPTY_FLIGHT_FIELDS)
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
        let clearedFlight = false
        for (const row of operation.employeeRows) {
          const savedRequestStatus = String(
            requestStatusForSave(role.current, row.Request_Status) ?? '',
          ).trim()
          const clearFlight = clearsFlightOnSave(savedRequestStatus)
          if (clearFlight || String(row.Request_Status ?? '').trim() !== savedRequestStatus) {
            const updates = {
              Request_Status: savedRequestStatus,
              ...(clearFlight ? EMPTY_FLIGHT_FIELDS : {}),
              Flight_Type: flightType(savedRequestStatus, clearFlight ? '' : row.Flight_Number),
            }
            table.current?.getRow(row.__lfRowId)?.update(updates)
            Object.assign(row, updates)
            clearedFlight ||= clearFlight
          }
          row.__originalRequestStatus = savedRequestStatus
          row.__originalRequester = String(row.Requester ?? '')
          originalRows.current.set(row.__lfRowId, requestSnapshot(row))
          originalFlightRows.current.set(row.__lfRowId, flightSnapshot(row))
        }
        if (clearedFlight && table.current?.getHeaderFilters().length) {
          table.current.refreshFilter()
        }
        const savedRequestStatuses = new Map(
          operation.employeeRows.map((row) => [
            row.__lfRowId,
            String(row.Request_Status ?? '').trim(),
          ]),
        )
        setTransferSourceRows((currentRows) => {
          let changed = false
          const updatedTransferRows = currentRows.map((row) => {
            const status = savedRequestStatuses.get(row.__lfRowId)
            if (status === undefined || status === String(row.Request_Status ?? '').trim()) {
              return row
            }
            changed = true
            return { ...row, Request_Status: status }
          })
          return changed ? updatedTransferRows : currentRows
        })
        for (const [rowId, status] of Object.entries(operation.approvalDecisionSnapshots)) {
          originalApprovalDecisions.current.set(rowId, status)
        }
        for (const [rowId, rate] of Object.entries(operation.approvalRateSnapshots)) {
          originalApprovalRates.current.set(rowId, rate)
        }
        if (operation.transferGroups) {
          setTransferBaselineSnapshot(transferGroupSnapshot(operation.transferGroups))
          originalTransferAssignments.current = transferAssignmentsForGroups(
            operation.transferGroups,
          )
        }
        setApprovalChangeCount(0)
        if (operation.joinAnonymousNumbers) {
          const savedJoins = new Set(operation.joinAnonymousNumbers)
          setJoinPairs((current) =>
            current.map((pair) =>
              savedJoins.has(pair.anonymousNumber) ? { ...pair, saved: true } : pair,
            ),
          )
        }
        const savedWorkerIds = new Set(operation.workerRowIds)
        setTemporaryWorkers((current) =>
          current.map((worker) =>
            savedWorkerIds.has(worker.__lfRowId) ? { ...worker, Saved: true } : worker,
          ),
        )
        pendingOperation.current = null
        retrySave.current = null
        setChangeCount(updatedRows.current.size)
        const rowsSaved = Number(data.rowsSaved ?? 0)
        if (rowsSaved > 0) setFormChangesAwaitingSubmission(true)
        setSaveNotice('Saved to the Laserfiche form, not submitted. Submit the form to finalize these changes.')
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
        setLoadError(true)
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
        setLoadError(true)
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
        setLoadError(true)
        setRowCount(0)
        setMessage('Employee data must include Role "HR", "Manager", or "SeniorManager".')
        return
      }
      let initialTransferGroups: TransferGroup[] = []
      try {
        if (receivedRole === 'HR') {
          initialTransferGroups = buildTransferGroups(
            initData.transferGroups,
            initData.transferAssignments,
          )
        }
      } catch (error) {
        console.error('[Employee Tabulator] could not normalize transfer groups', error)
        setReady(false)
        setLoadError(true)
        setMessage(`Transfer groups could not be loaded: ${String(error)}`)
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
        setLoadError(true)
        setRowCount(0)
        setMessage('Employee data must include employees, worksites, and flights.')
        return
      }

      role.current = receivedRole
      userName.current = String(initData.userName ?? '').trim()
      setCurrentWorkerRequests(receivedCurrentWorkerRequests)
      setTransferGroups(initialTransferGroups)
      setTransferBaselineSnapshot(transferGroupSnapshot(initialTransferGroups))
      originalTransferAssignments.current = new Map(
        initData.transferAssignments
          .map(({ Employee_Number, TransferGroupID }) => [
            Employee_Number,
            TransferGroupID,
          ] as const)
          .filter(([, groupId]) => Boolean(groupId)),
      )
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
      const initialApprovalRates: Record<string, string> = {}
      const initialApprovalReferrers: Record<string, string> = {}
      for (const row of normalizedRows) {
        const employeeNumber = String(row.Employee_Number ?? '').trim()
        const details = initData.approvalDetails[employeeNumber]
        const isInitiallyRequested = String(row.Request_Status ?? '').trim() === 'Requested'
        const savedRate = isInitiallyRequested
          ? initData.approvalRates[employeeNumber]
          : undefined
        initialApprovalRates[row.__lfRowId] = savedRate ??
          (isInitiallyRequested ? details?.Rate : undefined) ?? String(row.Rate ?? '')
        initialApprovalReferrers[row.__lfRowId] = details?.Referrer ?? String(row.Referrer ?? '')
      }
      originalApprovalRates.current = new Map(Object.entries(initialApprovalRates))
      setApprovalRates(initialApprovalRates)
      setApprovalReferrers(initialApprovalReferrers)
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
      setTransferSourceRows(normalizedRows.map((row) => ({ ...row })))
      setRowCount(normalizedRows.length)
      setLoadError(false)
      setReady(true)
      setMessage('')
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [clearFlightCsv])

  // Create the employee grid and propagate edits to all instances of a flight.
  useEffect(() => {
    if (!ready || activeTab !== 'employee-requests' || !tableElement.current) return

    const sizedColumns = sizeRequestColumns(
      columns,
      rows,
      createRequestTextMeasurer(tableElement.current),
    )
    const editableColumns = sizedColumns.map((column) => ({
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
        row.update({ Flight_Type: flightType(row.getData().Request_Status, flightNumber) })
        for (const target of affectedRows) trackUpdate(target.getData() as EmployeeRow)
        if (grid.getHeaderFilters().some((filter) => filter.field === 'Flight_Type')) {
          grid.refreshFilter()
        }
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
        (
          String(row.getData().Request_Status ?? '').trim() === 'Requested' ||
          (
            String(row.getData().Request_Status ?? '').trim() === 'Request Return' &&
            String(row.getData().Status ?? '').trim() === 'Active' &&
            isHomeOrBlankRequestStatus(
              String(row.getData().__originalRequestStatus ?? '').trim(),
            )
          )
        )
      ) {
        row.update({ Requester: userName.current })
      } else if (
        field === 'Request_Status' &&
        isManagerRole(role.current) &&
        row.getData().__originalRequestStatus === 'Management Refusal' &&
        row.getData().Request_Status === 'Management Refusal'
      ) {
        row.update({ Requester: row.getData().__originalRequester ?? '' })
      }

      const rowData = row.getData() as EmployeeRow
      const flightNumber = String(rowData.Flight_Number ?? '')
      if (field === 'Request_Status') {
        row.update({ Flight_Type: flightType(rowData.Request_Status, flightNumber) })
      }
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
      if (
        field === 'Request_Status' &&
        grid.getHeaderFilters().some((filter) => filter.field === 'Flight_Type')
      ) {
        grid.refreshFilter()
      }
    })
    grid.on('cellEdited', (cell: CellComponent) => {
      updateEditableCellStyles(
        cell.getRow(),
        role.current,
        userName.current,
      )
    })
    grid.on('columnResized', () => {
      grid.getColumn('Status')?.getCells().forEach((cell) => cell.checkHeight())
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
    rates: Record<string, string> = approvalRates,
  ) {
    return rows.flatMap((row) => {
      if (!originalApprovalRates.current.has(row.__lfRowId)) return []
      const status = decisions[row.__lfRowId] ?? ''
      const rate = rates[row.__lfRowId] ?? ''
      const rateChanged = originalApprovalRates.current.get(row.__lfRowId) !== rate
      if ((originalApprovalDecisions.current.get(row.__lfRowId) ?? '') === status && !rateChanged) {
        return []
      }
      return [{
        rowId: row.__lfRowId,
        Employee_Number: String(row.Employee_Number ?? '').trim(),
        Status: status,
        Rate: rate,
        rateChanged,
        isRequested: String(row.Request_Status ?? '').trim() === 'Requested',
      }]
    })
  }

  // Validate pending changes and save employee, approval, and worker requests together.
  function saveChanges() {
    if (savingRef.current) return
    const changedApprovalDecisions = getChangedApprovalDecisions()
    if (changedApprovalDecisions.some((change) => !change.isRequested)) {
      setSaveNotice('Restore the request to Requested before saving its approval changes.')
      return
    }
    if (changedApprovalDecisions.some((change) => !change.Status)) {
      setSaveNotice('Choose Approve or Deny for each request with an edited rate before saving.')
      return
    }
    if (changedApprovalDecisions.some(({ Rate }) => !isValidOptionalRate(Rate))) {
      setSaveNotice('Enter a non-negative number or leave the approval rate blank.')
      return
    }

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

    const invalidRateRows = changedRows.filter((row) => !isValidOptionalRate(row.Rate))
    if (invalidRateRows.length) {
      setSaveNotice(`Rate must be a non-negative number or blank for employee(s): ${invalidRateRows.map((row) => row.Employee_Number).join(', ')}.`)
      return
    }

    // Prevent incomplete booked-flight assignments from being sent to the form.
    const invalidRows = changedRows.filter((row) => {
      const flightChanged = originalFlightRows.current.get(row.__lfRowId) !== flightSnapshot(row)
      const flightIsBlank = FLIGHT_FIELDS.every(
        (field) => row[field] == null || row[field] === '',
      )
      const isBooked = isBookedRequestStatus(String(row.Request_Status ?? ''))
      return !row.Employee_Number ||
        (isBooked && !row.Flight_Number) ||
        (!clearsFlightOnSave(row.Request_Status) && flightChanged && !flightIsBlank &&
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
      setSaveNotice(`Correct additional-worker requests before saving: ${details}.`)
      return
    }
    const workerRowIds = unsavedWorkers.map((worker) => worker.__lfRowId)
    const changes = buildTabSaveChanges(
      role.current,
      changedRows as RequestRow[],
      unsavedWorkers,
      changedApprovalDecisions.map(({ Employee_Number, Status, Rate, rateChanged }) => ({
        Employee_Number,
        Status,
        ...(rateChanged ? { Rate: Rate.trim() } : {}),
      })),
    )
    const transferAssignmentChanges = buildTransferAssignmentChanges(
      originalTransferAssignments.current,
      transferGroups,
    )
    if (
      role.current === 'HR' &&
      transferGroupSnapshot(transferGroups) !== transferBaselineSnapshot
    ) {
      changes.transfers = {
        requests: [],
        groups: transferGroups.map((group) => ({
          TransferGroupID: group.id,
          TransferType: group.transferType,
          Business: group.businessName,
          Slots: group.count,
          StartDate: group.startDate,
          EndDate: group.endDate,
        })),
        assignments: transferAssignmentChanges,
      }
    }
    const joinRequests = role.current === 'HR' ? buildJoinRequests(joinPairs) : []
    if (joinRequests.length) changes.join = { requests: joinRequests }
    const requests = Object.values(changes).flatMap((component) => component.requests)
    if (requests.length === 0 && !changes.transfers) return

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
        changedApprovalDecisions.flatMap(({ rowId, Status }) =>
          Status ? [[rowId, Status] as const] : [],
        ),
      ),
      approvalRateSnapshots: Object.fromEntries(
        changedApprovalDecisions.map(({ rowId, Rate }) => [rowId, Rate]),
      ),
      ...(joinRequests.length
        ? { joinAnonymousNumbers: joinRequests.map((request) => request.Anonymous_Employee_Number) }
        : {}),
      ...(changes.transfers
        ? {
          transferGroups: transferGroups.map((group) => ({
            ...group,
            workerNumbers: [...group.workerNumbers],
          })),
        }
        : {}),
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
    if (!workerWorkProgram) {
      setWorkerError('Select a work program before adding workers.')
      return
    }
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_WORKERS_PER_ADD) {
      setWorkerError(`Enter a whole number between 1 and ${MAX_WORKERS_PER_ADD}.`)
      return
    }
    if (!isValidOptionalRate(workerRate)) {
      setWorkerError('Rate must be a non-negative number or blank.')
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
        WorkProgram: workerWorkProgram,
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
    setWorkerWorkProgram('')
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
  const transferChangeCount = ready &&
      userRole === 'HR' &&
      transferGroupSnapshot(transferGroups) !== transferBaselineSnapshot
    ? 1
    : 0
  const joinChangeCount = ready && userRole === 'HR' ? unsavedJoinCount(joinPairs) : 0
  const pendingChangeCount = changeCount + unsavedWorkerCount +
    approvalChangeCount + transferChangeCount + joinChangeCount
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
  const transferWorkers = useMemo(
    () => getArrivedTransferWorkers(transferSourceRows, isTransferEligibleWorkProgram),
    [transferSourceRows],
  )
  const pageTitle = activeTab === 'approvals'
    ? 'Approvals'
    : activeTab === 'transfers'
      ? 'Transfers'
      : activeTab === 'join'
        ? 'Join Records'
        : 'Employee Hiring and Flight Requests'
  const pageDescription = activeTab === 'approvals'
    ? 'Review requests awaiting approval.'
    : activeTab === 'transfers'
      ? 'Prepare worker transfer groups and assignments.'
      : activeTab === 'join'
        ? 'Link existing employees with anonymous records.'
        : 'Track employee hiring and return requests, worksites, and flight details.'
  const recordSummary = (() => {
    switch (activeTab) {
      case 'employee-requests':
        return { count: rowCount, label: 'records' }
      case 'additional-workers':
        return { count: temporaryWorkers.length, label: 'requested workers' }
      case 'approvals':
        return { count: approvalRequests.length, label: 'pending requests' }
      case 'transfers':
        return { count: transferGroups.length, label: 'transfer groups' }
      case 'join':
        return { count: joinPairs.length, label: 'joins' }
      case 'flight-entry':
        return { count: flightCsvRows.length, label: 'flight rows' }
    }
  })()

  function decideApproval(row: EmployeeRow, status: ApprovalDecision) {
    const updatedDecisions = {
      ...approvalDecisions,
      [row.__lfRowId]: status,
    }
    setApprovalDecisions(updatedDecisions)
    setApprovalChangeCount(getChangedApprovalDecisions(updatedDecisions).length)
    setSaveNotice('')
  }

  function changeApprovalRate(row: EmployeeRow, rate: string) {
    const updatedRates = { ...approvalRates, [row.__lfRowId]: rate }
    setApprovalRates(updatedRates)
    setApprovalChangeCount(getChangedApprovalDecisions(approvalDecisions, updatedRates).length)
    setSaveNotice('')
  }

  // Render the request heading, workflow tabs, active panel, and shared save controls.
  return (
    <main className="workspace">
      {/* Page identity and record count for the selected workflow. */}
      <section className="page-heading">
        <div>
          <p className="eyebrow">PEOPLE OPERATIONS <span>/</span> {activeTab === 'transfers'
            ? 'TRANSFERS'
            : 'EMPLOYEE REQUESTS'}</p>
          <h1>{pageTitle}</h1>
          <p className="subheading">{pageDescription}</p>
        </div>
        <div className="record-total">
          <strong>{recordSummary.count.toLocaleString()}</strong>
          <span>{recordSummary.label}</span>
        </div>
      </section>

      {/* Show role-permitted tabs after the initial data package is validated. */}
      {visibleTabs.length > 0 && (
        <nav className="page-tabs" role="tablist" aria-label="Employee workflows">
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
            loading={!loadError}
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
            workerWorkProgram={workerWorkProgram}
            setWorkerWorkProgram={setWorkerWorkProgram}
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
            rates={approvalRates}
            referrers={approvalReferrers}
            saving={saving}
            onDecision={decideApproval}
            onRateChange={changeApprovalRate}
          />
        ) : activeTab === 'flight-entry' ? (
          <FlightEntryPanel
            flightCsvRows={flightCsvRows}
            flightCsvHeaders={flightCsvHeaders}
            flightCsvFileName={flightCsvFileName}
            flightCsvError={flightCsvError}
            loadFlightCsv={loadFlightCsv}
          />
        ) : activeTab === 'transfers' ? (
          <TransfersPanel
            groups={transferGroups}
            workers={transferWorkers}
            ready={ready}
            onGroupsChange={setTransferGroups}
          />
        ) : activeTab === 'join' ? (
          <JoinPanel
            rows={rows}
            pairs={joinPairs}
            ready={ready}
            saving={saving}
            onPairsChange={(pairs) => {
              setJoinPairs(pairs)
              setSaveNotice('')
            }}
          />
        ) : null}
      </section>

      {/* Save all pending edits and show their current save/submission status. */}
      <div className="save-bar">
        <span>{saveNotice || (pendingChangeCount
          ? `${changeCount} employee change${changeCount === 1 ? '' : 's'}, ${approvalChangeCount} approval change${approvalChangeCount === 1 ? '' : 's'}, ${transferChangeCount} transfer group change${transferChangeCount === 1 ? '' : 's'}, ${joinChangeCount} join${joinChangeCount === 1 ? '' : 's'}, and ${unsavedWorkerCount} new worker request${unsavedWorkerCount === 1 ? '' : 's'} ready to send`
          : 'No changes to send yet')}</span>
        <button className="button button-save" type="button" onClick={saveChanges} disabled={!ready || pendingChangeCount === 0 || saving}>
          {saving ? 'Saving changes...' : 'Save for Review'} <span aria-hidden="true">↗</span>
        </button>
      </div>
    </main>
  )
}

export default App
