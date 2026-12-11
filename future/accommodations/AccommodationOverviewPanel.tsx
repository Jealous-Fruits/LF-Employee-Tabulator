import type { AccommodationRecord } from '../../types'
import { ACCOMMODATION_COLUMNS, accommodationValue, displayAccommodationCell, normalizeUnitId } from './model'

type Props = {
  description: string
  accommodations: AccommodationRecord[] | null
  accommodationDataError: string
  rollCallUnitIds: string[]
  saving: boolean
  toggleRollCall: (unitId: unknown) => void
}

export function AccommodationOverviewPanel(props: Props) {
  const { description, accommodations, accommodationDataError, rollCallUnitIds, saving, toggleRollCall } = props
  return (
          <div
            id="accommodation-overview-panel"
            role="tabpanel"
            aria-labelledby="accommodation-overview-tab"
          >
            <div className="table-toolbar">
              <div className="table-title">
                <span className="section-index">04</span>
                <h2>Accommodation Overview</h2>
                {accommodations && (
                  <span className="count-chip">{accommodations.length.toLocaleString()}</span>
                )}
              </div>
            </div>
            <div className="accommodation-placeholder">
              <p className="worker-request-intro">
                {description}
              </p>
              {accommodationDataError ? (
                <p className="worker-empty" role="alert">{accommodationDataError}</p>
              ) : accommodations === null ? (
                <p className="worker-empty" role="status">Waiting for accommodation data from Laserfiche.</p>
              ) : accommodations.length === 0 ? (
                <p className="worker-empty" role="status">No accommodation records were returned.</p>
              ) : (
                <div className="flight-csv-table-wrap accommodation-table-wrap">
                  <table className="flight-csv-table accommodation-table">
                    <thead>
                      <tr>
                        {ACCOMMODATION_COLUMNS.map((column) => <th key={column.field}>{column.title}</th>)}
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {accommodations.map((accommodation, index) => {
                        const unitId = accommodationValue(accommodation.UnitID).trim()
                        const selected = rollCallUnitIds.some((selectedUnitId) =>
                          normalizeUnitId(selectedUnitId) === normalizeUnitId(unitId),
                        )
                        return (
                          <tr key={`${String(accommodation.UnitID ?? 'accommodation')}-${index}`}>
                            {ACCOMMODATION_COLUMNS.map((column) => (
                              <td key={column.field}>
                                {displayAccommodationCell(accommodation[column.field])}
                              </td>
                            ))}
                            <td>
                              <button
                                className={`button button-outline roll-call-toggle${selected ? ' is-selected' : ''}`}
                                type="button"
                                aria-pressed={selected}
                                aria-label={`${selected ? 'Remove' : 'Add'} ${unitId || 'accommodation'} ${selected ? 'from' : 'to'} email roll call`}
                                onClick={() => toggleRollCall(accommodation.UnitID)}
                                disabled={!unitId || saving}
                              >
                                {selected ? 'Email Roll Call (Selected)' : 'Email Roll Call'}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
  )
}
