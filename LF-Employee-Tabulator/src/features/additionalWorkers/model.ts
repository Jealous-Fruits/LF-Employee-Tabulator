import type { TemporaryWorkerRow } from '../../types'

const NEW_WORKER_PROGRAM_OPTIONS = [
  'Canadian',
  'LMIA',
  '(AG-GUAT)',
  '(AG-JAM)',
  '(AG-MEX)',
  '(AG-OTHER)',
  '(SAWP-JAM)',
  '(SAWP-MEX)',
]
const NEW_WORKER_POSITION_OPTIONS = [
  'Tractor Operator',
  'Field Hand',
  'Plant Worker',
  'Forklift Operator',
]
const MAX_WORKERS_PER_ADD = 1000
function buildAdditionalWorkerPayload(worker: TemporaryWorkerRow): Record<string, unknown> {
  return { Employee_Number: worker.Employee_Number, FullName: worker.FullName, Request_Status: 'Requested', Farm: worker.Farm, Workprogram: worker.Workprogram, Referrer: worker.Referrer, Position: worker.Position, Preferred_Arrival_By: '', Flight_Number: '', Flight_Carrier: '', Flight_Origin: '', Flight_Destination: '', Flight_DateTime: '', PhoneNumber: worker.PhoneNumber, Email: worker.Email }
}

export { NEW_WORKER_PROGRAM_OPTIONS, NEW_WORKER_POSITION_OPTIONS, MAX_WORKERS_PER_ADD, buildAdditionalWorkerPayload }
