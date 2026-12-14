import type { EmployeeRow } from '../../types'

export type TransferType = 'Spring' | 'Season End'

export type TransferGroup = {
  id: string
  transferType: TransferType
  businessName: string
  count: number
  startDate: string
  endDate: string
  workerNumbers: string[]
}

export type TransferWorker = {
  employeeNumber: string
  fullName: string
  worksite: string
  role: string
  workProgram: string
}

export const MAX_TRANSFER_WORKERS_PER_GROUP = 100

function rowText(row: EmployeeRow, ...fields: string[]): string {
  for (const field of fields) {
    const value = String(row[field] ?? '').trim()
    if (value) return value
  }
  return ''
}

function transferWorkerName(row: EmployeeRow, employeeNumber: string): string {
  return rowText(row, 'FullName') ||
    [rowText(row, 'FirstName'), rowText(row, 'LastName')]
      .filter(Boolean)
      .join(' ') ||
    employeeNumber
}

export function getArrivedTransferWorkers(
  rows: EmployeeRow[],
  isEligibleWorkProgram: (workProgram: unknown) => boolean,
): TransferWorker[] {
  const seenEmployeeNumbers = new Set<string>()
  const workers: TransferWorker[] = []

  for (const row of rows) {
    if (String(row.Request_Status ?? '').trim() !== 'Arrived') continue
    const employeeNumber = String(row.Employee_Number ?? '').trim()
    const numericEmployeeNumber = Number(employeeNumber)
    if (
      !employeeNumber ||
      !Number.isSafeInteger(numericEmployeeNumber) ||
      numericEmployeeNumber < 0 ||
      seenEmployeeNumbers.has(employeeNumber)
    ) {
      continue
    }

    const workProgram = rowText(row, 'Workprogram', 'WorkProgram')
    if (!isEligibleWorkProgram(workProgram)) continue

    seenEmployeeNumbers.add(employeeNumber)
    workers.push({
      employeeNumber,
      fullName: transferWorkerName(row, employeeNumber),
      worksite: rowText(row, 'Farm', 'Worksite'),
      role: rowText(row, 'Role'),
      workProgram,
    })
  }

  return workers.sort((left, right) => left.fullName.localeCompare(right.fullName))
}

export function createTransferGroup(
  group: Omit<TransferGroup, 'workerNumbers'>,
): TransferGroup {
  return {
    ...group,
    workerNumbers: Array.from({ length: group.count }, () => ''),
  }
}

export function assignTransferWorkerToSlot(
  groups: TransferGroup[],
  groupId: string,
  slotIndex: number,
  employeeNumber: string,
): TransferGroup[] | null {
  const targetGroup = groups.find((group) => group.id === groupId)
  if (
    !targetGroup ||
    !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
    slotIndex >= targetGroup.workerNumbers.length
  ) {
    return null
  }

  const alreadyAssignedElsewhere = employeeNumber &&
    groups.some((group) =>
      group.workerNumbers.some((assignedNumber, assignedSlotIndex) =>
        assignedNumber === employeeNumber &&
        (group.id !== groupId || assignedSlotIndex !== slotIndex),
      ),
    )
  if (alreadyAssignedElsewhere) return null

  return groups.map((group) =>
    group.id === groupId
      ? {
        ...group,
        workerNumbers: group.workerNumbers.map((assignedNumber, index) =>
          index === slotIndex ? employeeNumber : assignedNumber,
        ),
      }
      : group,
  )
}
