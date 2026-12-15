import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareFormTableColumns, normalizeFormTableRows } from './formTables.ts'

test('consolidated worker fields normalize to the existing pending-worker shape', () => {
  const [worker] = normalizeFormTableRows('pendingWorkerRequests', [{
    Employee_Number: '-10',
    Request_Status: 'Approved',
    Farm: 'North',
    Requested_WorkProgra: 'Temporary (SAWP-MEX)',
    First_Name: 'Ana',
    Last_Name: 'Lopez',
    Phone_Number: '123',
    Gender: 'F',
  }])
  assert.equal(worker.Status, 'Approved')
  assert.equal(worker.Worksite, 'North')
  assert.equal(worker.WorkProgram, 'Temporary (SAWP-MEX)')
  assert.equal(worker.FirstName, 'Ana')
  assert.equal(worker.LastName, 'Lopez')
  assert.equal(worker.PhoneNumber, '123')
  assert.equal(worker.Gender, 'F')
})

test('consolidated metadata replaces legacy flight and pending-table checks', () => {
  const report = {
    managementInput: { rowCount: 0, columns: [] },
    employees: { rowCount: 0, columns: [] },
    doNotHireList: { rowCount: 0, columns: [] },
    employeeWorkprograms: { rowCount: 0, columns: [] },
    worksites: { rowCount: 0, columns: [] },
  }
  const result = compareFormTableColumns(report, 'Manager')
  assert.deepEqual(result.tables, [])
  assert.ok(result.unverifiedTables.includes('employee management input set'))
})
