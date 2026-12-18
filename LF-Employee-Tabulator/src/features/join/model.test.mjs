import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildJoinCandidates,
  buildJoinMergePreview,
  buildJoinRequests,
  searchJoinCandidates,
} from './model.ts'

test('join name search handles accents, punctuation, word order and separate name fields', () => {
  const { employees, anonymous } = buildJoinCandidates([
    { __lfRowId: '1', Employee_Number: '100', FullName: 'García, José Luis' },
    {
      __lfRowId: '2', Employee_Number: '-200', FullName: '',
      FirstName: 'María Elena', LastName: 'López',
    },
    {
      __lfRowId: '3', Employee_Number: '-201',
      First_Name: 'Rosa', Last_Name: 'Gómez',
    },
  ], [])
  assert.equal(searchJoinCandidates(employees, '  JOSE   garcia ')[0].employeeNumber, '100')
  assert.equal(searchJoinCandidates(anonymous, 'lopez maria')[0].employeeNumber, '-200')
  assert.equal(searchJoinCandidates(anonymous, 'rosa gomez')[0].employeeNumber, '-201')
  assert.match(anonymous[0].label, /María Elena López/)
  assert.deepEqual(searchJoinCandidates(employees, 'nobody'), [])
})

test('join number search checks all records and ranks exact numbers before partial matches', () => {
  const rows = Array.from({ length: 300 }, (_, index) => ({
    __lfRowId: String(index),
    Employee_Number: String(1000 + index),
    FullName: 'Same Name',
  }))
  const { employees, anonymous } = buildJoinCandidates([
    ...rows,
    { __lfRowId: 'real', Employee_Number: '12', FullName: 'Same Name' },
    { __lfRowId: 'partial', Employee_Number: '-123', FullName: 'Anonymous' },
    { __lfRowId: 'exact', Employee_Number: '-12', FullName: 'Anonymous' },
  ], [])
  assert.equal(searchJoinCandidates(employees, '#12')[0].employeeNumber, '12')
  assert.equal(searchJoinCandidates(employees, '1299')[0].employeeNumber, '1299')
  assert.equal(searchJoinCandidates(anonymous, '-12')[0].employeeNumber, '-12')
  assert.equal(searchJoinCandidates(anonymous, '12')[0].employeeNumber, '-12')
})

test('join preview defaults to the populated value when one source is blank', () => {
  const preview = buildJoinMergePreview([
    {
      __lfRowId: 'real',
      Employee_Number: '100',
      Farm: 'Old Farm',
      Phone_Number: '555-0100',
      Email: 'real@example.com',
    },
    {
      __lfRowId: 'anonymous',
      Employee_Number: '-101',
      Farm: 'New Farm',
      Email: 'anonymous@example.com',
      Referrer: '',
      Requested_Arrival: {
        dateStr: '1900-01-01',
        timeStr: '12:00:00 PM',
      },
    },
  ], {
    employeeNumber: '100',
    anonymousNumber: '-101',
    saved: false,
  })

  assert.deepEqual(preview, [
    {
      field: 'Requested_WorkProgram',
      label: 'Work program',
      currentValue: '',
      anonymousValue: '',
      mergedValue: '',
      source: 'employee',
      locked: true,
    },
    {
      field: 'Farm',
      label: 'Farm',
      currentValue: 'Old Farm',
      anonymousValue: 'New Farm',
      mergedValue: 'New Farm',
      source: 'anonymous',
    },
    {
      field: 'Phone_Number',
      label: 'Phone number',
      currentValue: '555-0100',
      anonymousValue: '',
      mergedValue: '555-0100',
      source: 'employee',
    },
    {
      field: 'Email',
      label: 'Email',
      currentValue: 'real@example.com',
      anonymousValue: 'anonymous@example.com',
      mergedValue: 'real@example.com',
      source: 'employee',
    },
  ])
})

test('join preview supports date values and missing real records', () => {
  const preview = buildJoinMergePreview([
    {
      __lfRowId: 'anonymous',
      Employee_Number: '-101',
      Flight_Date: {
        dateStr: '2027-03-15',
        timeStr: '8:30 AM',
      },
    },
  ], {
    employeeNumber: '999',
    anonymousNumber: '-101',
    saved: false,
  })

  assert.deepEqual(preview.filter(({ field }) => field === 'Flight_Date'), [{
    field: 'Flight_Date',
    label: 'Flight date',
    currentValue: '',
    anonymousValue: '2027-03-15 8:30 AM',
    mergedValue: '2027-03-15 8:30 AM',
    source: 'anonymous',
  }])
})

test('join requests persist selected merge sources with safe defaults', () => {
  const requests = buildJoinRequests([{
    employeeNumber: '100',
    anonymousNumber: '-101',
    mergeSources: { Email: 'anonymous', Requested_WorkProgram: 'anonymous' },
    saved: false,
  }])

  assert.equal(requests[0].Merge_Field_Sources.Email, 'anonymous')
  assert.equal(requests[0].Merge_Field_Sources.Requested_WorkProgram, 'employee')
  assert.equal(requests[0].Merge_Field_Sources.Phone_Number, 'employee')
  assert.equal(requests[0].Merge_Field_Sources.Role, 'anonymous')
  assert.equal(requests[0].Merge_Field_Sources.Flight_DateTime, 'anonymous')
  assert.equal(Object.hasOwn(requests[0].Merge_Field_Sources, 'Flight_Date'), false)
})

test('join locks work program to the real employee and retains each flight through normalization', async (t) => {
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { buildRequestRows } = await server.ssrLoadModule('/src/features/employeeRequests/data.ts')
  const rows = buildRequestRows([
    { Employee_Number: '100', Workprogram: 'Canadian' },
    { Employee_Number: '-200', WorkProgram: 'Temporary (SAWP-MEX)' },
  ], [
    {
      Employee_Number: '100', Request_Status: 'Flight Booked',
      Requested_WorkProgram: '', Flight_Number: 'AC100',
      Flight_Date: { dateStr: '2027-03-01', timeStr: '09:30:00 AM' },
    },
    {
      Employee_Number: '-200', Request_Status: 'Flight Booked',
      Requested_WorkProgram: 'LMIA', Flight_Number: 'AC100',
      Flight_Date: { dateStr: '2027-04-02', timeStr: '11:45:00 AM' },
    },
  ], 'HR')
  const pair = { employeeNumber: '100', anonymousNumber: '-200', saved: false }
  const preview = buildJoinMergePreview(rows, pair)
  const program = preview.find(({ field }) => field === 'Requested_WorkProgram')
  assert.equal(program.currentValue, 'Canadian')
  assert.equal(program.anonymousValue, 'LMIA')
  assert.equal(program.source, 'employee')
  assert.equal(program.locked, true)
  assert.equal(program.mergedValue, 'Canadian')
  const flight = preview.find(({ field }) => field === 'Flight_Date')
  assert.equal(flight.currentValue, '2027-03-01 09:30:00 AM')
  assert.equal(flight.anonymousValue, '2027-04-02 11:45:00 AM')
  const selected = {
    ...pair,
    mergeSources: { Requested_WorkProgram: 'anonymous', Flight_Date: 'employee' },
  }
  const updated = buildJoinMergePreview(rows, selected)
  assert.equal(updated.find(({ field }) => field === 'Requested_WorkProgram').mergedValue, 'Canadian')
  assert.equal(updated.find(({ field }) => field === 'Flight_Date').mergedValue, flight.currentValue)
  const [request] = buildJoinRequests([selected])
  assert.equal(request.Merge_Field_Sources.Requested_WorkProgram, 'employee')
  assert.equal(request.Merge_Field_Sources.Flight_DateTime, 'employee')
})

test('a blank real work program remains locked instead of falling back to anonymous', () => {
  const [program] = buildJoinMergePreview([
    { __lfRowId: 'real', Employee_Number: '100', Requested_WorkProgram: '' },
    { __lfRowId: 'anonymous', Employee_Number: '-200', Requested_WorkProgram: 'LMIA' },
  ], {
    employeeNumber: '100', anonymousNumber: '-200', saved: false,
    mergeSources: { Requested_WorkProgram: 'anonymous' },
  })
  assert.equal(program.anonymousValue, 'LMIA')
  assert.equal(program.mergedValue, '')
  assert.equal(program.source, 'employee')
  assert.equal(program.locked, true)
})

test('join merge renders two directly selectable rows with defaults and locked blanks', async (t) => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { JoinPanel } = await server.ssrLoadModule('/src/features/join/JoinPanel.tsx')
  const pair = { employeeNumber: '100', anonymousNumber: '-200', saved: false }
  const rows = [
    {
      __lfRowId: 'real', Employee_Number: '100',
      Farm: 'Real Farm', Email: 'real@example.test', Phone_Number: '555-0100',
      Workprogram: 'Canadian',
    },
    {
      __lfRowId: 'anonymous', Employee_Number: '-200',
      Farm: 'Anonymous Farm', Email: 'anonymous@example.test', Phone_Number: '',
      Requested_WorkProgram: 'LMIA',
    },
  ]
  const render = (overrides = {}, saving = false) => renderToStaticMarkup(
    createElement(JoinPanel, {
      rows, pairs: [{ ...pair, ...overrides }], ready: true, saving,
      onPairsChange() {},
    }),
  )
  const markup = render()
  const body = markup.match(/<tbody>([\s\S]*?)<\/tbody>/)[1]
  assert.equal((body.match(/<tr>/g) ?? []).length, 2)
  assert.doesNotMatch(body, /<select|Merged value|Use value from/)
  assert.match(markup, /join-merge-lock[^>]*>Locked<\/span>/)
  assert.match(body, /class="join-merge-value is-selected is-locked"[^>]*aria-label="Use real employee value for Work program" aria-pressed="true" disabled=""/)
  assert.match(body, /class="join-merge-value is-locked"[^>]*aria-label="Use anonymous record value for Work program" aria-pressed="false" disabled=""/)
  assert.match(body, /Canadian/)
  assert.match(body, /LMIA/)
  assert.match(body, /aria-label="Use anonymous record value for Farm" aria-pressed="true"/)
  assert.match(body, /aria-label="Use real employee value for Email" aria-pressed="true"/)
  assert.match(body, /aria-label="Use real employee value for Phone number" aria-pressed="true" disabled=""/)
  assert.match(body, /aria-label="Use anonymous record value for Phone number" aria-pressed="false" disabled=""/)
  const changed = render({ mergeSources: { Farm: 'employee' } })
  assert.match(changed, /aria-label="Use real employee value for Farm" aria-pressed="true"/)
  for (const locked of [render({ saved: true }), render({}, true)]) {
    assert.match(locked, /aria-label="Use real employee value for Farm" aria-pressed="false" disabled=""/)
    assert.match(locked, /aria-label="Use anonymous record value for Farm" aria-pressed="true" disabled=""/)
  }
})
