import type { TemporaryWorkerRow } from '../../types'
import { MAX_WORKERS_PER_ADD, NEW_WORKER_POSITION_OPTIONS, NEW_WORKER_PROGRAM_OPTIONS } from './model'

type Props = {
  workerWorksite: string
  setWorkerWorksite: (value: string) => void
  workerCount: string
  setWorkerCount: (value: string) => void
  worksites: string[]
  ready: boolean
  saving: boolean
  addTemporaryWorkers: () => void
  workerError: string
  temporaryWorkers: TemporaryWorkerRow[]
  updateTemporaryWorker: (rowId: string, field: 'FullName' | 'Workprogram' | 'Referrer' | 'Position' | 'PhoneNumber' | 'Email', value: string) => void
  removeTemporaryWorker: (rowId: string) => void
  unsavedWorkerCount: number
}

export function AdditionalWorkersPanel(props: Props) {
  const { workerWorksite, setWorkerWorksite, workerCount, setWorkerCount, worksites, ready, saving, addTemporaryWorkers, workerError, temporaryWorkers, updateTemporaryWorker, removeTemporaryWorker, unsavedWorkerCount } = props
  return (
          <div id="additional-workers-panel" role="tabpanel" aria-labelledby="additional-workers-tab">
            {/* Controls and editable list for workers requested beyond current employees. */}
            <div className="table-toolbar">
              <div className="table-title"><span className="section-index">02</span><h2>Request additional workers</h2><span className="count-chip">{temporaryWorkers.length}</span></div>
            </div>
            <div className="worker-request-panel">
              <p className="worker-request-intro">Add workers for one worksite at a time. Select another worksite and add more workers to build a multi-worksite request. Name, work program, referrer, position, and contact details are optional.</p>
              <div className="worker-request-controls">
                <label>
                  Worksite
                  <select value={workerWorksite} onChange={(event) => setWorkerWorksite(event.target.value)} disabled={!ready || saving} required>
                    <option value="">Select a worksite</option>
                    {worksites.map((worksite) => <option key={worksite} value={worksite}>{worksite}</option>)}
                  </select>
                </label>
                <label>
                  Number of workers
                  <input
                    type="number"
                    min="1"
                    max={MAX_WORKERS_PER_ADD}
                    step="1"
                    value={workerCount}
                    onChange={(event) => setWorkerCount(event.target.value)}
                    disabled={!ready || saving}
                  />
                </label>
                <button className="button button-outline" type="button" onClick={addTemporaryWorkers} disabled={!ready || saving}>
                  Add workers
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
                      <tr><th>Worksite</th><th>Name (optional)</th><th>Work Program (optional)</th><th>Referrer (optional)</th><th>Position (optional)</th><th>Phone number (optional)</th><th>Email (optional)</th><th>Save status</th><th><span className="sr-only">Actions</span></th></tr>
                    </thead>
                    <tbody>
                      {temporaryWorkers.map((worker, index) => (
                        <tr key={worker.__lfRowId}>
                          <td>{worker.Farm}</td>
                          <td><input aria-label={`Name for new worker request ${index + 1}`} value={worker.FullName} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'FullName', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td>
                            <select aria-label={`Work Program for new worker request ${index + 1}`} value={worker.Workprogram} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Workprogram', event.target.value)} disabled={saving || worker.Saved}>
                              <option value="">Select a work program</option>
                              {NEW_WORKER_PROGRAM_OPTIONS.map((program) => <option key={program} value={program}>{program}</option>)}
                            </select>
                          </td>
                          <td><input aria-label={`Referrer for new worker request ${index + 1}`} value={worker.Referrer} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Referrer', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td>
                            <select aria-label={`Position for new worker request ${index + 1}`} value={worker.Position} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Position', event.target.value)} disabled={saving || worker.Saved}>
                              <option value="">Select a position</option>
                              {NEW_WORKER_POSITION_OPTIONS.map((position) => <option key={position} value={position}>{position}</option>)}
                            </select>
                          </td>
                          <td><input aria-label={`Phone number for new worker request ${index + 1}`} type="tel" value={worker.PhoneNumber} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'PhoneNumber', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td><input aria-label={`Email for new worker request ${index + 1}`} type="email" value={worker.Email} onChange={(event) => updateTemporaryWorker(worker.__lfRowId, 'Email', event.target.value)} disabled={saving || worker.Saved} /></td>
                          <td>{worker.Saved ? 'Saved' : 'Pending'}</td>
                          <td><button className="remove-worker" type="button" onClick={() => removeTemporaryWorker(worker.__lfRowId)} disabled={saving} aria-label={`Remove new worker request ${index + 1}`}>Remove</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <footer className="table-footer">
              <span><span className="footer-dot" /> {ready ? 'Additional requests are held until saved' : 'No data loaded'}</span>
              <span>{unsavedWorkerCount} pending, {temporaryWorkers.length - unsavedWorkerCount} saved</span>
            </footer>
          </div>
  )
}
