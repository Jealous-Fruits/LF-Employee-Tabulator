import type { AccommodationDraft, AccommodationRecord } from '../../types'
import { dateForGrid } from '../../lib/dateTime'

const ACCOMMODATION_STATUS_OPTIONS = ['Active', 'Inactive']
const ACCOMMODATION_OWNERSHIP_OPTIONS = [
  'Rental',
  'Short Term Rental',
  'Owned',
  'Long Term Lease',
  'Use Agreement',
]

const ACCOMMODATION_COLUMNS: { field: string; title: string }[] = [
  { field: 'UnitID', title: 'Unit ID' },
  { field: 'Property_Name', title: 'Property Name' },
  { field: 'Accommodation_Name', title: 'Accommodation Name' },
  { field: 'Type', title: 'Type' },
  { field: 'Address', title: 'Address' },
  { field: 'Status', title: 'Status' },
  { field: 'Ownership', title: 'Ownership' },
  { field: 'Rental_Start', title: 'Rental Start' },
  { field: 'Rental_End', title: 'Rental End' },
  { field: 'Units', title: 'Units' },
  { field: 'Rooms', title: 'Rooms' },
  { field: 'Approved_Capacity', title: 'Approved Capacity' },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function displayAccommodationCell(value: unknown): string {
  if (value == null) return ''
  if (typeof value !== 'object') return String(value)
  const date = dateForGrid(value)
  if (date) return date
  const record = value as Record<string, unknown>
  const dateTime = record.dateTimeObj
  if (typeof dateTime === 'string') return dateTime.split('T')[0]
  return String(record.data ?? record.value ?? '')
}

function accommodationValue(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    return String(record.data ?? record.value ?? record.dateStr ?? record.dateTimeObj ?? '')
  }
  return String(value)
}

function accommodationDateValue(value: unknown): string {
  const date = displayAccommodationCell(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : ''
}

function accommodationDraft(record?: AccommodationRecord): AccommodationDraft {
  return {
    UnitID: accommodationValue(record?.UnitID),
    Property_Name: accommodationValue(record?.Property_Name),
    Accommodation_Name: accommodationValue(record?.Accommodation_Name),
    Type: accommodationValue(record?.Type),
    Address: accommodationValue(record?.Address),
    Status: accommodationValue(record?.Status) || 'Active',
    Ownership: accommodationValue(record?.Ownership),
    Rental_Start: accommodationDateValue(record?.Rental_Start),
    Rental_End: accommodationDateValue(record?.Rental_End),
    Units: accommodationValue(record?.Units),
    Rooms: accommodationValue(record?.Rooms),
    Approved_Capacity: accommodationValue(record?.Approved_Capacity),
  }
}

function normalizeUnitId(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function unitIdSelectionChanged(first: string[], second: string[]): boolean {
  const firstSet = new Set(first.map(normalizeUnitId).filter(Boolean))
  const secondSet = new Set(second.map(normalizeUnitId).filter(Boolean))
  return firstSet.size !== secondSet.size ||
    [...firstSet].some((unitId) => !secondSet.has(unitId))
}

function unitIdSelectionDifferenceCount(first: string[], second: string[]): number {
  const firstSet = new Set(first.map(normalizeUnitId).filter(Boolean))
  const secondSet = new Set(second.map(normalizeUnitId).filter(Boolean))
  return [...firstSet].filter((unitId) => !secondSet.has(unitId)).length +
    [...secondSet].filter((unitId) => !firstSet.has(unitId)).length
}

export { ACCOMMODATION_STATUS_OPTIONS, ACCOMMODATION_OWNERSHIP_OPTIONS, ACCOMMODATION_COLUMNS, isRecord, displayAccommodationCell, accommodationValue, accommodationDateValue, accommodationDraft, normalizeUnitId, unitIdSelectionChanged, unitIdSelectionDifferenceCount }
