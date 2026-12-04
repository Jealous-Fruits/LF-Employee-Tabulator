import type { RefObject } from 'react'

type Props = {
  tableElement: RefObject<HTMLDivElement | null>
  ready: boolean
  message: string
  rowCount: number
  changeCount: number
}

export function EmployeeRequestsPanel(props: Props) {
  const { tableElement, ready, message, rowCount, changeCount } = props
  return (
          <div id="employee-requests-panel" role="tabpanel" aria-labelledby="employee-requests-tab">
            {/* Employee table, loading state, and employee-change count. */}
        <div className="table-toolbar">
          <div className="table-title"><span className="section-index">01</span><h2>Employee hiring and flight requests</h2><span className="count-chip">{rowCount.toLocaleString()}</span></div>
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
