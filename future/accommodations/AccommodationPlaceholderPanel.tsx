import type { TabDefinition } from '../../types'

type Props = {
  tab: TabDefinition
}

export function AccommodationPlaceholderPanel(props: Props) {
  const { tab } = props
  return (
          <div
            id={tab.panelId}
            role="tabpanel"
            aria-labelledby={`${tab.id}-tab`}
          >
            <div className="table-toolbar">
              <div className="table-title">
                <h2>{tab.label}</h2>
              </div>
            </div>
            <div className="accommodation-placeholder">
              <p className="worker-request-intro">{tab.description}</p>
              <div className="accommodation-placeholder-note" role="status">
                <strong>Accommodation tools are being set up.</strong>
                <span>Data connections, fields, and actions will be added in a later step.</span>
              </div>
            </div>
          </div>
  )
}
