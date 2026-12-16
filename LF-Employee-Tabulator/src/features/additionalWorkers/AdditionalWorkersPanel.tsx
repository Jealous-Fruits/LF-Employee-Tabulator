import type { CurrentWorkerRequest, TemporaryWorkerRow } from '../../types'
import {
  additionalWorkerValidationErrors,
  MAX_WORKERS_PER_ADD,
  NEW_WORKER_PROGRAM_OPTIONS,
} from './model'
import { WORKER_ROLE_OPTIONS } from '../../config/workerRoles'
import { requestStatusLabel } from '../../process/requestStatus'
import { RateInput } from '../../components/RateInput'
import { displayRate } from '../../lib/rate'

type Props = {
  workerWorksite: string
  setWorkerWorksite: (value: string) => void
  workerRole: string
  setWorkerRole: (value: string) => void
  workerWorkProgram: string
  setWorkerWorkProgram: (value: string) => void
  workerCount: string
  setWorkerCount: (value: string) => void
  workerRate: string
  setWorkerRate: (value: string) => void
  worksites: string[]
  ready: boolean
  saving: boolean
  addTemporaryWorkers: () => void
  workerError: string
  temporaryWorkers: TemporaryWorkerRow[]
  currentRequests: CurrentWorkerRequest[]
  updateTemporaryWorker: (rowId: string, field: 'Worksite' | 'FirstName' | 'LastName' | 'WorkProgram' | 'Role' | 'Rate' | 'Referrer' | 'PhoneNumber' | 'Email', value: string) => void
  removeTemporaryWorker: (rowId: string) => void
  unsavedWorkerCount: number
}

export function AdditionalWorkersPanel(props: Props) {
  const { workerWorksite, setWorkerWorksite, workerRole, setWorkerRole, workerWorkProgram, setWorkerWorkProgram, workerCount, setWorkerCount, workerRate, setWorkerRate, worksites, ready, saving, addTemporaryWorkers, workerError, temporaryWorkers, currentRequests, updateTemporaryWorker, removeTemporaryWorker, unsavedWorkerCount } = props
  return (
          <div id="additional-workers-panel" role="tabpanel" aria-labelledby="additional-workers-tab">
            {/* Controls and editable list for workers requested beyond current employees. */}
            <div className="table-toolbar">
              <div className="table-title"><span className="section-index">02</span><h2>Request additional workers</h2><span className="count-chip">{temporaryWorkers.length}</span></div>
            </div>
            <div className="worker-request-panel">
              <section aria-labelledby="current-worker-requests-title">
                <div className="table-title">
                  <h3 id="current-worker-requests-title">Current Requests</h3>
                  <span className="count-chip">{currentRequests.length}</span>
                </div>
                {!ready ? (
                  <p className="worker-empty">Waiting for current requests from Laserfiche.</p>
                ) : currentRequests.length === 0 ? (
                  <p className="worker-empty">No current requests.</p>
                ) : (
                  <div className="worker-list-wrap">
                    <table className="worker-list">
                      <thead>
                        <tr><th>Request #</th><th>Worksite</th><th>Role</th><th>Work Program</th><th>Rate</th><th>First Name</th><th>Last Name</th><th>Status</th><th>Referrer</th><th>Phone number</th><th>Email</th></tr>
                      </thead>
                      <tbody>
                        {currentRequests.map((request) => (
                          <tr key={request.Employee_Number}>
                            <td>{request.Employee_Number}</td>
                            <td>{request.Worksite}</td>
                            <td>{request.Role}</td>
                            <td>{request.WorkProgram}</td>
                            <td>{displayRate(request.Rate)}</td>
                            <td>{request.FirstName}</td>
                            <td>{request.LastName}</td>
                            <td>{requestStatusLabel(request.Status)}</td>
                            <td>{request.Referrer}</td>
                            <td>{request.PhoneNumber}</td>
                            <td>{request.Email}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
              <section aria-labelledby="new-worker-requests-title">
              <h3 id="new-worker-requests-title">New Requests</h3>
              <p className="worker-request-intro">Select a Worksite, Role, Work Program, and quantity to add rows together. Rate is optional. Each new row remains editable before Save for Review; First Name and Last Name must be entered together. If names are entered, also provide a Referrer and at least one contact method.</p>
              <div className="worker-request-controls">
                <label>
                  Worksite
                  <select value={workerWorksite} onChange={(event) => setWorkerWorksite(event.target.value)} disabled={!ready || saving} required>
                    <option value="">Select a worksite</option>
                    {worksites.map((worksite) => <option key={worksite} value={worksite}>{worksite}</option>)}
                  </select>
                </label>
                <label>
                  Role
                  <select value={workerRole} onChange={(event) => setWorkerRole(event.target.value)} disabled={!ready || saving} required>
                    <option value="">Select a role</option>
                    {WORKER_ROLE_OPTIONS.map((role) => <option key={role} value={role}>{role}</option>)}
                  </select>
                </label>
                <label>
                  Work Program
                  <select value={workerWorkProgram} onChange={(event) => setWorkerWorkProgram(event.target.value)} disabled={!ready || saving} required>
                    <option value="">Select a work program</option>
                    {NEW_WORKER_PROGRAM_OPTIONS.map((program) => <option key={program} value={program}>{program}</option>)}
                  </select>
                </label>
                <label>
                  Quantity
                  <input
                    type="number"
                    min="1"
                    max={MAX_WORKERS_PER_ADD}
                    step="1"
                    value={workerCount}
                    onChange={(event) => setWorkerCount(event.target.value)}
                    disabled={!ready || saving}
                    required
                  />
                </label>
                <label>
                  Rate (optional)
                  <RateInput
                    value={workerRate}
                    onValueChange={setWorkerRate}
                    disabled={!ready || saving}
                  />
                </label>
                <button className="button button-outline" type="button" onClick={addTemporaryWorkers} disabled={!ready || saving}>
                  Add
                </button>
              </div>
              {workerError && <p className="form-error" role="alert">{workerError}</p>}
              {!ready ? (
                <p className="worker-empty">Waiting for the worksite list from Laserfiche.</p>
              ) : temporaryWorkers.length === 0 ? (
                <p className="worker-empty">No additional workers added yet.</p>
              ) : (
                <div className="worker-list-wrap">
                  <table className="worker-list">
                    <thead>
                      <tr><th>Worksite *</th><th>Role *</th><th>Work Program *</th><th>Rate (optional)</th><th>First Name (optional)</th><th>Last Name (optional)</th><th>Referrer</th><th>Phone number</th><th>Email</th><th>Save status</th><th><span className="sr-only">Actions</span></th></tr>
                    </thead>
                    <tbody>
                      {temporaryWorkers.map((worker, index) => (
                        <tr key={worker.__lfRowId}>
                          <td>
                            <select aria-label={`Worksite for new worker request ${index + 1}`} value={worker.Worksite} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Worksite', event.target.value)} disabled={saving || worker.Saved} required>
                              <option value="">Select a worksite</option>
                              {worksites.map((worksite) => <option key={worksite} value={worksite}>{worksite}</option>)}
                            </select>
                          </td>
                          <td>
                            <select aria-label={`Role for new worker request ${index + 1}`} value={worker.Role} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Role', event.target.value)} disabled={saving || worker.Saved} required>
                              <option value="">Select a role</option>
                              {WORKER_ROLE_OPTIONS.map((role) => <option key={role} value={role}>{role}</option>)}
                            </select>
                          </td>
                          <td>
                            <select aria-label={`Work Program for new worker request ${index + 1}`} value={worker.WorkProgram} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'WorkProgram', event.target.value)} disabled={saving || worker.Saved} required>
                              <option value="">Select a work program</option>
                              {NEW_WORKER_PROGRAM_OPTIONS.map((program) => <option key={program} value={program}>{program}</option>)}
                            </select>
                          </td>
                          <td><RateInput aria-label={`Rate for new worker request ${index + 1}`} value={worker.Rate} onValueChange={(value) => updateTemporaryWorker(worker.__lfRowId, 'Rate', value)} disabled={saving || worker.Saved} /></td>
                          <td><input aria-label={`First name for new worker request ${index + 1}`} value={worker.FirstName} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'FirstName', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td><input aria-label={`Last name for new worker request ${index + 1}`} value={worker.LastName} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'LastName', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td><input aria-label={`Referrer for new worker request ${index + 1}`} value={worker.Referrer} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Referrer', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td><input aria-label={`Phone number for new worker request ${index + 1}`} type="tel" value={worker.PhoneNumber} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'PhoneNumber', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td><input aria-label={`Email for new worker request ${index + 1}`} type="email" value={worker.Email} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Email', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td>
                            {worker.Saved ? 'Saved' : additionalWorkerValidationErrors(worker).length
                              ? `Check: ${additionalWorkerValidationErrors(worker).join(', ')}`
                              : 'Pending'}
                          </td>
                          <td><button className="remove-worker" type="button" onClick={() => removeTemporaryWorker(worker.__lfRowId)} disabled={saving} aria-label={`Remove new worker request ${index + 1}`}>Remove</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              </section>
            </div>
            <footer className="table-footer">
              <span><span className="footer-dot" /> {ready ? 'Additional requests are held until saved' : 'No data loaded'}</span>
              <span>{unsavedWorkerCount} pending, {temporaryWorkers.length - unsavedWorkerCount} saved</span>
            </footer>
          </div>
  )
}
