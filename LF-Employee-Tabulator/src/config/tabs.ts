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
    id: 'transfers',
    label: 'Transfers',
    panelId: 'transfers-panel',
    description: 'Create transfer groups and assign arrived SAWP workers.',
    roles: ['HR'],
    saveComponent: 'transfers',
  },
  {
    id: 'join',
    label: 'Join',
    panelId: 'join-panel',
    description: 'Link an existing employee with an anonymous record.',
    roles: ['HR'],
    saveComponent: 'join',
  },
  {
    id: 'flight-entry',
    label: 'Flight Entry',
    panelId: 'flight-entry-panel',
    description: 'Preview worker flight data from a local CSV file.',
    roles: ['HR'],
  },
]

function buildVisibleTabs(role: UserRole | null): TabDefinition[] {
  if (!role) return []
  return TAB_DEFINITIONS.filter((tab) => tab.roles.includes(role))
}

export { TAB_DEFINITIONS, buildVisibleTabs }
