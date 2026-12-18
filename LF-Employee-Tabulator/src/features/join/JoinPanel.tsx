import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  buildJoinCandidates,
  buildJoinMergePreview,
  joinCandidateName,
  searchJoinCandidates,
} from './model'
import type { JoinPair } from './model'
import type { EmployeeRow } from '../../types'

type JoinPanelProps = {
  rows: EmployeeRow[]
  pairs: JoinPair[]
  ready: boolean
  saving: boolean
  onPairsChange: (pairs: JoinPair[]) => void
}

const MAX_VISIBLE_OPTIONS = 200

export function JoinPanel({ rows, pairs, ready, saving, onPairsChange }: JoinPanelProps) {
  const [employeeFilter, setEmployeeFilter] = useState('')
  const [anonymousFilter, setAnonymousFilter] = useState('')
  const [employeeNumber, setEmployeeNumber] = useState('')
  const [anonymousNumber, setAnonymousNumber] = useState('')

  const { employees, anonymous } = buildJoinCandidates(rows, pairs)
  const labels = new Map(
    rows.map((row) => [
      String(row.Employee_Number ?? '').trim(),
      joinCandidateName(row),
    ]),
  )
  const matchingEmployees = searchJoinCandidates(employees, employeeFilter)
  const matchingAnonymous = searchJoinCandidates(anonymous, anonymousFilter)
  const visibleEmployees = matchingEmployees.slice(0, MAX_VISIBLE_OPTIONS)
  const visibleAnonymous = matchingAnonymous.slice(0, MAX_VISIBLE_OPTIONS)
  const canAddPair = ready && !saving &&
    visibleEmployees.some((candidate) => candidate.employeeNumber === employeeNumber) &&
    visibleAnonymous.some((candidate) => candidate.employeeNumber === anonymousNumber)

  function addPair(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canAddPair) return
    onPairsChange([...pairs, { employeeNumber, anonymousNumber, saved: false }])
    setEmployeeNumber('')
    setAnonymousNumber('')
  }

  function describe(number: string) {
    const name = labels.get(number)
    return name ? `${name} (#${number})` : `#${number}`
  }

  return (
    <div
      className="transfers-panel"
      id="join-panel"
      role="tabpanel"
      aria-labelledby="join-tab"
      tabIndex={0}
    >
      <header className="table-toolbar">
        <div className="table-title">
          <h2>Join records</h2>
          <span className="count-chip">{pairs.length} joins</span>
        </div>
      </header>

      <div className="transfers-content">
        <div className="transfer-intro">
          <p>
            Link an existing employee with an anonymous (negative-numbered)
            record. The employee keeps its number and name; every other value
            comes from the anonymous record when it has one.
          </p>
          <p className="transfer-draft-notice">
            Save joins to the Laserfiche form. Both records are marked Join and
            the anonymous record is removed when the form is processed.
          </p>
        </div>

        <form className="transfer-create-form join-selection-form" onSubmit={addPair}>
          <div className="join-candidate-picker">
            <label>
              Find employee
              <input
                type="search"
                value={employeeFilter}
                onChange={(event) => {
                  setEmployeeFilter(event.currentTarget.value)
                  setEmployeeNumber('')
                }}
                disabled={!ready || saving}
                placeholder="First name, last name, or employee number"
              />
            </label>
            <label>
              Employee
              <select
                value={employeeNumber}
                onChange={(event) => setEmployeeNumber(event.currentTarget.value)}
                required
                size={6}
                disabled={!ready || saving}
              >
                <option value="">Select an employee</option>
                {visibleEmployees.map((candidate) => (
                  <option key={candidate.employeeNumber} value={candidate.employeeNumber}>
                    {candidate.label}
                  </option>
                ))}
              </select>
            </label>
            <p role="status" className="join-search-status">
              {matchingEmployees.length === 0
                ? 'No matching employees.'
                : `${matchingEmployees.length} employees found.${matchingEmployees.length > MAX_VISIBLE_OPTIONS ? ` Showing the first ${MAX_VISIBLE_OPTIONS}; refine your search.` : ''}`}
            </p>
          </div>
          <div className="join-candidate-picker">
            <label>
              Find anonymous record
              <input
                type="search"
                value={anonymousFilter}
                onChange={(event) => {
                  setAnonymousFilter(event.currentTarget.value)
                  setAnonymousNumber('')
                }}
                disabled={!ready || saving}
                placeholder="First name, last name, or employee number"
              />
            </label>
            <label>
              Anonymous record
              <select
                value={anonymousNumber}
                onChange={(event) => setAnonymousNumber(event.currentTarget.value)}
                required
                size={6}
                disabled={!ready || saving}
              >
                <option value="">Select an anonymous record</option>
                {visibleAnonymous.map((candidate) => (
                  <option key={candidate.employeeNumber} value={candidate.employeeNumber}>
                    {candidate.label}
                  </option>
                ))}
              </select>
            </label>
            <p role="status" className="join-search-status">
              {matchingAnonymous.length === 0
                ? 'No matching anonymous records.'
                : `${matchingAnonymous.length} anonymous records found.${matchingAnonymous.length > MAX_VISIBLE_OPTIONS ? ` Showing the first ${MAX_VISIBLE_OPTIONS}; refine your search.` : ''}`}
            </p>
          </div>
          <button
            className="button button-primary"
            type="submit"
            disabled={!canAddPair}
          >
            Add join
          </button>
        </form>

        {pairs.length === 0 ? (
          <p className="transfer-empty">No joins created yet.</p>
        ) : (
          <div className="transfer-group-list">
            {pairs.map((pair) => (
              <article className="transfer-group-card" key={pair.anonymousNumber}>
                <header className="transfer-group-heading">
                  <div>
                    <h3>{describe(pair.employeeNumber)}</h3>
                    <p>Joins anonymous record #{pair.anonymousNumber}</p>
                  </div>
                  <div className="transfer-group-actions">
                    <span className="count-chip">
                      {pair.saved ? 'Saved' : 'Not saved'}
                    </span>
                    {!pair.saved && (
                      <button
                        className="remove-worker"
                        type="button"
                        disabled={saving}
                        onClick={() => onPairsChange(
                          pairs.filter((candidate) => candidate !== pair),
                        )}
                        aria-label={`Remove join for employee ${pair.employeeNumber}`}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </header>
                <JoinMergePreview
                  rows={rows}
                  pair={pair}
                  disabled={saving || pair.saved}
                  onSourceChange={(field, source) => onPairsChange(
                    pairs.map((candidate) =>
                      candidate === pair
                        ? {
                          ...candidate,
                          mergeSources: {
                            ...candidate.mergeSources,
                            [field]: source,
                          },
                        }
                        : candidate,
                    ),
                  )}
                />
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function JoinMergePreview({
  rows,
  pair,
  disabled,
  onSourceChange,
}: {
  rows: EmployeeRow[]
  pair: JoinPair
  disabled: boolean
  onSourceChange: (field: string, source: 'employee' | 'anonymous') => void
}) {
  const fields = buildJoinMergePreview(rows, pair)

  return (
    <div className="join-preview">
      <h4>Columns merged from anonymous record</h4>
      {fields.length === 0 ? (
        <p className="transfer-empty">Neither record has values to merge.</p>
      ) : (
        <div className="flight-csv-table-wrap join-preview-wrap">
          <table className="flight-csv-table join-preview-table">
            <thead>
              <tr>
                <th scope="col">Source</th>
                {fields.map((field) => (
                  <th key={field.field} scope="col">{field.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Real employee</th>
                {fields.map((field) => (
                  <td key={field.field}>{field.currentValue || '-'}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Anonymous record</th>
                {fields.map((field) => (
                  <td key={field.field}>{field.anonymousValue || '-'}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Use value from</th>
                {fields.map((field) => (
                  <td key={field.field}>
                    <select
                      aria-label={`Source for ${field.label}`}
                      value={field.source}
                      disabled={disabled || !field.currentValue || !field.anonymousValue}
                      onChange={(event) => onSourceChange(
                        field.field,
                        event.currentTarget.value as 'employee' | 'anonymous',
                      )}
                    >
                      <option value="employee" disabled={!field.currentValue}>
                        Real employee
                      </option>
                      <option value="anonymous" disabled={!field.anonymousValue}>
                        Anonymous record
                      </option>
                    </select>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">Merged value</th>
                {fields.map((field) => (
                  <td key={field.field}>{field.mergedValue || '-'}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
