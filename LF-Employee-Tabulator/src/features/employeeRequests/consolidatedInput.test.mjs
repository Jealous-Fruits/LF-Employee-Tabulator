import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'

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
