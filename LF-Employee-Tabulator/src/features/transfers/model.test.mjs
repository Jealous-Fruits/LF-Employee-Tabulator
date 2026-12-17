import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assignTransferWorkerToSlot,
  buildTransferAssignmentChanges,
  buildTransferGroups,
  createTransferGroup,
  getArrivedTransferWorkers,
  MAX_TRANSFER_WORKERS_PER_GROUP,
  transferAssignmentsForGroups,
  transferGroupSnapshot,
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

test('transfer groups load employee links into their slots', () => {
  const groups = buildTransferGroups(
    [{
      TransferGroupID: 'spring-transfer',
      TransferType: 'Spring',
      Business: 'Farm spring-transfer',
      Slots: '2',
      StartDate: '2027-03-01',
      EndDate: '2027-04-01',
    }],
    [
      { Employee_Number: '102', TransferGroupID: 'spring-transfer' },
      { Employee_Number: '100', TransferGroupID: 'spring-transfer' },
    ],
  )

  assert.deepEqual(groups[0].workerNumbers, ['100', '102'])
})

test('transfer assignment changes clear removed links and assign selected workers', () => {
  const groups = [makeGroup('second')]
  groups[0].workerNumbers[0] = '102'

  assert.deepEqual(
    buildTransferAssignmentChanges(
      new Map([['100', 'first']]),
      groups,
    ),
    [
      { Employee_Number: '100', TransferGroupID: '' },
      { Employee_Number: '102', TransferGroupID: 'second' },
    ],
  )
})

test('unchanged employee links and slot order do not create persistence changes', () => {
  const first = makeGroup('first', 2)
  first.workerNumbers = ['100', '']
  const swapped = { ...first, workerNumbers: ['', '100'] }

  assert.deepEqual(
    buildTransferAssignmentChanges(new Map([['100', 'first']]), [swapped]),
    [],
  )
  assert.equal(
    transferGroupSnapshot([first]),
    transferGroupSnapshot([swapped]),
  )
  assert.deepEqual(
    transferAssignmentsForGroups([swapped]),
    new Map([['100', 'first']]),
  )
})

test('transfer group loading rejects missing groups and excess assignments', () => {
  const group = {
    TransferGroupID: 'spring-transfer',
    TransferType: 'Spring',
    Business: 'Farm',
    Slots: '1',
    StartDate: '2027-03-01',
    EndDate: '2027-04-01',
  }

  assert.throws(
    () => buildTransferGroups([group], [
      { Employee_Number: '100', TransferGroupID: 'missing' },
    ]),
    /unknown TransferGroupID/,
  )
  assert.throws(
    () => buildTransferGroups([group], [
      { Employee_Number: '100', TransferGroupID: 'spring-transfer' },
      { Employee_Number: '101', TransferGroupID: 'spring-transfer' },
    ]),
    /more assigned workers than Slots/,
  )
})
