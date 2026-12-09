import type { RefObject } from 'react'
import type { UserRole } from '../../process/requestStatus'
import { isManagerRole } from '../../process/requestStatus'

type Props = {
  tableElement: RefObject<HTMLDivElement | null>
  ready: boolean
  message: string
  rowCount: number
  changeCount: number
  role: UserRole | null
}

export function EmployeeRequestsPanel(props: Props) {
  const { tableElement, ready, message, rowCount, changeCount, role } = props
  const title = isManagerRole(role)
    ? 'Manager hiring requests'
    : role === 'HR'
      ? 'HR flight and request management'
      : 'Employee requests'
  return (
          <div id="employee-requests-panel" className={role === 'HR' ? 'is-hr' : undefined} role="tabpanel" aria-labelledby="employee-requests-tab">
            {/* Employee table, loading state, and employee-change count. */}
        <div className="table-toolbar">
          <div className="table-title"><span className="section-index">01</span><h2>{title}</h2><span className="count-chip">{rowCount.toLocaleString()}</span></div>
        </div>
        {!ready ? (
          <div className="empty-state">
            <div className="empty-mark" aria-hidden="true">↘</div>
            <strong>{message}</strong>
            <span>Waiting for employee, worksite, and flight data.</span>
          </div>
        ) : (
          <div className="table-host"><div ref={tableElement} /></div>
        )}
        <footer className="table-footer">
          <span><span className="footer-dot" /> {ready ? 'Changes are held until saved' : 'No data loaded'}</span>
          <span>{changeCount ? `${changeCount} unsaved change${changeCount === 1 ? '' : 's'}` : 'No unsaved changes'}</span>
        </footer>
          </div>
  )
}
