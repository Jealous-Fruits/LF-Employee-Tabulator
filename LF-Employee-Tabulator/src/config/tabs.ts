import type { TabDefinition } from '../types'
import type { UserRole } from '../process/requestStatus'

const TAB_DEFINITIONS: readonly TabDefinition[] = [
  {
    id: 'employee-requests',
    label: 'Employee requests',
    panelId: 'employee-requests-panel',
    description: 'Track employee hiring, return requests, worksites, and flight details.',
    roles: ['HR', 'Manager', 'SeniorManager'],
    saveComponent: 'employeeRequests',
  },
  {
    id: 'additional-workers',
    label: 'Additional workers',
    panelId: 'additional-workers-panel',
    description: 'Request additional workers for selected worksites.',
    roles: ['HR', 'Manager', 'SeniorManager'],
    saveComponent: 'additionalWorkers',
  },
  {
    id: 'approvals',
    label: 'Approvals',
    panelId: 'approvals-panel',
    description: 'Review pending employee requests and approve or deny them.',
    roles: ['SeniorManager'],
    saveComponent: 'approvals',
  },
  {
    id: 'flight-entry',
    label: 'Flight Entry',
    panelId: 'flight-entry-panel',
    description: 'Preview worker flight data from a local CSV file.',
    roles: ['HR'],
  },
  {
    id: 'accommodation-overview',
    label: 'Accommodation Overview',
    panelId: 'accommodation-overview-panel',
    description: 'Browse accommodation details and choose which properties should receive an email roll call.',
    roles: ['HR', 'Manager', 'SeniorManager'],
    category: 'accommodation',
    saveComponent: 'rollCallAccommodations',
  },
  {
    id: 'worker-accommodation',
    label: 'Worker Accommodation',
    panelId: 'worker-accommodation-panel',
    description: 'Review and manage worker accommodation assignments, including individual and batch changes.',
    roles: ['HR'],
    category: 'accommodation',
  },
  {
    id: 'accommodation-management',
    label: 'Accommodation Management',
    panelId: 'accommodation-management-panel',
    description: 'Add accommodations and maintain property, capacity, rental, inspection, and supporting-document information.',
    roles: ['HR'],
    category: 'accommodation',
    saveComponent: 'accommodationManagement',
  },
]

function buildVisibleTabs(role: UserRole | null): TabDefinition[] {
  if (!role) return []
  return TAB_DEFINITIONS.filter((tab) => tab.roles.includes(role))
}

export { TAB_DEFINITIONS, buildVisibleTabs }
