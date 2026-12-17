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
export const DELETED_TRANSFER_TYPE = 'Deleted'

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

function dateText(value: unknown): string {
  if (value && typeof value === 'object') {
    const date = value as Record<string, unknown>
    return String(date.dateStr ?? date.data ?? date.value ?? '').trim()
  }
  return String(value ?? '').trim()
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function buildTransferGroups(
  groupRows: Record<string, unknown>[],
  employeeAssignments: Record<string, unknown>[],
): TransferGroup[] {
  const groups = new Map<string, TransferGroup>()
  for (const [index, row] of groupRows.entries()) {
    const id = String(row.TransferGroupID ?? '').trim()
    const transferType = String(row.TransferType ?? '').trim()
    const businessName = String(row.Business ?? '').trim()
    const count = Number(row.Slots)
    const startDate = dateText(row.StartDate)
    const endDate = dateText(row.EndDate)
    if (!id) throw new Error(`Transfer group row ${index + 1} has no TransferGroupID.`)
    if (groups.has(id)) throw new Error(`TransferGroupID ${id} is duplicated.`)
    if (transferType !== 'Spring' && transferType !== 'Season End') {
      throw new Error(`Transfer group ${id} has an invalid TransferType.`)
    }
    if (!businessName) throw new Error(`Transfer group ${id} has no Business.`)
    if (
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count > MAX_TRANSFER_WORKERS_PER_GROUP
    ) {
      throw new Error(`Transfer group ${id} has an invalid Slots value.`)
    }
    if (!isValidDate(startDate)) {
      throw new Error(`Transfer group ${id} has an invalid StartDate.`)
    }
    if (
      transferType === 'Spring' &&
      (!isValidDate(endDate) || endDate < startDate)
    ) {
      throw new Error(`Spring transfer group ${id} has an invalid EndDate.`)
    }
    if (transferType === 'Season End' && endDate) {
      throw new Error(`Season End transfer group ${id} must not have an EndDate.`)
    }
    groups.set(id, {
      id,
      transferType,
      businessName,
      count,
      startDate,
      endDate,
      workerNumbers: Array.from({ length: count }, () => ''),
    })
  }

  const assignedEmployees = new Set<string>()
  const assignments = employeeAssignments
    .map((row) => ({
      employeeNumber: String(row.Employee_Number ?? '').trim(),
      groupId: String(row.TransferGroupID ?? '').trim(),
    }))
    .filter(({ groupId }) => groupId)
    .sort((left, right) => left.employeeNumber.localeCompare(right.employeeNumber))

  for (const { employeeNumber, groupId } of assignments) {
    const numericEmployeeNumber = Number(employeeNumber)
    if (
      !employeeNumber ||
      !Number.isSafeInteger(numericEmployeeNumber) ||
      numericEmployeeNumber < 0
    ) {
      throw new Error(`Transfer group ${groupId} has an invalid employee assignment.`)
    }
    if (assignedEmployees.has(employeeNumber)) {
      throw new Error(`Employee ${employeeNumber} is assigned to multiple transfer groups.`)
    }
    assignedEmployees.add(employeeNumber)
    const group = groups.get(groupId)
    if (!group) {
      throw new Error(`Employee ${employeeNumber} references unknown TransferGroupID ${groupId}.`)
    }
    const slotIndex = group.workerNumbers.indexOf('')
    if (slotIndex < 0) {
      throw new Error(`Transfer group ${groupId} has more assigned workers than Slots allow.`)
    }
    group.workerNumbers[slotIndex] = employeeNumber
  }

  return [...groups.values()]
}

export function transferAssignmentsForGroups(
  groups: TransferGroup[],
): Map<string, string> {
  const nextAssignments = new Map<string, string>()
  for (const group of groups) {
    for (const employeeNumber of group.workerNumbers.filter(Boolean)) {
      if (nextAssignments.has(employeeNumber)) {
        throw new Error(`Employee ${employeeNumber} is assigned to multiple transfer groups.`)
      }
      nextAssignments.set(employeeNumber, group.id)
    }
  }
  return nextAssignments
}

export function buildTransferAssignmentChanges(
  originalAssignments: Map<string, string>,
  groups: TransferGroup[],
): { Employee_Number: string; TransferGroupID: string }[] {
  const nextAssignments = transferAssignmentsForGroups(groups)
  return [...new Set([...originalAssignments.keys(), ...nextAssignments.keys()])]
    .sort((left, right) => left.localeCompare(right))
    .filter((employeeNumber) =>
      (originalAssignments.get(employeeNumber) ?? '') !==
      (nextAssignments.get(employeeNumber) ?? ''),
    )
    .map((employeeNumber) => ({
      Employee_Number: employeeNumber,
      TransferGroupID: nextAssignments.get(employeeNumber) ?? '',
    }))
}

export function transferGroupSnapshot(groups: TransferGroup[]): string {
  return JSON.stringify(groups.map((group) => [
    group.id,
    group.transferType,
    group.businessName,
    group.count,
    group.startDate,
    group.endDate,
    [...group.workerNumbers].sort(),
  ]))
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
