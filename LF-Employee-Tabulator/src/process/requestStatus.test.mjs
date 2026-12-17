import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  allowedRequestStatusTransitions,
  HOME_REQUEST_STATUS,
  isBookedRequestStatus,
  isHomeOrBlankRequestStatus,
  isHrEditableRequestStatus,
  isTransferEligibleWorkProgram,
  requestStatusForSave,
  TRANSFER_REQUEST_STATUSES,
  transferStatusCandidates,
} from './requestStatus.ts'

test('Home and Blank share starting transitions', () => {
  assert.equal(isHomeOrBlankRequestStatus(''), true)
  assert.equal(isHomeOrBlankRequestStatus(HOME_REQUEST_STATUS), true)
  assert.deepEqual(allowedRequestStatusTransitions('Manager', ''), ['Requested'])
  assert.deepEqual(
    allowedRequestStatusTransitions('Manager', HOME_REQUEST_STATUS),
    ['Requested'],
  )
})

test('Active employees can start a return request, not a new request', () => {
  for (const role of ['Manager', 'SeniorManager']) {
    assert.deepEqual(
      allowedRequestStatusTransitions(role, HOME_REQUEST_STATUS, false, 'Active'),
      ['Request Return'],
    )
  }
})

test('additional-worker cancellation remains available only on its existing path', () => {
  for (const role of ['Manager', 'SeniorManager']) {
    assert.deepEqual(
      allowedRequestStatusTransitions(role, 'Requested', true),
      ['', 'Cancel'],
    )
  }
})

test('SeniorManagers may refuse Approved requests while Managers cannot edit them', () => {
  assert.deepEqual(
    allowedRequestStatusTransitions('SeniorManager', 'Approved'),
    ['Management Refusal'],
  )
  assert.deepEqual(allowedRequestStatusTransitions('Manager', 'Approved'), [])
})

test('managers can resubmit refused existing-employee requests', () => {
  for (const role of ['Manager', 'SeniorManager']) {
    assert.deepEqual(
      allowedRequestStatusTransitions(role, 'Management Refusal', false, 'Active'),
      ['Requested'],
    )
    assert.deepEqual(allowedRequestStatusTransitions(role, 'Management Refusal', true), [])
  }
  assert.deepEqual(allowedRequestStatusTransitions('HR', 'Management Refusal'), [])
})

test('SeniorManager request approvals are reflected in the saved status baseline', () => {
  assert.equal(requestStatusForSave('SeniorManager', 'Requested'), 'Approved')
  assert.equal(requestStatusForSave('Manager', 'Requested'), 'Requested')
  assert.equal(requestStatusForSave('SeniorManager', 'Management Refusal'), 'Management Refusal')
})

test('HR can rebook missed flights and reverse or complete return bookings', () => {
  assert.deepEqual(
    allowedRequestStatusTransitions('HR', 'Flight Missed'),
    ['Approved', 'Flight Booked', 'HR Refusal', 'Employee Refusal'],
  )
  assert.deepEqual(
    allowedRequestStatusTransitions('HR', 'Request Return'),
    ['Return Flight Booked'],
  )
  assert.deepEqual(
    allowedRequestStatusTransitions('HR', 'Return Flight Booked'),
    ['Request Return', HOME_REQUEST_STATUS],
  )
  assert.equal(isBookedRequestStatus('Return Flight Booked'), true)
  assert.equal(isHrEditableRequestStatus('Return Flight Booked'), true)
  assert.deepEqual(allowedRequestStatusTransitions('HR', 'Approved'), [
    'Flight Booked',
    'Arrived',
    'HR Refusal',
    'Employee Refusal',
  ])
})

test('transfer transitions are separate from normal Requests transitions', () => {
  assert.equal(isTransferEligibleWorkProgram('Temporary (SAWP-MEX)'), true)
  assert.equal(isTransferEligibleWorkProgram('Temporary (AG-MEX)'), false)
  assert.equal(isTransferEligibleWorkProgram('SAWP-MEX'), false)
  assert.deepEqual(
    transferStatusCandidates('HR', 'Arrived', 'Temporary (SAWP-JAM)'),
    [...TRANSFER_REQUEST_STATUSES],
  )
  assert.deepEqual(
    transferStatusCandidates('Manager', 'Arrived', 'Temporary (SAWP-JAM)'),
    [],
  )
  assert.deepEqual(
    transferStatusCandidates(
      'HR',
      'Transfer - Not Returning',
      'Temporary (SAWP-MEX)',
    ),
    [],
  )
  assert.deepEqual(
    transferStatusCandidates(
      'HR',
      'Transfer - Returning',
      'Temporary (SAWP-JAM)',
    ),
    ['Arrived', 'Transfer - Not Returning'],
  )
  assert.deepEqual(
    transferStatusCandidates('HR', 'Approved', 'Temporary (SAWP-MEX)'),
    ['Arrived'],
  )
  assert.deepEqual(
    allowedRequestStatusTransitions('HR', 'Arrived'),
    [],
  )
  assert.deepEqual(
    allowedRequestStatusTransitions('HR', 'Approved'),
    ['Flight Booked', 'Arrived', 'HR Refusal', 'Employee Refusal'],
  )
})
