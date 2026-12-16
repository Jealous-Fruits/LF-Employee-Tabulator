import type { RefObject } from 'react'
import type { UserRole } from '../../process/requestStatus'
import { isManagerRole } from '../../process/requestStatus'

type Props = {
  tableElement: RefObject<HTMLDivElement | null>
  ready: boolean
  loading: boolean
  message: string
  rowCount: number
  changeCount: number
  role: UserRole | null
  loadingProgress: {
    role: UserRole | null
    components: {
      name: string
      label: string
      loaded: boolean
      required: boolean
    }[]
  } | null
}

export function EmployeeRequestsPanel(props: Props) {
  const { tableElement, ready, loading, message, rowCount, changeCount, role, loadingProgress } = props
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
          <div className="empty-state loading-state">
            <div className="empty-mark" aria-hidden="true">↘</div>
            <strong>{message}</strong>
            {loading && loadingProgress && loadingProgress.components.length > 0 ? (
              <>
                <span>
                  {loadingProgress.components.filter((component) => component.loaded).length} of{' '}
                  {loadingProgress.components.length} required components loaded
                  {loadingProgress.role ? ` for ${loadingProgress.role}` : ''}
                </span>
                <progress
                  className="loading-progress"
                  aria-label="Loading employee data"
                  max={loadingProgress.components.length}
                  value={loadingProgress.components.filter((component) => component.loaded).length}
                />
                <ul className="loading-components" aria-label="Required data components">
                  {loadingProgress.components.map((component) => (
                    <li
                      key={component.name}
                      className={component.loaded ? 'is-loaded' : 'is-waiting'}
                    >
                      <span className="loading-component-status" aria-hidden="true">
                        {component.loaded ? '✓' : '○'}
                      </span>
                      <span>{component.label}</span>
                      <small>{component.loaded ? 'Loaded' : 'Waiting'}</small>
                    </li>
                  ))}
                </ul>
              </>
            ) : loading ? (
              <>
                <span>Connecting to the Laserfiche form and checking required data components.</span>
                <progress className="loading-progress" aria-label="Loading employee data" />
              </>
            ) : null}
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
