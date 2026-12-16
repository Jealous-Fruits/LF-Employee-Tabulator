import type { TemporaryWorkerRow } from '../../types'
import { isValidOptionalRate } from '../../lib/rate'

const NEW_WORKER_PROGRAM_OPTIONS = [
  'No Preference',
  'Canadian',
  'LMIA',
  '(AG-GUAT)',
  '(AG-JAM)',
  '(AG-MEX)',
  '(AG-OTHER)',
  '(SAWP-JAM)',
  '(SAWP-MEX)',
]
const MAX_WORKERS_PER_ADD = 1000

function additionalWorkerValidationErrors(worker: TemporaryWorkerRow): string[] {
  const errors: string[] = []
  if (!String(worker.Worksite ?? '').trim()) errors.push('Worksite')
  if (!String(worker.Role ?? '').trim()) errors.push('Role')
  if (!String(worker.WorkProgram ?? '').trim()) errors.push('Work Program')
  if (!isValidOptionalRate(worker.Rate)) errors.push('Rate must be a non-negative number or blank')
  const firstName = String(worker.FirstName ?? '').trim()
  const lastName = String(worker.LastName ?? '').trim()
  if (firstName && !lastName) errors.push('Last Name')
  if (lastName && !firstName) errors.push('First Name')
  if (firstName && lastName) {
    if (!String(worker.Referrer ?? '').trim()) errors.push('Referrer')
    if (
      !String(worker.PhoneNumber ?? '').trim() &&
      !String(worker.Email ?? '').trim()
    ) {
      errors.push('Phone number or email')
    }
  }
  return errors
}

function buildAdditionalWorkerPayload(worker: TemporaryWorkerRow): Record<string, unknown> {
  return {
    Employee_Number: worker.Employee_Number,
    Worksite: worker.Worksite,
    Role: worker.Role,
    WorkProgram: worker.WorkProgram,
    Rate: worker.Rate,
    FirstName: worker.FirstName,
    LastName: worker.LastName,
    Referrer: worker.Referrer,
    PhoneNumber: worker.PhoneNumber,
    Email: worker.Email,
  }
}

export {
  NEW_WORKER_PROGRAM_OPTIONS,
  MAX_WORKERS_PER_ADD,
  additionalWorkerValidationErrors,
  buildAdditionalWorkerPayload,
}
