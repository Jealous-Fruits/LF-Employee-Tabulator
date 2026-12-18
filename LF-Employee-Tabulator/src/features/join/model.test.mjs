import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildJoinMergePreview, buildJoinRequests } from './model.ts'

test('join preview includes only nonblank anonymous merge values', () => {
  const preview = buildJoinMergePreview([
    {
      __lfRowId: 'real',
      Employee_Number: '100',
      Farm: 'Old Farm',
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
      field: 'Farm',
      label: 'Farm',
      currentValue: 'Old Farm',
      anonymousValue: 'New Farm',
      mergedValue: 'New Farm',
      source: 'anonymous',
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

  assert.deepEqual(preview, [{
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
    mergeSources: { Email: 'anonymous' },
    saved: false,
  }])

  assert.equal(requests[0].Merge_Field_Sources.Email, 'anonymous')
  assert.equal(requests[0].Merge_Field_Sources.Phone_Number, 'employee')
  assert.equal(requests[0].Merge_Field_Sources.Role, 'anonymous')
})
