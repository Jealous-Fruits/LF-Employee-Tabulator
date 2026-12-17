import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('loading progress starts indeterminate and becomes determinate when requirements arrive', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { EmployeeRequestsPanel } = await server.ssrLoadModule(
    '/src/features/employeeRequests/EmployeeRequestsPanel.tsx',
  )
  const props = {
    tableElement: { current: null },
    ready: false,
    loading: true,
    message: 'Waiting for employee data',
    rowCount: 0,
    changeCount: 0,
    role: null,
    loadingProgress: null,
  }
  const render = (overrides = {}) => renderToStaticMarkup(
    createElement(EmployeeRequestsPanel, { ...props, ...overrides }),
  )
  const initial = render()
  assert.match(initial, /<progress[^>]*aria-label="Loading employee data"/)
  assert.doesNotMatch(initial, /<progress[^>]*value=/)
  const emptyRequirements = render({ loadingProgress: { role: null, components: [] } })
  assert.doesNotMatch(emptyRequirements, /<progress[^>]*value=/)
  const loaded = render({
    loadingProgress: {
      role: 'HR',
      components: [
        { name: 'employees', label: 'Employees', loaded: true, required: true },
        { name: 'worksites', label: 'Worksites', loaded: false, required: true },
      ],
    },
  })
  assert.match(loaded, /1 of 2 required components loaded/)
  assert.match(loaded, /<progress[^>]*max="2"[^>]*value="1"/)
  assert.match(loaded, /Employees/)
  assert.match(loaded, /Worksites/)
  const failed = render({ loading: false, message: 'Initialization failed' })
  assert.match(failed, /Initialization failed/)
  assert.doesNotMatch(failed, /<progress|Connecting to the Laserfiche form/)
  assert.doesNotMatch(render({ ready: true }), /<progress/)
})

test('consolidated pending workers retain status, details and HR gender', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { buildEmployeeRequestsInitData, buildRequestRows } = await server.ssrLoadModule(
    '/src/features/employeeRequests/data.ts',
  )
  const payload = {
    role: 'HR',
    tabs: {
      transfers: { groups: [], assignments: [] },
      employeeRequests: {
        employees: [],
        employeePii: [],
        employeeWorkprograms: [],
        flights: [],
        pendingWorkerRequests: [{
          Employee_Number: '-10',
          Request_Status: 'Approved',
          Requester: 'Manager',
          Farm: 'North',
          Requested_WorkProgram: 'Temporary (SAWP-MEX)',
          First_Name: 'Ana',
          Last_Name: 'Lopez',
          Gender: 'F',
        }],
      },
    },
  }
  const data = buildEmployeeRequestsInitData(payload)
  assert.equal(data.employees[0].Request_Status, 'Approved')
  assert.equal(data.employees[0].Workprogram, 'Temporary (SAWP-MEX)')
  assert.equal(data.employees[0].Gender, 'F')
  assert.equal(data.currentWorkerRequests[0].FullName, 'Lopez, Ana')

  const managerData = buildEmployeeRequestsInitData({
    ...payload,
    role: 'Manager',
    userName: 'Another Manager',
  })
  assert.equal(managerData.currentWorkerRequests[0].FullName, '')
  assert.equal(managerData.currentWorkerRequests[0].Gender, '')

  const [employee] = buildRequestRows(
    [{ Employee_Number: '100', FullName: 'Example', Workprogram: 'LMIA' }],
    [{
      Employee_Number: '100',
      Request_Status: 'Flight Booked',
      Flight_Number: 'AC1',
      Flight_Date: { dateStr: '2027-03-01', timeStr: '09:30:00 AM' },
    }],
    'HR',
  )
  assert.equal(employee.Request_Status, 'Flight Booked')
  assert.equal(employee.Flight_Date, '2027-03-01')
  assert.equal(employee.Flight_Time, '09:30')
})

test('HR employee requests hide Referrer without dropping pending-worker data', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { requestColumns } = await server.ssrLoadModule(
    '/src/features/employeeRequests/columns.ts',
  )
  const { buildEmployeeRequestsInitData, buildRequestRows, toRequestPayload } =
    await server.ssrLoadModule('/src/features/employeeRequests/data.ts')
  const referrerColumn = requestColumns([], {}, 'HR', new Map(), [])
    .find((column) => column.field === 'Referrer')
  assert.equal(referrerColumn.visible, false)
  const data = buildEmployeeRequestsInitData({
    role: 'HR',
    tabs: {
      transfers: { groups: [], assignments: [] },
      employeeRequests: {
      employees: [],
      flights: [],
      pendingWorkerRequests: [{
        Employee_Number: '-1', Request_Status: 'Requested', Referrer: 'Referral',
      }],
      },
    },
  })
  const [row] = buildRequestRows(data.employees, data.flights, 'HR')
  assert.equal(row.Referrer, 'Referral')
  assert.equal(toRequestPayload(row, 'HR').Referrer, 'Referral')
})

test('flight type is calculated from status and assigned flight without changing saved fields', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { flightType } = await server.ssrLoadModule('/src/features/employeeRequests/flight.ts')
  const { buildRequestRows, toRequestPayload } = await server.ssrLoadModule(
    '/src/features/employeeRequests/data.ts',
  )
  const { requestColumns } = await server.ssrLoadModule(
    '/src/features/employeeRequests/columns.ts',
  )
  for (const status of ['Requested', 'Approved', 'Flight Booked', 'Flight Missed', 'Arrived']) {
    assert.equal(flightType(status, 'AC1'), 'Arrival', status)
    assert.equal(flightType(status, ' '), '', status)
  }
  for (const status of ['Request Return', 'Return Flight Booked', 'Home']) {
    assert.equal(flightType(status, 'AC1'), 'Departure', status)
    assert.equal(flightType(status, ''), '', status)
  }
  for (const status of ['', 'HR Refusal', 'Management Refusal', 'Cancel', 'Transfer - Returning']) {
    assert.equal(flightType(status, 'AC1'), '', status)
  }
  const [row] = buildRequestRows(
    [{ Employee_Number: '100' }],
    [{ Employee_Number: '100', Request_Status: 'Return Flight Booked', Flight_Number: 'AC1', Flight_Destination: 'YLW' }],
    'HR',
  )
  assert.equal(row.Flight_Type, 'Departure')
  const payload = toRequestPayload(row, 'HR')
  assert.equal(payload.Flight_Destination, 'YLW')
  assert.equal(Object.hasOwn(payload, 'Flight_Type'), false)
  for (const role of ['HR', 'Manager', 'SeniorManager']) {
    const columns = requestColumns([], {}, role, new Map(), [row])
    const typeIndex = columns.findIndex((column) => column.field === 'Flight_Type')
    const airportIndex = columns.findIndex((column) => column.field === 'Flight_Destination')
    assert.ok(typeIndex >= 0 && typeIndex < airportIndex, role)
    assert.equal(columns[typeIndex].editable, false)
    assert.equal(columns[typeIndex].headerFilterFunc('Departure', 'Departure'), true)
    assert.equal(columns[typeIndex].headerFilterFunc('Arrival', 'Departure'), false)
    assert.equal(columns[airportIndex].title, 'Airport')
    if (role === 'HR') {
      assert.equal(columns[typeIndex - 1].field, 'Flight_Carrier')
    }
  }
})

test('Arrived and Home saves clear flight fields without changing the staged row', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { buildRequestRows, toRequestPayload } = await server.ssrLoadModule(
    '/src/features/employeeRequests/data.ts',
  )
  const [row] = buildRequestRows(
    [{ Employee_Number: '100' }],
    [{
      Employee_Number: '100', Request_Status: 'Flight Booked',
      Flight_Number: 'AC1', Flight_Carrier: 'Air Canada', Flight_Origin: 'YVR',
      Flight_Destination: 'YLW', Flight_Date: { dateStr: '2027-03-01', timeStr: '09:30:00 AM' },
    }],
    'HR',
  )
  for (const status of ['Arrived', 'Home']) {
    const staged = { ...row, Request_Status: status }
    const payload = toRequestPayload(staged, 'HR')
    for (const field of ['Flight_Number', 'Flight_Carrier', 'Flight_Origin', 'Flight_Destination', 'Flight_DateTime']) {
      assert.equal(payload[field], '', `${status}: ${field}`)
    }
    assert.equal(staged.Flight_Number, 'AC1')
    assert.equal(staged.Flight_Date, '2027-03-01')
  }
  const unchanged = toRequestPayload(row, 'HR')
  assert.equal(unchanged.Flight_Number, 'AC1')
  assert.deepEqual(unchanged.Flight_DateTime, { dateStr: '2027-03-01', timeStr: '09:30:00 AM' })
})

test('optional rates accept zero and positive numbers, but reject negative or invalid values', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { isValidOptionalRate } = await server.ssrLoadModule('/src/lib/rate.ts')
  const { additionalWorkerValidationErrors } = await server.ssrLoadModule(
    '/src/features/additionalWorkers/model.ts',
  )
  for (const rate of ['', '  ', '0', '0.01', '24.5']) {
    assert.equal(isValidOptionalRate(rate), true, rate)
  }
  for (const rate of ['-0.01', '-12', 'Infinity', 'invalid']) {
    assert.equal(isValidOptionalRate(rate), false, rate)
  }
  const worker = { Worksite: 'North', Role: 'Field Hand', WorkProgram: 'Canadian' }
  assert.deepEqual(additionalWorkerValidationErrors({ ...worker, Rate: '-1' }), [
    'Rate must be a non-negative number or blank',
  ])
  assert.deepEqual(additionalWorkerValidationErrors({ ...worker, Rate: '' }), [])
})

test('new-worker work program is required and No Preference is available in both controls', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { AdditionalWorkersPanel } = await server.ssrLoadModule(
    '/src/features/additionalWorkers/AdditionalWorkersPanel.tsx',
  )
  const { additionalWorkerValidationErrors, buildAdditionalWorkerPayload } =
    await server.ssrLoadModule('/src/features/additionalWorkers/model.ts')
  const worker = {
    __lfRowId: 'temporary-worker--1', Employee_Number: '-1', Worksite: 'North',
    Role: 'Field Hand', WorkProgram: 'No Preference', Rate: '', FirstName: '',
    LastName: '', Referrer: '', PhoneNumber: '', Email: '', Saved: false,
  }
  assert.deepEqual(additionalWorkerValidationErrors(worker), [])
  assert.deepEqual(additionalWorkerValidationErrors({ ...worker, WorkProgram: '' }), ['Work Program'])
  assert.equal(buildAdditionalWorkerPayload(worker).WorkProgram, 'No Preference')
  const noop = () => {}
  const markup = renderToStaticMarkup(createElement(AdditionalWorkersPanel, {
    workerWorksite: 'North', setWorkerWorksite: noop,
    workerRole: 'Field Hand', setWorkerRole: noop,
    workerWorkProgram: '', setWorkerWorkProgram: noop,
    workerCount: '1', setWorkerCount: noop, workerRate: '', setWorkerRate: noop,
    worksites: ['North'], ready: true, saving: false, addTemporaryWorkers: noop,
    workerError: '', temporaryWorkers: [worker], currentRequests: [],
    updateTemporaryWorker: noop, removeTemporaryWorker: noop, unsavedWorkerCount: 1,
  }))
  assert.equal((markup.match(/value="No Preference"/g) ?? []).length, 2)
  assert.match(markup, /<label>Work Program<select[^>]*required/)
})

test('zero rates display as blanks without changing grid or input values', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { displayRate } = await server.ssrLoadModule('/src/lib/rate.ts')
  const { RateInput } = await server.ssrLoadModule('/src/components/RateInput.tsx')
  const { requestColumns } = await server.ssrLoadModule(
    '/src/features/employeeRequests/columns.ts',
  )
  for (const value of [0, '0', '0.00', ' 0.000 ', '-0', '0e+4']) {
    assert.equal(displayRate(value), '')
  }
  for (const value of ['0.01', '10', '1e-1000', 'invalid']) {
    assert.equal(displayRate(value), value)
  }
  const renderInput = (value) => renderToStaticMarkup(
    createElement(RateInput, { value, onValueChange() {} }),
  )
  assert.match(renderInput('0.00'), /value=""/)
  assert.match(renderInput('0.25'), /value="0.25"/)

  const originalDocument = globalThis.document
  globalThis.document = {
    createElement: () => ({
      textContent: '', value: '', style: {}, events: {},
      addEventListener(event, callback) { this.events[event] = callback },
    }),
  }
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  })
  for (const role of ['HR', 'Manager', 'SeniorManager']) {
    const column = requestColumns([], {}, role, new Map(), [])
      .find((definition) => definition.field === 'Rate')
    const cell = { getValue: () => '0.00' }
    assert.equal(column.formatter(cell).textContent, '')
    assert.equal(column.tooltip({}, cell).textContent, '')
    assert.equal(column.headerFilterFunc('0', '0.00'), false)
    assert.equal(column.headerFilterFunc('0', '20'), true)
    if (role !== 'HR') {
      let saved
      const input = column.editor(cell, () => {}, (value) => { saved = value }, () => {})
      assert.equal(input.value, '')
      input.events.blur()
      assert.equal(saved, '0.00')
    }
  }
})

test('approval-only rates and referrers retain other managers’ data without changing grid privacy', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { buildEmployeeRequestsInitData, buildRequestRows } = await server.ssrLoadModule(
    '/src/features/employeeRequests/data.ts',
  )
  const { ApprovalsPanel } = await server.ssrLoadModule('/src/features/approvals/ApprovalsPanel.tsx')
  const payload = {
    role: 'SeniorManager',
    userName: 'Senior',
    tabs: {
      employeeRequests: {
        employees: [{ Employee_Number: '100', FullName: 'Example' }],
        flights: [{
          Employee_Number: '100', Request_Status: 'Requested',
          Requester: 'Other', Rate: '18', Referrer: 'Existing referral',
        }],
        pendingWorkerRequests: [{
          Employee_Number: '-1', Request_Status: 'Requested',
          Requester: 'Other', Rate: '20', Referrer: 'Worker referral',
        }],
      },
      approvals: { decisions: { 100: 'Approved' }, rates: { 100: '' } },
    },
  }
  const senior = buildEmployeeRequestsInitData(payload)
  const rows = buildRequestRows(senior.employees, senior.flights, 'SeniorManager', 'Senior')
  assert.equal(rows[0].Rate, '')
  assert.equal(senior.currentWorkerRequests[0].Rate, '')
  assert.equal(senior.currentWorkerRequests[0].Referrer, '')
  assert.deepEqual(senior.approvalDetails['100'], { Rate: '18', Referrer: 'Existing referral' })
  assert.deepEqual(senior.approvalDetails['-1'], { Rate: '20', Referrer: 'Worker referral' })
  assert.equal(senior.approvalRates['100'], '')
  const manager = buildEmployeeRequestsInitData({ ...payload, role: 'Manager' })
  assert.deepEqual(manager.approvalDetails, {})
  const markup = renderToStaticMarkup(createElement(ApprovalsPanel, {
    requests: rows, decisions: {}, rates: { [rows[0].__lfRowId]: '18' },
    referrers: { [rows[0].__lfRowId]: 'Existing referral' },
    saving: false, onDecision() {}, onRateChange() {},
  }))
  assert.match(markup, /<th>Referrer<\/th>/)
  assert.match(markup, /Existing referral/)
  assert.match(markup, /aria-label="Rate for Example"[^>]*value="18"/)
  assert.throws(() => buildEmployeeRequestsInitData({
    ...payload, tabs: { ...payload.tabs, approvals: { rates: [] } },
  }), /Approval rates must be an employee-number map/)
})

test('refused employee requests can be claimed and edited only when requested', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { buildRequestRows, toRequestPayload } = await server.ssrLoadModule(
    '/src/features/employeeRequests/data.ts',
  )
  const { isCellEditable } = await server.ssrLoadModule(
    '/src/features/employeeRequests/columns.ts',
  )
  const [refused] = buildRequestRows([{
    Employee_Number: '100',
    Workprogram: 'LMIA',
    Request_Status: 'Management Refusal',
    Requester: 'Previous Manager',
    Rate: '20',
    Role: 'Field Hand',
  }], [], 'Manager', 'New Manager')
  assert.equal(refused.__originalRequester, 'Previous Manager')
  assert.equal(refused.Rate, '')
  assert.equal(isCellEditable('Manager', refused, 'Request_Status', true, 'New Manager'), true)
  assert.equal(isCellEditable('Manager', refused, 'Request_Status', true, ''), false)
  assert.equal(isCellEditable('Manager', { ...refused, Do_Not_Hire: true }, 'Request_Status', true, 'New Manager'), false)
  assert.equal(isCellEditable('Manager', { ...refused, Workprogram: 'Canadian' }, 'Request_Status', true, 'New Manager'), false)
  assert.equal(isCellEditable('Manager', { ...refused, Employee_Number: '-1' }, 'Request_Status', true, 'New Manager'), false)

  const requested = { ...refused, Request_Status: 'Requested', Requester: 'New Manager' }
  for (const role of ['Manager', 'SeniorManager']) {
    for (const field of ['Role', 'Rate', 'Farm', 'Preferred_Arrival_By']) {
      assert.equal(isCellEditable(role, requested, field, true, 'New Manager'), true)
      assert.equal(isCellEditable(role, requested, field, true, 'Other Manager'), false)
    }
  }
  assert.equal(toRequestPayload(requested, 'Manager').Rate, '')
  assert.equal(toRequestPayload(requested, 'Manager').Requester, 'New Manager')
  assert.equal(toRequestPayload(requested, 'SeniorManager').Requester, 'New Manager')
  assert.equal(toRequestPayload(requested, 'SeniorManager').Request_Status, 'Approved')
  assert.equal(toRequestPayload({ ...requested, __originalRequestStatus: 'Requested' }, 'Manager').Requester, undefined)
  assert.equal(toRequestPayload(requested, 'HR').Requester, undefined)
  for (const status of ['', 'Management Refusal', 'Approved', 'Arrived', 'Request Return', 'Flight Booked']) {
    const row = { ...requested, Request_Status: status, __originalRequestStatus: status }
    for (const field of ['Farm', 'Preferred_Arrival_By']) {
      assert.equal(isCellEditable('Manager', row, field, true, 'New Manager'), false, `${status}: ${field}`)
      assert.equal(isCellEditable('HR', row, field, true, 'New Manager'), false, `HR ${status}: ${field}`)
    }
  }
})

test('refusal status displays a short label while filters and edits use the stored value', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { requestColumns } = await server.ssrLoadModule(
    '/src/features/employeeRequests/columns.ts',
  )
  const column = requestColumns([], {}, 'SeniorManager', new Map(), [])
    .find((definition) => definition.field === 'Request_Status')
  const originalDocument = globalThis.document
  globalThis.document = {
    createElement: () => ({
      textContent: '',
      value: '',
      style: {},
      children: [],
      events: {},
      append(child) { this.children.push(child) },
      addEventListener(event, callback) { this.events[event] = callback },
    }),
  }
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  })
  const refusalCell = { getValue: () => 'Management Refusal' }
  assert.equal(column.formatter(refusalCell).textContent, 'Mgmt. Refusal')
  assert.equal(column.tooltip({}, refusalCell).textContent, 'Mgmt. Refusal')
  assert.equal(column.formatter({ getValue: () => '<not markup>' }).textContent, '<not markup>')
  const filter = column.headerFilter({ getValue: () => '' }, () => {}, () => {})
  const refusalOption = filter.children.find((option) => option.value === 'Management Refusal')
  assert.equal(refusalOption.textContent, 'Mgmt. Refusal')
  assert.equal(column.headerFilterFunc(refusalOption.value, 'Management Refusal'), true)
  assert.equal(column.headerFilterFunc(refusalOption.value, 'Approved'), false)

  let selected
  const editor = column.editor({
    getValue: () => 'Approved',
    getRow: () => ({ getData: () => ({ Employee_Number: '100', Request_Status: 'Approved' }) }),
  }, () => {}, (value) => { selected = value }, () => {})
  const editorOption = editor.children.find((option) => option.value === 'Management Refusal')
  assert.equal(editorOption.textContent, 'Mgmt. Refusal')
  editor.value = editorOption.value
  editor.events.change()
  assert.equal(selected, 'Management Refusal')
})

test('requested columns fit all loaded content, cap initial widths, and allow narrower resizing', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { requestColumns, sizeRequestColumns } = await server.ssrLoadModule(
    '/src/features/employeeRequests/columns.ts',
  )
  const rows = [
    { __lfRowId: '1', Requester: 'Lee', Request_Status: 'Management Refusal' },
    { __lfRowId: '2', Requester: 'A very long name that needs wrapping', Rate: '1234567890' },
  ]
  const measure = (text) => text.length * 7
  for (const role of ['HR', 'Manager', 'SeniorManager']) {
    const definitions = requestColumns([], {}, role, new Map(), rows)
    const columns = sizeRequestColumns(definitions, rows, measure)
    const fields = ['Requester', 'Rate', 'Role', 'Farm', 'Status', 'Request_Status']
    if (role === 'HR') fields.push('Referrer', 'Gender')
    for (const field of fields) {
      const column = columns.find((item) => item.field === field)
      assert.ok(column.minWidth < column.width, `${role}: ${field}`)
      assert.equal(column.variableHeight, true)
      assert.equal(column.cssClass, 'content-sized-cell')
    }
    assert.equal(columns.find((column) => column.field === 'Requester').width, 180)
    assert.equal(columns.find((column) => column.field === 'Rate').width, 86)
    assert.equal(columns.find((column) => column.field === 'Request_Status').width, 121)
    assert.equal(
      columns.find((column) => column.field === 'FullName'),
      definitions.find((column) => column.field === 'FullName'),
    )
  }
})

test('work programs split before parentheses for display and sizing without changing filters', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { requestColumns, sizeRequestColumns } = await server.ssrLoadModule(
    '/src/features/employeeRequests/columns.ts',
  )
  const value = 'Temporary (ExtraLongProgramName)'
  const rows = [{ __lfRowId: '1', Workprogram: value }]
  const originalDocument = globalThis.document
  globalThis.document = { createElement: () => ({ textContent: '' }) }
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  })
  for (const role of ['HR', 'Manager', 'SeniorManager']) {
    const definitions = requestColumns([], {}, role, new Map(), rows)
    const column = definitions.find((item) => item.field === 'Workprogram')
    assert.equal(column.formatter({ getValue: () => value }).textContent, 'Temporary\n(ExtraLongProgramName)')
    assert.equal(column.formatter({ getValue: () => 'LMIA' }).textContent, 'LMIA')
    assert.equal(column.formatter({ getValue: () => '' }).textContent, '')
    assert.equal(column.headerFilterFunc(value, value), true)
    assert.equal(column.headerFilterFunc(value, 'Temporary\n(ExtraLongProgramName)'), false)
    const measure = (text) => Math.max(...text.split('\n').map((line) => line.length * 7))
    const sized = sizeRequestColumns(definitions, rows, measure)
      .find((item) => item.field === 'Workprogram')
    assert.equal(sized.width, '(ExtraLongProgramName)'.length * 7 + 16)
    assert.ok(sized.minWidth < sized.width)
    assert.equal(sized.variableHeight, true)
    const typical = sizeRequestColumns(definitions, [
      { __lfRowId: '2', Workprogram: 'Temporary (SAWP-MEX)' },
    ], measure).find((item) => item.field === 'Workprogram')
    assert.equal(typical.width, '(SAWP-MEX)'.length * 7 + 16)
    assert.ok(typical.width < 125)
  }
  assert.equal(rows[0].Workprogram, value)
})

test('full names wrap for every role without changing stored names', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { requestColumns } = await server.ssrLoadModule(
    '/src/features/employeeRequests/columns.ts',
  )
  const originalDocument = globalThis.document
  globalThis.document = { createElement: () => ({ textContent: '' }) }
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  })

  for (const role of ['HR', 'Manager', 'SeniorManager']) {
    const column = requestColumns([], {}, role, new Map(), [])
      .find((item) => item.field === 'FullName')
    assert.equal(column.minWidth, 120)
    assert.equal(column.widthGrow, 1)
    assert.equal(column.variableHeight, true)
    for (const [value, expected] of [
      ['Diaz Rodriguez, Camila', 'Diaz Rodriguez,\nCamila'],
      ['', ''],
      ['Unformatted name', 'Unformatted name'],
      ['<em>Example</em>, Ana', '<em>Example</em>,\nAna'],
    ]) {
      const cell = { getValue: () => value }
      assert.equal(column.formatter(cell).textContent, expected)
      assert.equal(cell.getValue(), value)
    }
  }
})
