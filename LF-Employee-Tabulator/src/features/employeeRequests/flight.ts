import type { EmployeeRow } from '../../types'
import { dateForGrid, laserTimeToInput, timeForGrid } from '../../lib/dateTime'

// Form fields, airline choices, and limits used across the request workflows.
const FLIGHT_FIELDS = [
  'Flight_Number',
  'Flight_Carrier',
  'Flight_Origin',
  'Flight_Destination',
  'Flight_Date',
  'Flight_Time',
] as const
const EMPTY_FLIGHT_FIELDS = {
  Flight_Number: '',
  Flight_Carrier: '',
  Flight_Origin: '',
  Flight_Destination: '',
  Flight_Date: '',
  Flight_Time: '',
}
const FLIGHT_DEFINITION_FIELDS = FLIGHT_FIELDS.filter((field) => field !== 'Flight_Number')
const AIRLINE_OPTIONS = [
  'Air Canada',
  'WestJet',
  'Porter Airlines',
  'Air Transat',
  'Flair Airlines',
  'Canadian North',
]

function flightType(status: unknown, flightNumber: unknown): 'Arrival' | 'Departure' | '' {
  if (!String(flightNumber ?? '').trim()) return ''
  const requestStatus = String(status ?? '').trim()
  if (['Requested', 'Approved', 'Flight Booked', 'Flight Missed', 'Arrived'].includes(requestStatus)) {
    return 'Arrival'
  }
  if (['Request Return', 'Return Flight Booked', 'Home'].includes(requestStatus)) {
    return 'Departure'
  }
  return ''
}

function clearsFlightOnSave(status: unknown): boolean {
  return ['Arrived', 'Home'].includes(String(status ?? '').trim())
}

// Keep reusable flight definitions and future-flight autocomplete options in sync.
function flightDefinition(row: EmployeeRow): Record<string, unknown> {
  return Object.fromEntries(
    FLIGHT_DEFINITION_FIELDS.map((field) => [field, row[field] ?? '']),
  )
}

function updateFlightAutocompleteOption(
  flightNumber: string,
  definition: Record<string, unknown>,
  options: Record<string, string>,
) {
  if (!flightNumber) return
  if (flightHasNotHappened(definition)) {
    options[flightNumber] = flightNumber
  } else {
    delete options[flightNumber]
  }
}

function refreshFlightAutocompleteOptions(
  definitions: Map<string, Record<string, unknown>>,
  options: Record<string, string>,
) {
  for (const flightNumber of Object.keys(options)) {
    delete options[flightNumber]
  }
  for (const [flightNumber, definition] of definitions) {
    updateFlightAutocompleteOption(flightNumber, definition, options)
  }
}

function updateFlightDefinition(
  flightNumber: string,
  row: EmployeeRow,
  definitions: Map<string, Record<string, unknown>>,
  options: Record<string, string>,
) {
  if (!flightNumber) return
  const definition = {
    Flight_Number: flightNumber,
    ...flightDefinition(row),
  }
  definitions.set(flightNumber, definition)
  updateFlightAutocompleteOption(flightNumber, definition, options)
}

// Only future flights, or flights later today, are offered for autocomplete.
function flightHasNotHappened(flight: Record<string, unknown>, now = new Date()): boolean {
  const dateMatch = dateForGrid(flight.Flight_Date).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!dateMatch) return false

  const [, rawYear, rawMonth, rawDay] = dateMatch
  const year = Number(rawYear)
  const month = Number(rawMonth)
  const day = Number(rawDay)
  const parsedDate = new Date(year, month - 1, day)
  if (
    parsedDate.getFullYear() !== year ||
    parsedDate.getMonth() !== month - 1 ||
    parsedDate.getDate() !== day
  ) {
    return false
  }

  const flightDay = Date.UTC(year, month - 1, day)
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  if (flightDay !== today) return flightDay > today

  const flightTime = timeForGrid(flight.Flight_Date) ||
    laserTimeToInput(String(flight.Flight_Time ?? ''))
  const timeMatch = flightTime.match(/^(\d{2}):(\d{2})$/)
  if (!timeMatch) return false

  const flightHour = Number(timeMatch[1])
  const flightMinute = Number(timeMatch[2])
  if (flightHour > 23 || flightMinute > 59) return false
  const flightMinutes = flightHour * 60 + flightMinute
  const currentMinutes = now.getHours() * 60 + now.getMinutes()
  return flightMinutes > currentMinutes
}

export {
  FLIGHT_FIELDS,
  EMPTY_FLIGHT_FIELDS,
  FLIGHT_DEFINITION_FIELDS,
  AIRLINE_OPTIONS,
  flightType,
  clearsFlightOnSave,
  flightDefinition,
  updateFlightAutocompleteOption,
  refreshFlightAutocompleteOptions,
  updateFlightDefinition,
  flightHasNotHappened,
}
