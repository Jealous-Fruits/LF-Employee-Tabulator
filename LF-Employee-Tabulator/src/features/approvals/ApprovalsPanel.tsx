import type { ApprovalDecision, EmployeeRow } from '../../types'
import { RateInput } from '../../components/RateInput'

type Props = {
  requests: EmployeeRow[]
  decisions: Record<string, ApprovalDecision | ''>
  rates: Record<string, string>
  referrers: Record<string, string>
  saving: boolean
  onDecision: (row: EmployeeRow, status: ApprovalDecision) => void
  onRateChange: (row: EmployeeRow, rate: string) => void
}

export function ApprovalsPanel({ requests, decisions, rates, referrers, saving, onDecision, onRateChange }: Props) {
  return (
    <div id="approvals-panel" role="tabpanel" aria-labelledby="approvals-tab">
      <div className="table-toolbar">
        <div className="table-title">
          <span className="section-index">03</span>
          <h2>Pending requests</h2>
          <span className="count-chip">{requests.length}</span>
        </div>
      </div>
      {requests.length === 0 ? (
        <p className="worker-empty">There are no requests awaiting approval.</p>
      ) : (
        <div className="worker-list-wrap">
          <table className="worker-list">
            <thead>
              <tr>
                <th>Employee number</th>
                <th>Name</th>
                <th>Requester</th>
                <th>Referrer</th>
                <th>Worksite</th>
                <th>Role</th>
                <th>Rate</th>
                <th>Decision</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.__lfRowId}>
                  <td>{String(request.Employee_Number ?? '')}</td>
                  <td>{String(request.FullName ?? '')}</td>
                  <td>{String(request.Requester ?? '')}</td>
                  <td>{referrers[request.__lfRowId] ?? ''}</td>
                  <td>{String(request.Farm ?? '')}</td>
                  <td>{String(request.Role ?? '')}</td>
                  <td>
                    <RateInput
                      type="text"
                      aria-label={`Rate for ${String(request.FullName || request.Employee_Number)}`}
                      value={rates[request.__lfRowId] ?? ''}
                      disabled={saving}
                      onValueChange={(value) => onRateChange(request, value)}
                    />
                  </td>
                  <td>
                    <div className="approval-actions">
                      <button
                        className={`button button-outline${decisions[request.__lfRowId] === 'Approved' ? ' is-selected' : ''}`}
                        type="button"
                        aria-label={`Approve request for ${String(request.FullName || request.Employee_Number)}`}
                        aria-pressed={decisions[request.__lfRowId] === 'Approved'}
                        disabled={saving}
                        onClick={() => onDecision(request, 'Approved')}
                      >
                        Approve
                      </button>
                      <button
                        className={`button button-outline${decisions[request.__lfRowId] === 'Management Refusal' ? ' is-selected' : ''}`}
                        type="button"
                        aria-label={`Deny request for ${String(request.FullName || request.Employee_Number)}`}
                        aria-pressed={decisions[request.__lfRowId] === 'Management Refusal'}
                        disabled={saving}
                        onClick={() => onDecision(request, 'Management Refusal')}
                      >
                        Deny
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
