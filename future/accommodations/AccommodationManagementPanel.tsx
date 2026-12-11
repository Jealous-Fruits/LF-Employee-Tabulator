import type { Dispatch, FormEventHandler, SetStateAction } from 'react'
import type { AccommodationDraft, AccommodationRecord, PendingAccommodationChange } from '../../types'
import { ACCOMMODATION_COLUMNS, ACCOMMODATION_OWNERSHIP_OPTIONS, ACCOMMODATION_STATUS_OPTIONS, accommodationValue, displayAccommodationCell } from './model'

type Props = {
  description: string
  accommodations: AccommodationRecord[] | null
  accommodationDataError: string
  accommodationFormDraft: AccommodationDraft | null
  setAccommodationFormDraft: Dispatch<SetStateAction<AccommodationDraft | null>>
  editingAccommodationUnitId: string | null
  accommodationFormError: string
  accommodationChanges: PendingAccommodationChange[]
  pendingAccommodationCount: number
  availableAccommodationTypes: string[]
  saving: boolean
  beginAccommodationCreate: () => void
  beginAccommodationEdit: (record: AccommodationRecord) => void
  closeAccommodationEditor: () => void
  saveAccommodationDraft: FormEventHandler<HTMLFormElement>
  removeAccommodationChange: (id: string) => void
}

export function AccommodationManagementPanel(props: Props) {
  const { description, accommodations, accommodationDataError, accommodationFormDraft, setAccommodationFormDraft, editingAccommodationUnitId, accommodationFormError, accommodationChanges, pendingAccommodationCount, availableAccommodationTypes, saving, beginAccommodationCreate, beginAccommodationEdit, closeAccommodationEditor, saveAccommodationDraft, removeAccommodationChange } = props
  return (
          <div
            id="accommodation-management-panel"
            role="tabpanel"
            aria-labelledby="accommodation-management-tab"
          >
            <div className="table-toolbar">
              <div className="table-title">
                <h2>Accommodation Management</h2>
                <span className="count-chip">{accommodations?.length ?? 0}</span>
              </div>
              <button
                className="button button-outline"
                type="button"
                onClick={beginAccommodationCreate}
                disabled={!accommodations || saving}
              >
                Add accommodation
              </button>
            </div>
            <div className="accommodation-management-panel">
              <p className="worker-request-intro">{description}</p>
              <div className="accommodation-placeholder-note" role="note">
                <strong>Accommodation changes are not currently persisted.</strong>
                <span>Save will transmit queued changes to the form bridge, which intentionally discards them until a real destination is configured.</span>
              </div>
              {accommodationDataError && (
                <p className="form-error" role="alert">{accommodationDataError}</p>
              )}
              {accommodationFormDraft && (
                <form className="accommodation-editor" onSubmit={saveAccommodationDraft}>
                  <h3>{editingAccommodationUnitId ? `Edit ${editingAccommodationUnitId}` : 'New accommodation'}</h3>
                  <div className="accommodation-editor-grid">
                    <label>
                      Unit ID
                      <input
                        required
                        value={accommodationFormDraft.UnitID}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, UnitID: event.target.value })}
                        disabled={Boolean(editingAccommodationUnitId) || saving}
                      />
                    </label>
                    <label>
                      Property Name
                      <input
                        value={accommodationFormDraft.Property_Name}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Property_Name: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Accommodation Name
                      <input
                        value={accommodationFormDraft.Accommodation_Name}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Accommodation_Name: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Type
                      <select
                        value={accommodationFormDraft.Type}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Type: event.target.value })}
                        disabled={saving}
                      >
                        <option value="">Select a type (optional)</option>
                        {availableAccommodationTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                      </select>
                    </label>
                    <label className="accommodation-editor-wide">
                      Address
                      <input
                        value={accommodationFormDraft.Address}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Address: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Status
                      <select
                        required
                        value={accommodationFormDraft.Status}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Status: event.target.value })}
                        disabled={saving}
                      >
                        {ACCOMMODATION_STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status}</option>)}
                      </select>
                    </label>
                    <label>
                      Ownership
                      <select
                        required
                        value={accommodationFormDraft.Ownership}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Ownership: event.target.value })}
                        disabled={saving}
                      >
                        <option value="">Select ownership</option>
                        {ACCOMMODATION_OWNERSHIP_OPTIONS.map((ownership) => <option key={ownership} value={ownership}>{ownership}</option>)}
                      </select>
                    </label>
                    <label>
                      Rental Start
                      <input
                        type="date"
                        value={accommodationFormDraft.Rental_Start}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Rental_Start: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Rental End
                      <input
                        type="date"
                        value={accommodationFormDraft.Rental_End}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Rental_End: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Units
                      <input
                        type="number"
                        min="0"
                        step="1"
                        required
                        value={accommodationFormDraft.Units}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Units: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Rooms
                      <input
                        type="number"
                        min="0"
                        step="1"
                        required
                        value={accommodationFormDraft.Rooms}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Rooms: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                    <label>
                      Approved Capacity
                      <input
                        type="number"
                        min="0"
                        step="1"
                        required
                        value={accommodationFormDraft.Approved_Capacity}
                        onChange={(event) => setAccommodationFormDraft({ ...accommodationFormDraft, Approved_Capacity: event.target.value })}
                        disabled={saving}
                      />
                    </label>
                  </div>
                  {accommodationFormError && <p className="form-error" role="alert">{accommodationFormError}</p>}
                  <div className="accommodation-editor-actions">
                    <button className="button button-outline" type="button" onClick={closeAccommodationEditor} disabled={saving}>Cancel</button>
                    <button className="button button-save" type="submit" disabled={saving}>Queue {editingAccommodationUnitId ? 'update' : 'accommodation'}</button>
                  </div>
                </form>
              )}
              <section className="accommodation-change-queue" aria-label="Pending accommodation changes">
                <h3>Pending changes ({pendingAccommodationCount})</h3>
                {accommodationChanges.length ? (
                  <ul>
                    {accommodationChanges.map((change) => (
                      <li key={change.id}>
                        <span><strong>{change.action === 'create' ? 'New' : 'Update'}</strong> — {change.values.UnitID}: {change.values.Accommodation_Name || change.values.Property_Name || 'Accommodation'}</span>
                        <button className="remove-worker" type="button" onClick={() => removeAccommodationChange(change.id)} disabled={saving}>Remove</button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="worker-empty">No accommodation changes queued.</p>}
              </section>
              <h3 className="accommodation-existing-heading">Current accommodations</h3>
              {accommodations ? (
                accommodations.length ? (
                  <div className="flight-csv-table-wrap">
                    <table className="flight-csv-table accommodation-table">
                      <thead>
                        <tr>
                          {ACCOMMODATION_COLUMNS.map((column) => <th key={column.field}>{column.title}</th>)}
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {accommodations.map((accommodation, index) => (
                          <tr key={`${accommodationValue(accommodation.UnitID)}-${index}`}>
                            {ACCOMMODATION_COLUMNS.map((column) => (
                              <td key={column.field}>{displayAccommodationCell(accommodation[column.field])}</td>
                            ))}
                            <td><button className="button button-outline" type="button" onClick={() => beginAccommodationEdit(accommodation)} disabled={saving}>Edit</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="worker-empty">No accommodation records were provided.</p>
              ) : null}
            </div>
          </div>
  )
}
