import { useState } from 'react'
import { downloadCsv, errorMessage } from './api'

/** Download a CSV through the API (with the auth header), tracking busy/error state. */
export function useCsvDownload() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(path: string, params: Record<string, string | undefined>, filename: string) {
    setBusy(true)
    setError(null)
    try {
      await downloadCsv(path, params, filename)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return { busy, error, run }
}
