import type { ParsedFlightCsv } from '../../types'

function parseFlightCsv(text: string): ParsedFlightCsv {
  const records: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  const csv = text.replace(/^\uFEFF/, '')

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index]
    if (inQuotes) {
      if (character === '"' && csv[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (character === '"') {
        inQuotes = false
      } else {
        field += character
      }
    } else if (character === '"') {
      if (field.length > 0) throw new Error('CSV contains a quote inside an unquoted field.')
      inQuotes = true
    } else if (character === ',') {
      row.push(field)
      field = ''
    } else if (character === '\r' || character === '\n') {
      row.push(field)
      if (row.some((value) => value.trim())) records.push(row)
      row = []
      field = ''
      if (character === '\r' && csv[index + 1] === '\n') index += 1
    } else {
      field += character
    }
  }

  if (inQuotes) throw new Error('CSV has an unclosed quoted field.')
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    if (row.some((value) => value.trim())) records.push(row)
  }
  if (records.length === 0) throw new Error('CSV is empty or does not contain a header row.')

  const [headerRecord, ...dataRecords] = records
  const columnCount = Math.max(
    headerRecord.length,
    ...dataRecords.map((record) => record.length),
  )
  const headers = Array.from({ length: columnCount }, (_, index) =>
    headerRecord[index]?.trim() || `Column ${index + 1}`,
  )
  const rows = dataRecords.map((record) =>
    Array.from({ length: columnCount }, (_, index) => record[index] ?? ''),
  )
  return { headers, rows }
}

export { parseFlightCsv }
