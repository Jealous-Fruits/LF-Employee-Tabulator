import { useCallback, useState } from 'react'
import { parseFlightCsv } from './csv'

export function useFlightCsv() {
  const [fileName, setFileName] = useState('')
  const [headers, setHeaders] = useState<string[]>([])
  const [rows, setRows] = useState<string[][]>([])
  const [error, setError] = useState('')

  const loadFlightCsv = useCallback(async (file: File) => {
    setFileName(file.name)
    setHeaders([])
    setRows([])
    setError('')
    try {
      const parsed = parseFlightCsv(await file.text())
      setHeaders(parsed.headers)
      setRows(parsed.rows)
    } catch (loadError) {
      setError(
        `Could not read ${file.name}: ${loadError instanceof Error ? loadError.message : String(loadError)}`,
      )
    }
  }, [])

  const clearFlightCsv = useCallback(() => {
    setFileName('')
    setHeaders([])
    setRows([])
    setError('')
  }, [])

  return {
    fileName,
    headers,
    rows,
    error,
    loadFlightCsv,
    clearFlightCsv,
  }
}
