type Props = {
  flightCsvRows: string[][]
  flightCsvHeaders: string[]
  flightCsvFileName: string
  flightCsvError: string
  loadFlightCsv: (file: File) => Promise<void>
}

export function FlightEntryPanel(props: Props) {
  const { flightCsvRows, flightCsvHeaders, flightCsvFileName, flightCsvError, loadFlightCsv } = props
  return (
          <div id="flight-entry-panel" role="tabpanel" aria-labelledby="flight-entry-tab">
            <div className="table-toolbar">
              <div className="table-title"><span className="section-index">03</span><h2>Flight Entry</h2><span className="count-chip">{flightCsvRows.length.toLocaleString()}</span></div>
            </div>
            <div className="flight-entry-panel">
              <p className="worker-request-intro">Upload a worker flight CSV to preview its contents. This proof of concept parses the file locally in your browser and does not send or save the data.</p>
              <label className="flight-csv-upload">
                Worker flight CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  aria-label="Upload worker flight CSV"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) void loadFlightCsv(file)
                  }}
                />
              </label>
              {flightCsvFileName && !flightCsvError && (
                <p className="flight-csv-status" aria-live="polite">
                  {flightCsvFileName}: {flightCsvRows.length.toLocaleString()} flight row{flightCsvRows.length === 1 ? '' : 's'} parsed.
                </p>
              )}
              {flightCsvError && <p className="form-error" role="alert">{flightCsvError}</p>}
              {flightCsvHeaders.length > 0 ? (
                <div className="flight-csv-table-wrap">
                  <table className="flight-csv-table">
                    <thead>
                      <tr>{flightCsvHeaders.map((header, index) => <th key={index}>{header}</th>)}</tr>
                    </thead>
                    <tbody>
                      {flightCsvRows.length > 0 ? flightCsvRows.map((csvRow, rowIndex) => (
                        <tr key={rowIndex}>
                          {csvRow.map((value, columnIndex) => <td key={columnIndex}>{value}</td>)}
                        </tr>
                      )) : (
                        <tr><td colSpan={flightCsvHeaders.length}>No flight rows found in this CSV.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : !flightCsvError ? (
                <p className="worker-empty">Choose a CSV file to preview flight rows.</p>
              ) : null}
            </div>
          </div>
  )
}
