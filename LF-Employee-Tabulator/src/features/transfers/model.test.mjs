import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assignTransferWorkerToSlot,
  createTransferGroup,
  getArrivedTransferWorkers,
  MAX_TRANSFER_WORKERS_PER_GROUP,
} from './model.ts'

function makeGroup(id, count = 1) {
  return createTransferGroup({
    id,
    transferType: 'Spring',
    businessName: `Farm ${id}`,
    count,
    startDate: '2027-03-01',
    endDate: '2027-04-01',
  })
}

test('transfer groups create the requested number of empty worker slots', () => {
  const group = makeGroup('spring-transfer', 3)
  assert.equal(MAX_TRANSFER_WORKERS_PER_GROUP, 100)
  assert.deepEqual(group.workerNumbers, ['', '', ''])
})

test('only arrived, eligible, identified employees appear as transfer workers', () => {
  const rows = [
    { __lfRowId: '1', Employee_Number: '100', Request_Status: 'Arrived', Workprogram: 'Temporary (SAWP-MEX)', FullName: 'Alex' },
    { __lfRowId: '2', Employee_Number: '101', Request_Status: 'Requested', Workprogram: 'Temporary (SAWP-MEX)' },
    { __lfRowId: '3', Employee_Number: '-1', Request_Status: 'Arrived', Workprogram: 'Temporary (SAWP-MEX)' },
    { __lfRowId: '4', Employee_Number: '102', Request_Status: 'Arrived', Workprogram: 'Temporary (AG-MEX)' },
    { __lfRowId: '5', Employee_Number: '100', Request_Status: 'Arrived', Workprogram: 'Temporary (SAWP-MEX)' },
  ]

  const workers = getArrivedTransferWorkers(
    rows,
    (workProgram) => String(workProgram ?? '').toLowerCase().includes('sawp'),
  )

  assert.deepEqual(workers.map((worker) => worker.employeeNumber), ['100'])
})

test('a worker can fill only one slot across all transfer groups', () => {
  const groups = [makeGroup('first'), makeGroup('second')]
  const assigned = assignTransferWorkerToSlot(groups, 'first', 0, '100')
  assert.ok(assigned)
  assert.equal(assignTransferWorkerToSlot(assigned, 'second', 0, '100'), null)

  const unassigned = assignTransferWorkerToSlot(assigned, 'first', 0, '')
  assert.ok(unassigned)
  assert.ok(assignTransferWorkerToSlot(unassigned, 'second', 0, '100'))
})
